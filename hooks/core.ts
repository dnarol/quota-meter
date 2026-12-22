import type { Offer, OfferKind, Settings, Usage } from '../types'

export const MINUTE = 60_000
export const HOUR = 60 * MINUTE
export const DAY = 24 * HOUR
export const WEEK = 7 * DAY

export const DEFAULTS: Settings = { seasonal: false, alertAt: 90, remindHours: 12, hour12: false }

/** Green, yellow, orange, red: one step per 25%. */
export function colorOf(percent: number): string {
  return percent < 25 ? '#22c55e' : percent < 50 ? '#eab308' : percent < 75 ? '#f97316' : '#ef4444'
}

export function bar(percent: number, cells: number): { full: string; empty: string } {
  const clamped = Math.min(Math.max(percent, 0), 100)
  // Anything used shows at least one cell, and only a full window fills the bar.
  let on = Math.round((clamped / 100) * cells)
  if (clamped > 0) on = Math.max(on, 1)
  if (clamped < 100) on = Math.min(on, cells - 1)
  return { full: '█'.repeat(on), empty: '░'.repeat(cells - on) }
}

export function span(ms: number): string {
  const minutes = Math.max(0, Math.floor(ms / MINUTE))
  if (minutes < 60) return `${minutes}m`
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)}h ${minutes % 60}m`
  return `${Math.floor(minutes / 1440)}d ${Math.floor((minutes % 1440) / 60)}h`
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** Wall-clock time in the computer's own time zone, with the weekday when it is not within a day. */
export function clock(at: number, now: number, hour12: boolean): string {
  const d = new Date(at)
  const h = d.getHours()
  const mm = String(d.getMinutes()).padStart(2, '0')
  const time = hour12 ? `${h % 12 || 12}:${mm} ${h < 12 ? 'AM' : 'PM'}` : `${String(h).padStart(2, '0')}:${mm}`
  return at - now < DAY ? time : `${DAYS[d.getDay()]} ${time}`
}

export const LABELS: Record<string, string> = { five_hour: '5h', seven_day: 'week', spend_limit: 'spend' }
export const ORDER = ['five_hour', 'seven_day', 'spend_limit']
const LENGTH: Record<string, number> = { five_hour: 5 * HOUR, seven_day: WEEK }

/** True once a window has reset since it was read. How much of the new one is used is then unknown, not zero. */
export function isOutdated(usage: Usage, now: number): boolean {
  return usage.resetsAt !== null && now >= usage.resetsAt
}

/** Points ahead (+) or behind (-) of using the window at an even pace. */
export function pace(kind: string, usage: Usage, now: number): number | null {
  const length = LENGTH[kind]
  if (!length || usage.resetsAt === null || now >= usage.resetsAt) return null
  const gone = Math.min(Math.max(1 - (usage.resetsAt - now) / length, 0), 1)
  return Math.round(usage.percent - gone * 100)
}

/**
 * Drops ended offers and refills weekly credits. The refill follows the weekly limit's own reset time, which can
 * become known only after the offer was added: setup runs before the first reply.
 */
export function rollOffers(offers: readonly Offer[], now: number, weekResetsAt: number | null = null): Offer[] {
  return offers
    .filter(offer => offer.endsAt === undefined || offer.endsAt > now)
    .map(offer => {
      if (!offer.isWeekly && offer.renewsAt === undefined) return offer
      let renewsAt = weekResetsAt ?? offer.renewsAt
      if (renewsAt === undefined) return offer
      while (renewsAt <= now) renewsAt += WEEK
      const weekStart = renewsAt - WEEK
      const isOldWeek = offer.left !== undefined && (offer.leftAt ?? now) < weekStart
      if (isOldWeek) return { ...offer, renewsAt, left: offer.total, leftAt: weekStart }
      return renewsAt === offer.renewsAt ? offer : { ...offer, renewsAt }
    })
}

/** True when an offer that is about to end is due another reminder. */
export function isReminderDue(offer: Offer, settings: Settings, now: number): boolean {
  if (offer.endsAt === undefined || offer.endsAt <= now) return false
  const every = offer.remindHours ?? settings.remindHours
  if (every <= 0) return false
  // A cadence the person set for this one offer runs until it ends; the default only covers the last two days.
  if (offer.remindHours === undefined && offer.endsAt - now > 2 * DAY) return false
  return now - (offer.remindedAt ?? 0) >= every * HOUR
}

export function offerText(offer: Offer, now: number): string {
  const ends = offer.endsAt === undefined ? '' : ` ${span(offer.endsAt - now)}`
  if (offer.kind === 'multiplier') return `${offer.multiplier ?? '?'}x${ends}`
  if (offer.kind === 'credit') {
    const money = offer.left === undefined ? '' : ` $${dollars(offer.left)}`
    return `${offer.name}${money}${offer.renewsAt === undefined ? ends : ''}`
  }
  return `${offer.name}${ends}`
}

export function dollars(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(2)
}

/** How names are compared: "Claude Duet credit" and "duet credit" are one offer. */
export function nameKey(name: string): string {
  return name.trim().toLowerCase().replace(/^(anthropic|claude)\s+/, '')
}

export function slug(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48)
}

const KINDS: readonly OfferKind[] = ['multiplier', 'credit', 'reset', 'other']
const clean = (s: string) => s.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').replace(/\s+/g, ' ').trim()

/** Builds or changes an offer from the tool's input. Returns a sentence instead when the input cannot be used. */
export function offerFrom(
  input: Record<string, unknown>,
  old: Offer | undefined,
  now: number,
  weekResetsAt: number | null,
): Offer | string {
  const name = typeof input.name === 'string' ? clean(input.name).slice(0, 40) : ''
  const id = slug(name)
  if (!id) return 'Give the offer a name with letters or digits.'
  const num = (field: string): number | undefined | string => {
    const v = input[field]
    if (v === undefined || v === null) return undefined
    return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : `${field} must be a number of 0 or more.`
  }
  const fields: Record<string, number | undefined> = {}
  for (const field of ['multiplier', 'total_usd', 'left_usd', 'ends_in_hours', 'remind_every_hours']) {
    const v = num(field)
    if (typeof v === 'string') return v
    fields[field] = v
  }
  const kind = (input.kind ?? old?.kind ?? 'other') as OfferKind
  if (!KINDS.includes(kind)) return `kind must be one of ${KINDS.join(', ')}.`

  let endsAt = old?.endsAt
  if (fields.ends_in_hours !== undefined) endsAt = now + fields.ends_in_hours * HOUR
  if (input.ends_at !== undefined && input.ends_at !== null) {
    const text = String(input.ends_at)
    if (!/(Z|[+-]\d\d:?\d\d)$/.test(text)) return 'ends_at needs a time zone, for example 2027-01-04T00:00:00Z.'
    endsAt = Date.parse(text)
    if (Number.isNaN(endsAt)) return 'ends_at is not a valid ISO 8601 time.'
  }
  if (endsAt !== undefined && endsAt <= now) return 'That offer has already ended.'

  const multiplier = fields.multiplier ?? old?.multiplier
  if (kind === 'multiplier' && !multiplier) return 'A multiplier offer needs multiplier, for example 2.'
  const total = fields.total_usd ?? old?.total
  // A new credit starts full. An existing one without a balance stays without: a full one would be made up.
  const isNewAmount = old === undefined || fields.total_usd !== undefined
  const left = fields.left_usd ?? old?.left ?? (kind === 'credit' && isNewAmount ? total : undefined)
  if (total !== undefined && left !== undefined && left > total) return 'left_usd cannot be more than total_usd.'

  const isWeekly = typeof input.renews_weekly === 'boolean' ? input.renews_weekly : old?.isWeekly === true || old?.renewsAt !== undefined
  if (isWeekly && total === undefined) return 'A credit that renews weekly needs total_usd.'
  const isBalanceNew = fields.left_usd !== undefined || old?.left !== left
  const offer: Offer = { id, name, kind }
  if (multiplier !== undefined) offer.multiplier = multiplier
  if (total !== undefined) offer.total = total
  if (left !== undefined) {
    offer.left = left
    offer.leftAt = isBalanceNew ? now : (old?.leftAt ?? now)
  }
  if (endsAt !== undefined) offer.endsAt = endsAt
  if (isWeekly) {
    offer.isWeekly = true
    if (old?.renewsAt !== undefined) offer.renewsAt = old.renewsAt
  }
  const remindHours = fields.remind_every_hours ?? old?.remindHours
  if (remindHours !== undefined) offer.remindHours = remindHours
  // Counting from now: adding an offer is not itself a reason to be reminded of it.
  offer.remindedAt = old?.remindedAt ?? now
  return rollOffers([offer], now, weekResetsAt)[0] ?? offer
}
