# Weekly WhatsApp Report Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The phone builds a 4-page Poster-style PDF of the week, hands it to Mirror's server under a one-time code, and opens WhatsApp with "My Mirror report: XXXX-XXXX" drafted to the bot, which replies with the PDF.

**Architecture:** Pure numbers (`shared/src/weekly.ts`) → pure HTML (`shared/src/reporthtml.ts`) → phone prints it (`expo-print`) and uploads it (`shared/src/cloud.ts`, Supabase Storage) → Supabase Edge Function `whatsapp` matches the code and sends the PDF. Kotlin adds the Sunday card and notifications.

**Tech Stack:** TypeScript (node:test), Expo/React Native + expo-print, Kotlin (JUnit), Supabase Storage + Edge Functions (Deno), WhatsApp Cloud API (Graph API v21.0 or newer).

**Spec:** `docs/superpowers/specs/2026-12-14-whatsapp-weekly-report-design.md`; page look: `.superpowers/brainstorm/2011-1797191108/content/report-v2.html`.

## Global Constraints

- Network code only in `shared/src/cloud.ts` (TS) and `Cloud.kt` (Kotlin); `npm run check` runs the privacy gate. Opening a `https://wa.me/...` link with `Linking.openURL` is not network code.
- No app or site names, no smiling/frowning counts in the PDF. Kinds of time-waste only.
- Each page: one headline, at most four blocks. A block with no data is left out, never shown as zero.
- Wording: "associated with" / "An association, not proof." for sleep findings; no grades of the person.
- Codes: 8 characters from `ABCDEFGHJKMNPQRSTVWXYZ23456789`, shown as `XXXX-XXXX`, from `crypto.getRandomValues`; valid 30 minutes; deleted after sending.
- PDF upload max 2 MB; one upload per user per 10 minutes (enforced in the app; the bucket rejects files over 2 MB).
- Days run 04:00 to 04:00. The report week = 7 Mirror days ending at the most recent Monday 04:00; on other days, the last 7 days including today.
- Never add Claude as a co-author in commits.

## Review Focus

1. A user with only a phone (no laptop records): pages must still read well; laptop-only blocks (posture, breaks, blinks, phone vs laptop) are left out → test in Task 1 and Task 2.
2. A brand-new user with 1–2 days of data: no "usual", no 4-week lines, no challenge check; the report still builds → test in Task 1.
3. A code sent twice, an expired code, or a message with extra words around the code ("hi My Mirror report: ABCD-EFGH thanks") → test in Task 4.
4. A forged webhook (wrong or missing `X-Hub-Signature-256`) must be rejected with 401 and send nothing → test in Task 4.
5. Tapping "Get my report" with no internet or while signed out: plain message, no WhatsApp opened → Task 5 (handled in `makeReport`, checked by hand on the phone).

---

### Task 1: The week's numbers (`weekly.ts`) and the challenge list

**Files:**
- Create: `shared/src/weekly.ts`, `shared/challenges.json`, `shared/test/weekly.test.ts`
- Modify: `shared/src/index.ts` (export)

**Interfaces:**
- Consumes: `DayRow`, `dayRows`, `wasted`, `shiftDay`, `clock`, `SleepNight`, `sleepCost`, `sleepCostText`, `worstBest`, `hourAverages`, `deviceGap` from `summary.ts`; `LineStats` from `nudgetext.ts`.
- Produces:
  ```ts
  export interface Challenge { id: string; title: string; why: string; week: string /* first date */ }
  export interface WeekModel {
    from: string; to: string;                       // dates, inclusive
    study: Big; waste: Big; sleep: Big | null;       // page 1
    check: { title: string; done: number; of: number } | null;
    days: { date: string; study: number; waste: number; known: boolean }[];
    best: string | null; hardest: { date: string; waste: number } | null;
    screen: { min: number; wastedPct: number } | null;
    devices: { phonePct: number } | null; kinds: { kind: string; pct: number }[] | null;
    worstHours: string | null;                       // "23:00–01:00"
    nights: { date: string; min: number }[]; bed: string | null; wake: string | null;
    phoneNight: { pickups: number; first: string; last: string } | null;
    sleepCost: string | null;
    slouchPct: number | null; breaks: number | null; blinks: number | null;
    nudges: { shown: number; back: number } | null; bestLine: { text: string; worked: number; shown: number } | null;
    next: Challenge;
  }
  export interface Big { min: number; vs: string | null /* "+18% on your usual" | "about your usual" */; trend: number[] | null /* oldest first, 2–4 weeks */ }
  export function reportWeek(now: number): { from: string; to: string }
  export function weeklyModel(rows: DayRow[], nights: SleepNight[], now: number, o?: { lastChallenge?: Challenge | null; stats?: LineStats; limit?: number }): WeekModel
  ```

- [ ] **Step 1: Write the failing tests** in `shared/test/weekly.test.ts`, building rows with `samplePackets` / hand-made packets:
  - `reportWeek` on Sunday 2026-12-13 20:00 local → `{ from: "2026-12-07", to: "2026-12-13" }`; on Monday 2026-12-14 03:00 → same week; on Wednesday 2026-12-16 12:00 → `{ from: "2026-12-10", to: "2026-12-16" }`.
  - With 5 weeks of data where the 4 earlier weeks average 300 min study/week and this week 354 → `study.vs === "+18% on your usual"`, `study.trend.length === 4`.
  - Change under 10 min a day → `"about your usual"`. Only 1 week of data → `vs === null`, `trend === null`.
  - Phone-only rows → `slouchPct`, `breaks`, `blinks`, `devices` are `null`; the model still has `days.length === 7`.
  - A day with no record → `days[i].known === false`.
  - `lastChallenge = { id: "phoneDown23", ... }` with 4 of 7 nights `phone.lastUse` ≤ 1140 (23:00 = 1140 min after 04:00) → `check = { title: "Phone down by 23:00", done: 4, of: 7 }`; nights with no phone record are not counted in `of`.
  - Late phone use on 3+ nights → `next.id === "phoneDown23"`; waste over limit with no late use → `next.id === "underLimit"`; nothing fits → `next.id === "keepGoing"`.
  - `bestLine` null when no line has been shown 3+ times.
- [ ] **Step 2: Run** `npm test -w shared` → FAIL (`weekly.ts` missing).
- [ ] **Step 3: Implement** `weekly.ts` and `challenges.json`:
  - `challenges.json`: `{ "challenges": [ { "id": "phoneDown23", "title": "Phone down by 23:00", "why": "That's when most of your wasted time and your short nights started.", "check": "lastUse<=1140" }, { "id": "underLimit", "title": "Time-wasters under {limit} minutes a day", "why": "...", "check": "waste<=limit" }, { "id": "deskBreaks", "title": "A desk break every hour", "why": "...", "check": "breaks>=6" }, { "id": "sitUp", "title": "Sit up: under 30% slouching", "why": "...", "check": "slouch<30" }, { "id": "keepGoing", "title": "Keep this week's study going", "why": "...", "check": "study>=avg" } ] }`. Pick order: phoneDown23 (3+ nights with lastUse > 1140), underLimit (3+ days over limit), sitUp (slouch ≥ 40%), deskBreaks (laptop days with breaks < 4), else keepGoing.
  - "Usual" = mean of up to 4 previous 7-day blocks that have ≥ 4 known days; needs ≥ 2 such blocks, else compare with last week (≥ 4 known days), else null. Percent = round(100·(this−usual)/usual); |per-day difference| < 10 min → "about your usual".
  - Reuse `sleepCostText(sleepCost(...))[0]`, `worstBest(hourAverages(week rows))`, `deviceGap` (phonePct = phone doom share on days with both).
- [ ] **Step 4: Run** `npm test -w shared` → all pass.
- [ ] **Step 5: Commit** `git add shared/src/weekly.ts shared/challenges.json shared/test/weekly.test.ts shared/src/index.ts && git commit -m "Weekly report numbers and challenges"`

### Task 2: The report as HTML (`reporthtml.ts`)

**Files:**
- Create: `shared/src/reporthtml.ts`, `shared/test/reporthtml.test.ts`

**Interfaces:**
- Consumes: `WeekModel` (Task 1).
- Produces: `export function reportHtml(m: WeekModel, fonts: { anybody: string; schibsted: string } /* base64 woff2 */): string` — one HTML document, 4 `<section class="page">` elements (A4, `page-break-after: always`), styles copied from `report-v2.html` scaled to A4 (210×297 mm), charts as inline SVG.

- [ ] **Step 1: Write the failing tests:** 4 `class="page"` sections; contains `"Your week"`, `"Day by day"`, `"Your nights"`, `"How you held up"`; for a phone-only model the HTML has no `"slouching"` and no `"breaks from the desk"`; with `check: null` no `"Last week's challenge"`; with `sleep: null` no sleep tile; the model's numbers appear (e.g. `"11h 40m"` for study 700); every text value is HTML-escaped (a `bestLine.text` of `<b>` renders as `&lt;b&gt;`); no `"http"` in the output (no remote resources).
- [ ] **Step 2: Run** `npm test -w shared` → FAIL.
- [ ] **Step 3: Implement** `reportHtml` as template strings with a local `esc()`; `@font-face` from `data:font/woff2;base64,...`.
- [ ] **Step 4: Run** `npm test -w shared` → pass. Also render once to `$CLAUDE_JOB_DIR/tmp/report.html` with sample data and print to PDF with headless Chrome (`chrome --headless --print-to-pdf`) to look at it; delete afterwards.
- [ ] **Step 5: Commit** `git commit -m "Weekly report page design"` (files above).

### Task 3: Upload with a one-time code (`cloud.ts`, storage bucket)

**Files:**
- Modify: `shared/src/cloud.ts`, `supabase/schema.sql`
- Test: `shared/test/report-code.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export function reportCode(): string                       // "ABCD-EFGH", alphabet and length from Global Constraints
  export async function uploadReport(c: CloudConfig, u: Unlocked, pdf: Uint8Array): Promise<string> // returns the code
  ```
  Upload: `POST {url}/storage/v1/object/reports/{CODE without dash}.pdf`, headers `apikey`, `Authorization: Bearer <access>`, `Content-Type: application/pdf`, `x-upsert: false`. Over 2 MB → `CloudError("The report is too large.")` before sending.
- `supabase/schema.sql`: bucket `reports` (private, `file_size_limit` 2097152, `allowed_mime_types` `{application/pdf}`); policy: `authenticated` may `insert` into `reports`; no select/update/delete policies.

- [ ] **Step 1: Write the failing tests:** 1,000 codes all match `/^[ABCDEFGHJKMNPQRSTVWXYZ2-9]{4}-[ABCDEFGHJKMNPQRSTVWXYZ2-9]{4}$/` and are unique; `uploadReport` with a 3 MB array rejects without calling `fetch` (stub `globalThis.fetch` and count calls); with a small array it calls `fetch` once with the URL ending `/storage/v1/object/reports/<code>.pdf` and method `POST`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** `npm run check` → pass (privacy gate included).
- [ ] **Step 5: Commit** `git commit -m "Upload a report under a one-time code"`.

### Task 4: The bot (Supabase Edge Function)

**Files:**
- Create: `supabase/functions/whatsapp/logic.ts` (pure), `supabase/functions/whatsapp/index.ts` (Deno handler), `shared/test/whatsapp.test.ts`

**Interfaces:**
- Produces (logic.ts, no Deno APIs):
  ```ts
  export function findCode(text: string): string | null            // "…report: abcd-efgh…" → "ABCDEFGH" (case-insensitive, dash optional)
  export async function validSignature(body: string, header: string | null, appSecret: string): Promise<boolean> // HMAC-SHA256, "sha256=<hex>", constant-time compare
  export function incoming(payload: unknown): { from: string; text: string }[]  // entry[].changes[].value.messages[] of type "text"
  export const REPLY = { expired: "That code has expired or was already used. Open Mirror and tap Get my report on WhatsApp again.", help: "Hi! Open Mirror and tap Get my report on WhatsApp. I'll send your week here." }
  ```
- index.ts: `GET` → if `hub.mode=subscribe` and `hub.verify_token` matches `WHATSAPP_VERIFY_TOKEN`, return `hub.challenge`, else 403. `POST` → 401 unless `validSignature`; for each `incoming` message: code → download `reports/<code>.pdf` with the service-role client; missing or `created_at` older than 30 min → send `REPLY.expired`; else upload to `https://graph.facebook.com/v21.0/{WHATSAPP_PHONE_ID}/media` (multipart, `messaging_product=whatsapp`), send `{type:"document", document:{id, filename:"Mirror weekly report.pdf"}}`, then delete the file. No code → `REPLY.help`. Always delete `reports` files older than 30 min. Always answer 200 to Meta after a valid signature.

- [ ] **Step 1: Write the failing tests** (import `../../supabase/functions/whatsapp/logic.ts`): `findCode("hi My Mirror report: abcd-efgh thanks") === "ABCDEFGH"`; `findCode("report") === null`; `findCode("ABCDEFG1")` (contains a 1, not in the alphabet) `=== null`; `validSignature` true for a known HMAC, false for a changed body, false for a null header; `incoming` ignores status updates and image messages.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** logic.ts with WebCrypto (`crypto.subtle`), index.ts with `Deno.serve`. **Step 4: Run** `npm test -w shared` → pass.
- [ ] **Step 5: Commit** `git commit -m "WhatsApp bot function"`.

### Task 5: Phone: build, upload, open WhatsApp

**Files:**
- Modify: `app/package.json` (add `expo-print`), `app/prepare.mjs` + `dev/config.mjs` (`whatsappBot` from `mirror.config.json`, digits only, e.g. `"919876543210"`), `app/src/data.ts`, `app/src/Main.tsx` (Report tab button + setting), `app/src/native.ts`
- Create: `app/src/weekreport.ts`, `app/assets/fonts-b64.ts` (generated by `prepare.mjs` from `desktop/static/fonts` — base64 strings)

**Interfaces:**
- Consumes: `weeklyModel`, `reportWeek` (Task 1), `reportHtml` (Task 2), `uploadReport` (Task 3).
- Produces: `export async function makeReport(a: Account, packets: DevicePacket[], sleep: Record<string, Sleep>): Promise<{ code: string } | { error: string }>` and `export const openBot = (code: string) => Linking.openURL(...)`; stores `lastReportAt`, `challenge` (the `next` challenge, keyed by week) in Storage; refuses within 10 min of `lastReportAt` with "You made one a moment ago. Check WhatsApp, or try again in a few minutes."; with no account → "Sign in to get your report on WhatsApp."; no bot number configured → "Reports on WhatsApp aren't set up yet."
- Native: `takeReportAsk(): boolean` (reads and clears the pref the Sunday card sets), `reportOn(): boolean`, `setReportOn(on: boolean): void`, `markReportMade(): void`.

- [ ] **Step 1:** `cd app && npx expo install expo-print`; `npx tsc --noEmit` clean.
- [ ] **Step 2: Implement** `weekreport.ts`; Report tab: a `Button` "Get my report on WhatsApp" with a one-line `Fine` note "Your phone makes it. Mirror's server holds it until the bot sends it (30 minutes at most); WhatsApp's business service (Meta) sees it."; You tab: Toggle "Weekly report on Sunday". On app `active`, `if (Native.takeReportAsk())` run `makeReport` then `openBot`.
- [ ] **Step 3: Verify:** `cd app && npx tsc --noEmit` clean; `npm run check` passes.
- [ ] **Step 4: Commit** `git commit -m "Phone: make the weekly report and open WhatsApp"`.

### Task 6: Phone: the Sunday card and reminders (Kotlin)

**Files:**
- Create: `.../nativemod/WeeklyAsk.kt`, `.../test/.../WeeklyAskTest.kt`
- Modify: `WatchService.kt` (call in the switch check when a time-waster is in front), `Card.kt` (a "report" card: title "Your week is ready", text "See it on WhatsApp: your days, nights and next week's challenge.", buttons "Get my report" / "Later"), `MirrorNativeModule.kt` (the Native functions from Task 5)

**Interfaces:**
- Produces: `object WeeklyAsk { fun due(now: Long, madeAt: Long, shownAt: Long, on: Boolean): Ask }` with `enum class Ask { NONE, CARD, NOTIFY }`:
  - week start = most recent Sunday 18:00 local; nothing if `!on` or `madeAt` ≥ that week start.
  - Sunday 18:00–Monday 04:00: `CARD` if `shownAt` < week start (the caller shows it only while a time-waster is in front).
  - Sunday ≥ 20:00 and no card shown/notification yet → `NOTIFY`; Monday 09:00–12:00 → `NOTIFY` once more (the caller records `shownAt`).
  "Get my report" sets pref `reportAsk=true` and starts `MainActivity`.

- [ ] **Step 1: Write the failing tests:** Saturday 21:00 → NONE; Sunday 18:30, nothing shown → CARD; same with `madeAt` = Sunday 18:10 → NONE; Sunday 20:30 with card shown at 18:30 → NONE... (card counts as asked); Sunday 20:30 nothing shown → NOTIFY; Monday 09:30 after a Sunday notification at 20:30 → NOTIFY; Monday 13:00 → NONE; `on=false` → NONE.
- [ ] **Step 2: Run** `cd app/android && ./gradlew.bat :mirror-native:testDebugUnitTest --max-workers=2` → FAIL. **Step 3: Implement.** **Step 4: Run** → pass.
- [ ] **Step 5: Commit** `git commit -m "Phone: Sunday report card and reminders"`.

### Task 7: Setup guide, notes, release build

**Files:**
- Create: `docs/whatsapp-setup.md` (the user's one-time steps: Meta developer app, WhatsApp product, business verification, bot number, permanent token via a System User, webhook URL `https://<project>.supabase.co/functions/v1/whatsapp` subscribed to `messages`, `supabase secrets set ...`, `supabase functions deploy whatsapp --no-verify-jwt`, `whatsappBot` in `mirror.config.json`, a test send)
- Modify: `CLAUDE.md` (decision note), `app/src/` privacy screen text, `app/app.json` + `app/android/app/build.gradle` (phone 0.2.6, code 8)

- [ ] **Step 1:** Write the guide and notes.
- [ ] **Step 2:** `npm run check`; `cd app && npx tsc --noEmit`; Kotlin tests + `assembleRelease`; install on the phone; on the phone press "Get my report on WhatsApp" with the bot not yet configured → shows "Reports on WhatsApp aren't set up yet."
- [ ] **Step 3: Commit and push** (no Claude co-author).
