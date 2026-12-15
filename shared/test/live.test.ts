import test from "node:test";
import assert from "node:assert/strict";
import { crossContext, liveLines, validLive, welcomeBack, type Live } from "@mirror/shared";

const now = new Date(2026, 10, 28, 23, 30).getTime(), min = 60000;
const note = (o: Partial<Live>): Live => ({ live: 1, device: "browser", kind: "other", label: "", score: 0, wasteToday: 0, at: now, ...o });

test("a lecture on the laptop, then Instagram on the phone", () => {
  const all = [note({ device: "browser", kind: "study", label: "Learning on YouTube (Education)", at: now - 2 * min }), note({ device: "phone", kind: "waste", label: "Instagram" })];
  assert.equal(crossContext("phone", all, now), "You were studying on your laptop 2 min ago (Learning on YouTube).");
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

test("nudges are shared across devices, and the daily limit is said once, on all devices together", async () => {
  const { nudgedElsewhere, limitReached, validLive } = await import("@mirror/shared");
  const now = new Date(2026, 11, 3, 15).getTime(), day = "2026-12-03";
  const phone = validLive({ live: 1, device: "phone", kind: "waste", label: "Instagram", score: 0, wasteToday: 40, at: now - 60000, nudgedAt: now - 60000 })!;
  assert.equal(nudgedElsewhere("desktop", [phone], now), true);
  assert.equal(nudgedElsewhere("desktop", [phone], now + 3 * 60000), false);
  assert.equal(nudgedElsewhere("phone", [phone], now), false, "your own nudge doesn't count");
  assert.equal(limitReached("desktop", [phone], 10, 60, day, undefined), null, "50 of 60");
  assert.match(limitReached("desktop", [phone], 25, 60, day, undefined)!.text, /1 h 05 min on time-wasters today/);
  assert.equal(limitReached("desktop", [phone], 25, 60, day, day), null, "said today already");
  assert.equal(limitReached("desktop", [{ ...phone, limitDay: day }], 25, 60, day, undefined), null, "another device said it");
});

test("study across devices, and a camera on the laptop keeps study counting", async () => {
  const { allToday, deskSeen, dayKey } = await import("@mirror/shared");
  const now = Date.now(), day = dayKey(now), y = now - 26 * 3600000;
  const n = (device: "browser" | "desktop" | "phone", at: number, extra = {}) => ({ live: 1 as const, device, kind: "other" as const, label: "", score: 0, wasteToday: 5, at, ...extra });
  const all = [n("browser", now, { studyToday: 77, seenAt: now - 60000 }), n("phone", now, { studyToday: 10, seenAt: now }), n("desktop", y, { studyToday: 300 })];
  assert.equal(allToday("desktop", all, 225, day, "studyToday"), 312);
  assert.equal(allToday("desktop", all, 0, day, "wasteToday"), 10);
  assert.equal(deskSeen("desktop", all, 0), now - 60000);
  assert.equal(deskSeen("browser", all, 5), 5);
});

test("a nudge dated far ahead (a fast clock) does not hold other devices back", async () => {
  const { nudgedElsewhere } = await import("@mirror/shared");
  const now = Date.now();
  assert.equal(nudgedElsewhere("phone", [note({ device: "browser", nudgedAt: now - 60000 })], now), true);
  assert.equal(nudgedElsewhere("phone", [note({ device: "browser", nudgedAt: now + 10 * 60000 })], now), false);
});
