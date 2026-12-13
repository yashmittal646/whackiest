# Off-screen Study Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A shared, self-pausing "studying off-screen" timer on every device, adding afterwards, an evening question on the phone, and camera Ask/Start on Windows, all shown as off-screen study.

**Architecture:** One pure state function (`shared/src/offstudy.ts`, Kotlin copy `OffStudy.kt`, parity via `shared/offstudy-vectors.json`) decides running/paused/ended/minutes from the session, every device's gaps and the break list. Devices only record their own gaps, publish them in live notes, and the starting device credits minutes to its day.

**Tech Stack:** TypeScript (node:test), Electron, Chrome MV3, Expo + Kotlin (JUnit).

**Spec:** `docs/superpowers/specs/2026-12-14-offscreen-study-design.md`

## Global Constraints

- Nothing counts as off-screen study unless the user started, added or confirmed it (auto sessions show "Not study").
- Numbers: pause after another app 2+ min; a pause of 20+ min ends the session at the pause start; check-ins at 90 min then hourly, ended at the question time if unanswered after 10 min; ends at 04:00; credit 10 min after the end; add-afterwards in 15-min steps, ≤ 12 h/day, ≤ 24 h − screen − sleep; evening question 20:00–22:00 if study < 60 min and phone-free stretches ≥ 45 min within 08:00–22:00; camera evidence 8 of last 10 checks, 15 min (Ask) / 10 min (Start); hit rate: ≥ 5 auto sessions and > 30% rejected → back to Ask.
- Off-screen minutes are added to the synced `studyMin`; the split (`offMin`) stays on the device. Packets: unknown fields dropped, not rejected.
- Live notes: `offStudy?: { s: OffSession; gaps: Gap[] }`, at most 40 gaps.
- No Claude co-author in commits.

## Review Focus

1. Two devices both press Start within a minute → one session (newest `since` wins), never two counting → Task 1 test.
2. A session started on the laptop, then the lid closes for hours (no device on) → ends at the unanswered check-in, not 4 h of study → Task 1 test.
3. Measured study on the phone during a laptop session → not counted twice → Task 1 test ("measured" gap).
4. A gap still open when the device goes offline (to = null, note goes stale) → treated as lasting until the note's `at` + 10 min, then the 20-min rule applies → Task 1 test.
5. Clock crosses 04:00 mid-session → ends at 04:00, minutes credited to the earlier day → Task 1 test.

---

### Task 1: The shared rules

**Files:** Create `shared/src/offstudy.ts`, `shared/test/offstudy.test.ts`, `shared/offstudy-vectors.json`; Modify `shared/src/live.ts` (validate and keep `offStudy`), `shared/src/packet.ts` (drop unknown fields), `shared/src/index.ts`, `shared/test/packet-extra.test.ts`.

**Interfaces (Produces):**
```ts
export type GapWhy = "waste" | "other" | "measured" | "away";
export type Gap = [from: number, to: number | null, why: GapWhy];
export interface OffSession { since: number; by: Place; auto?: true; endedAt?: number; okAt?: number }
export interface OffNote { s: OffSession; gaps: Gap[]; at: number }
export const OFF = { otherMs: 120000, longPauseMs: 1200000, firstAskMs: 5400000, askEveryMs: 3600000, answerMs: 600000, creditMs: 600000, staleMs: 600000 };
export function mergeSession(a: OffSession | null, b: OffSession | null): OffSession | null
export function offState(notes: OffNote[], breaks: Break[], now: number): { s: OffSession; running: boolean; paused: GapWhy | "break" | null; endAt: number | null; why: "stopped" | "paused" | "unanswered" | "camera" | "day" | null; min: number; askAt: number | null } | null
export function addGap(gaps: Gap[], from: number, why: GapWhy): Gap[]   // opens a gap (no-op if one of that why is open)
export function closeGaps(gaps: Gap[], at: number): Gap[]
export function canAdd(min: number, already: number, screenMin: number, sleepMin: number): number   // allowed minutes (15-min steps)
```
- [ ] Tests (each with exact numbers): plain 60-min session = 60; a 10-min waste gap → 50 and `paused: "waste"` while open; a 25-min gap → ended at gap start, `why: "paused"`; overlapping gaps from two devices counted once; break overlapping a gap counted once; unanswered: started 10:00, now 13:00, no okAt → ended 11:30 (`why: "unanswered"`), min 90; okAt 11:35 → next ask 12:35; auto session with an "away" gap → ended at its start (`why: "camera"`), no check-ins; session from 03:30 → ended 04:00 (`why: "day"`); stale open gap (note at 10:00, now 10:30) → closes at 10:10; two sessions → newest `since` wins; `canAdd(120, 600, 900, 420) === 105` (24h−900−420=120 − already?) per rule ≤ 12h & ≤ free time, rounded down to 15; packet with an unknown field parses OK and the field is gone. Vectors file: 8 cases of `{notes, breaks, now, expect}` generated from these tests.
- [ ] Implement, `npm test -w shared` green, commit "Off-screen study rules".

### Task 2: Phone-free stretches

**Files:** Modify `shared/src/phone.ts`, `shared/test/phone.test.ts`.
`export function freeStretches(spans: Span[], dayStart: number, now: number, sleep: { start?: number; end?: number } | null): { from: number; to: number }[]` — gaps between phone use ≥ 45 min within 08:00–22:00, minus sleep, max 4, longest first then by time.
- [ ] Tests: two stretches found; a 40-min gap ignored; a stretch overlapping sleep trimmed; only 08:00–22:00. Commit.

### Task 3: Windows app

**Files:** Modify `desktop/src/main.ts`, `desktop/src/app.ts`, `desktop/static/app.html`, `desktop/src/widget.ts`, `desktop/static/widget.html`, `desktop/src/card.ts` (check-in and camera cards reuse `card()` buttons), `desktop/src/state.ts`, `desktop/static/desktop.css`.
- Duties each second/minute while a session runs: gaps from own activity (waste from start; other ≥ 2 min; study → "measured"); camera: 2 absent checks after being seen → "away"; publish `offStudy` in the live note; learn others' notes.
- UI: Today "Studying off-screen" panel: Start / Stop, live minutes, "Paused: Instagram on your phone", "+ Add off-screen study" (today/yesterday, 15-min steps via `canAdd`); widget shows the running timer; Nudges page: camera setting (Ask / Start / Off) with "Mirror can't see devices it isn't on."
- Check-in card "Still studying?" (Yes → okAt / Stop); camera Ask/Start cards; hit-rate switch-back.
- Credit: when `offState` says ended and now ≥ end + 10 min, and `s.by === "desktop"`: add to today's `kinds.study`, `Day.studyMin` and `Day.offMin` (new local field), remember credited `since`.
- [ ] `npm run check`; test copy with replay: start, simulate waste → paused, back → resumes; screenshots; commit.

### Task 4: Chrome extension

**Files:** Modify `extension/src/background.ts`, `extension/src/popup.ts`, `extension/static/popup.html`, `extension/src/store.ts`.
- Same duties (no camera starts), popup Start/Stop/live minutes/add, check-in as a notification with "Still studying" / "Stop", credit when `by === "browser"`.
- [ ] `npm run check`; puppeteer: popup start → storage has session; commit.

### Task 5: Phone

**Files:** Create `.../nativemod/OffStudy.kt` (state copy + store + gaps from `switchCheck` + publish/learn + check-in and evening notifications), `.../test/.../OffStudyTest.kt` (vectors); Modify `WatchService.kt`, `MirrorNativeModule.kt`, `app/src/native.ts`, `app/src/data.ts` (credit + `offMin` per day in Storage, added to `studyMin` in `enrich`), `app/src/Main.tsx` (timer band, add, evening review list with tick boxes), `app/src/Report.tsx` (split).
- [ ] Kotlin tests pass vectors; `npx tsc --noEmit`; build, install, try start/stop on the phone (only when the user is not using it); commit.

### Task 6: Notes and release builds

- [ ] CLAUDE.md note; versions Windows 0.1.8, phone 0.2.6 (code 8), extension 0.3.4; `npm run check`; Windows installer + install; commit and push.
