import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'

import { SEASONS } from '../hooks/seasons'

const NOW = Date.UTC(2026, 11, 22, 5)
const HOUR = 3_600_000
const iso = (ms: number) => new Date(ms).toISOString()
const FIVE = NOW + 3 * HOUR
const WEEK = NOW + 71 * HOUR
const limits = (five: number, week: number) => [
  { kind: 'five_hour', percentUsed: five, resetsAt: iso(FIVE) },
  { kind: 'seven_day', percentUsed: week, resetsAt: iso(WEEK) },
]
const measure = (rateLimits: ReturnType<typeof limits>) =>
  ({ context: { windowTokens: 200_000, percent: 5 }, rateLimits, changed: ['context', 'rateLimits'] }) as never

function world(on: On, store: Record<string, unknown> = { isWelcomed: true }, answers: string[] = []) {
  const told: string[] = []
  const asked: string[] = []
  const clock = mock.clock(on, { now: NOW })
  mock.store(on, store)
  on('command.register', () => ({ value: { command: 'quota' } }))
  on('tool.register', () => ({ value: { tool: 'mcp__quota-meter__offer' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.measure', (_, e) => ({ changed: [...e.changed] }))
  on('ui.toast', (_, e) => { told.push(String(e.text)); return { value: undefined } })
  on('ui.notify', () => ({ value: { isSent: false, reason: 'no-channel' } }) as never)
  // `$.ui.ask` is a call of the engine's own question tool.
  on('tool.call', { tool: 'AskUserQuestion' }, (_, e) => {
    const { questions } = e as unknown as { questions: { question: string }[] }
    const question = questions[0]?.question ?? ''
    asked.push(question)
    const answer = answers.shift()
    return (answer === undefined ? { deny: 'dismissed' } : { result: { questions, answers: { [question]: answer } } }) as never
  })
  return { clock, told, asked }
}

const START = { cwd: '/', surface: 'terminal', isInteractive: true } as const
const LINE = { plugin: 'quota-meter', component: 'StatusLine', surface: 'terminal', props: { text: null, isManaged: false, isWorking: false, maxRows: 5, columns: 120 } } as const
const BAND = {
  plugin: 'quota-meter', component: 'AbovePrompt',
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10, bodyColumns: 120, scroll: { offset: 0, bodyRows: 9 }, view: {} },
} as const
const run = (args: string) => ({ command: 'quota', args, origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 120 } }) as never

test('shows both limits in their colours, in the terminal and elsewhere', async ($, on) => {
  world(on)
  await $.session.start(START)
  await $.session.measure(measure(limits(11, 80)))
  const line = await $.ui.mount(LINE as never)
  expect((await line.find({ type: 'Text', text: /^11%$/ }))?.props).toMatchObject({ color: '#22c55e' })
  expect((await line.find({ type: 'Text', text: /^80%$/ }))?.props).toMatchObject({ color: '#ef4444' })
  await line.unmount()
  for (const surface of ['desktop', 'vscode', 'mobile'] as const) {
    const band = await $.ui.mount({ ...BAND, surface } as never)
    expect(await band.find({ type: 'Text', text: /^80%$/ })).toBeDefined()
    await band.unmount()
  }
})

test('warns once, and again after a free reset', async ($, on) => {
  const { told } = world(on)
  await $.session.start(START)
  for (const week of [89, 90, 91, 95]) await $.session.measure(measure(limits(11, week)))
  expect(told).toEqual(['week limit at 90%.'])
  await $.session.measure(measure(limits(0, 0)))
  await $.session.measure(measure(limits(1, 92)))
  expect(told.length).toBe(2)
})

test('first run asks, saves the answers and tracks the confirmed offers only', async ($, on) => {
  const { clock, asked } = world(on, {}, ['75%', '6:30 PM', 'Yes', 'Every 4 hours', 'Yes', 'No', 'Yes'])
  await $.session.start(START)
  await clock.settle()
  expect(asked.length).toBe(7)
  const { text } = await $.command.run(run(''))
  expect(text).toContain('Holiday 2x usage: 2x usage')
  expect(text).toContain('Duet credit, balance not entered yet')
  expect(text?.includes('Free limit reset')).toBe(false)
})

test('closing the setup leaves a working meter and does not ask again', async ($, on) => {
  const { clock, asked } = world(on, {}, [])
  await $.session.start(START)
  await clock.settle()
  await $.session.start(START)
  await clock.settle()
  expect(asked.length).toBe(1)
  await $.session.measure(measure(limits(30, 40)))
  const line = await $.ui.mount(LINE as never)
  expect(await line.find({ type: 'Text', text: /^30%$/ })).toBeDefined()
})

test('Claude can add an offer, reminders follow, then it goes', async ($, on) => {
  const { clock, told } = world(on)
  await $.session.start(START)
  const input = { tool: 'mcp__quota-meter__offer', action: 'set', name: 'Cloud credit', kind: 'credit', total_usd: 100, ends_in_hours: 2, remind_every_hours: 1 }
  expect(JSON.stringify(await $.tool.run(input as never))).toContain('Cloud credit, $100 left of $100')
  await clock.advance(HOUR + 60_000)
  expect(told).toEqual(['Cloud credit ends in 1h 0m.'])
  await clock.advance(HOUR)
  expect(told.length).toBe(1)
  expect((await $.command.run(run(''))).text?.includes('Cloud credit')).toBe(false)
})

test('a new balance never moves the end date of an official offer', async ($, on) => {
  const season = SEASONS.find(one => one.id === 'duet-december-2026')!
  const { isWeekly: _, ...duet } = season
  world(on, { isWelcomed: true, seasons: SEASONS.map(one => one.id), offers: [{ ...duet, remindedAt: NOW, renewsAt: WEEK }] })
  await $.session.start(START)
  const guess = { tool: 'mcp__quota-meter__offer', action: 'set', name: 'Duet credit', left_usd: 210, ends_at: iso(season.endsAt - 8 * HOUR) }
  const reply = JSON.stringify(await $.tool.run(guess as never))
  expect(reply).toContain('$210 left of $500')
  expect(reply).toContain('end date was kept')
  expect((await $.command.run(run(''))).text).toContain('ends in 18d 2h') // the guess would say 17d 18h
})

test('a spare reset is mentioned with the warning, and can be removed', async ($, on) => {
  const { told } = world(on)
  await $.session.start(START)
  await $.tool.run({ tool: 'mcp__quota-meter__offer', action: 'set', name: 'Free reset', kind: 'reset', ends_in_hours: 60 } as never)
  await $.session.measure(measure(limits(11, 90)))
  expect(told[0]).toContain('free reset')
  expect((await $.command.run(run('remove free reset'))).text).toBe('Removed free reset.')
  expect((await $.command.run(run('remove nothing'))).text).toContain('Current offers: none')
})

test('stays out of the way without plan limits', async ($, on) => {
  world(on)
  on('ui.render', ($, e) => { const { Text } = $.ui.resolve(e); return <Text>engine</Text> })
  await $.session.start(START)
  await $.session.measure(measure([]))
  const line = await $.ui.mount(LINE as never)
  expect((await line.find({ type: 'Text' }))?.text).toBe('engine')
})

test("keeps the person's own status line", async ($, on) => {
  world(on)
  on('ui.render', ($, e) => { const { Text } = $.ui.resolve(e); return <Text>mine</Text> })
  await $.session.start(START)
  await $.session.measure(measure(limits(11, 80)))
  const line = await $.ui.mount({ ...LINE, props: { ...LINE.props, text: 'mine' } } as never)
  expect(await line.find({ type: 'Text', text: /^mine$/ })).toBeDefined()
  expect(await line.find({ type: 'Text', text: /^11%$/ })).toBeDefined()
})

const offer = (input: Record<string, unknown>) => ({ tool: 'mcp__quota-meter__offer', action: 'set', ...input }) as never
const quota = async ($: { command: { run: (e: never) => Promise<{ text?: string }> } }) => (await $.command.run(run(''))).text ?? ''

test('a weekly credit confirmed before the first reply still refills at the weekly reset', async ($, on) => {
  const { clock } = world(on, {}, ['90%', '18:30', 'Yes', 'Never', 'No', 'No', 'Yes'])
  await $.session.start(START)
  await clock.settle()
  await $.tool.run(offer({ name: 'Duet credit', left_usd: 210 }))
  await $.session.measure(measure([{ kind: 'seven_day', percentUsed: 80, resetsAt: iso(NOW + HOUR) }]))
  expect(await quota($ as never)).toContain('$210 left of $500 as of 0m ago, renews in 1h 0m')
  await clock.set(NOW + HOUR - 1000)
  expect(await quota($ as never)).toContain('$210 left of $500')
  await clock.set(NOW + HOUR + 60_000)
  expect(await quota($ as never)).toContain('$500 left of $500')
})

test('changing only the reminder does not invent a balance', async ($, on) => {
  const { clock } = world(on, {}, ['90%', '18:30', 'Yes', 'Never', 'No', 'No', 'Yes'])
  await $.session.start(START)
  await clock.settle()
  await $.tool.run(offer({ name: 'Duet credit', remind_every_hours: 4 }))
  expect(await quota($ as never)).toContain('balance not entered yet')
})

test('an official offer named another way is the same offer, with its official dates', async ($, on) => {
  world(on)
  await $.session.start(START)
  await $.tool.run(offer({ name: 'Claude Duet credit', kind: 'credit', left_usd: 210 }))
  await $.tool.run(offer({ name: 'duet credit', left_usd: 200 }))
  const text = await quota($ as never)
  expect(text).toContain('Duet credit, $200 left of $500')
  expect(text).toContain('ends in 18d 2h')
  expect(text.match(/Duet credit/gi)?.length).toBe(1)
})

test('a Duet credit stored by 0.1.3 without a refill date gets one', async ($, on) => {
  world(on, {
    isWelcomed: true,
    usage: { seven_day: { percent: 80, resetsAt: NOW - HOUR, at: NOW - 9 * HOUR } },
    offers: [{ id: 'duet-december-2026', name: 'Duet credit', kind: 'credit', total: 500, left: 20, leftAt: NOW - 9 * HOUR, endsAt: NOW + 400 * HOUR }],
  })
  await $.session.start(START)
  expect(await quota($ as never)).toContain('$500 left of $500 as of 1h 0m ago, renews in 6d 23h')
})

test('after a reset it says so instead of claiming 0%', async ($, on) => {
  world(on, { isWelcomed: true, usage: { five_hour: { percent: 17, resetsAt: NOW - HOUR, at: NOW - 3 * HOUR } } })
  await $.session.start(START)
  expect(await quota($ as never)).toContain('5h    has reset. The new figure comes with the next reply. Last read 3h 0m ago: 17%.')
  const line = await $.ui.mount(LINE as never)
  expect(await line.find({ type: 'Text', text: /^5h has reset$/ })).toBeDefined()
  expect(await line.find({ type: 'Text', text: /%/ })).toBeUndefined()
})
