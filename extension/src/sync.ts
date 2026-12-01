import { CloudError, fresh, publishLive, readLive, touchDevice, upload, type CloudConfig, type DevicePacket, type Live, type Session } from "@mirror/shared";
import { load } from "./store.ts";
import { toPacket } from "./tracker.ts";

declare const __CONFIG__: CloudConfig;
declare const __REPORT_URL__: string;
export const CONFIG = __CONFIG__;
export const REPORT_URL = __REPORT_URL__;

export interface Account { session: Session; key: string; deviceId: string; lastSync: number; error: string; sent: Record<string, string>; failures?: number; lastTry?: number }

/**
 * This browser's id, made once and kept through sign-outs. A new id on every sign-in made re-uploaded days
 * count twice in the report.
 */
async function deviceId(): Promise<string> {
  const { deviceId: id, account } = (await chrome.storage.local.get(["deviceId", "account"])) as { deviceId?: string; account?: Account };
  if (id) return id;
  // Signed in before ids were kept: that id becomes the permanent one.
  const made = account?.deviceId ?? crypto.randomUUID();
  await chrome.storage.local.set({ deviceId: made });
  return made;
}
export { syncDue } from "@mirror/shared";

export async function loadAccount(): Promise<Account | null> {
  return ((await chrome.storage.local.get("account")).account as Account | undefined) ?? null;
}
const save = (a: Account) => chrome.storage.local.set({ account: a });

// One at a time: refresh tokens are single-use, and sign-out must not be undone by a sync in flight.
let queue: Promise<unknown> = Promise.resolve();
function exclusive(fn: () => Promise<void>): Promise<void> {
  const run = queue.then(fn);
  queue = run.catch((e) => console.error(e));
  return run;
}

export const link = (session: Session, key: string) => exclusive(async () => save({ session, key, deviceId: await deviceId(), lastSync: 0, error: "", sent: {} }));
export const unlink = () => exclusive(() => chrome.storage.local.remove("account"));

/** Runs a cloud call with a fresh session, in the same queue as sync so tokens are never refreshed twice. */
function online<T>(fn: (u: { session: Session; key: string }) => Promise<T>): Promise<T | null> {
  return new Promise((done) => {
    void exclusive(async () => {
      const a = await loadAccount();
      if (!a || !CONFIG.url) return done(null);
      try {
        const s = await fresh(CONFIG, a.session);
        if (s !== a.session) { a.session = s; await save(a); }
        done(await fn({ session: s, key: a.key }));
      } catch (e) { console.error(e); done(null); }
    });
  });
}
/** Live status, shared with your other devices. Both do nothing without an account. */
export const shareLive = (live: Live) => online((u) => publishLive(CONFIG, u, live));
export const othersLive = () => online((u) => readLive(CONFIG, u));

export const sync = () => exclusive(async () => {
  const a = await loadAccount();
  if (!a || !CONFIG.url) return;
  try {
    const s = await fresh(CONFIG, a.session);
    if (s !== a.session) { a.session = s; await save(a); }
    const state = await load(), now = Date.now();
    const all = [[state.real, false], [state.demo, true]] as const;
    const todo: { name: string; print: string; packet: DevicePacket }[] = [];
    for (const [track, demo] of all) for (const [date, day] of Object.entries(track?.days ?? {})) {
      const name = `${demo ? "demo" : "real"}:${date}`, print = JSON.stringify(day);
      if (a.sent[name] !== print) todo.push({ name, print, packet: toPacket(date, day, demo, now) });
    }
    await upload(CONFIG, { session: a.session, key: a.key }, a.deviceId, todo.map((t) => t.packet));
    // Listed on the website under "Your devices". Throws if this browser was removed there.
    const platform = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform || "computer";
    await touchDevice(CONFIG, { session: a.session, key: a.key }, { id: a.deviceId, kind: "browser", name: `Chrome on ${platform}` });
    for (const t of todo) a.sent[t.name] = t.print;
    a.lastSync = now;
    a.error = "";
    a.failures = 0;
  } catch (e) {
    // Removed from "Your devices" on the website: sign out here, keeping this browser's own data.
    if (e instanceof CloudError && e.status === 410) { await chrome.storage.local.remove("account"); await chrome.storage.local.set({ removedNotice: e.message }); return; }
    const gone = e instanceof CloudError && [400, 401, 403, 409].includes(e.status);
    a.error = gone ? "Sign out and sign in again." : e instanceof Error ? e.message : "Sync failed.";
    a.failures = (a.failures ?? 0) + 1;
    a.lastTry = Date.now();
  }
  await save(a);
});
