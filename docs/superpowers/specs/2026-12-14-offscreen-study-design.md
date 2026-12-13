# Off-screen study: design

Date: 2026-12-14. Status: approved 2026-12-14 (with the camera setting and safeguards below). Accuracy ideas (study pose, hands/face, phone-in-hand detection, motion sensors, end-of-session tap, study hours) are deferred.

## Intent

Study from books, notes, problem sets or a class happens off any screen, so Mirror counts nothing and study
totals look negligible on days with real work. Any Mirror user (phone only, or phone + laptop, camera or not)
should be able to have that time counted, honestly: shown as added by them, never assumed.

## Goals

1. **Off-screen study timer** on the phone home, Windows Today, the small Windows window and the Chrome popup.
   One session at a time across all signed-in devices (shared through live notes, like breaks).
   It is dynamic: it notices when you've stopped studying and pauses by itself (rules below).
2. **Add afterwards:** "+ Add off-screen study" for today or yesterday, in 15-minute steps.
3. **Mirror asks, never assumes:** a once-a-day evening question on the phone listing long phone-free stretches;
   on a laptop with the camera on, a card after 15+ minutes at the desk with no device in use.
4. **Shown separately:** "3h 10m studying (1h 40m off-screen)" wherever the split is known.
5. Packets: unknown fields are dropped instead of rejecting the record, so a later version can sync the split.

## Non-goals

- Detecting off-screen study with no camera and no user input. Mirror only asks.
- Telling books from a phone in the lap with the camera.
- Syncing the off-screen split in this version (it joins the existing study total).

## Anti-goals

- Off-screen time counted without the user saying so (starting the timer, adding, or confirming).
- Counting the same minute twice (measured screen study plus the timer).
- A timer that keeps counting while you're on Instagram.

## The timer's rules (dynamic)

A minute counts as off-screen study only when the session is running and not paused. Every device judges its
own minute; the session state (start, paused since, why) travels in live notes so every device shows it.

Pauses by itself when:
- **A time-waster is in front on any device** (live note kind "waste" or the device's own judgement). Those
  minutes count as time-wasting as usual; a nudge says "Your off-screen study is paused while you're on X."
- **Another non-study app is used for 2+ minutes** on any device (chats, browsing that is neither). Short
  checks under 2 minutes don't pause.
- **You start a break** ("I'm on a break"). The break's time isn't study.
- **The laptop camera, if it saw you at the desk during this session, sees nobody for 2 checks in a row**
  ("You left the desk").

Resumes by itself when the reason ends, if the pause was under 20 minutes ("Off-screen study resumed").
A pause of 20+ minutes ends the session at the moment it paused, and a notification asks "Back to studying?"
with "Start again".

Doesn't double count: minutes a device measures as study (a PDF, a lecture, a study app) count as measured
study, not off-screen.

Checks in: with no camera watching, "Still studying?" at 90 minutes and every hour after; no answer within
10 minutes ends the session at the time of the question. Ends by itself at 04:00.

## The other parts

- **Add afterwards:** today or yesterday; at most 12 hours a day of off-screen study in total; it cannot exceed
  the day's time not measured on any screen (24 h − screen minutes − sleep).
- **Evening question (phone):** once a day at 20:00–22:00, only if today's study (all devices) is under 60
  minutes and there were phone-free stretches of 45+ minutes between 08:00 and 22:00 (not in sleep). Lists up to
  4 stretches with tick boxes; nothing is counted unless ticked. Setting "Ask about off-screen study" (default on).
- **Desk card (laptop with camera on):** 15+ minutes seen at the desk, no input on the laptop and the phone not
  in use (live note), no session running → "Studying off-screen? Count these N minutes" / "Not study".
  At most once an hour; "Not study" twice in a day stops it for the day.

## Camera setting (laptop, Windows app)

"When the camera sees you studying off-screen": **Ask me** (default) / **Start the timer for me** / **Off**.
- Evidence: seen at the desk on 8 of the last 10 checks, no keyboard or mouse on the laptop, and the phone not in
  use (its live note is "away" or older than 10 minutes), for 15 minutes (Ask) or 10 minutes (Start).
- Ask: a card "Studying off-screen? Count these N minutes" / "Not study". Yes starts a session from when the
  evidence began.
- Start: a session starts from when the evidence began, marked `auto`, with a card "Counting this as off-screen
  study" / "Not study" (removes it all). An auto session ends when the camera sees nobody for 2 checks or the
  laptop sleeps (no camera, no evidence), and skips the "Still studying?" check-ins.
- Hit rate: Mirror counts auto sessions kept and rejected. With 5 or more and over 30% rejected, it switches back
  to Ask and says why.
- The setting says plainly: "Mirror can't see devices it isn't on."
- Chrome: timer, self-pausing and check-ins, but no camera starts in this version.

## How devices share one session

- A session: `{ since, by, auto?, endedAt?, okAt? }` (start, device that started it, auto-started, ended,
  last "still studying"). Each device's live note carries the session it knows and its own **gaps**:
  `[from, to | null, why]`, why = "waste" | "other" | "measured" | "away". The newest `since` wins; for the same
  session, the earliest `endedAt` and latest `okAt` win.
- Each device records gaps from its own activity while the session runs: a time-waster in front (from its
  start), another non-study app for 2+ minutes (from when it began), measured study ("measured", so it isn't
  counted twice), and on a camera laptop 2 checks with nobody ("away", only if the camera saw you during the
  session). Breaks come from the shared break list.
- One pure function decides the state from the session, all gaps and breaks: running or paused (and why), when
  it ended (stop, a 20+ minute pause, an unanswered check-in, a lost camera for auto sessions, 04:00), and the
  minutes counted. Every device runs the same function (Kotlin copy checked by shared test vectors).
- The device that started the session credits the counted minutes to its own day once the session has ended
  and 10 minutes have passed (late gaps from other devices arrive by then).

## Data

- Each device keeps `offMin` per day locally (Day field, never in packets) and adds the minutes to the day's
  `studyMin`, which syncs as before. Added and confirmed minutes are kept the same way, on the device where they
  were added.
- Live notes gain `offStudy?: { since: number; paused?: { at: number; why: string } }`.
- `validatePacket`: unknown top-level fields are dropped (not rejected); known fields keep their strict checks.

## Approaches considered

1. Timer + add + ask (picked): works for everyone, honest, camera optional.
2. Fully automatic from camera/phone idleness: rejected; can't tell study from a phone in the lap, a nap or a
   meal, and would make every study number doubtful.
3. Only typing hours in afterwards: rejected as the only way; people forget, and it can't pause for scrolling.

## Left to the builder

Exact wording; where the timer sits in each screen; the 2-minute "other app" check on Chrome (tab focus counts).
