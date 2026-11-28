import test from "node:test";
import assert from "node:assert/strict";
import { crossContext, liveLines, validLive, welcomeBack, type Live } from "@mirror/shared";

const now = new Date(2026, 10, 28, 23, 30).getTime(), min = 60000;
const note = (o: Partial<Live>): Live => ({ live: 1, device: "browser", kind: "other", label: "", score: 0, wasteToday: 0, at: now, ...o });

test("a lecture on the laptop, then Instagram on the phone", () => {
  const all = [note({ device: "browser", kind: "study", label: "Learning on YouTube (Education)", at: now - 2 * min }), note({ device: "phone", kind: "waste", label: "Instagram" })];
  assert.equal(crossContext("phone", all, now), "You were studying on your laptop 2 min ago (Learning on YouTube (Education)).");
});
test("old or own notes say nothing; two screens of scrolling at once is named", () => {
  assert.equal(crossContext("phone", [note({ kind: "study", label: "Reading a PDF", at: now - 20 * min })], now), null);
  assert.equal(crossContext("browser", [note({ kind: "study", label: "Reading a PDF" })], now), null);
  assert.equal(crossContext("browser", [note({ device: "phone", kind: "waste", label: "Instagram", at: now - min })], now), "Your phone is on Instagram too: two screens at once.");
});
test("welcome back counts only what grew while you were away", () => {
  const before = [note({ device: "phone", kind: "waste", label: "Instagram", wasteToday: 40, at: now - 30 * min })];
  assert.equal(welcomeBack("browser", before, [note({ device: "phone", kind: "away", wasteToday: 58, at: now - min })], now), "Welcome back. You spent 18 min on time-wasters on your phone while you were away.");
  assert.equal(welcomeBack("browser", before, [note({ device: "phone", wasteToday: 42, at: now - min })], now), null);
});
test("status lines, and anything odd is refused", () => {
  assert.deepEqual(liveLines("browser", [note({ device: "phone", kind: "waste", label: "Instagram", at: now - min }), note({ device: "desktop", kind: "other", at: now - 30 * min })], now), ["Computer · away · 30 min ago", "Phone · Instagram · 1 min ago"]);
  assert.equal(validLive({ ...note({}), device: "toaster" }), null);
  assert.equal(validLive({ ...note({}), label: "x".repeat(200) }), null);
  assert.equal(validLive(note({ score: 140 }))!.score, 100);
});
