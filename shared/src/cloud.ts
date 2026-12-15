// The ONLY file in Mirror allowed to use the network. The build fails on any other.
import { validatePacket, type DevicePacket } from "./packet.ts";
import { createVault, newPhrase, openRecord, openVault, recordId, rewrapVault, sealRecord, STRONG_WORDS, type Vault } from "./vault.ts";
import { PLACES, validLive, type Live, type Place } from "./live.ts";
import { dayKey } from "./time.ts";
import { phoneUpdate, type PhoneUpdate } from "./update.ts";

export interface CloudConfig { url: string; key: string }
export interface Session { access: string; refresh: string; expiresAt: number; userId: string; email: string }
export interface Unlocked { session: Session; key: string }

export class CloudError extends Error {
  status: number;
  constructor(message: string, status: number) { super(message); this.status = status; }
}

async function call(c: CloudConfig, path: string, o: { method?: string; token?: string; body?: unknown; prefer?: string } = {}): Promise<unknown> {
  let r: Response;
  try {
    r = await fetch(c.url + path, {
      method: o.method ?? "GET", credentials: "omit", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(20_000),
      headers: { apikey: c.key, ...(o.token ? { authorization: `Bearer ${o.token}` } : {}), "content-type": "application/json", ...(o.prefer ? { prefer: o.prefer } : {}) },
      ...(o.body === undefined ? {} : { body: JSON.stringify(o.body) }),
    });
  } catch { throw new CloudError("Could not reach the sync server.", 0); }
  const text = await r.text();
  let data: unknown = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
  if (!r.ok) {
    const e = (data ?? {}) as Record<string, unknown>;
    const message = String(e.msg ?? e.error_description ?? e.message ?? `Server error ${r.status}`);
    // Sign-in before clicking the link in the confirmation email.
    if (/email not confirmed/i.test(message) || e.error_code === "email_not_confirmed") throw new CloudError("Confirm your email first: open the link we sent you, then sign in.", r.status);
    throw new CloudError(message, r.status);
  }
  return data;
}

function toSession(x: unknown): Session {
  const a = x as { access_token?: string; refresh_token?: string; expires_in?: number; user?: { id: string; email?: string } } | null;
  if (!a?.access_token || !a.refresh_token || !a.user) throw new CloudError("Check your email to confirm the account, then sign in.", 0);
  return { access: a.access_token, refresh: a.refresh_token, expiresAt: Date.now() + (a.expires_in ?? 3600) * 1000, userId: a.user.id, email: a.user.email ?? "" };
}

export const signUp = async (c: CloudConfig, email: string, password: string) => toSession(await call(c, "/auth/v1/signup", { method: "POST", body: { email, password } }));
export const signIn = async (c: CloudConfig, email: string, password: string) => toSession(await call(c, "/auth/v1/token?grant_type=password", { method: "POST", body: { email, password } }));
export const signOut = (c: CloudConfig, s: Session) => call(c, "/auth/v1/logout?scope=local", { method: "POST", token: s.access });
/** Refresh tokens are single-use: store the result before doing anything else. */
export async function fresh(c: CloudConfig, s: Session): Promise<Session> {
  if (s.expiresAt - Date.now() > 60_000) return s;
  return toSession(await call(c, "/auth/v1/token?grant_type=refresh_token", { method: "POST", body: { refresh_token: s.refresh } }));
}
export const deleteAccount = (c: CloudConfig, s: Session) => call(c, "/rest/v1/rpc/delete_me", { method: "POST", token: s.access, body: {} });

export async function getVault(c: CloudConfig, s: Session): Promise<Vault | null> {
  const rows = (await call(c, "/rest/v1/vaults?select=salt,iterations,wrapped", { token: s.access })) as Vault[];
  return rows[0] ?? null;
}
/** First device only. A second device racing this gets a conflict instead of overwriting the key. */
export async function setUpVault(c: CloudConfig, s: Session): Promise<{ phrase: string; key: string }> {
  const phrase = newPhrase();
  const { vault, key } = await createVault(s.userId, phrase);
  await call(c, "/rest/v1/vaults", { method: "POST", token: s.access, body: { user_id: s.userId, ...vault } });
  return { phrase, key };
}
export const unlock = (s: Session, v: Vault, phrase: string) => openVault(s.userId, v, phrase);

/**
 * Replaces your recovery words. Proves the old words first, then locks the same data key with six new words.
 * Your other devices keep working; the new words are only needed to add a device. Needs the vault update rule
 * in supabase/schema.sql.
 */
export async function changeWords(c: CloudConfig, s: Session, oldWords: string): Promise<string> {
  const v = await getVault(c, s);
  if (!v) throw new CloudError("This account has no recovery words yet.", 404);
  const key = await openVault(s.userId, v, oldWords);
  const phrase = newPhrase(STRONG_WORDS), next = await rewrapVault(s.userId, key, phrase);
  try {
    const rows = (await call(c, `/rest/v1/vaults?user_id=eq.${s.userId}`, { method: "PATCH", token: s.access, body: next, prefer: "return=representation" })) as unknown[];
    if (!rows.length) throw new CloudError("blocked", 403);
  } catch (e) {
    if (e instanceof CloudError && (e.status === 401 || e.status === 403)) throw new CloudError("The server doesn't allow changing words yet. Run the latest supabase/schema.sql in Supabase first.", e.status);
    throw e;
  }
  // Check the server now holds what we sent, and it opens with the new words, before showing them.
  const saved = await getVault(c, s);
  if (!saved || (await openVault(s.userId, saved, phrase)) !== key) throw new CloudError("The new words didn't save. Your old words still work.", 500);
  return phrase;
}

export async function upload(c: CloudConfig, u: Unlocked, deviceId: string, packets: DevicePacket[]): Promise<void> {
  if (!packets.length) return;
  const body = await Promise.all(packets.map(async (p) => {
    const id = await recordId(u.key, `${deviceId}:${p.demo ? "demo" : "real"}:${p.date}`);
    return { user_id: u.session.userId, id, data: await sealRecord(u.key, u.session.userId, id, p) };
  }));
  await call(c, "/rest/v1/records?on_conflict=user_id,id", { method: "POST", token: u.session.access, body, prefer: "resolution=merge-duplicates,return=minimal" });
}

// ---- Your devices ---------------------------------------------------------------------------------
/** One entry per install. `removed` means it was taken off the account and must sign itself out. */
export interface Device { id: string; kind: Place; name: string; first: number; last: number; removed?: number }
const devicesSlot = (key: string) => recordId(key, "devices");
const dayRecord = (key: string, deviceId: string, date: string, demo: boolean) => recordId(key, `${deviceId}:${demo ? "demo" : "real"}:${date}`);

export async function readDevices(c: CloudConfig, u: Unlocked): Promise<Device[]> {
  const id = await devicesSlot(u.key);
  const rows = (await call(c, `/rest/v1/records?select=id,data&id=eq.${id}`, { token: u.session.access })) as { id: string; data: string }[];
  if (!rows[0]) return [];
  try {
    const v = (await openRecord(u.key, u.session.userId, id, rows[0].data)) as { devices?: Device[] };
    return (v.devices ?? []).filter((d) => typeof d.id === "string" && PLACES.includes(d.kind) && typeof d.name === "string").slice(0, 50);
  } catch { return []; }
}
async function writeDevices(c: CloudConfig, u: Unlocked, devices: Device[]): Promise<void> {
  const id = await devicesSlot(u.key);
  await call(c, "/rest/v1/records?on_conflict=user_id,id", { method: "POST", token: u.session.access, body: [{ user_id: u.session.userId, id, data: await sealRecord(u.key, u.session.userId, id, { devices }) }], prefer: "resolution=merge-duplicates,return=minimal" });
}
export const REMOVED = "This device was removed from your account. Sign in again to add it back.";

/** Called on every sync: adds or updates this device. Throws (status 410) if it was removed. */
export async function touchDevice(c: CloudConfig, u: Unlocked, me: { id: string; kind: Place; name: string }): Promise<void> {
  const all = await readDevices(c, u), now = Date.now(), mine = all.find((d) => d.id === me.id);
  if (mine?.removed) throw new CloudError(REMOVED, 410);
  // Only rewrite when something changed or an hour has passed, to keep syncs light.
  if (mine && mine.name === me.name && now - mine.last < 3600000) return;
  const next = mine ? all.map((d) => (d.id === me.id ? { ...d, name: me.name, last: now } : d)) : [...all, { ...me, first: now, last: now }];
  await writeDevices(c, u, next);
}

async function deleteRecords(c: CloudConfig, u: Unlocked, ids: string[]): Promise<void> {
  for (let i = 0; i < ids.length; i += 100) await call(c, `/rest/v1/records?id=in.(${ids.slice(i, i + 100).join(",")})`, { method: "DELETE", token: u.session.access, prefer: "return=minimal" });
}
const days = (from: number, to: number) => { const out: string[] = []; for (let t = from - 86400000; t <= to + 86400000; t += 86400000) out.push(dayKey(t)); return [...new Set(out)]; };

/** Takes a device off the account: deletes every day it uploaded, and marks it removed so it signs itself out. */
export async function removeDevice(c: CloudConfig, u: Unlocked, deviceId: string): Promise<void> {
  const all = await readDevices(c, u), d = all.find((x) => x.id === deviceId);
  if (!d) return;
  const ids = await Promise.all(days(d.first - 60 * 86400000, d.last).flatMap((date) => [dayRecord(u.key, d.id, date, false), dayRecord(u.key, d.id, date, true)]));
  await deleteRecords(c, u, ids);
  await writeDevices(c, u, all.map((x) => (x.id === deviceId ? { ...x, removed: Date.now() } : x)));
}

/**
 * Records that belong to no listed device: left behind by installs from before device ids were kept, which made
 * days count twice. Only meaningful once every device you still use has synced at least once since then.
 */
export async function orphanRecords(c: CloudConfig, u: Unlocked): Promise<string[]> {
  const listed = (await readDevices(c, u)).filter((d) => !d.removed);
  const known = new Set([await devicesSlot(u.key), ...(await Promise.all(PLACES.map((p) => liveId(u.key, p))))]);
  const span = days(Date.now() - 120 * 86400000, Date.now());
  for (const d of listed) for (const date of span) { known.add(await dayRecord(u.key, d.id, date, false)); known.add(await dayRecord(u.key, d.id, date, true)); }
  const out: string[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const rows = (await call(c, `/rest/v1/records?select=id&order=id&limit=${PAGE}&offset=${offset}`, { token: u.session.access })) as { id: string }[];
    for (const r of rows) if (!known.has(r.id)) out.push(r.id);
    if (rows.length < PAGE) return out;
  }
}
export const deleteOrphans = (c: CloudConfig, u: Unlocked, ids: string[]) => deleteRecords(c, u, ids);

/** The fixed slot where each kind of device keeps its live note. Meaningless to the server, like every record id. */
export const liveId = (key: string, place: Place) => recordId(key, `live:${place}`);

/** Publishes this device's "what I'm doing now". Overwrites its own previous note. */
export async function publishLive(c: CloudConfig, u: Unlocked, live: Live): Promise<void> {
  const id = await liveId(u.key, live.device);
  await call(c, "/rest/v1/records?on_conflict=user_id,id", { method: "POST", token: u.session.access, body: [{ user_id: u.session.userId, id, data: await sealRecord(u.key, u.session.userId, id, live) }], prefer: "resolution=merge-duplicates,return=minimal" });
}

/** Every device's latest live note. Missing or unreadable notes are left out. */
export async function readLive(c: CloudConfig, u: Unlocked): Promise<Live[]> {
  const ids = await Promise.all(PLACES.map((p) => liveId(u.key, p)));
  const rows = (await call(c, `/rest/v1/records?select=id,data&id=in.(${ids.join(",")})`, { token: u.session.access })) as { id: string; data: string }[];
  const out: Live[] = [];
  for (const r of rows) { try { const l = validLive(await openRecord(u.key, u.session.userId, r.id, r.data)); if (l) out.push(l); } catch { /* not ours to read */ } }
  return out;
}

const PAGE = 500;
export interface Download { packets: DevicePacket[]; unreadable: number; sample: string | null }
export async function download(c: CloudConfig, u: Unlocked): Promise<Download> {
  const out: Download = { packets: [], unreadable: 0, sample: null }, live = new Set([...(await Promise.all(PLACES.map((p) => liveId(u.key, p)))), await devicesSlot(u.key)]);
  for (let offset = 0; ; offset += PAGE) {
    const rows = (await call(c, `/rest/v1/records?select=id,data&order=id&limit=${PAGE}&offset=${offset}`, { token: u.session.access })) as { id: string; data: string }[];
    for (const r of rows) {
      if (live.has(r.id)) continue; // live notes, not daily records
      out.sample ??= r.data;
      try {
        const v = validatePacket(await openRecord(u.key, u.session.userId, r.id, r.data));
        if (v.ok) out.packets.push(v.packet); else out.unreadable++;
      } catch { out.unreadable++; }
    }
    if (rows.length < PAGE) return out;
  }
}

// Weekly report: the phone uploads the finished PDF under a one-time code; the WhatsApp bot (supabase/functions/whatsapp)
// sends it to whoever messages that code, then deletes it. Nobody can read or list the bucket except the bot.
const CODE_LETTERS = "ABCDEFGHJKMNPQRSTVWXYZ23456789";
export function reportCode(): string {
  const out: string[] = [];
  while (out.length < 8) for (const b of crypto.getRandomValues(new Uint8Array(16))) if (b < 240 && out.length < 8) out.push(CODE_LETTERS[b % 30]!);
  return `${out.slice(0, 4).join("")}-${out.slice(4).join("")}`;
}
export const REPORT_MAX = 2 * 1024 * 1024;
export async function uploadReport(c: CloudConfig, u: Unlocked, pdf: Uint8Array): Promise<string> {
  if (pdf.byteLength > REPORT_MAX) throw new CloudError("The report is too large.", 0);
  const code = reportCode();
  let r: Response;
  try {
    r = await fetch(`${c.url}/storage/v1/object/reports/${code.replace("-", "")}.pdf`, {
      method: "POST", credentials: "omit", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(30_000),
      headers: { apikey: c.key, authorization: `Bearer ${u.session.access}`, "content-type": "application/pdf", "x-upsert": "false" },
      body: pdf as BodyInit,
    });
  } catch { throw new CloudError("Could not reach the sync server.", 0); }
  if (!r.ok) {
    const text = await r.text();
    // The storage policy allows one upload per person every 10 minutes (supabase/schema.sql).
    if (/row-level security/i.test(text)) throw new CloudError("You can send one report every 10 minutes. Try again in a few minutes.", r.status);
    throw new CloudError(`Could not upload the report (server error ${r.status}).`, r.status);
  }
  return code;
}

/** The latest GitHub release, for the phone's "update available" card. Carries no user data: no account, no cookies. */
export async function latestPhoneUpdate(current: string): Promise<PhoneUpdate | null> {
  try {
    const r = await fetch("https://api.github.com/repos/yashmittal646/whackiest/releases/latest", {
      credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(10_000), headers: { accept: "application/vnd.github+json" },
    });
    return r.ok ? phoneUpdate(current, await r.json()) : null;
  } catch { return null; }
}
