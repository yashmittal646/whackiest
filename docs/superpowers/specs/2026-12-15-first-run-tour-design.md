# First-run tour (design)

Approved by the user 2026-12-15 ("ok lets implement").

## Why
A new user should understand what Mirror will do before the first nudge appears: what counts as study and waste, what the
nudge card's buttons do, breaks and the 25-minute lock, games and films, off-screen study, and privacy. Today the phone only
walks through permissions; the Windows app and the Chrome extension explain nothing.

## What the user sees
The same six cards on every device, in Mirror's look (bold headline, butter/tomato colours, solid offset shadow), with
"Skip" and "Next" (last card: "Start using Mirror"), and progress dots.

1. **Mirror watches the clock, not you.** Study, time-wasting and neither; the day runs 04:00 to 04:00.
2. **A nudge looks like this.** A mini nudge card; what Close, I'm on a break and This is study do.
3. **Breaks are yours.** 1-30 minutes from a nudge, an hour at once on films; about 2 hours a day as a guide; if a break runs
   out on a time-waster, that app or site closes and stays locked 25 minutes (a setting turns this off).
4. **Games and films.** Games ask how long first, then "Time's up"; films get a 60-minute break at once.
5. **Studying from books?** The off-screen study timer.
6. **Private by design.** Totals are encrypted on your device; one account links all your devices; only your recovery words open them.

Device wording differs only where behaviour does ("closes the app" on the phone, "closes the tab" in Chrome, "closes or
minimises the window" on Windows).

## When it appears
- **Phone:** once, right after the permissions setup. People who already set Mirror up before this exists don't get it unasked.
- **Windows:** once, on the app's first launch (stored in the app's settings).
- **Chrome:** once, in a new tab opened when the extension is installed (not on updates). An extension page like privacy.html;
  no new permission.
- Never again on its own. Each app has "Show the tour again": phone You tab, Windows settings, Chrome popup footer.

## Approaches considered
- **Swipeable tour of cards (chosen):** same content everywhere, cheap, survives screen changes, can be replayed.
- Tips pointing at the real screen: more hands-on but three times the work and breaks whenever a screen changes.
- Chrome tour inside the popup: too small (~380 px), closes on any click, many never open it. A tab on install instead.

## Constraints
- Card text written once in shared/ (like nudge-lines.json) and used by all three apps.
- No network, no new permissions, nothing stored except "tour seen".
- Accessible: keyboard (Windows/Chrome: arrows, Enter, Esc = skip), screen-reader labels, readable contrast.

## Left to the builder
Exact layout per platform, the mini-card illustration, file names.
