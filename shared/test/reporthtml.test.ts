import test from "node:test";
import assert from "node:assert/strict";
import { reportHtml, type WeekModel } from "@mirror/shared";

const fonts = { anybody: "AAAA", schibsted: "BBBB" };
const full: WeekModel = {
  from: "2026-12-07", to: "2026-12-13",
  study: { min: 700, vs: "+18% on your usual", trend: [500, 560, 600, 700] }, waste: { min: 312, vs: "-9% on your usual", trend: [350, 340, 330, 312] }, sleep: { min: 412, vs: "about your usual", trend: null },
  check: { title: "Phone down by 23:00", done: 4, of: 7 },
  days: Array.from({ length: 7 }, (_, i) => ({ date: `2026-12-${String(7 + i).padStart(2, "0")}`, study: 60 + i * 10, waste: 40, known: i !== 2 })),
  best: "2026-12-12", hardest: { date: "2026-12-10", waste: 95 },
  screen: { min: 1860, wastedPct: 17 }, devices: { phonePct: 72, days: 5 }, kinds: [{ kind: "shortVideo", pct: 45 }, { kind: "social", pct: 55 }],
  worstHours: "23:00–01:00",
  nights: [{ date: "2026-12-07", min: 460 }, { date: "2026-12-08", min: 370 }], bed: "00:40", wake: "07:35",
  phoneNight: { pickups: 86, first: "07:10", last: "01:20" }, sleepCost: "After 3 nights with 20+ min on time-wasters past 23:00, you slept 1h 10m less. An association, not proof.",
  slouchPct: 31, breaks: 9, blinks: 14, nudges: { shown: 14, back: 6 }, bestLine: { text: "<b>Was it worth it?</b>", worked: 3, shown: 4 },
  next: { id: "phoneDown23", title: "Phone down by 23:00", why: "Late phone use showed up on 3 nights this week.", week: "2026-12-14" },
};

test("four A4 pages with their headlines and numbers", () => {
  const h = reportHtml(full, fonts);
  assert.equal(h.match(/<section class="page"/g)?.length, 4);
  for (const s of ["Your<br>week", "Day by day", "Your nights", "How you<br>held up", "11h 40m", "week of 7–13 Dec", "4 of 7 nights ✓", "Phone 72% of wasted time", "Short videos 45%", "86 pickups a day", "31%", "6 of 14"]) assert.ok(h.includes(s), s);
  assert.ok(h.includes('<span class="up">+18% on your usual</span>'), "more study is the good direction");
  assert.ok(h.includes('<span class="up">−9% on your usual</span>'), "less time-wasting too");
});
test("text is escaped, and nothing is loaded from the network", () => {
  const h = reportHtml(full, fonts);
  assert.ok(h.includes("&#60;b&#62;Was it worth it?&#60;/b&#62;"));
  assert.ok(!/https?:/.test(h));
});
test("blocks with no data are left out", () => {
  const h = reportHtml({ ...full, check: null, sleep: null, slouchPct: null, breaks: null, blinks: null, nudges: null, bestLine: null, devices: null, kinds: null, screen: null, nights: [], phoneNight: null, sleepCost: null, worstHours: null }, fonts);
  for (const s of ["Last week's challenge", "sleep a night", "slouching", "breaks from the desk", "Words that worked", "wasted time", "pickups", "What costs you sleep", "Most time-wasting", "class=\"box\""]) assert.ok(!h.includes(s), s);
  assert.ok(h.includes("No posture checks or nudges this week."));
  assert.ok(h.includes("No nights measured this week."));
});
