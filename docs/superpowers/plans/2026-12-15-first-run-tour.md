# First-run Tour Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A six-card tour, shown once on first use of the phone app, the Windows app and the Chrome extension, replayable from each app's settings.

**Architecture:** The card text lives once in `shared/tour.json`, read by `tourCards(device)` in `shared/src/tour.ts` (exported from `@mirror/shared`). Each app draws the cards in its own UI: Chrome as an extension page opened in a tab on install, Windows as an overlay in the main window on first launch, the phone as a full screen after the permissions setup.

**Tech Stack:** TypeScript (node --test), Chrome MV3 + esbuild, Electron 45, Expo/React Native.

**Spec:** docs/superpowers/specs/2026-12-15-first-run-tour-design.md

## Global Constraints

- Exactly six cards, in this order and with this copy (device lines replace `{close}`):
  1. "Mirror watches the clock, not you" / "Every minute is study, time-wasting or neither, judged on your device. Your day runs from 04:00 to 04:00."
  2. "A nudge looks like this" / "When a time-waster has had you a while, a card appears. Close: {close}. I'm on a break: 1 to 30 minutes off. This is study: Mirror got it wrong, this visit counts as study."
  3. "Breaks are yours" / "Take one from a nudge or from the app. About 2 hours a day is the guide, not a wall. If a break runs out with a time-waster in front, it closes and stays shut for 25 minutes. You can turn that off in settings."
  4. "Games and films" / "Open a game and Mirror asks how long you'll play, then says when time's up. On a film or series, a break starts for a whole hour at once."
  5. "Studying from books?" / "Start the off-screen study timer, and that time counts as study too."
  6. "Private by design" / "Your totals are encrypted on your device before they sync. One account links your phone and computers, and only your six recovery words open it."
- `{close}` per device: phone "it sends you to the home screen"; browser "it closes the tab"; desktop "it closes the window (browsers are minimised)".
- Buttons: "Skip" and "Next" on cards 1-5; card 6 shows "Start using Mirror" instead of "Next". Progress dots, "N of 6".
- Mirror's look: bold headline, butter card (#ffd447) on ink, ink text (#17101f), solid tomato (#ff4a26) offset shadow like nudge cards.
- Shown once on its own; replay link text everywhere: "Show the tour again".
- Stored: only a "tour seen" flag. No network, no new permissions.
- Keyboard (Windows, Chrome): Right/Enter = next, Left = back, Esc = skip. Card has role="dialog", aria-label, live "N of 6".
- No Co-Authored-By or Claude attribution in commits.

## Review Focus

- Existing users updating (phone already set up; Windows state file without the flag; Chrome update, not install) must NOT get the tour unasked.
- Skipping on card 1 counts as seen: never shows again on its own.
- Replay works after it was seen, and doesn't reset anything else.
- Chrome popup must not crash if the tour page fails to open (tabs.create rejected).
- Phone: Android back button on the tour = skip, not exit the app.

---

### Task 1: Shared card text

**Files:**
- Create: `shared/tour.json`, `shared/src/tour.ts`, `shared/test/tour.test.ts`
- Modify: `shared/src/index.ts` (add `export * from "./tour.ts";`)

**Interfaces:**
- Produces: `type TourDevice = "phone" | "browser" | "desktop"`; `interface TourCard { title: string; text: string }`; `tourCards(device: TourDevice): TourCard[]`; `TOUR_DONE = "Start using Mirror"`.

- [ ] **Step 1: Write failing tests** in `shared/test/tour.test.ts`:
```ts
test("six cards, same titles on every device", () => {
  for (const d of ["phone", "browser", "desktop"] as const) assert.deepEqual(tourCards(d).map((c) => c.title), ["Mirror watches the clock, not you", "A nudge looks like this", "Breaks are yours", "Games and films", "Studying from books?", "Private by design"]);
});
test("the close line fits the device and nothing is left unfilled", () => {
  assert.match(tourCards("phone")[1]!.text, /Close: it sends you to the home screen\./);
  assert.match(tourCards("browser")[1]!.text, /Close: it closes the tab\./);
  assert.match(tourCards("desktop")[1]!.text, /Close: it closes the window \(browsers are minimised\)\./);
  for (const d of ["phone", "browser", "desktop"] as const) for (const c of tourCards(d)) assert.doesNotMatch(c.title + c.text, /[{}]/);
});
```
- [ ] **Step 2:** `npm test -w shared` → FAIL (module not found).
- [ ] **Step 3:** `tour.json` = `{ "close": { phone, browser, desktop }, "cards": [{ "title", "text" }] }` with the Global Constraints copy; `tourCards` replaces `{close}`.
- [ ] **Step 4:** `npm test -w shared` → PASS.
- [ ] **Step 5:** commit `shared/tour.json shared/src/tour.ts shared/src/index.ts shared/test/tour.test.ts` — "Shared: first-run tour cards".

### Task 2: Chrome — tour tab on install

**Files:**
- Create: `extension/static/tour.html`, `extension/src/tour.ts`
- Modify: `extension/build.mjs` (add `"tour"` to entryPoints), `extension/src/background.ts` (install hook), `extension/static/popup.html` + `extension/src/popup.ts` (footer link), `extension/static/style.css` (tour styles)

**Interfaces:** Consumes `tourCards("browser")`, `TOUR_DONE`.

- [ ] **Step 1:** `tour.html`: a full-page card (Global Constraints look), loads `tour.js`, same CSP/stylesheet as `privacy.html`.
- [ ] **Step 2:** `tour.ts`: renders card i, dots, "N of 6", Skip/Next/"Start using Mirror", keyboard per Global Constraints; finish or skip → `chrome.storage.local.set({ tourSeen: true })` then `window.close()`.
- [ ] **Step 3:** background: `chrome.runtime.onInstalled.addListener((d) => { if (d.reason === "install") void chrome.tabs.create({ url: "tour.html" }).catch(() => {}); })` (add to the existing listener if there is one).
- [ ] **Step 4:** popup footer `<button id="tour" class="link">Show the tour again</button>`; click → `chrome.tabs.create({ url: "tour.html" }).catch(() => {})`.
- [ ] **Step 5:** `npm run check` → shared/extension tests pass, extension builds, privacy gate passes. Commit "Chrome: first-run tour tab".

### Task 3: Windows — tour on first launch

**Files:**
- Modify: `desktop/static/app.html` (tour overlay markup + "Show the tour again" button in the Privacy section), `desktop/src/app.ts` (render + keyboard), `desktop/src/main.ts` + `desktop/src/state.ts` (`settings.tourSeen?: boolean`, cmd `"tour-done"`), `desktop/static/desktop.css`

**Interfaces:** Consumes `tourCards("desktop")`, `TOUR_DONE` from `@mirror/shared`.

- [ ] **Step 1:** main.ts: first run only (the `catch { /* first run */ }` path, no state file) sets `saved.settings.tourSeen = false`; `case "tour-done": s.tourSeen = true; break;`. Existing state files lack the key → `undefined` → never shown unasked.
- [ ] **Step 2:** app.ts: show the overlay when `s.settings.tourSeen === false`, above the existing setup panel (tour first, then setup); Skip / finish → `mirror.send({ cmd: "tour-done" })` and hide; "Show the tour again" opens it at card 1 without sending anything until finished.
- [ ] **Step 3:** wipe ("Delete everything on this computer") resets to first-run: tour shows again — acceptable, no extra code.
- [ ] **Step 4:** `npx tsc --noEmit -p desktop` and `npm run check` pass. Commit "Windows: first-run tour".

### Task 4: Phone — tour after setup

**Files:**
- Create: `app/src/Tour.tsx`
- Modify: `app/src/Main.tsx`

**Interfaces:** Consumes `tourCards("phone")`, `TOUR_DONE` from `@mirror/shared`; existing `Storage` (expo-secure-store wrapper used for `setupDone`).

- [ ] **Step 1:** `Tour.tsx`: `export function Tour({ inset, onDone }: { inset: EdgeInsets; onDone: () => void })` — full screen, ink background, one butter card with tomato offset shadow (as Setup's style), dots, "N of 6", Skip / Next / "Start using Mirror"; Android back (`BackHandler`) = skip; accessibility labels.
- [ ] **Step 2:** Main.tsx: state `touring`; Setup's `onDone` sets `touring = true` only when `Storage "tourDone"` isn't `"1"`; render `<Tour>` while touring; its onDone stores `tourDone = "1"`. Users whose `setupDone` was already true never see it unasked.
- [ ] **Step 3:** You tab: a Row "Show the tour again" with a `Small` "Show" button setting `touring = true`.
- [ ] **Step 4:** `cd app && npx tsc --noEmit` passes. Commit "Phone: first-run tour after setup".

### Task 5: Ship

- [ ] Versions: Windows 0.1.14, extension 0.3.10, phone 0.2.13 (code 15) (`desktop/package.json`, `extension/static/manifest.json`, `app/app.json`, `app/android/app/build.gradle`).
- [ ] CLAUDE.md: one dated entry (2026-12-15, user's request: first-run tour; where it shows; replay links; versions).
- [ ] `npm run check`, `cd app && npx tsc --noEmit`, Kotlin tests; commit "Versions: …".
- [ ] Build: phone APK, Windows installer. Installs and pushes wait for the user's OK.
