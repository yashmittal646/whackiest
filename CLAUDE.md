# Mirror: project context

Privacy-first cross-device attention tracker: Chrome MV3 extension (sensor) + Android app (brain).
Data syncs through an optional account (decided 2026-11-24, replacing "no cloud, no account"). The full original spec is `README.md`
(the user adds it). Where they conflict, the corrections below are the assistant's proposals;
the user was fine with them in general ("otherwise fine"), so flag any that visibly change the pitch.

## Status
- 2026-11-29: no longer in the hackathon. Mirror is now the user's personal project, with no deadline.
  Prefer doing things properly (security, accuracy, maintainability) over demo polish.
- Built from 2026-11-24, mostly on this laptop. Test phone: Galaxy A56 (Android 17).

## Scope
User wants to try to implement EVERYTHING in the spec, not cut features.
Build order is therefore priority order:
1. Shared scoring + tests, extension score/nudge, QR export, phone scan, insight card,
   hand-off chart, privacy/export/wipe screen, labelled seeded data
2. Live phone usage tracking, laptop posture, combined nudge
3. Blink rate, phone posture session, Health Connect sleep

Selection round target (proposed): the extension live score, nudge and QR, plus an app or
phone-viewable demo that scans it and shows the insight card and hand-off chart.

## Proposed corrections to the spec
- Combined and eye-break nudges are laptop-only (phone camera is session-only).
- Accumulate daily QR imports; one day's packet cannot produce a correlation.
- Insights say "associated with", show number of nights, correct for multiple tests.
- The Android app now needs INTERNET for sync; allow only the sync server.
- Extension: no content script; `tabs` permission + strict CSP (+ 'wasm-unsafe-eval' for MediaPipe).
- 2026-11-26, user's request: the extension may read YouTube's video category from the page
  (host permission for youtube.com only, chrome.scripting) and tab titles, to tell study from waste.
  Classified in memory, never stored. No frame analysis of videos.
- 2026-11-26, user's request: nudges show as a card drawn over the page (chrome.scripting) on a fixed
  list of time-waste sites (host permissions for those only); notification elsewhere. Card reads nothing.
- 2026-11-26, user chose "states + expressions": face check reports drowsiness, focus, restlessness,
  closeness; expression (smiling/frowning/neutral) only with a separate opt-in, labelled as an
  expression, never as a mood. Face results stay on the laptop (not in packets).
- 2026-11-27, user's request: a Windows desktop companion (`desktop/`, Electron 45.2.3) alongside the
  extension, not replacing it. A PowerShell helper reports the foreground window's exe, title and idle
  time; titles are sorted in memory (shared/src/desktop.ts) and dropped. Chrome is left to the extension
  by default. Uploads as a second "laptop" device. Test with MIRROR_REPLAY + MIRROR_PROFILE.
- 2026-11-28, user's request: Mirror measures sleep itself from the phone's screen on/off log
  (shared/src/phonesleep.ts), not from Samsung Health ("not all phones are Samsung"). Health Connect is an
  opt-in "use a watch's sleep" setting; typed corrections win. Caveat to keep stating: it measures time
  away from the phone, and late phone use shortens it mechanically.
- 2026-11-29, user asked for stricter study/waste rules: shared/src/activity.ts judges titles with study words
  (enough alone), topic words (two needed, or one plus Education/long video) and entertainment words; unsure = not study.
  Word lists live in shared/phone-apps.json; Kotlin Apps.kt must match shared/judge-vectors.json. Study counts only with
  input in the last 90 s (videos excepted). Exception to "sites are never stored": the user's own corrections (site
  hostname or YouTube channel id) are kept locally in the extension, never uploaded; "Forget my corrections" and wipe clear them.
- 2026-11-29, user's request: on sites the lists don't know, the extension may read the page's meta description,
  og:type and JSON-LD @type (judgePage in activity.ts). Opt-in popup switch = optional host permission https://*/*.
  In memory per tab only. Nudge cards stay limited to the manifest's fixed host list (cardSite), whatever is granted.
- 2026-11-29, auto sync everywhere: 5-minute interval (syncplan.ts) plus moments (Chrome start, screen lock; PC
  lock/sleep/resume; website refreshes on tab return and every 5 min). Phone: WatchService starts SyncTask.kt
  (HeadlessJsTaskService running app/src/background.ts) every 15 min while in use and on screen off; Restart.kt
  restarts the watcher after reboot/update.
- 2026-11-30, user's choices: camera checks every 1 minute on laptop (posture; eyes/face stay every 20 min) and on the
  phone (WatchService + CameraCheck.kt, camera foreground-service type, ~8 s per check, 20 s every 20 min for blinks,
  judged in JS by app/src/autolook.ts). Replaces "phone camera is session-only". Good posture is set once per device.
  Face results (states AND expressions) now sync as daily counts in the packet's optional `face` field; this replaces
  "face results stay on the laptop". Packets gained optional fields (study/waste, waste kinds, pickups, first/last use,
  nudges, face); report numbers live in shared/src/summary.ts.
- 2026-12-01, user's rules for posture nudges (shared/src/posture.ts judge + postureStep): a check counts only when
  >=80% of clear frames agree (else "unsure", not counted); a sure slouch triggers checks every 30 s for up to 3 min and
  the nudge needs 3 confirmations (a sure "sitting well" cancels). Nudges counted per day (packet `postureNudges`);
  details (time, reasons, checks, % sure) stay on the device. Posture/eyes/drowsy cards: "Done" / "Not for an hour".
- 2026-12-03, user reported missed posture nudges: a check is judged on the burst's median pose; slouching needs 2/3 of
  clear frames to agree (sitting well still 80%), and during a follow-up the limits are 80% as wide (hold, no flip-flop).
  Up to 5 good postures per device (base + `more`); each check uses the nearest. Nudge cards are drawn only while Chrome
  is the focused window; otherwise a notification (cards in a hidden tab were never seen).
- 2026-12-03, user's choice: the Windows app checks posture itself (desktop/src/camera.ts, the second allowed camera file;
  look.html hidden window per check, model served via mirror://vision/), so posture works in every program and without
  the extension. Its live note carries `posture: 1`; the extension then skips posture checks (needs both signed in).
- 2026-12-03, user-reported misjudgements fixed: Windows helper reports whether sound is playing (speaker level only);
  sound + a waste/study window counts as present (watching = no typing). Films/series recognised by title on unknown
  sites (showTitle). More browsers (Comet, Zen…). Scroll nudges on Windows and phone fire only if a time-waster is in
  front now (minutes are judged whole, so a just-ended scroll used to nudge you on WhatsApp/study).
- 2026-12-03, user's chosen rules (all devices unless noted): posture cards get "I'm sitting fine" (saves that check's
  median pose as another good posture); postureCoach: "can't see you" after 10 unclear checks, "camera moved?" after 30 sure
  slouches with no sitting well (posture nudges paused until then), one "still slouching" 5 min after a nudge. Scroll
  nudges get "This is study" (one visit since 2026-12-11, see below; reclaim() moves the stretch's minutes to study; phone recounts from usage with rules).
  No double nudges: live notes carry nudgedAt, others hold back 2 min. "Another episode?" when the next episode of a
  show starts (laptop/Windows only: the phone has no titles). Daily limit card once a day across devices (live wasteToday
  + limitDay). Extension limit defaults to 60 (no UI yet). Versions: Windows 0.1.3, phone 0.2.0 (code 2), extension 0.3.0.
- 2026-12-04, user reported study time far too low. Causes: each app showed only its own share (phone home = phone
  study only), and reading/writing with no input dropped study after 90 s. Live notes now carry studyToday + seenAt
  (camera last saw you); Windows Today and phone home show all-device totals (allToday); a study window keeps counting
  while a laptop camera (either app, deskSeen) saw you within SEEN_MS (4 min). Windows 0.1.4, phone 0.2.2 (code 4), extension 0.3.1.
  Phone 0.2.1 signed people out (app and background both refreshed the single-use token): on the phone only
  Cloud.kt `fresh` may refresh; JS goes through freshAccount (data.ts).
- 2026-12-10, user's choices: games count as time-wasting on the phone; one play session covers all games, and after it
  every game is locked for an hour (COOL_MS; phone sends you home, no one-minute gap). Phone spans are tagged per visit
  in Sort.kt ("#game", "#study", "#waste"; Usage.sorted): YouTube is waste unless the watcher saw a study title (times
  noted from `lecturesFrom`); app rule "auto" ("Depends") = visits of 10+ min are waste unless within 5 min of study.
  The phone asks about unsorted apps used 15+ min. The day stays 04:00-04:00, so totals differ from midnight apps.
- 2026-12-10, user's request ("not everything can be work"): "I'm on a break" (shared/src/breaks.ts, Kotlin Breaks.kt):
  15/30/60 min, at most 2 h a day, on all devices via live notes. No nudges or camera checks, and time-wasters don't
  count (phone spans tagged "#break"); study still counts. Games keep their own timer and lock.
  2026-12-11: it replaces "I'm here on purpose" on nudge cards ("not everything needs a purpose"): 15 min, or 60 on
  streaming; "Not now" (the old pause) once today's breaks are used up.
  Windows 0.1.5, phone 0.2.3 (code 5), extension 0.3.2.
- 2026-12-11, user's choice: "This is study" on a nudge covers that visit only, on every device (it used to make a permanent
  rule: one press hid an app for good, and on Shorts all of YouTube). Two minutes away ends it (VISIT_GAP_MS; phone spans
  "#visit", Sort.visits). Permanent rules are made only in Teach Mirror or the Chrome popup.
- 2026-12-13, user reported nudges during lectures and study time too low: CS/coding topic words added (phone-apps.json, so the
  phone too); YouTube Education / Science & Technology videos with an unclear title count as neither (not waste, no nudge);
  local dev servers and coding consoles (localhost, Vercel, Supabase, Neon, cloud consoles, AI Studio…) count as study.
- 2026-12-13, user saw time-waste nudges on the phone's home screen: nudge cards sit on top of everything, so one you left
  stayed there. A scrolling nudge now goes once a non-time-waster is in front (phone Card.leftApp, Windows cardScroll);
  the daily-limit card waits until a time-waster is in front. Background apps were checked: none count as in front.
- 2026-12-13, user's request: "I'm on a break" on a nudge opens an alarm-style wheel, 1-30 min (default 15; Android NumberPicker);
  longer breaks (30 min to 2 h, BREAK_CHOICES) only from the apps (Chrome popup, Windows Today, phone home). Daily cap still 2 h.
  Also: "Not now" (old pause) always on scroll nudges; posture nudges have their own allowance (not the 3-an-hour scroll budget) and
  back off when ignored (postureGapMs: 15, 15, 30, 60 min); why a nudge was held back is noted (Chrome storage heldBack, Windows
  heldBack, phone logcat "Nudge held back").
- 2026-12-13, user's request ("nudges with personality"): a nudge voice replaces the tough-love switch: plain, blunt (mixes with plain),
  friend (casual Hinglish) or poet (shayari, removed 2026-12-15); friend/poet lines are used instead of plain ones whenever one fits (nudge-lines.json `tone`).
  The ranking by what worked for you stays. Old setting carries over (blunt off = plain).
- 2026-12-13, user's request ("smart sleep report"): sleepCost/sleepCostText in summary.ts: nights with 20+ min of time-wasting after
  23:00 against the rest (3+ of each), and the late hour with the most extra time-wasting on shorter nights. Phone Nights card and
  website. Associated with, not proof. Windows 0.1.6, phone 0.2.4 (code 6), extension 0.3.3.
- 2026-12-14, user said "run with it" for the redesign (the apps felt empty): Windows Today has "Your day" (study and time-waste by
  hour, this computer: Day.hourlyStudy/hourlyWaste, local only, never in packets, because older copies reject unknown packet
  fields), top 3 time-wasters (in memory only) and nudges today (all devices when signed in); This week has 7 day bars, change
  against last week, streak and the worst two hours; Posture has slouching by hour (Day.sureHours/slouchHours). Phone home has
  "Your day", top 3 apps and nudges; its Report tab already had the week. Windows gaps fixed: shopping/scores/Reddit-post titles in
  any browser, Xbox/EA/Ubisoft/GOG launchers, FC/FIFA yearly exes, and any exe in a game library folder (watch.ps1 reports only
  `game: true/false`, never the path). Windows 0.1.7, phone 0.2.5 (code 7).
- 2026-12-14, user's request (general users who study from books, not only screens): "Studying off-screen" (shared/src/offstudy.ts, phone
  OffStudy.kt, parity via shared/offstudy-vectors.json). One session on all devices via live notes (`offStudy`); each device records its own pauses
  (time-waster in front at once, another app after 2 min, screen study = "measured", camera lost you = "away"); a 20+ min pause ends it, "Still
  studying?" at 90 min then hourly (no answer in 10 min ends it), ends at 04:00; the starting device credits minutes 10 min after the end into
  studyMin and local offMin (never in packets). "Add afterwards" (15-min steps, max 12 h/day, never more than time off screens). Phone asks in the
  evening about 45+ min phone-free stretches (tick to count). Windows camera setting Ask me / Start the timer for me / Off (8 of 10 checks at the
  desk, no input, phone unused; auto sessions end when the camera loses you; >30% rejected of 5+ switches back to Ask). Packets: unknown fields
  are now dropped, not rejected. Accuracy ideas (study pose, hands/face, phone-in-hand, motion sensors) deferred.
  User reported "Welcome back" interrupting study: it now shows only when you come back to a time-waster (Windows, Chrome). Windows 0.1.8, phone 0.2.6 (code 8), extension 0.3.4.
- 2026-12-14, user's request: weekly report on WhatsApp. The phone builds a 4-page PDF (shared/src/weekly.ts numbers +
  challenges.json, reporthtml.ts pages, expo-print), uploads it to the private `reports` bucket under a one-time code
  (cloud.ts uploadReport; one per person per 10 min), opens wa.me/<whatsappBot> with "My Mirror report: CODE"; the Edge
  Function supabase/functions/whatsapp (Meta-signed webhook) sends the PDF back and deletes it (30 min max). Sunday card
  18:00-20:00 over a time-waster, notification 20:00 and Monday 09:00 (WeeklyAsk.kt). Exception to "server can't read":
  the PDF itself, on request only; Meta sees it. No app/site names in it. Setup: docs/whatsapp-setup.md.
  PAUSED 2026-12-14 (user's request, after Meta locked the bot's WhatsApp account, error 131031): code and tests stay;
  hidden by an empty `whatsappBot` (app) and WeeklyAsk.ON = false (phone); function deleted from Supabase, upload policy
  dropped. To resume: set whatsappBot, ON = true, recreate the policy (schema.sql comment), redeploy the function.
- 2026-12-15, user's choices: a break ends once no device has had a time-waster in front for 2 min (breakAway, Kotlin Breaks.away;
  live notes carry `wasteAt`; judged only while a device is in use), so closing an app and coming back later isn't the same break.
  Breaks over 60 min were being dropped by the phone and live notes (now up to 2 h). Shayari voice removed ("third class"); a saved
  "poet" reads as plain (voiceOf). Windows 0.1.10, phone 0.2.7 (code 9), extension 0.3.6.
  Phone nudge cards now have the laptop cards' solid offset shadow (12dp, LayerDrawable in Card.kt), not a border. Phone 0.2.8 (code 10).
- 2026-12-15, user's choices (shared breaks.ts breakNow/lockFor/lockText, Kotlin Breaks.kt): on streaming (films/series) "I'm on a break"
  starts 60 min at once, no wheel (capped by today's 2 h). When a break started on a device runs out with a time-waster in front, that
  device closes it (phone home, Chrome tab, Windows window; browsers minimised) and locks that one app/site for 25 min (local only,
  never synced). Setting "Close the app when a break ends", on by default. Windows 0.1.11, phone 0.2.9 (code 11), extension 0.3.7.
- 2026-12-15, user's request ("a hack to put the nudge away"): "Not now" removed from scrolling nudges on all devices (and Esc on the
  Windows card); past a nudge = close it, a break, or "This is study". Games' "Not now" and posture "Not for an hour" stay.
  Phone widget shows all-device totals (other devices' live notes + off-screen study), drawn in Mirror's tomato card look.
- 2026-12-15, user's request ("fix all the bugs"): end-to-end test wave (reports in docs/test-reports/2026-12-15/) and fixes on all devices.
  Changes a user would notice: friend voice now uses a friend line only when one about your own numbers fits, else the plain data line
  (the catch-all "Ek second ruk" used to hide every fact); in a browser a study word beats a site name ("Java Threads Tutorial") unless
  the page is a post on a time-waster ("... | Instagram", "r/..."); a lecture with sound counts as study only in a browser; Chrome's
  "Delete everything" clears all local data; Windows has "Delete everything on this computer"; phone YouTube judged by title everywhere
  (cards, limit, lock); praise counts only time actually on the time-waster; phone notification says when camera checks are paused.
  Nudge test wave (docs/test-reports/2026-12-15/nudges.md): a nudge's "today" is the all-devices total (same as the widget); no limit or
  welcome-back cards during a game; descriptions ("A film or show") are never used as app names. Windows 0.1.13, phone 0.2.12 (code 14), extension 0.3.9.
- 2026-12-15, user's choice ("it is just a controller not an enforcer"): the 2 hours of breaks a day is a guide, not a wall. After it,
  nudges still offer "I'm on a break" (wheel 1-30; 60 at once on films) and the apps still offer 30 min-2 h; they say "You've had 2 hours
  of breaks today". One break is still at most 2 h. Replaces "at most 2 h a day" (2026-12-10) and "capped by today's 2 h" (2026-12-15).
- 2026-12-15, user's request: first-run tour (shared/tour.json + tourCards; Chrome/Windows draw it with ui/tour.ts, phone app/src/Tour.tsx).
  Six cards, same text everywhere. Chrome: a tab on install (not updates); Windows: first launch (no state file); phone: after setup, only
  for people who never saw it. "Show the tour again" in the Chrome popup, Windows Privacy page and phone You. Sample/demo wording removed
  from the website, phone report and Chrome popup. Windows 0.1.15 (0.1.14 showed a blank window: hidden tour backdrop), phone 0.2.13 (code 15), extension 0.3.10.
- 2026-12-15, user's choice: the phone shows an "update available" card (shared/src/update.ts phoneUpdate, cloud.ts latestPhoneUpdate):
  it reads GitHub's latest release on mirror (whackiest until 0.2.14) at most every 12 h (no user data, no cookies; the second network path outside Supabase,
  like the Windows updater) and finds "Android app X.Y.Z" in the release notes, because tags carry the Windows version. Release notes
  must keep that wording. "Download" opens the APK in the browser; "Not now" hides that version. Phone 0.2.14 (code 16).
- 2026-12-15, user's choice: the Chrome extension is downloaded as a zip (`npm run zip -w extension` -> extension/release/Mirror-Chrome.zip,
  attach it to each GitHub release); the website says unzip, chrome://extensions, Developer mode, Load unpacked. It doesn't auto-update.
- 2026-12-15, user's choice: github.com/yashmittal646/mirror (public, history without Claude co-author lines) is the main repo. Windows
  updates, website downloads and the phone update check point at it from Windows 0.1.16 / phone 0.2.15; that bridge release also went
  on whackiest so older installs find it. Release on mirror only after that. Push to the `origin` remote (= mirror).
- 2026-12-01, user's request (shared/src/sessions.ts): games (Android CATEGORY_GAME, PC game exes, game sites) get
  "ask how long" on open, total quiet during the session (no nudges, no phone camera checks), and a covering
  "Time's up" card with "Close it" (phone: home screen; Chrome: close tab; Windows: WM_CLOSE) or one "5 more minutes";
  (lock: see 2026-12-10). Streaming apps: "I'm here on purpose" lasts 60 min instead of 20.
- 2026-12-01, user's request: scrolling nudges are worded from the user's own data (shared/nudge-lines.json +
  nudgetext.ts; phone copy NudgeText.kt, parity via nudge-vectors.json): previous study run, minutes on this app, waste
  today, daily limit, late hour + last night's sleep, other devices. Strongest fitting line first, rotating among the top
  three by nudges today. Facts only, never shaming.
- 2026-12-01: v0.1.0 released on GitHub (Mirror-Setup.exe, Mirror-Android.apk; the website's download links point
  at releases/latest). The Windows app updates itself from those releases (electron-updater, bundled into main.cjs):
  the one network path outside shared/src/cloud.ts, and it carries no user data. Upload latest.yml with each release.
- Phone usage: UsageStats + foreground service instead of AccessibilityService.
- Package names cannot identify YouTube Shorts; do not claim it.
- Blink bursts at ~30 fps, not 12. Use expo-camera, not expo-barcode-scanner.

## Sync decisions (2026-11-24)
- Supabase + a report website (`web/`). Records are end-to-end encrypted in `shared/src/vault.ts`.
- Network code only in `shared/src/cloud.ts`; `dev/config.mjs` fails the build otherwise.
- Recovery phrase: 6 words for new accounts since 2026-11-29 (was 2 "as of now"). Old accounts switch via
  "Change your recovery words" on the website (needs the vault update policy in supabase/schema.sql).
- Phone joins by QR pairing from the laptop (key transfer), words as recovery. Not built yet.
- QR/file packet transfer stays as a hidden backup. Android app is to be started now.
- Laptop stores daily totals only; sites are never stored. Days run 04:00 to 04:00.
- Commands: `npm run check`; `npm run dev -w web`. npm workspaces, not pnpm.

## Environment (checked 2026-11-24)
- Windows 11, Node 24.11.1, git, Python 3.13, Chrome. Missing: pnpm, Java, Android SDK.
- C: had 10 GB free, D: 232 GB (2026-11-24). Put Android SDK and Gradle caches on D:.
- Keep the project outside OneDrive, on a path without spaces (Android native builds).
