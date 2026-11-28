import * as SecureStore from "expo-secure-store";
import Storage from "expo-sqlite/kv-store";
import { PermissionsAndroid, Platform } from "react-native";
import { toB64, estimateSleep, APPS, PHONE, kindMinutes, dayStart, session, typical, unsteady, usable, type Pose, lastNight, sleepByDay, spec, fresh, keepFuller, phonePackets, phoneWindow, trackPhone, upload, type CloudConfig, type DevicePacket, type Sleep, type Unlocked } from "@mirror/shared";
import { Native } from "./native";
import config from "./config.gen.json";

export const CONFIG: CloudConfig = config;
export interface Account extends Unlocked { deviceId: string }

// Login tokens and the data key sit behind the Android Keystore. Daily totals are in SQLite.
export async function loadAccount(): Promise<Account | null> {
  let a: Account | null = null;
  try { a = JSON.parse((await SecureStore.getItemAsync("account")) ?? "null") as Account | null; } catch { return null; }
  // The background may have refreshed the sign-in while the app was closed. Refresh tokens work once, so take the newer one.
  const bg = a && (JSON.parse(Native.cloudSession() ?? "null") as Account["session"] | null);
  if (a && bg && bg.expiresAt > a.session.expiresAt && bg.userId === a.session.userId) a = { ...a, session: bg };
  // Saving also hands the sign-in to the background, including on phones linked before it needed one.
  if (a) await saveAccount(a);
  return a;
}
/** This phone's id, made once and kept through sign-outs, so re-uploaded days replace themselves instead of counting twice. */
export async function deviceId(): Promise<string> {
  const id = await Storage.getItemAsync("deviceId");
  if (id) return id;
  // Signed in before ids were kept: that id becomes the permanent one.
  let old: string | undefined;
  try { old = (JSON.parse((await SecureStore.getItemAsync("account")) ?? "null") as Account | null)?.deviceId; } catch { /* none */ }
  const made = old ?? toB64(crypto.getRandomValues(new Uint8Array(12)));
  await Storage.setItemAsync("deviceId", made);
  return made;
}
/** Also hands the sign-in to the background service, which keeps the key under the Android Keystore. */
export async function saveAccount(a: Account): Promise<void> {
  await SecureStore.setItemAsync("account", JSON.stringify(a));
  Native.setCloud(JSON.stringify({ url: CONFIG.url, apikey: CONFIG.key, key: a.key, session: a.session }));
}
export async function clearAccount(): Promise<void> {
  Native.clearCloud();
  await SecureStore.deleteItemAsync("account");
}

async function read<T>(key: string, empty: T): Promise<T> {
  try { return JSON.parse((await Storage.getItemAsync(key)) ?? "") as T; } catch { return empty; }
}
export const loadDays = () => read<DevicePacket[]>("days", []);

export const loadSleep = () => read<Record<string, Sleep>>("sleep", {});
/** Null clears a typed-in night. */
export async function typeSleep(min: number | null): Promise<void> {
  const s = await loadSleep(), key = lastNight(Date.now());
  if (min === null) delete s[key]; else s[key] = { min, from: "you" };
  await Storage.setItemAsync("sleep", JSON.stringify(s));
}
/** Whether to use a watch's sleep from Health Connect instead of Mirror's own estimate. Off unless you turn it on. */
export const useWatch = async () => (await Storage.getItemAsync("useWatch")) === "1";
export const setUseWatch = (on: boolean) => Storage.setItemAsync("useWatch", on ? "1" : "0");

async function readSleep(now: number): Promise<{ sleep: Record<string, Sleep>; problem: string }> {
  const saved = await loadSleep(), sleep: Record<string, Sleep> = {};
  let problem = "";
  // Mirror's own estimate, from the last ten days of screen-on and screen-off events.
  if (Native.hasUsageAccess()) try {
    const screen = await Native.screen(now - 10 * 86400000, now);
    // Android keeps about a week of screen events. Start where the record really starts, so nights
    // before it aren't mistaken for nights with the screen off.
    if (screen.length) for (const [date, n] of Object.entries(estimateSleep(screen, screen[0]!.start, now))) sleep[date] = { from: "phone", ...n };
  } catch { problem = "Couldn't read when the screen was on."; }
  // A watch, if you chose to use one.
  if ((await useWatch()) && Native.sleepAllowed()) try {
    for (const [date, n] of Object.entries(sleepByDay(await Native.sleep(now - 30 * 86400000, now)))) sleep[date] = { min: n.min, from: "health", source: n.source };
  } catch { problem = "Health Connect couldn't be read just now."; }
  // Your own corrections win.
  for (const [date, n] of Object.entries(saved)) if (n.from === "you") sleep[date] = n;
  await Storage.setItemAsync("sleep", JSON.stringify(sleep));
  return { sleep, problem };
}
export const askSleep = () => PermissionsAndroid.request("android.permission.health.READ_SLEEP" as Parameters<typeof PermissionsAndroid.request>[0]);

/** Kept on this phone only. */
export interface Sitting { base: Pose | null; log: { at: number; slouch: number; lean: number }[] }
export const loadSitting = () => read<Sitting>("sitting", { base: null, log: [] });
/** Saves a good-posture baseline, or a check against it. */
export async function saveSitting(kind: "base" | "check", poses: (Pose | null)[]): Promise<Sitting> {
  const s = await loadSitting(), ok = poses.flatMap((p) => (p ? [p] : [])), unclear = new Error("Mirror couldn't see both ears clearly. Face the phone, with more light.");
  if (kind === "base") { const problem = unsteady(ok); if (problem) throw new Error(problem.replace("the screen", "the phone")); s.base = typical(ok); }
  else {
    const r = s.base && usable(s.base) ? session(poses, s.base) : null;
    if (!r) throw unclear;
    s.log = [...s.log, { at: Date.now(), ...r }].slice(-30);
  }
  await Storage.setItemAsync("sitting", JSON.stringify(s));
  return s;
}

/** Recounts the last three days from Android's usage log. App names are dropped here. */
export async function measure(): Promise<{ days: DevicePacket[]; sleep: Record<string, Sleep>; problem: string; kinds: { study: number; waste: number } | null }> {
  const stored = await loadDays(), now = Date.now(), { sleep, problem } = await readSleep(now);
  const join = (days: DevicePacket[]) => days.map((d) => ({ ...d, sleepMin: sleep[d.date]?.min ?? null }));
  if (!Native.hasUsageAccess()) return { days: join(stored), sleep, problem, kinds: null };
  const from = phoneWindow(now, 3);
  const spans = await Native.usage(from, now), track = trackPhone(spans, from, now);
  const days = join(keepFuller(stored, phonePackets(track, now), now));
  await Storage.setItemAsync("days", JSON.stringify(days));
  return { days, sleep, problem, kinds: kindMinutes(spans, dayStart(now), now) };
}

/** Uploads changed days and returns the account with its current session. */
export async function sync(account: Account, days: DevicePacket[]): Promise<Account> {
  const session = await fresh(CONFIG, account.session);
  const a = { ...account, session };
  if (session !== account.session) await saveAccount(a);
  const sent = await read<Record<string, string>>("sent", {});
  const print = (p: DevicePacket) => `${a.deviceId}:${JSON.stringify({ ...p, generatedAt: 0 })}`;
  const todo = days.filter((p) => sent[p.date] !== print(p));
  await upload(CONFIG, a, a.deviceId, todo);
  for (const p of todo) sent[p.date] = print(p);
  await Storage.setItemAsync("sent", JSON.stringify(sent));
  return a;
}

/** Starts live nudges, or restarts them with current settings. Returns false if notifications are refused. */
export async function watch(): Promise<boolean> {
  const ok = Number(Platform.Version) < 33 || (await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS!)) === "granted";
  if (ok) await Native.startWatch(JSON.stringify({ spec, apps: APPS, phone: PHONE }));
  return ok;
}

export async function wipe(): Promise<void> {
  await Native.stopWatch(true);
  await clearAccount();
  await Storage.clearAsync();
}
