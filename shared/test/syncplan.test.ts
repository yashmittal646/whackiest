import test from "node:test";
import assert from "node:assert/strict";
import { syncDue } from "@mirror/shared";

const m = 60000, now = 100 * 60 * m;
test("every five minutes when things work", () => {
  assert.equal(syncDue({ lastSync: now - 4 * m }, now), false);
  assert.equal(syncDue({ lastSync: now - 5 * m }, now), true);
});
test("after failures it waits longer each time, at most 30 minutes", () => {
  // failures → minutes to wait: 1 → 1, 2 → 2, 3 → 4, 4 → 8, 5 → 16, then 30 at most.
  for (const [failures, wait] of [[1, 1], [2, 2], [3, 4], [4, 8], [5, 16], [6, 30], [8, 30]] as const)
    assert.equal(syncDue({ lastSync: 0, failures, lastTry: now - wait * m }, now), true, `${failures} failures`);
  assert.equal(syncDue({ lastSync: 0, failures: 3, lastTry: now - 3 * m }, now), false);
  assert.equal(syncDue({ lastSync: 0, failures: 9, lastTry: now - 29 * m }, now), false);
});

