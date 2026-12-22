/** One rate-limit window as last reported by Claude Code. Times are epoch milliseconds. */
export type Usage = { percent: number; resetsAt: number | null; at: number }

export type OfferKind = 'multiplier' | 'credit' | 'reset' | 'other'

export type Offer = {
  id: string
  name: string
  kind: OfferKind
  /** 2 means your limits stretch twice as far. */
  multiplier?: number
  /** Dollars. The balance is what the person last reported, never read from the account. */
  total?: number
  left?: number
  leftAt?: number
  endsAt?: number
  /** The credit refills to `total` at every weekly limit reset. */
  isWeekly?: true
  /** The next refill, once the weekly reset time is known. */
  renewsAt?: number
  remindHours?: number
  remindedAt?: number
}

export type Settings = {
  seasonal: boolean
  /** Percent that triggers a warning; 0 turns warnings off. */
  alertAt: number
  /** Hours between reminders in an offer's last two days; 0 turns them off. */
  remindHours: number
  hour12: boolean
}

export type View = {
  now: number
  usage: Record<string, Usage>
  offers: Offer[]
  settings: Settings
  /** False for a session that has plan limits to show; true once a reply came back without any. */
  hasNoLimits: boolean
}

declare module 'claude-code' {
  interface PluginState {
    'quota-meter': { view: Shaped<View> }
  }
}
