# Break on films, and a lock when a break runs out

Approved by the user on 15 Dec 2026.

## Why

- On a film or series you won't get up in a few minutes, so a break there shouldn't ask "how long" on a wheel.
- When a break is over, the time-waster you were on should close and stay closed for a while.
- A 25-minute lock is long enough to break the pull, and short enough because some apps are also useful.
- The lock can be switched off, since you may need the app for something important.

## Goals

1. **"I'm on a break" on streaming skips the wheel.**
   - Streaming means the phone's streaming apps, or a laptop page or program judged `streaming`.
   - Pressing it starts a break at once: 60 minutes, or what's left of today's 2 hours. The card goes away.
   - The notification button does the same.
   - Elsewhere, the 1–30 minute wheel stays as it is.
2. **When a break runs out**, if a time-waster is in front on the device that started it, Mirror closes it with "Break's over":
   - **Phone:** goes to the home screen.
   - **Chrome:** closes the tab.
   - **Windows:** closes the window; browsers are minimised instead, so other tabs survive.
3. **That one app or site is locked for 25 minutes.**
   - Opening it again closes it at once, with "Locked until HH:MM".
   - Phone: by package. Chrome: by hostname. Windows: by activity label (the program, or the site's kind for browsers).
4. **No lock when the break doesn't run out:**
   - you end it yourself;
   - it ends because you'd left time-wasters for 2 minutes;
   - it was ended early on another device.
5. **A setting in each app**, "Close the app when a break ends", on by default.

## Non-goals

- No lock on games: they keep their own 1-hour lock.
- No lock on a device that didn't start the break. Today only that device knows the break ran out rather than being ended early.
- Lock details are never stored beyond the 25 minutes, and never synced.

## Approaches considered

- **Reuse the games' "Time's up" close-and-lock path with a separate 25-minute lock (chosen).** The close code already exists on every device.
- **A per-category lock** (all time-wasters for 25 minutes). The user said only the current app, and some apps are useful.
- **A sync-wide lock through live notes.** Needs "ran out" vs "ended early" to be told apart across devices, which breaks don't record today.

## Left to the builder

- Wording of the cards, within the house style (facts, no shaming).
- Where each setting sits on its settings screen.
