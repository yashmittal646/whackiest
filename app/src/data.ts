import * as SecureStore from "expo-secure-store";
import Storage from "expo-sqlite/kv-store";
import { PermissionsAndroid, Platform } from "react-native";
import { offWords, freeStretches, type OffState, type OffNote, baseApp, allToday, validLive, type Live, NUDGE_LINES, phoneActivity, type AppRules, addFace, dayKey, newTrack, toPacket, type FaceState, type Span, type Track, CloudError, touchDevice, toB64, estimateSleep, APPS, PHONE, kindMinutes, dayStart, session, typical, unsteady, usable, type Pose, lastNight, sleepByDay, spec, fresh, keepFuller, phonePackets, phoneWindow, trackPhone, upload, type CloudConfig, type DevicePacket, type Sleep, type Unlocked } from "@mirror/shared";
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
/** more: extra good postures (up to 4); checks use whichever fits best. */
export interface Sitting { base: Pose | null; more?: Pose[]; log: { at: number; slouch: number; lean: number }[] }
export const loadSitting = () => read<Sitting>("sitting", { base: null, log: [] });
/** "I'm sitting fine": the pose from a nudged check joins your good postures (up to 5). */
export async function saveMorePose(p: Pose): Promise<void> {
  const s = await loadSitting();
  if (!s.base || !usable(p)) return;
  s.more = [...(s.more ?? []), p].slice(-4);
  await Storage.setItemAsync("sitting", JSON.stringify(s));
}
/** Saves a good-posture baseline, or a check against it. */
export async function saveSitting(kind: "base" | "add" | "check", poses: (Pose | null)[]): Promise<Sitting> {
  const s = await loadSitting(), ok = poses.flatMap((p) => (p ? [p] : [])), unclear = new Error("Mirror couldn't see both ears clearly. Face the phone, with more light.");
  if (kind !== "check") {
    const problem = unsteady(ok); if (problem) throw new Error(problem.replace("the screen", "the phone"));
    if (kind === "add" && s.base) s.more = [...(s.more ?? []), typical(ok)!].slice(-4); else { s.base = typical(ok); s.more = []; }
    await Storage.removeItem("coach");
  }
  else {
    const r = s.base && usable(s.base) ? session(poses, [s.base, ...(s.more ?? [])]) : null;
    if (!r) throw unclear;
    s.log = [...s.log, { at: Date.now(), ...r }].slice(-30);
  }
  await Storage.setItemAsync("sitting", JSON.stringify(s));
  return s;
}

/**
 * Eyes-and-face results per day on this phone (counts only), joined into the day's record when it syncs.
 * `blinks` is blinks a minute when the check measured them.
 */
export async function recordFace(state: FaceState, blinks: number | null, now = Date.now()): Promise<void> {
  let t = await read<Track>("faceTrack", newTrack());
  t = addFace(t, now, state);
  if (blinks !== null) { const d = t.days[dayKey(now)]!; d.blinkSum = (d.blinkSum ?? 0) + blinks; d.blinkChecks = (d.blinkChecks ?? 0) + 1; }
  for (const old of Object.keys(t.days).sort().slice(0, -60)) delete t.days[old];
  await Storage.setItemAsync("faceTrack", JSON.stringify({ ...t, days: t.days }));
}

/** Adds what the usage log alone can't give: pickups, first and last use, nudge results and face checks. */
async function enrich(days: DevicePacket[], spans: Span[], from: number, now: number): Promise<DevicePacket[]> {
  // Pickups are unlocks. Phones without a lock screen have none, so then screen-ons a minute or more apart count.
  const unlocks = await Native.unlocks(from, now).catch(() => [] as number[]);
  const screens = unlocks.length ? [] : (await Native.screen(from, now).catch(() => [])).filter((s, i, all) => i === 0 || s.start - all[i - 1]!.end >= 60000);
  let nudges: Record<string, [number, number]> = {};
  try { nudges = JSON.parse(Native.nudgeLog()) as Record<string, [number, number]>; } catch { /* none yet */ }
  const face = (await read<Track>("faceTrack", newTrack())).days, off = offDays();
  return days.map((p) => {
    const start = dayStart(new Date(`${p.date}T12:00:00`).getTime()), end = start + 86400000;
    const inDay = spans.filter((s) => s.end > start && s.start < end && s.end - s.start >= 5000);
    if (start < from) return p; // the log no longer reaches back this far: keep what was stored
    const mins = (t: number) => Math.max(0, Math.min(1439, Math.floor((t - start) / 60000)));
    const f = face[p.date], n = nudges[p.date];
    const fromFace = f ? toPacket(p.date, { ...f, screenMin: 0, doomMin: 0, lateNightMin: 0, lateDoomMin: 0, hourlyDoom: new Array<number>(24).fill(0), switches: 0, nudges: 0 }, false, now, "phone") : null;
    return {
      ...p,
      pickups: unlocks.length ? unlocks.filter((t) => t >= start && t < end).length : screens.filter((s) => s.start >= start && s.start < end).length,
      firstUse: inDay.length ? mins(Math.max(start, Math.min(...inDay.map((s) => s.start)))) : null,
      lastUse: inDay.length ? mins(Math.min(end - 1, Math.max(...inDay.map((s) => s.end)))) : null,
      nudges: n ? n[0] : 0, nudgeBack: n ? Math.min(n[1], n[0]) : 0,
      // Off-screen study credited on this phone counts as study (the split stays on the phone).
      studyMin: off[p.date] ? Math.min(1440, (p.studyMin ?? 0) + off[p.date]!) : p.studyMin,
      face: fromFace?.face ?? null,
      blinkPerMin: fromFace?.blinkPerMin ?? p.blinkPerMin,
      // Posture from the camera checks on this phone, when there were any.
      postureNudges: fromFace?.postureNudges ?? null,
      slouchMin: fromFace?.slouchMin ?? p.slouchMin, presenceMin: fromFace?.presenceMin ?? p.presenceMin, breaks: fromFace?.breaks ?? p.breaks,
    };
  });
}

/** Recounts the last three days from Android's usage log. App names are dropped here. */
/** Study and time-waste minutes on this phone today, by clock hour. Kept on the phone (not in packets). */
export type DayBandData = { study: number[]; waste: number[] };
export async function measure(): Promise<{ days: DevicePacket[]; sleep: Record<string, Sleep>; problem: string; kinds: { study: number; waste: number; all?: boolean } | null; band?: DayBandData }> {
  const stored = await loadDays(), now = Date.now(), { sleep, problem } = await readSleep(now);
  const join = (days: DevicePacket[]) => days.map((d) => ({ ...d, sleepMin: sleep[d.date]?.min ?? null }));
  if (!Native.hasUsageAccess()) return { days: join(stored), sleep, problem, kinds: null };
  const from = phoneWindow(now, 3);
  const rules = await loadRules();
  const spans = await Native.usage(from, now), track = trackPhone(spans, from, now, rules);
  const days = join(keepFuller(stored, await enrich(phonePackets(track, now), spans, from, now), now));
  await Storage.setItemAsync("days", JSON.stringify(days));
  const t = track.days[dayKey(now)], zero = () => new Array<number>(24).fill(0);
  return { days, sleep, problem, kinds: await everywhere((({ study, waste }) => ({ study: study + (offDays()[dayKey(now)] ?? 0), waste }))(kindMinutes(spans, dayStart(now), now, rules)), now), band: { study: t?.hourlyStudy ?? zero(), waste: t?.hourlyWaste ?? zero() } };
}

/** Off-screen study credited on this phone, minutes per day. */
export function offDays(): Record<string, number> {
  try { return JSON.parse(Native.offDays()) as Record<string, number>; } catch { return {}; }
}
/** The off-screen session to show (null: none, or ended over 30 minutes ago), in words. */
export function offNow(now = Date.now()): { running: boolean; min: number; words: string; ask: boolean } | null {
  try {
    const raw = Native.offState(), st = raw ? (JSON.parse(raw) as OffState) : null;
    if (!st || (!st.running && now - (st.endAt ?? 0) >= 30 * 60000) || st.endAt === st.s.since) return null;
    return { running: st.running, min: st.min, words: offWords(st, JSON.parse(Native.offNotes()) as OffNote[]), ask: st.askAt !== null && now >= st.askAt };
  } catch { return null; }
}
/** For the evening question: today's stretches of 45+ minutes with the phone unused (08:00-22:00). */
export async function phoneFree(now = Date.now()): Promise<{ from: number; to: number }[]> {
  return freeStretches(await Native.usage(dayStart(now), now), now);
}

/** Today's study and time-wasting on this phone plus what your laptop and computer reported (their live notes). */
async function everywhere(mine: { study: number; waste: number }, now: number): Promise<{ study: number; waste: number; all: boolean }> {
  let notes: Live[] = [];
  try { notes = (JSON.parse(await Native.liveNotes()) as unknown[]).map(validLive).filter((l): l is Live => !!l); } catch { /* offline: this phone only */ }
  const day = dayKey(now), study = allToday("phone", notes, mine.study, day, "studyToday"), waste = allToday("phone", notes, mine.waste, day, "wasteToday");
  return { study, waste, all: study !== mine.study || waste !== mine.waste };
}

/**
 * The account with a session that works now. Refresh tokens work once, and the background service uses the same one,
 * so it alone refreshes; refreshing here as well would sign you out.
 */
export async function freshAccount(a: Account): Promise<Account> {
  let bg: string | null;
  try { bg = await Native.freshSession(); } catch (e) {
    throw new Error(/said 40\d/.test(String(e)) ? "Your sign-in has expired. Sign out, then sign in again." : "Couldn't reach the sync server.");
  }
  return { ...a, session: bg ? JSON.parse(bg) as Account["session"] : await fresh(CONFIG, a.session) };
}

/** Uploads changed days and returns the account with its current session. */
export async function sync(account: Account, days: DevicePacket[]): Promise<Account> {
  const a = await freshAccount(account);
  if (a.session.access !== account.session.access) await saveAccount(a);
  const sent = await read<Record<string, string>>("sent", {});
  const print = (p: DevicePacket) => `${a.deviceId}:${JSON.stringify({ ...p, generatedAt: 0 })}`;
  const todo = days.filter((p) => sent[p.date] !== print(p));
  await upload(CONFIG, a, a.deviceId, todo);
  for (const p of todo) sent[p.date] = print(p);
  // Listed on the website under "Your devices". Throws if this phone was removed there.
  const model = (Platform.constants as { Model?: string }).Model ?? "Android phone";
  try { await touchDevice(CONFIG, a, { id: a.deviceId, kind: "phone", name: model }); }
  catch (e) { if (e instanceof CloudError && e.status === 410) await clearAccount(); throw e; }
  await Storage.setItemAsync("sent", JSON.stringify(sent));
  return a;
}

/** Starts live nudges, or restarts them with current settings. Returns false if notifications are refused. */
/** Turns automatic camera checks on (every `min` minutes) or off (0), restarting the watcher so Android allows the camera. */
export async function setAutoCamera(min: number): Promise<boolean> {
  if (min > 0 && (await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.CAMERA!)) !== "granted") return false;
  Native.setCameraEvery(min);
  return Native.watchOn() || min > 0 ? watch() : true;
}

/** Your corrections ("this app is study"), on this phone only. */
export const loadRules = () => read<AppRules>("appRules", {});
export async function saveRule(pkg: string, kind: AppRules[string] | null): Promise<void> {
  const r = await loadRules();
  if (kind) r[pkg] = kind; else delete r[pkg];
  await Storage.setItemAsync("appRules", JSON.stringify(r));
  // The watcher needs them too, for nudges.
  if (Native.watchOn()) await watch();
}
/** Apps used today, longest first, with how Mirror sorts each (names only in memory, for this screen). */
export async function appsToday(): Promise<{ pkg: string; name: string; min: number; kind: string; label: string; ruled: boolean }[]> {
  const now = Date.now(), rules = await loadRules(), mins = new Map<string, number>();
  // Time on a break, or one visit you said was study, says nothing about what an app usually is.
  for (const s of await Native.usage(dayStart(now), now)) if (!/#(break|visit)$/.test(s.pkg)) mins.set(s.pkg, (mins.get(s.pkg) ?? 0) + Math.min(s.end, now) - Math.max(s.start, dayStart(now)));
  // One line per app, sorted by what most of its time was.
  const by = new Map<string, { ms: number; main: string }>();
  for (const [pkg, ms] of [...mins].sort((a, b) => b[1] - a[1])) { const b = by.get(baseApp(pkg)); if (b) b.ms += ms; else by.set(baseApp(pkg), { ms, main: pkg }); }
  const top = [...by].filter(([, b]) => b.ms >= 60000).sort((a, b) => b[1].ms - a[1].ms).slice(0, 25);
  const names = JSON.parse(Native.appNames(JSON.stringify(top.map(([p]) => p)))) as Record<string, string>;
  return top.map(([pkg, { ms, main }]) => { const a = phoneActivity(main, null, rules); return { pkg, name: names[pkg] ?? pkg, min: Math.round(ms / 60000), kind: rules[pkg] === "auto" ? "auto" : a.kind, label: a.label, ruled: !!rules[pkg] }; });
}

/** Parts of Android itself, not worth asking about. */
const SYSTEM = /launcher|settings|incallui|dialer|systemui|permissioncontroller|packageinstaller|clock|camera|contacts|^android$|^app\.mirror/;
/** The app Mirror should ask you about: 15 minutes or more today, and neither its lists nor you say what it is. */
export const unsorted = async () => (await appsToday()).find((a) => a.min >= 15 && !a.ruled && a.kind === "other" && !SYSTEM.test(a.pkg)) ?? null;

export async function watch(): Promise<boolean> {
  const ok = Number(Platform.Version) < 33 || (await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS!)) === "granted";
  if (ok) await Native.startWatch(JSON.stringify({ spec, apps: APPS, phone: PHONE, lines: NUDGE_LINES, rules: await loadRules() }));
  return ok;
}

export async function wipe(): Promise<void> {
  await Native.stopWatch(true);
  await clearAccount();
  await Storage.clearAsync();
}
