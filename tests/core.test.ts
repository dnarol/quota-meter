import { describe, expect, test } from 'claude-code/testing'

import { bar, clock, colorOf, DAY, DEFAULTS, HOUR, isOutdated, isReminderDue, offerFrom, offerText, pace, rollOffers, span, WEEK } from '../hooks/core'
import type { Offer } from '../types'

const NOW = Date.UTC(2027, 1, 1, 12)

describe('the bars', () => {
  test('change colour every 25%', () => {
    expect([0, 24.9, 25, 49.9, 50, 74.9, 75, 100].map(colorOf)).toEqual([
      '#22c55e', '#22c55e', '#eab308', '#eab308', '#f97316', '#f97316', '#ef4444', '#ef4444',
    ])
  })
  test('never look empty when used, nor full before 100%', () => {
    expect(bar(0, 10).full.length).toBe(0)
    expect(bar(1, 10).full.length).toBe(1)
    expect(bar(99, 10).full.length).toBe(9)
    expect(bar(130, 10)).toEqual({ full: '█'.repeat(10), empty: '' })
  })
  test('are outdated once the window has reset', () => {
    expect(isOutdated({ percent: 80, resetsAt: NOW, at: 0 }, NOW - 1)).toBe(false)
    expect(isOutdated({ percent: 80, resetsAt: NOW, at: 0 }, NOW)).toBe(true)
    expect(isOutdated({ percent: 80, resetsAt: null, at: 0 }, NOW)).toBe(false)
  })
  test('know the pace', () => {
    expect(pace('five_hour', { percent: 60, resetsAt: NOW + 2.5 * HOUR, at: NOW }, NOW)).toBe(10)
    expect(pace('spend_limit', { percent: 60, resetsAt: NOW + HOUR, at: NOW }, NOW)).toBe(null)
  })
})

test('times read well', () => {
  expect([span(-5), span(59 * 60_000), span(3.5 * HOUR), span(2 * DAY + HOUR)]).toEqual(['0m', '59m', '3h 30m', '2d 1h'])
  const at = new Date(2027, 1, 1, 0, 5).getTime()
  expect(clock(at, at - HOUR, false)).toBe('00:05')
  expect(clock(at, at - HOUR, true)).toBe('12:05 AM')
  expect(clock(at, at - 3 * DAY, false)).toBe('Mon 00:05')
})

describe('offers', () => {
  const make = (input: Record<string, unknown>, old?: Offer, week: number | null = NOW + DAY) => offerFrom(input, old, NOW, week)

  test('a credit that ends in 24 hours', () => {
    const offer = make({ name: 'Cloud credit', kind: 'credit', total_usd: 100, ends_in_hours: 24, remind_every_hours: 4 }) as Offer
    expect(offer).toEqual({ id: 'cloud-credit', name: 'Cloud credit', kind: 'credit', total: 100, left: 100, leftAt: NOW, endsAt: NOW + DAY, remindHours: 4, remindedAt: NOW })
    expect(offerText(offer, NOW)).toBe('Cloud credit $100 1d 0h')
    expect(isReminderDue(offer, DEFAULTS, NOW + 3 * HOUR)).toBe(false)
    expect(isReminderDue(offer, DEFAULTS, NOW + 4 * HOUR)).toBe(true)
    expect(isReminderDue(offer, DEFAULTS, NOW + DAY)).toBe(false)
  })
  test('an update keeps what was left out', () => {
    const old = make({ name: 'Cloud credit', kind: 'credit', total_usd: 100, ends_in_hours: 24 }) as Offer
    expect(offerFrom({ name: 'Cloud credit', left_usd: 41.5 }, old, NOW + HOUR, null)).toEqual({ ...old, left: 41.5, leftAt: NOW + HOUR })
  })
  test('bad input is explained, not stored', () => {
    for (const bad of [
      { name: '!!' }, { name: 'x', kind: 'gift' }, { name: 'x', kind: 'multiplier' }, { name: 'x', ends_at: '2027-03-01T00:00:00' },
      { name: 'x', ends_at: 'soonZ' }, { name: 'x', ends_in_hours: -1 }, { name: 'x', ends_at: '2020-01-01T00:00:00Z' },
      { name: 'x', kind: 'credit', total_usd: 5, left_usd: 6 }, { name: 'x', renews_weekly: true }, { name: 'x', total_usd: '5' },
    ]) expect(typeof make(bad)).toBe('string')
    // Without a known weekly reset the credit is kept, and its refill date follows later.
    const early = make({ name: 'x', kind: 'credit', total_usd: 5, renews_weekly: true }, undefined, null) as Offer
    expect([early.isWeekly, early.renewsAt]).toEqual([true, undefined])
    expect(rollOffers([early], NOW, NOW + DAY)[0]?.renewsAt).toBe(NOW + DAY)
  })
  test('a weekly credit refills, an ended offer goes', () => {
    const credit = make({ name: 'Duet', kind: 'credit', total_usd: 500, left_usd: 20, renews_weekly: true }) as Offer
    expect(rollOffers([credit], NOW)).toEqual([credit])
    const [later] = rollOffers([credit], NOW + DAY + WEEK + 5)
    expect(later).toEqual({ ...credit, left: 500, leftAt: NOW + DAY + WEEK, renewsAt: NOW + DAY + 2 * WEEK })
    expect(rollOffers([{ id: 'a', name: 'a', kind: 'other', endsAt: NOW }], NOW)).toEqual([])
  })
  test('the default reminders cover only the last two days', () => {
    const far: Offer = { id: 'a', name: 'a', kind: 'multiplier', multiplier: 3, endsAt: NOW + 10 * DAY }
    expect(isReminderDue(far, DEFAULTS, NOW)).toBe(false)
    expect(isReminderDue(far, DEFAULTS, NOW + 9 * DAY)).toBe(true)
    expect(isReminderDue(far, { ...DEFAULTS, remindHours: 0 }, NOW + 9 * DAY)).toBe(false)
  })
  test('control characters cannot reach the screen', () => {
    expect((make({ name: 'a\u001b[31m\nb' }) as Offer).name).toBe('a [31m b')
  })
})
