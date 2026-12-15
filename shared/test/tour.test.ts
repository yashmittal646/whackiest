import { test } from "node:test";
import assert from "node:assert/strict";
import { tourCards, TOUR_DONE } from "../src/tour.ts";

test("six cards, same titles on every device", () => {
  for (const d of ["phone", "browser", "desktop"] as const) assert.deepEqual(tourCards(d).map((c) => c.title), ["Mirror watches the clock, not you", "A nudge looks like this", "Breaks are yours", "Games and films", "Studying from books?", "Private by design"]);
  assert.equal(TOUR_DONE, "Start using Mirror");
});
test("the close line fits the device and nothing is left unfilled", () => {
  assert.match(tourCards("phone")[1]!.text, /Close: it sends you to the home screen\./);
  assert.match(tourCards("browser")[1]!.text, /Close: it closes the tab\./);
  assert.match(tourCards("desktop")[1]!.text, /Close: it closes the window \(browsers are minimised\)\./);
  for (const d of ["phone", "browser", "desktop"] as const) for (const c of tourCards(d)) assert.doesNotMatch(c.title + c.text, /[{}]/);
});
