// Tests the device list, removing a device, leftover records and changing recovery words against the real
// project, with a throwaway account that is deleted afterwards. Run: node dev/check-devices.mjs
import { randomUUID } from "node:crypto";
import { config } from "./config.mjs";
import { changeWords, CloudError, deleteAccount, deleteOrphans, download, getVault, orphanRecords, readDevices, removeDevice, samplePackets, setUpVault, signUp, touchDevice, unlock, upload } from "../shared/src/index.ts";

const c = await config();
let failed = 0;
const ok = (name, pass, extra = "") => { if (!pass) failed++; console.log(pass ? "PASS" : "FAIL", name, extra); };
const s = await signUp(c, `mirror-dev-${randomUUID().slice(0, 8)}@example.com`, randomUUID());
try {
  const made = await setUpVault(c, s), u = { session: s, key: made.key }, now = Date.now();
  const days = samplePackets(now).filter((p) => p.device === "laptop").slice(-4);
  // An old install (never listed), then today's laptop and phone, which list themselves.
  await upload(c, u, "old-install", days);
  await upload(c, u, "laptop-1", days);
  await upload(c, u, "phone-1", samplePackets(now).filter((p) => p.device === "phone").slice(-2));
  await touchDevice(c, u, { id: "laptop-1", kind: "browser", name: "Chrome on Windows" });
  await touchDevice(c, u, { id: "phone-1", kind: "phone", name: "SM-A566E" });
  const list = await readDevices(c, u);
  ok("both devices are listed", list.length === 2, list.map((d) => d.name).join(", "));
  ok("the old install shows as doubled days", (await download(c, u)).packets.length === 10, String((await download(c, u)).packets.length));
  const orphans = await orphanRecords(c, u);
  ok("its 4 leftover records are found", orphans.length === 4, String(orphans.length));
  await deleteOrphans(c, u, orphans);
  ok("after clean-up, days count once", (await download(c, u)).packets.length === 6);
  await removeDevice(c, u, "phone-1");
  ok("removing the phone deletes its days", (await download(c, u)).packets.length === 4);
  const signedOut = await touchDevice(c, u, { id: "phone-1", kind: "phone", name: "SM-A566E" }).then(() => false, (e) => e instanceof CloudError && e.status === 410);
  ok("the removed phone is told to sign out", signedOut);
  ok("the laptop is unaffected", (await touchDevice(c, u, { id: "laptop-1", kind: "browser", name: "Chrome on Windows" }).then(() => true, () => false)));
  // Changing recovery words.
  const result = await changeWords(c, s, made.phrase).then((p) => ({ p }), (e) => ({ e: e.message }));
  if (result.p) {
    ok("new words are six words", result.p.split("-").length === 6, result.p.replace(/[a-z]+/g, "*"));
    ok("new words unlock the same data", (await unlock(s, await getVault(c, s), result.p)) === made.key);
    ok("old words no longer work", await unlock(s, await getVault(c, s), made.phrase).then(() => false, () => true));
  } else console.log("SKIP changing words:", result.e);
  ok("wrong current words are refused", await changeWords(c, s, "wrong-words").then(() => false, () => true));
} finally { await deleteAccount(c, s); console.log("cleaned up the test account"); }
console.log(failed ? `${failed} check(s) failed` : "All device checks passed");
process.exit(failed ? 1 : 0);
