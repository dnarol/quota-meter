import type { Offer } from '../types'
import { nameKey } from './core'

/**
 * Official seasonal offers this version knows about. Nothing is switched on by itself: the person is asked
 * whether their own Settings > Usage page shows it, because offers differ by plan and account.
 *
 * To add one: use only an official Anthropic page, put its address in `url`, and give times in UTC.
 */
export type Season = Omit<Offer, 'left' | 'leftAt' | 'renewsAt' | 'remindedAt'> & { endsAt: number; url: string }

export const SEASONS: readonly Season[] = [
  {
    id: 'holiday-2026-2x',
    name: 'Holiday 2x usage',
    kind: 'multiplier',
    multiplier: 2,
    endsAt: Date.UTC(2027, 0, 4, 0, 0),
    url: 'https://support.claude.com/en/articles/19096155',
  },
  {
    id: 'holiday-2026-reset',
    name: 'Free limit reset',
    kind: 'reset',
    endsAt: Date.UTC(2026, 11, 25, 7, 59),
    url: 'https://support.claude.com/en/articles/19096155',
  },
  {
    id: 'duet-december-2026',
    name: 'Duet credit',
    kind: 'credit',
    total: 500,
    isWeekly: true,
    endsAt: Date.UTC(2027, 0, 9, 7, 59),
    url: 'https://support.claude.com/en/articles/18709048',
  },
]

/** The offer a season starts as. Its balance is unknown until the person gives one. */
export function offerOf(season: Season, now: number): Offer {
  const { url, ...offer } = season
  return { ...offer, remindedAt: now }
}

/** The current official offer the person means by this name, if there is one. */
export function seasonNamed(name: string, now: number): Season | undefined {
  return SEASONS.find(one => one.endsAt > now && nameKey(one.name) === nameKey(name))
}

/** Versions up to 0.1.3 did not store that an official credit is weekly. */
export function withWeekly(offers: readonly Offer[]): Offer[] {
  return offers.map(offer =>
    !offer.isWeekly && SEASONS.some(one => one.id === offer.id && one.isWeekly) ? { ...offer, isWeekly: true } : offer,
  )
}
