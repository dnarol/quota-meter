import type { Offer } from '../types'

/**
 * Official seasonal offers this version knows about. Nothing is switched on by itself: the person is asked
 * whether their own Settings > Usage page shows it, because offers differ by plan and account.
 *
 * To add one: use only an official Anthropic page, put its address in `url`, and give times in UTC.
 */
export type Season = Omit<Offer, 'left' | 'leftAt' | 'renewsAt' | 'remindedAt'> & {
  endsAt: number
  url: string
  isWeekly?: true
}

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
