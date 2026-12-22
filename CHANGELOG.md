# Changelog

## 0.1.4 (22 December 2026)

- Fixed: a weekly credit confirmed in the first setup never refilled, because setup runs before the weekly reset time is known. Credits saved by earlier versions are repaired by themselves.
- Fixed: changing only the reminder of a credit without a balance showed it as full.
- Fixed: "Claude Duet credit" and "Duet credit" became two offers. An official offer is now recognised either way and gets its official end date, even if setup was skipped.
- Fixed: after a limit reset the meter claimed 0% until the next reply, even if other devices had used the new window. It now says that the limit has reset.
- README: how to get updates, which Claude Code does not install by itself for this kind of marketplace.
- The offer tool reads its input in a plainer form.

## 0.1.3

- Warnings and reminders now appear inside Claude Code only. The separate terminal notification is gone.
- README lists every Claude Code event the plugin handles.
- Removed an unused link field from offers, and wrote calls in the plain form that Anthropic's directory scanner reads.

## 0.1.2

- Privacy statement: says that your own `Notification` hooks receive the text of warnings and reminders.
- Storage and notification code written more plainly, so it is easier to review. No change in behaviour.

## 0.1.1 (22 December 2026)

- Fixed: updating a balance could move the end date of an official offer. The official date is now always kept.
- Fixed blank lines between rows when the meter wraps in a narrow window.
- Clearer description of the offer tool for Claude.
- Added a privacy statement, security contact, troubleshooting, screenshots and links to the official offer pages.

## 0.1.0 (22 December 2026)

- First version: 5-hour and weekly bars, pace, offer countdowns, reminders and setup.
