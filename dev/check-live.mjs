// Tests live status against the real project with a throwaway account, then deletes it.
// Run: node dev/check-live.mjs
import { randomUUID } from "node:crypto";
import { config } from "./config.mjs";
import { crossContext, deleteAccount, download, liveLines, publishLive, readLive, samplePackets, setUpVault, signUp, upload } from "../shared/src/index.ts";

const c = await config();
let failed = 0;
const ok = (name, pass, extra = "") => { if (!pass) failed++; console.log(pass ? "PASS" : "FAIL", name, extra); };
const s = await signUp(c, `mirror-live-${randomUUID().slice(0, 8)}@example.com`, randomUUID());
try {
  const { key } = await setUpVault(c, s), u = { session: s, key }, now = Date.now();
  await upload(c, u, "laptop-1", samplePackets(now).filter((p) => p.device === "laptop").slice(0, 3));
  await publishLive(c, u, { live: 1, device: "browser", kind: "study", label: "Learning on YouTube (Education)", score: 12, wasteToday: 5, at: now - 2 * 60000 });
  await publishLive(c, u, { live: 1, device: "phone", kind: "waste", label: "Instagram", score: 64, wasteToday: 40, at: now });
  const notes = await readLive(c, u);
  ok("both devices' live notes read back", notes.length === 2, String(notes.length));
  ok("the phone learns the laptop was studying", crossContext("phone", notes, now)?.startsWith("You were studying on your laptop 2 min ago") ?? false, crossContext("phone", notes, now) ?? "");
  ok("status lines", liveLines("desktop", notes, now).join(" | ") === "Laptop · Learning on YouTube (Education) · 2 min ago | Phone · Instagram · just now", liveLines("desktop", notes, now).join(" | "));
  await publishLive(c, u, { live: 1, device: "phone", kind: "away", label: "", score: 0, wasteToday: 41, at: now + 1000 });
  const again = await readLive(c, u);
  ok("a new note replaces the old one, not adds to it", again.length === 2 && again.find((n) => n.device === "phone")?.kind === "away");
  const d = await download(c, u);
  ok("daily records are unaffected and live notes aren't counted as broken", d.packets.length === 3 && d.unreadable === 0, `${d.packets.length} packets, ${d.unreadable} unreadable`);
} finally { await deleteAccount(c, s); console.log("cleaned up the test account"); }
console.log(failed ? `${failed} check(s) failed` : "All live checks passed");
process.exit(failed ? 1 : 0);
