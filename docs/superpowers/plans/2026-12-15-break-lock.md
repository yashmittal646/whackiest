# Break on films, and a lock when a break runs out: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On streaming, "I'm on a break" starts a 60-minute break at once (no wheel). When a break runs out, the
time-waster in front is closed and that one app or site is locked for 25 minutes, unless the user switched it off.

**Architecture:**
- The numbers and wording live in `shared/src/breaks.ts`; the Kotlin copy lives in `Breaks.kt`.
- Each device reuses its games "Time's up" close path: phone `Card.goHome` / `Card.sendHome`, Windows helper
  `close`/`min`, Chrome `chrome.tabs.remove`.
- The lock is local to the device that started the break, and never synced.

**Tech Stack:** TypeScript (shared, Electron, MV3 extension), Kotlin (Android module), React Native (phone settings).

**Spec:** `docs/superpowers/specs/2026-12-15-break-lock-design.md`

## Global Constraints

- Streaming break: 60 min, capped by today's break minutes left (2 h a day).
- Lock: 25 minutes, one app or site only, never for games, never synced or kept past its end.
- Lock only when a break *runs out* on the device that started it: not when ended by hand, by the 2-minute-away rule,
  or by another device.
- Setting "Close the app when a break ends", on by default, on all three apps.
- Card copy: facts, no shaming. Times are shown as 24-hour HH:MM.
- No co-author lines in commits.

## Review Focus

1. **Lock on a browser in Windows:** minimise, never close (a close would kill every tab). Test: `lockAction("brave.exe")`
   returns `"min"`.
2. **Lock expiry:** a lock ends at exactly `until`, and a different app is never locked. Test in Task 1.
3. **Streaming with under 60 min of breaks left:** offers what's left, and 0 means no button. Test in Task 1.
4. **Setting off:** the break ends with the plain "Break's over" and no close. Checked by hand in Tasks 2–4.
5. **Reopening during the lock:** closes again without stacking cards. Use the games' 5-second guard on Windows and
   `Card.showing` on the phone.

---

### Task 1: Shared rules

**Files:**
- Modify: `shared/src/breaks.ts`, `shared/test/breaks.test.ts`
- Mirror into: `app/modules/mirror-native/android/src/main/java/app/mirror/nativemod/Breaks.kt`, `.../test/.../BreaksTest.kt`

**Interfaces (produces):**
- `STREAM_BREAK_MIN = 60`
- `breakNow(all: Break[], now: number): number`: `min(60, breakLeft)`
- `LOCK_MS = 25 * 60000`
- `interface Lock { key: string; until: number }`
- `lockFor(key: string, now: number): Lock`
- `isLocked(l: Lock | null | undefined, key: string, now: number): boolean`
- `lockText(name: string, until: number): { title: string; text: string }`: "Break's over" / `"${name} is closed until HH:MM. Time-wasters count again from now."`
- `lockedText(name: string, until: number)`: "Still locked" / `"${name} opens again at HH:MM."`
- `lockAction(exe: string): "min" | "close"`: `"min"` for exes in `BROWSERS` (shared/src/desktop.ts)
- Kotlin: `Breaks.now(c): Int`, `Breaks.lock(c, pkg)`, `Breaks.lockedPkg(c, pkg): Long` (the until time, or 0), `Breaks.lockOn(c): Boolean` (pref `lockAfterBreak`, default true)

- [ ] **Step 1: Write the failing test**, `test("films start a break at once; a run-out break locks one app for 25 minutes")`:
  - `breakNow([], noon) === 60`
  - `breakNow([[noon - 100 * min, noon]], noon) === 20`
  - `lockAction("brave.exe") === "min"`, `lockAction("instagram.exe") === "close"`
  - `isLocked(lockFor("Instagram", noon), "Instagram", noon + 24 * min) === true`
  - `isLocked(..., noon + 25 * min) === false`
  - `isLocked(..., "YouTube", noon + min) === false`
  - `lockText("Instagram", noon + 25 * min).text` matches `/Instagram is closed until 12:25/`
- [ ] **Step 2:** `npm test -w shared`: FAIL (not exported).
- [ ] **Step 3:** Implement in `breaks.ts` (export via the index if the barrel needs it); add the Kotlin equivalents plus a `BreaksTest` case for `now`-style capping.
- [ ] **Step 4:** `npm test -w shared` and `./gradlew.bat :mirror-native:testDebugUnitTest --max-workers=2`: PASS.
- [ ] **Step 5:** Commit: "Shared break rules: 60 minutes on films, a 25-minute lock".

### Task 2: Windows app

**Files:** `desktop/src/main.ts`, `desktop/src/card.ts`, `desktop/src/app.ts`, `desktop/static/app.html`

- [ ] **Card:** `card()` sends `breakNow: now?.act.streaming ? breakNow(...) : 0` with the card. In `card.ts`, when `c.breakNow > 0`, the break button is `I'm on a break (${c.breakNow} min)` with action `break:${c.breakNow}` instead of opening the wheel.
- [ ] **Setting:** `saved.settings.lockAfterBreak?: boolean` (undefined = on). A row in `app.html` next to "Switch alerts": **Close the app when a break ends** / *Locked for 25 minutes; turn off if you need it*. In `main.ts`, `case "lockAfterBreak"`; add it to the `for (const id of [...])` list in `app.ts`.
- [ ] **Lock:** a module `let lock: Lock | null`.
  - In `breakEnded()`, when the break really ran out, the setting is on, and `now?.act.kind === "waste" && !now.act.game && !now.act.covered`:
    - `lock = lockFor(now.act.label, t)`;
    - show the `lockText` card with an "OK" button;
    - `tell(\`${lockAction(now.look.exe)} ${now.look.window}\`)`, using `lockAction` from Task 1.
  - Otherwise, the old card.
- [ ] **Reopen:** in `see()`, when `isLocked(lock, act.label, now)` and the window is present, close it again the same way with the `lockedText` card. Reuse `timeUpShown` (the 5 s guard).
- [ ] **Check:** `npm run check`; commit "Windows: break on films at once; lock the app when a break runs out".

### Task 3: Chrome extension

**Files:** `extension/src/background.ts`, `extension/src/overlay.ts`, `extension/src/popup.ts`, `extension/static/popup.html`

- [ ] **Card:** `notify` passes `breakNow: act.streaming ? breakNow(...) : 0` in the card. `overlay.ts` mirrors Task 2's button.
- [ ] **Notification:** the notification button uses `break:${breakNow}` when it is above 0.
- [ ] **Setting:** `chrome.storage.local.lockAfterBreak` (undefined = on); a popup checkbox **Close the tab when a break ends (locked 25 min)**.
- [ ] **Lock:** in `breakEnded()` (the alarm path), when the break ran out, the setting is on, and the current tab's `act.kind === "waste"`:
  - store `lock = lockFor(hostname, now)` in `chrome.storage.session`;
  - `chrome.tabs.remove(tab.id)`;
  - a notification with `lockText(label, until)`.
- [ ] **Reopen:** in `chrome.tabs.onUpdated` with `change.url`, when the hostname is locked: remove the tab, plus a `lockedText` notification.
- [ ] **Check:** `npm run check`; commit "Chrome: break on films at once; close and lock the site when a break runs out".

### Task 4: Phone

**Files:** `Card.kt`, `WatchService.kt`, `MirrorNativeModule.kt`, `app/src/native.ts`, `app/src/Main.tsx`

- [ ] **Card:** `Card.show(..., breakNow: Int = 0)`. When it's above 0, the break button is `"I'm on a break ($breakNow min)"`, which calls `onBreak(breakNow)` and leaves (no wheel).
  - `nudge()` passes `breakNow = if (!test && streaming(c)) Breaks.now(c) else 0`.
  - `pause()` (the notification button) uses `Breaks.now(c)` on streaming.
- [ ] **Lock:** in `breakOver()`, when `Breaks.lockOn`, the screen is on, and `front(c)` is a waste app (not a game):
  - `Breaks.lock(c, pkg)`;
  - a card with `lockText` (look `"timeup"`) and an "OK" choice that leaves via `Card.goHome`;
  - `Card.sendHome(c)`.
  - Otherwise, the old card.
- [ ] **Reopen:** in `switchCheck()`, before `Games`: when `Breaks.lockedPkg(c, cur.pkg) > 0`, `Card.showing != "timeup"` → the `lockedText` card + `Card.sendHome`.
- [ ] **Setting:** `lockOn()` / `setLockOn(on)` in the native module and `native.ts`; a You-tab Toggle **Close the app when a break ends**, note *Locked for 25 minutes*.
- [ ] **Check:** `cd app && npx tsc --noEmit`; Kotlin tests; commit "Phone: break on films at once; close and lock the app when a break runs out".

### Task 5: Ship

- [ ] Bump versions: Windows 0.1.11, phone 0.2.9 (code 11), extension 0.3.7.
- [ ] Add a CLAUDE.md note. Run `npm run check`.
- [ ] Commit and push.
- [ ] Build and install Windows, and the APK on the phone (check `mCurrentFocus` first).
- [ ] Ask the user to reload the extension.
