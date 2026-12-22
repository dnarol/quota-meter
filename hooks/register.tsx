import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Offer, Settings, Usage, View } from '../types'
import {
  bar, clock, colorOf, DAY, DEFAULTS, dollars, isOutdated, isReminderDue, LABELS, MINUTE, nameKey, offerFrom, offerText, ORDER, pace,
  rollOffers, span,
} from './core'
import { offerOf, seasonNamed, SEASONS, withWeekly } from './seasons'

const EMPTY: View = { now: 0, usage: {}, offers: [], settings: DEFAULTS, hasNoLimits: false }
const view = atom({ plugin: 'quota-meter', key: 'view' } as const, EMPTY, { shape: 'view-1' })

/** Changes one stored value safely while other sessions may be writing it too. Return undefined to leave it alone. */
async function change<T>($: EngineInterface, key: string, fn: (old: T | undefined) => T | undefined): Promise<boolean> {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const held = await $.store.get(key, { isVersioned: true })
    const next = fn(held.value as T | undefined)
    if (next === undefined) return false
    if ((await $.store.set(key, next, { ifVersion: held.version })).isSet) return true
  }
  return false
}

async function getUsage($: EngineInterface): Promise<Record<string, Usage>> {
  const held = await $.store.get('usage')
  return (held ?? {}) as Record<string, Usage>
}

async function getOffers($: EngineInterface): Promise<Offer[]> {
  const held = await $.store.get('offers')
  return (held ?? []) as Offer[]
}

/** The offers as they stand now: ended ones gone, weekly credits refilled. */
function current(offers: readonly Offer[], usage: Record<string, Usage>, now: number): Offer[] {
  return rollOffers(withWeekly(offers), now, usage.seven_day?.resetsAt ?? null)
}

async function getSettings($: EngineInterface): Promise<Settings> {
  const held = await $.store.get('settings')
  return { ...DEFAULTS, ...(held as Partial<Settings> | undefined) }
}

function tell($: EngineInterface, text: string): void {
  $.ui.toast(text, { timeoutMs: 12_000 })
}

/** Reads what every session shares and redraws this one. */
async function refresh($: EngineInterface): Promise<void> {
  const [now, usage, offers, settings] = await Promise.all([$.clock.now(), getUsage($), getOffers($), getSettings($)])
  await update($, view, old => ({ ...old, now, usage, offers: current(offers, usage, now), settings }))
}

/** The once-a-minute round: weekly refills, ended offers, reminders, redraw. */
async function round($: EngineInterface): Promise<void> {
  const now = await $.clock.now()
  const settings = await getSettings($)
  const usage = await getUsage($)
  const due: Offer[] = []
  await change($, 'offers', (old: Offer[] | undefined) => {
    if (!old?.length) return undefined
    due.length = 0
    const next = current(old, usage, now).map(offer => {
      if (!isReminderDue(offer, settings, now)) return offer
      due.push(offer)
      return { ...offer, remindedAt: now }
    })
    return JSON.stringify(next) === JSON.stringify(old) ? undefined : next
  }).then(isSet => {
    if (!isSet) due.length = 0
  })
  for (const offer of due) {
    tell($, `${offer.name} ends in ${span((offer.endsAt ?? now) - now)}.`)
  }
  await refresh($)
}

/** Saves the figures a reply just brought and warns once per window. */
async function measured($: EngineInterface, limits: readonly { kind: string; percentUsed: number; resetsAt?: string }[]) {
  const now = await $.clock.now()
  await change($, 'usage', (old: Record<string, Usage> | undefined) => {
    const next = { ...old }
    for (const limit of limits) {
      const resetsAt = limit.resetsAt === undefined ? NaN : Date.parse(limit.resetsAt)
      next[limit.kind] = { percent: limit.percentUsed, resetsAt: Number.isNaN(resetsAt) ? null : resetsAt, at: now }
    }
    return next
  })
  const { alertAt } = await getSettings($)
  const crossed: string[] = []
  await change($, 'alerted', (old: Record<string, number> | undefined) => {
    crossed.length = 0
    const next = { ...old }
    for (const limit of limits) {
      const window = limit.resetsAt === undefined ? 0 : Date.parse(limit.resetsAt) || 0
      const isTold = limit.kind in next && Math.abs((next[limit.kind] ?? 0) - window) < 10 * MINUTE
      if (alertAt > 0 && limit.percentUsed >= alertAt) {
        if (isTold) continue
        next[limit.kind] = window
        crossed.push(`${LABELS[limit.kind] ?? limit.kind} limit at ${Math.round(limit.percentUsed)}%`)
      } else {
        delete next[limit.kind] // back under the line, for example after a free reset: warn again next time
      }
    }
    return JSON.stringify(next) === JSON.stringify(old ?? {}) ? undefined : next
  }).then(isSet => {
    if (!isSet) crossed.length = 0
  })
  if (crossed.length > 0) {
    const hasReset = rollOffers(await getOffers($), now).some(offer => offer.kind === 'reset')
    tell($, `${crossed.join(', ')}.${hasReset ? ' You still have a free reset: Settings > Usage.' : ''}`)
  }
  await refresh($)
}

/** The walkthrough. Every answer has a default, so closing it at any point leaves a working meter. */
async function setup($: EngineInterface): Promise<string> {
  const settings = await getSettings($)
  const save = () => $.store.set('settings', settings)
  try {
    const level = await $.ui.ask('At what usage should I warn you?', {
      header: 'Warnings', options: ['90%', '75%', '95%', 'Never'],
    })
    settings.alertAt = level === 'Never' ? 0 : Math.min(Number.parseInt(level, 10) || DEFAULTS.alertAt, 100)
    settings.hour12 = (await $.ui.ask('How should times look?', { header: 'Clock', options: ['18:30', '6:30 PM'] })) === '6:30 PM'
    settings.seasonal =
      (await $.ui.ask('Do you want countdowns for bonus usage, credits and free resets?', {
        header: 'Offers', options: ['Yes', 'No'],
      })) === 'Yes'
    await save()
    if (settings.seasonal) {
      const often = await $.ui.ask('How often should I remind you in the last two days of an offer?', {
        header: 'Reminders', options: ['Every 12 hours', 'Every 4 hours', 'Every hour', 'Never'],
      })
      settings.remindHours = often === 'Never' ? 0 : often === 'Every hour' ? 1 : Number(/\d+/.exec(often)?.[0] ?? DEFAULTS.remindHours)
      await save()
      await askSeasons($)
    }
  } catch {
    await refresh($)
    return 'Setup closed. The meter works with what you chose so far. Run /quota setup to continue.'
  }
  await refresh($)
  return 'Quota meter is ready. It updates by itself. Type /quota for details, or tell Claude about any new offer.'
}

/** Asks about each current official offer, since plans and accounts differ. */
async function askSeasons($: EngineInterface): Promise<void> {
  const now = await $.clock.now()
  for (const season of SEASONS.filter(one => one.endsAt > now)) {
    const answer = await $.ui.ask(`Does your Settings > Usage page show this offer: ${season.name}?`, {
      header: 'Offer', options: ['Yes', 'No'],
    })
    await change($, 'offers', (old: Offer[] | undefined) => {
      const others = (old ?? []).filter(one => one.id !== season.id)
      if (answer !== 'Yes') return others
      const had = old?.find(one => one.id === season.id)
      return [...others, { ...had, ...offerOf(season, now) }]
    })
  }
  await $.store.set('seasons', SEASONS.map(one => one.id))
}

/** Everything known about one offer, for /quota and for Claude. */
function describe(offer: Offer, now: number, hour12: boolean): string {
  const ends = offer.endsAt === undefined ? ', no end date' : `, ends in ${span(offer.endsAt - now)} (${new Date(offer.endsAt).toDateString()} ${clock(offer.endsAt, offer.endsAt, hour12)})`
  const money = offer.kind !== 'credit' ? '' : offer.left === undefined ? ', balance not entered yet'
    : `, $${dollars(offer.left)} left${offer.total === undefined ? '' : ` of $${dollars(offer.total)}`} as of ${span(now - (offer.leftAt ?? now))} ago`
  const renews = offer.renewsAt === undefined ? '' : `, renews in ${span(offer.renewsAt - now)}`
  return `${offer.name}${offer.multiplier ? `: ${offer.multiplier}x usage` : ''}${money}${renews}${ends}`
}

function details(v: View): string {
  const { now, settings } = v
  const lines: string[] = []
  for (const kind of ORDER) {
    const usage = v.usage[kind]
    if (!usage) continue
    if (isOutdated(usage, now)) {
      lines.push(`${(LABELS[kind] ?? kind).padEnd(5)} has reset. The new figure comes with the next reply. Last read ${span(now - usage.at)} ago: ${Math.round(usage.percent)}%.`)
      continue
    }
    const { percent } = usage
    const { full, empty } = bar(percent, 20)
    const resets = usage.resetsAt === null ? ''
      : `, resets ${clock(usage.resetsAt, now, settings.hour12)} (in ${span(usage.resetsAt - now)})`
    const p = pace(kind, usage, now)
    const pacing = p === null ? '' : p > 0 ? `, ${p} points ahead of an even pace` : p < 0 ? `, ${-p} points below an even pace` : ', on an even pace'
    lines.push(`${(LABELS[kind] ?? kind).padEnd(5)} ${full}${empty} ${Math.round(percent)}%${resets}${pacing}. Read ${span(now - usage.at)} ago.`)
  }
  if (lines.length === 0) lines.push('No limits seen yet. They arrive with the next reply, on plans that have 5-hour and weekly limits.')
  for (const offer of v.offers) lines.push(describe(offer, now, settings.hour12))
  lines.push('', '/quota setup changes your choices. /quota remove <name> drops an offer. To add or update one, just tell Claude.')
  return lines.join('\n')
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'quota', description: 'Show your usage limits and offers, or run the setup', argumentHint: '[setup | remove <name>]', immediate: true,
    })
    await $.tool.register({
      name: 'offer',
      title: 'Quota meter offer',
      description:
        'Tracks a usage offer in the always-visible quota meter, with a countdown and reminders: bonus usage, a promotional credit, ' +
        'a free limit reset. Use it when the person gets such an offer, reports its balance, wants a reminder before it ends, or has used it up. ' +
        'Record only what the person or an official Anthropic page says; ask for a missing amount or deadline, never guess. ' +
        'Fields left out of an update are kept. It changes the display only, never the account.',
      // In the prompt from the start, so that Claude knows the meter can do this without searching for it.
      isDeferred: false,
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['set', 'remove'], description: 'set adds the offer or updates the one with this name' },
          name: { type: 'string', description: 'Short name, for example "Cloud credit"' },
          kind: { type: 'string', enum: ['multiplier', 'credit', 'reset', 'other'] },
          multiplier: { type: 'number', description: '2 for 2x usage' },
          total_usd: { type: 'number' },
          left_usd: { type: 'number', description: 'Dollars left, not dollars used' },
          ends_at: { type: 'string', description: 'ISO 8601 with a time zone. Only a date the person or an official page gave; leave it out when only the balance changes' },
          ends_in_hours: { type: 'number', description: 'Use this for "expires in 24 hours"' },
          renews_weekly: { type: 'boolean', description: 'The credit refills to total_usd at the weekly limit reset' },
          remind_every_hours: { type: 'number', description: 'Only if the person asked for a cadence. 0 for none' },
        },
        required: ['action', 'name'],
      },
    })
    await refresh($)
    $.clock.every(MINUTE, () => void round($).catch(() => undefined))
    if (e.isInteractive) void welcome($).catch(() => undefined)
    return next(e)
  })

  on('session.measure', async ($, e, next) => {
    if (e.changed.includes('rateLimits') && e.rateLimits.length > 0) {
      await update($, view, old => ({ ...old, hasNoLimits: false }))
      await measured($, e.rateLimits)
    } else if (e.rateLimits.length === 0 && e.changed.includes('context') && e.context.percent !== undefined) {
      await update($, view, old => ({ ...old, hasNoLimits: true }))
    }
    return next(e)
  })

  on('command.run', { command: 'quota' }, async ($, e) => {
    const args = e.args.trim()
    if (args === 'setup') return { text: await setup($), isTextDisplayOnly: true }
    if (args.startsWith('remove ')) return { text: await remove($, args.slice(7)), isTextDisplayOnly: true }
    await refresh($)
    return { text: details(await read($, view)), isTextDisplayOnly: true }
  })

  on('tool.run', { tool: 'mcp__quota-meter__offer' }, async ($, e) => {
    const input = fieldsOf(e)
    if (input.action === 'remove') return { result: await remove($, String(input.name ?? '')) }
    const now = await $.clock.now()
    const usage = await getUsage($)
    const week = usage.seven_day?.resetsAt ?? null
    const { hour12 } = await getSettings($)
    let answer = 'Another session was writing at the same time. Try again.'
    await change($, 'offers', (old: Offer[] | undefined) => {
      const list = current(old ?? [], usage, now)
      const name = String(input.name ?? '')
      const named = seasonNamed(name, now)
      const had = find(list, name) ?? list.find(one => one.id === named?.id) ?? (named && offerOf(named, now))
      // An official offer ends when Anthropic's page says so, whatever date came with a new balance.
      const season = SEASONS.find(one => one.id === had?.id)
      const isDateSent = (input.ends_at ?? input.ends_in_hours ?? null) !== null
      const made = had && season
        ? offerFrom({ ...input, ends_at: undefined, ends_in_hours: undefined }, { ...had, endsAt: season.endsAt }, now, week)
        : offerFrom(input, had, now, week)
      if (typeof made === 'string') {
        answer = made
        return undefined
      }
      const offer = had ? { ...made, id: had.id, name: had.name } : made
      answer = `Saved. ${describe(offer, now, hour12)}.${season && isDateSent ? ' The official end date was kept.' : ''}`
      return [...list.filter(one => one.id !== offer.id), offer]
    })
    await refresh($)
    return { result: answer }
  })

  // The terminal has a place under the prompt; it keeps any status line, or other mod's row, already there.
  on('ui.render', { component: 'StatusLine' }, async ($, e, next) => {
    const row = await draw($, e, e.props.columns)
    if (row === null || e.props.maxRows < 1) return next(e)
    if (e.props.text !== null && e.props.maxRows < 2) return next(e)
    const { Box } = $.ui.resolve(e)
    return (
      <Box flexDirection="column">
        {await next(e)}
        {row}
      </Box>
    )
  })

  // Other surfaces have no status line, so the meter sits above the prompt there.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.surface === 'terminal' || e.props.hasSurvey) return next(e)
    return (await draw($, e, e.props.bodyColumns)) ?? next(e)
  })
}

/** The tool's arguments, which arrive as fields of the event. */
function fieldsOf(call: object): Record<string, unknown> {
  return { ...call }
}

function find(offers: readonly Offer[], name: string): Offer | undefined {
  const wanted = nameKey(name)
  return offers.find(one => nameKey(one.name) === wanted || one.id === wanted)
}

async function remove($: EngineInterface, name: string): Promise<string> {
  const isSet = await change($, 'offers', (old: Offer[] | undefined) => {
    const hit = find(old ?? [], name)
    return hit && old?.filter(one => one.id !== hit.id)
  })
  await refresh($)
  const left = (await getOffers($)).map(one => one.name).join(', ') || 'none'
  return isSet ? `Removed ${name.trim()}.` : `No offer called "${name.trim()}". Current offers: ${left}.`
}

/** First run: the walkthrough, once per computer. After an update: say when there are new official offers. */
async function welcome($: EngineInterface): Promise<void> {
  if (await change($, 'isWelcomed', (old: boolean | undefined) => (old ? undefined : true))) {
    $.ui.toast(await setup($), { timeoutMs: 12_000 })
    return
  }
  if (!(await getSettings($)).seasonal) return
  const now = await $.clock.now()
  const known = ((await $.store.get('seasons')) ?? []) as string[]
  const fresh = SEASONS.filter(one => one.endsAt > now && !known.includes(one.id))
  if (fresh.length === 0) return
  await $.store.set('seasons', SEASONS.map(one => one.id))
  tell($, `New official offer: ${fresh.map(one => one.name).join(', ')}. Run /quota setup to track it.`)
}

async function draw($: EngineInterface, e: Parameters<EngineInterface['ui']['resolve']>[0], columns: number) {
  const v = await read($, view)
  const { Box, Text } = $.ui.resolve(e)
  const kinds = ORDER.filter(kind => v.usage[kind] !== undefined)
  if (v.hasNoLimits) return null
  if (kinds.length === 0 && v.offers.length === 0) return <Text dimColor>quota meter: waiting for the first reply</Text>
  const cells = columns >= 100 ? 10 : columns >= 70 ? 5 : 0
  const parts = kinds.map(kind => {
    const usage = v.usage[kind] as Usage
    if (isOutdated(usage, v.now)) return <Text dimColor wrap="truncate-end">{LABELS[kind] ?? kind} has reset</Text>
    const { percent } = usage
    const { full, empty } = bar(percent, Math.max(cells, 1))
    const color = colorOf(percent)
    const left = usage.resetsAt === null ? ''
      : usage.resetsAt - v.now < DAY ? ` ${span(usage.resetsAt - v.now)}` : ` ${clock(usage.resetsAt, v.now, v.settings.hour12)}`
    return (
      <Text wrap="truncate-end">
        <Text dimColor>{LABELS[kind] ?? kind} </Text>
        {cells > 0 && <Text color={color}>{full}</Text>}
        {cells > 0 && <Text dimColor>{empty} </Text>}
        <Text color={color} weight="bold">{Math.round(percent)}%</Text>
        <Text dimColor>{left}</Text>
      </Text>
    )
  })
  const offers = v.offers.map(offer => {
    const isEnding = offer.endsAt !== undefined && offer.endsAt - v.now < DAY
    return <Text color={isEnding ? '#ef4444' : '#38bdf8'} wrap="truncate-end">{offerText(offer, v.now)}</Text>
  })
  return (
    <Box flexDirection="row" columnGap={2} flexWrap="wrap">
      {parts}
      {offers}
    </Box>
  )
}
