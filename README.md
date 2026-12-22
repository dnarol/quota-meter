# quota-meter

[![Install in Claude Code](docs/badge-install.svg)](#install) [![License: MIT](docs/badge-license.svg)](LICENSE) [![Network requests: none](docs/badge-privacy.svg)](PRIVACY.md) [![Tests](https://github.com/dnarol/quota-meter/actions/workflows/test.yml/badge.svg)](https://github.com/dnarol/quota-meter/actions/workflows/test.yml)

**Never lose a Claude bonus or credit because you forgot it expires.**

quota-meter is a Claude Code plugin that keeps your 5-hour and weekly limits on screen, next to countdowns for everything temporary: bonus usage, promotional credits and free limit resets.

Developed by [Lóránd Márton](https://lorandmarton.com).

![The quota-meter row: 5-hour limit 32% used in yellow, weekly limit 83% used in red, then countdowns for 2x usage, a free limit reset and a Duet credit with $332.20 left](docs/bars.png)

## Why I built it

Claude plans now come with more than a limit. In December 2026 one account could have doubled usage, a weekly credit and a one-time limit reset, each ending on a different day. The usage page shows them, but only when you remember to look.

Most meters answer "how much have I used?". I also wanted to know "what am I about to lose?", without leaving the terminal and without giving another tool my login.

## What it does

- **Shows your limits as colored bars:** green below 25%, yellow below 50%, orange below 75%, red from there.
- **Tells you your pace:** `/quota` says how far ahead of or behind an even pace you are, and how old each number is.
- **Counts down temporary offers** and reminds you before they end.
- **Learns new offers from plain language.** Tell Claude, and it records the offer:

> I just got a $100 cloud credit that expires in 24 hours. Remind me every 4 hours.

> My Duet credit is down to $210.

> I used my cloud credit, take it off the meter.

## Install

At the prompt of a Claude Code terminal session:

```
/plugin install quota-meter --marketplace dnarol/quota-meter
```

A short walkthrough opens the first time: when to warn you, 24-hour or 12-hour clock, and whether to track seasonal offers. Your time zone comes from your computer. Close it at any point and the defaults apply.

### Updates

Claude Code does not update plugins from independent marketplaces by itself unless you allow it. To allow it, run `/plugin`, open **Marketplaces**, choose `quota-meter` and turn auto-update on. To update once, run this in a shell and start a new session:

```
claude plugin marketplace update quota-meter
claude plugin update quota-meter@quota-meter
```

## Use

| Type | To |
|---|---|
| `/quota` | see details: reset times, pace, offers and how old each number is |
| `/quota setup` | change your choices |
| `/quota remove <name>` | drop an offer |

![The /quota command lists reset times, pace, each offer with its end date, and how old each number is](docs/quota.png)

## Seasonal offers

These are the offers this version knows, with Anthropic's own page for each. Check there whether you qualify, because offers differ by plan, country and account.

| Offer | Ends | Official page |
|---|---|---|
| Holiday 2x usage | 3 January 2027, 4:00 PM PT | [Holiday 2026 usage promotion](https://support.claude.com/en/articles/19096155-holiday-2026-usage-promotion) |
| Free limit reset | 24 December 2026, 11:59 PM PT | [Holiday 2026 usage promotion](https://support.claude.com/en/articles/19096155-holiday-2026-usage-promotion) |
| Claude Duet credit, $500 a week | 8 January 2027, 11:59 PM PT | [Claude Duet promotional credit](https://support.claude.com/en/articles/18709048-claude-duet-promotional-credit-december-offer) |

- Setup asks whether your own Settings > Usage page shows each one, and tracks only those. The list lives in [`hooks/seasons.ts`](hooks/seasons.ts).
- New official offers come with [plugin updates](#updates). The meter then tells you once, if you turned offers on. You can always add one yourself by telling Claude.
- A weekly credit refills on the meter at your weekly limit reset. The new amount is the full credit until you report a balance.
- By default, reminders cover an offer's last two days. Ask for another rhythm for any single offer.

## Privacy and cost

- It makes no network requests and no model calls of its own, and it never reads your login, files or chats.
- It keeps your choices, last percentages and offers in the plugin's own storage on your computer.
- It adds one short tool description to Claude's context, so you can add offers by talking. Claude's replies when you do that count as normal usage.
- It never claims or presses anything in your account, including a free reset.

The full statement is in [PRIVACY.md](PRIVACY.md).

## Good to know

- **Systems:** macOS, Windows and Linux. The automated tests run on all three; daily use so far has been on Linux.
- **Version:** the install command above needs Claude Code 2.1.275 or later. The plugin has been tested on 2.1.355.
- **Plans:** the bars need a plan with 5-hour and weekly limits. With an API key there is nothing to show, so the meter stays hidden.
- **First reply:** Claude Code reports your limits with each reply, so a first session shows "waiting" until then. The numbers are shared between your sessions.
- **Usage elsewhere:** use on claude.ai or another device shows up with your next Claude Code reply.
- **Credit balances are typed, not read.** Claude Code does not provide them to plugins. `/quota` shows how old your figure is.
- **Reminders need an open session.** Nothing runs while Claude Code is closed.
- **Your own status line stays.** The meter adds a row under it in the terminal. In other Claude apps that load the plugin, it sits above the prompt.

## Troubleshooting and support

| You see | What to do |
|---|---|
| "waiting for the first reply" | Send Claude any message. The limits arrive with its reply. |
| No bars at all | Check that your plan has 5-hour and weekly limits, then run `/quota`. |
| A credit without an amount | Tell Claude your balance, for example "My Duet credit is down to $210". |
| "has reset" | A new window began. Its figure arrives with Claude's next reply. |
| An old number | Send a message. `/quota` shows how old each reading is. |

Questions and bugs: [open an issue](https://github.com/dnarol/quota-meter/issues). Security problems: see [SECURITY.md](SECURITY.md).

To remove it, run `/plugin uninstall quota-meter`.

## How it works

TypeScript, with no third-party runtime dependencies. The design choices that matter most:

- **The model writes, the code decides.** Claude turns a sentence into a structured tool call. Plain code then checks every field and explains bad input instead of storing it. The tool tells Claude to ask for a missing amount or deadline, never to guess.
- **Official dates are fixed.** Live testing showed Claude replacing a correct deadline with a guess while updating a balance. Known offers now keep the date from Anthropic's page, whatever the model sends, and a test covers it.
- **Untrusted text stays harmless.** Control characters are stripped, so an offer's name cannot tamper with the terminal.
- **Several sessions, one state.** Sessions share the same numbers, and versioned writes stop them from overwriting each other.
- **Honest about age.** Every reading carries its time, so an old number is never presented as a live one.

| File | Role |
|---|---|
| [`hooks/core.ts`](hooks/core.ts) | bars, pace, times and offer rules, with no side effects |
| [`hooks/register.tsx`](hooks/register.tsx) | connects to Claude Code: display, command, tool, reminders |
| [`hooks/seasons.ts`](hooks/seasons.ts) | the known official offers |
| [`tests/`](tests) | automated tests for the rules and the display |

## Develop

```
claude --plugin-dir .
claude plugin test .
claude plugin validate . --profile directory
```

To add an official offer, edit `hooks/seasons.ts` with a link to the Anthropic page and times in UTC.

### What it connects to

It sends nothing: no network requests, no files read, no programs run. It handles only these Claude Code events:

| Event | What the plugin does |
|---|---|
| Session start | adds `/quota` and its own `offer` tool, and starts a once-a-minute refresh |
| Usage update | saves the limit percentages and reset times |
| `/quota` | answers its own command, and no other |
| `offer` tool | answers calls to its own tool, and no other |
| Status line and the area above the prompt | draws the bars |

## About the developer

**LLM tools and workflows, built by a working cinematographer.**

I'm Lóránd Márton, and I build practical tools with large language models. I'm also a working cinematographer, so I design for people under time pressure: clear at a glance, honest about what it doesn't know, and out of the way.

I designed quota-meter around a problem from my own daily work and developed it with Claude Code.

Open to freelance and permanent roles: [lorandmarton.com](https://lorandmarton.com) · [LinkedIn](https://www.linkedin.com/in/dnarol)

## License

[MIT](LICENSE) © 2026 Lóránd Márton. You may use, change and share it, including commercially, as long as the copyright and license notice stay with it.

quota-meter is an independent project. It is not made, endorsed or supported by Anthropic. Claude is a trademark of Anthropic.
