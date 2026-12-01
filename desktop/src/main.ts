// Mirror for the Windows desktop. It watches which window is in front, scores it with the same code as
// the extension and phone, nudges you, and syncs daily totals as part of the laptop. Window titles are
// sorted in memory and dropped; only daily totals and settings are written to disk.
import { app, BrowserWindow, ipcMain, Menu, nativeImage, Notification, powerMonitor, safeStorage, screen, Tray } from "electron";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createInterface } from "node:readline";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { hostname } from "node:os";
import { BROWSERS, dayRows, week as weekTotals, window as lastDays, wasted, download, type DevicePacket, type ExeRules, praiseBudget, praiseText, noteLine, nudgeBudget, nudgeText, studyPhrase, askText, choiceLabel, COOL_MS, extend, intentMinutes, phase, SESSION_CHOICES, startSession, timeUpText, type PlaySession, touchDevice, syncDue, crossContext, LIVE_HEARTBEAT_MS, liveLines, publishLive, readLive, welcomeBack, type Live, CloudError, dayKey, desktopActivity, fresh, getVault, newTrack, signIn, signOut, spec, step, toPacket, unlock, upload, wasteSwitch, type Activity, type CloudConfig, type Session, type Track } from "@mirror/shared";

declare const __CONFIG__: CloudConfig;
const CONFIG = __CONFIG__;
const IDLE_SEC = 120, STUDY_IDLE_SEC = 90, ALERT_MS = spec.switchAlertSec * 1000, ALERT_GAP_MS = spec.switchAlertGapMin * 60000;
const file = (name: string) => join(__dirname, name);
// Inside an installed app most files live in an archive; the helper script is kept outside it so PowerShell can read it.
const unpacked = (name: string) => file(name).replace(/app\.asar([\\/])/, "app.asar.unpacked$1");

interface Account { session: Session; key: string; deviceId: string }
interface Saved {
  track: Track;
  /** Minutes studying and on time-wasters per day. Kinds only, never what the window was. */
  kinds: Record<string, { study: number; waste: number }>;
  settings: { chromeCovered: boolean; alerts: boolean; widget: { x: number; y: number } | null; atLogin: boolean; mini?: boolean; blunt?: boolean; limit?: number; setupSeen?: boolean };
  /** The account, encrypted with Windows' own per-user protection (DPAPI). */
  account: string | null;
  sent: Record<string, string>;
  lastSync: number;
  syncError: string;
  /** This computer's id, kept through sign-outs so re-uploaded days replace themselves. */
  deviceId?: string;
  failures?: number;
  lastTry?: number;
  /** Your corrections, by program. */
  rules?: ExeRules;
  /** Per nudge message: shown, and how often it sent you back to study. */
  lineStats?: Record<string, [number, number]>;
  /** Game sessions you chose ("30 minutes of Roblox"), by game. */
  plays?: Record<string, PlaySession>;
}
const fresh_ = (): Saved => ({ track: newTrack(), kinds: {}, settings: { chromeCovered: true, alerts: true, widget: null, atLogin: false }, account: null, sent: {}, lastSync: 0, syncError: "" });
let saved = fresh_();
const statePath = () => join(app.getPath("userData"), "mirror-state.json");
async function load(): Promise<void> {
  try { saved = { ...fresh_(), ...(JSON.parse(await readFile(statePath(), "utf8")) as Saved) }; } catch { /* first run */ }
}
let writing = Promise.resolve();
const save = () => { writing = writing.then(() => writeFile(statePath(), JSON.stringify(saved))).catch((e) => console.error(e)); return writing; };

const account = (): Account | null => {
  if (!saved.account || !safeStorage.isEncryptionAvailable()) return null;
  try { return JSON.parse(safeStorage.decryptString(Buffer.from(saved.account, "base64"))) as Account; } catch { return null; }
};
const keepAccount = (a: Account | null) => { saved.account = a ? safeStorage.encryptString(JSON.stringify(a)).toString("base64") : null; void save(); };

// ---- Watching the active window -------------------------------------------------------------------
interface Look { window: number; exe: string; title: string; idle: number }
let helper: ChildProcessWithoutNullStreams | null = null;
let now: { look: Look; act: Activity & { covered?: boolean } } | null = null;
let before: Activity | null = null, lastStudy: { window: number; label: string } | null = null;
let pending: { window: number; label: string; at: number; fromStudy: boolean } | null = null;
let minute = { seconds: 0, active: 0, switches: 0, cats: new Map<Activity["category"], number>(), kinds: { study: 0, waste: 0 } };
const okay = new Set<string>(); // "on purpose" places, for this run only
let lastAlert = 0, lastWindow = 0;

/** For tests and rehearsals: replays window readings from a file, one per second, instead of the screen. */
async function replay(path: string): Promise<void> {
  const lines = (await readFile(path, "utf8")).split("\n").filter(Boolean);
  let i = 0;
  setInterval(() => { const l = lines[Math.min(i++, lines.length - 1)]; if (l) see(JSON.parse(l) as Look); }, 1000);
}

function startHelper(): void {
  if (process.env.MIRROR_REPLAY) { void replay(process.env.MIRROR_REPLAY); return; }
  helper = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", unpacked("watch.ps1")], { windowsHide: true });
  createInterface({ input: helper.stdout }).on("line", (line) => {
    let look: Look;
    try { look = JSON.parse(line) as Look; } catch { return; } // a partial line
    try { see(look); } catch (e) { console.error("Mirror: could not handle a window reading", e); }
  });
  helper.stderr.on("data", (d) => console.error(String(d)));
  helper.on("exit", () => { helper = null; if (!quitting) setTimeout(startHelper, 3000); });
}
const tell = (cmd: string) => helper?.stdin.write(cmd + "\n");

const mine = (l: Look) => l.exe.toLowerCase() === "electron.exe" || l.exe.toLowerCase() === "mirror.exe";

let programs = new Map<string, { secs: number; title: string }>(), programsDay = "";
function see(look: Look): void {
  if (programsDay !== dayKey(Date.now())) { programs = new Map(); programsDay = dayKey(Date.now()); }
  if (mine(look)) return; // our own widget and card are not something you are doing
  let act = desktopActivity(look.exe, look.title, saved.settings.chromeCovered, saved.rules ?? {});
  // Today's programs, for Teach Mirror. Names stay in memory only, and only for this session.
  const exe = look.exe.toLowerCase();
  if (exe && look.idle < IDLE_SEC && !act.covered) { const e = programs.get(exe) ?? { secs: 0, title: "" }; e.secs++; programs.set(exe, e); }
  // Study has to be done, not just open: no keyboard or mouse for 90 seconds stops it counting (videos excepted).
  if (act.kind === "study" && look.idle >= STUDY_IDLE_SEC && !/YouTube|lecture file/.test(act.label)) act = { category: "neutral", kind: "other", label: "Study window open, but no activity" };
  const present = look.idle < IDLE_SEC && !!look.exe && look.exe.toLowerCase() !== "lockapp.exe";
  now = { look, act };
  minute.seconds++;
  if (present && !act.covered) {
    minute.active++;
    minute.cats.set(act.category, (minute.cats.get(act.category) ?? 0) + 1);
    if (act.kind === "study" || act.kind === "waste") minute.kinds[act.kind]++;
  }
  if (look.window !== lastWindow) { if (lastWindow && !act.covered) minute.switches++; lastWindow = look.window; }
  if (act.kind === "study") { lastStudy = { window: look.window, label: act.label.replace(/^Studying: /, "") }; if (present) nudgeWorked(act); }
  // A blank title is a window on its way somewhere, not a place you were.
  if (act.label || act.kind !== "other") {
    if (wasteSwitch(before, act) && present && !act.game) pending = { window: look.window, label: act.label, at: Date.now() + ALERT_MS, fromStudy: before?.kind === "study" };
    before = act;
  }
  if (pending && (look.window !== pending.window || act.kind !== "waste")) pending = null;
  if (pending && Date.now() >= pending.at) { const p = pending; pending = null; void switchAlert(p); }
  if (present) { game(look, act); noteRun(act); }
  if (minute.seconds >= 60) tick();
  push();
}

function tick(): void {
  const m = minute;
  minute = { seconds: 0, active: 0, switches: 0, cats: new Map(), kinds: { study: 0, waste: 0 } };
  const main = [...m.cats].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "neutral";
  // The minute's kind: study or waste if that took most of the minute's active seconds.
  const kind = m.kinds.study * 2 > m.active ? "study" : m.kinds.waste * 2 > m.active ? "waste" : "other";
  const { track, nudge } = step(saved.track, { now: Date.now(), active: m.active >= 30, category: main, switches: m.switches, slouching: null, kind });
  if (nudge) nudgedAt = Date.now();
  saved.track = track;
  const k = (saved.kinds[dayKey(Date.now())] ??= { study: 0, waste: 0 });
  k.study += m.kinds.study / 60; k.waste += m.kinds.waste / 60;
  void save();
  if (nudge && now && !okay.has(now.act.label) && !playing()) { const m = message(now.act, crossContext("desktop", others, Date.now())); card(m.title, m.text); saved.lineStats = noteLine(saved.lineStats ?? {}, m.id, false); lastLine = m.id; }
  void tellOthers(m.active >= 30 && now && !now.act.covered ? now.act : null);
  // A new day (04:00): send the finished one straight away.
  if (lastDay && lastDay !== dayKey(Date.now())) void sync();
  lastDay = dayKey(Date.now());
}

// ---- Live status with your other devices ---------------------------------------------------------
let lastDay = "", lastLive = { sig: "", at: 0 }, wasActive = true, liveAtLeave: { notes: Live[]; at: number } | null = null, others: Live[] = [];
/** One cloud call at a time, with a fresh session: refresh tokens work only once. */
let queue: Promise<unknown> = Promise.resolve();
function online<T>(fn: (u: { session: Session; key: string }) => Promise<T>): Promise<T | null> {
  const run = queue.then(async () => {
    const a = account();
    if (!a || !CONFIG.url) return null;
    const session = await fresh(CONFIG, a.session);
    if (session !== a.session) keepAccount({ ...a, session });
    return fn({ session, key: a.key });
  }).catch((e) => { console.error(e); return null; });
  queue = run;
  return run;
}
async function tellOthers(act: Activity | null): Promise<void> {
  const t = Date.now(), kind = act ? act.kind : "away", sig = `${kind}|${act?.label ?? ""}`;
  if (act && !wasActive && liveAtLeave && t - liveAtLeave.at >= 10 * 60000) {
    const back = await online((u) => readLive(CONFIG, u)), say = back && welcomeBack("desktop", liveAtLeave.notes, back, t);
    if (say) card("Welcome back", say);
  }
  // Stepping away: sync now, so your other devices and the report are current.
  if (!act && wasActive) { void sync(); const notes = await online((u) => readLive(CONFIG, u)); liveAtLeave = notes ? { notes, at: t } : null; }
  if (act) liveAtLeave = act && !wasActive ? null : liveAtLeave;
  wasActive = !!act;
  if (sig !== lastLive.sig || t - lastLive.at >= LIVE_HEARTBEAT_MS) {
    lastLive = { sig, at: t };
    await online((u) => publishLive(CONFIG, u, { live: 1, device: "desktop", kind, label: act?.label ?? "", score: act ? saved.track.score : 0, wasteToday: Math.round(saved.kinds[dayKey(t)]?.waste ?? 0), at: t }));
  }
  others = (await online((u) => readLive(CONFIG, u))) ?? others;
  push();
}

/** When the last scrolling nudge was shown; going back to study within 3 minutes counts as it working. */
let nudgedAt = 0;
function nudgeWorked(act: Activity): void {
  if (act.kind !== "study" || !nudgedAt || Date.now() - nudgedAt > 3 * 60000) return;
  nudgedAt = 0;
  const day = saved.track.days[dayKey(Date.now())];
  if (day) day.nudgeBack = (day.nudgeBack ?? 0) + 1;
  // The message that did it gets the credit.
  if (lastLine) { saved.lineStats = noteLine(saved.lineStats ?? {}, lastLine, true); lastLine = ""; }
}
async function switchAlert(p: { window: number; label: string; fromStudy: boolean }): Promise<void> {
  const t = Date.now();
  if (!saved.settings.alerts || okay.has(p.label) || t < saved.track.intentUntil || t - lastAlert < ALERT_GAP_MS || playing()) return;
  lastAlert = t;
  nudgedAt = t;
  const day = saved.track.days[dayKey(t)];
  if (day) day.nudges++;
  const elsewhere = crossContext("desktop", (await online((u) => readLive(CONFIG, u))) ?? others, t);
  const m = message(now?.act ?? { category: "neutral", kind: "waste", label: p.label }, elsewhere);
  card(m.title, m.text);
  saved.lineStats = noteLine(saved.lineStats ?? {}, m.id, false); lastLine = m.id;
}

// ---- Windows: the floating widget and the nudge card ---------------------------------------------
let widget: BrowserWindow | null = null, cardWin: BrowserWindow | null = null, tray: Tray | null = null, quitting = false;
const prefs = { preload: file("preload.cjs"), contextIsolation: true, sandbox: true, nodeIntegration: false };

/** The main Mirror window: a normal window in the taskbar, for seeing your day and changing settings. */
let mainWin: BrowserWindow | null = null;
function showMain(): void {
  if (mainWin && !mainWin.isDestroyed()) { if (mainWin.isMinimized()) mainWin.restore(); mainWin.show(); mainWin.focus(); widget?.hide(); return; }
  mainWin = new BrowserWindow({ width: 980, height: 720, minWidth: 720, minHeight: 560, icon: file("icon.png"), show: false, backgroundColor: "#bfeccb", title: "Mirror", autoHideMenuBar: true, webPreferences: prefs });
  mainWin.removeMenu();
  void mainWin.loadFile(file("app.html"));
  mainWin.once("ready-to-show", () => { mainWin?.show(); push(); });
  widget?.hide();
  // Closing the window keeps Mirror running in the tray; the small corner window takes over if it's switched on.
  mainWin.on("close", (e) => { if (quitting) return; e.preventDefault(); mainWin?.hide(); if (saved.settings.mini !== false) widget?.showInactive(); });
}

function makeWidget(): void {
  const area = screen.getPrimaryDisplay().workArea, pos = saved.settings.widget ?? { x: area.x + area.width - 340, y: area.y + 20 };
  widget = new BrowserWindow({ ...pos, width: 320, height: 214, icon: file("icon.png"), frame: false, resizable: false, alwaysOnTop: true, skipTaskbar: true, show: false, backgroundColor: "#bfeccb", title: "Mirror", webPreferences: prefs });
  widget.setAlwaysOnTop(true, "floating");
  void widget.loadFile(file("widget.html"));
  // The corner window is the at-a-glance view while the main window is closed.
  widget.on("moved", () => { const [x, y] = widget!.getPosition(); saved.settings.widget = { x: x!, y: y! }; void save(); });
  widget.on("close", (e) => { if (!quitting) { e.preventDefault(); widget?.hide(); } });
}

// ---- What the nudge can say: what you were doing before, and how long you've been here -------------
let studyRun: { label: string; start: number; last: number } | null = null, wasteSince = 0;
/** Every second: remembers your study run and when this stretch of time-wasting began. In memory only. */
let praise: { day: string; count: number } | null = null, wasteLabel = "";
function noteRun(act: Activity): void {
  const t = Date.now();
  // Left a time-waster for study on your own (5+ minutes there, no nudge in the last 5): a short, gentle note.
  if (act.kind === "study" && wasteSince && t - wasteSince >= 5 * 60000 && (!nudgedAt || t - nudgedAt >= 5 * 60000)) {
    const b = praiseBudget(praise, dayKey(t));
    praise = b.next;
    if (b.ok) { const p = praiseText(wasteLabel || "the time-waster", Math.round((t - wasteSince) / 60000)); new Notification({ title: p.title, body: p.text, silent: true }).show(); }
  }
  if (act.kind === "waste") wasteLabel = act.label;
  if (act.kind === "study") { studyRun = studyRun && t - studyRun.last < 3 * 60000 ? { ...studyRun, label: act.label, last: t } : { label: act.label, start: t, last: t }; wasteSince = 0; }
  else if (act.kind === "waste") wasteSince ||= t;
  else if (act.label) wasteSince = 0;
}
/** The nudge's words, from your own data: what you were studying, how long here, how much today. */
let lastLine = "";
function message(act: Activity, elsewhere: string | null): { title: string; text: string; id: string } {
  const t = Date.now(), d = new Date(), key = dayKey(t), study = studyRun && t - studyRun.last < 30 * 60000 ? studyRun : null;
  return nudgeText({
    app: act.label, hour: d.getHours(), minute: d.getMinutes(),
    minutesHere: wasteSince ? Math.round((t - wasteSince) / 60000) : null, wasteToday: saved.kinds[key] ? Math.round(saved.kinds[key]!.waste) : null,
    studyLabel: study ? studyPhrase(study.label) : null, studyMin: study ? Math.max(1, Math.round((study.last - study.start) / 60000)) : null, studyAgoMin: study ? Math.round((t - study.last) / 60000) : null,
    elsewhere, nudgesToday: saved.track.days[key]?.nudges ?? 0, blunt: saved.settings.blunt !== false, stats: saved.lineStats ?? {},
    limit: saved.settings.limit ?? 60, usedToday: saved.kinds[key] ? Math.round(saved.kinds[key]!.waste) : null,
  });
}

// ---- Games: ask first, stay quiet, then time's up --------------------------------------------------
/** True while a game you chose to play is in front: no nudges of any kind then. */
const playing = () => !!now?.act.game && phase(saved.plays?.[now.act.label], now.act.label, Date.now()) === "play";
let askedFor = "", timeUpShown = 0;
const pruned = () => Object.fromEntries(Object.entries(saved.plays ?? {}).filter(([, p]) => Date.now() < p.until + COOL_MS));
/** Called every second with the window in front. */
function game(look: Look, act: Activity): void {
  if (!act.game || cardWin) return;
  const s = saved.plays?.[act.label], ph = phase(s, act.label, Date.now());
  if (ph === "play") { askedFor = ""; return; }
  if (ph === "ask") {
    // Once per time the game comes to the front, not every second.
    if (askedFor === `${act.label}:${look.window}`) return;
    askedFor = `${act.label}:${look.window}`;
    const { title, text } = askText(act.label);
    card(title, text, [...SESSION_CHOICES.map((m) => ({ label: choiceLabel(m), action: `play:${m}`, main: m === 30 })), { label: "Not now", action: "close" }], "game");
    return;
  }
  if (Date.now() - timeUpShown < 60000) return;
  timeUpShown = Date.now();
  const { title, text } = timeUpText(act.label, s!, Date.now());
  card(title, text, [{ label: "Close it", action: "close", main: true }, ...(!s!.extended && Date.now() - s!.until < 5 * 60000 ? [{ label: "5 more minutes", action: "more" }] : [])], "timeup");
}

let nudgeTimes: number[] = [];
function card(title: string, text: string, buttons?: { label: string; action: string; main?: boolean }[], look = "scroll"): void {
  // Three nudges an hour at most; game questions and "time's up" don't count.
  if (!buttons) { const b = nudgeBudget(nudgeTimes, Date.now()); nudgeTimes = b.times; if (!b.ok) return; }
  const target = now?.look.window ?? 0, back = lastStudy && lastStudy.window !== target ? lastStudy : null;
  cardWin?.destroy();
  const d = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).bounds;
  cardWin = new BrowserWindow({ ...d, frame: false, transparent: true, resizable: false, movable: false, alwaysOnTop: true, skipTaskbar: true, show: false, title: "Mirror nudge", webPreferences: prefs });
  cardWin.setAlwaysOnTop(true, "screen-saver");
  void cardWin.loadFile(file("card.html"));
  cardWin.webContents.once("did-finish-load", () => {
    cardWin?.webContents.send("card", { title, text, back: back?.label ?? null, buttons, look });
    cardWin?.show(); cardWin?.focus();
  });
  cardAction = (action) => {
    cardWin?.destroy(); cardWin = null;
    if (action === "back" && back) tell(`focus ${back.window}`);
    if (action === "away" && target) tell(`min ${target}`);
    // Games: start or extend a session, or close the game the normal way.
    const g = now?.act.game ? now.act.label : "";
    if (action === "close" && target) { tell(`close ${target}`); askedFor = ""; }
    if (g && action.startsWith("play:")) { saved.plays = { ...pruned(), [g]: startSession(g, Math.min(240, Math.max(5, Number(action.slice(5)) || 30)), Date.now()) }; void save(); }
    if (g && action === "more" && saved.plays?.[g]) { saved.plays[g] = extend(saved.plays[g]!, Date.now()); timeUpShown = 0; void save(); }
    // "On purpose": an hour on Netflix and other streaming, otherwise the usual.
    if (action === "purpose") { saved.track.intentUntil = Date.now() + intentMinutes(!!now?.act.streaming) * 60000; if (now?.act.label) okay.add(now.act.label); void save(); }
  };
}
let cardAction: (a: string) => void = () => {};

let cloudDays: DevicePacket[] = [];
/** "This week": all your devices when signed in, otherwise this computer. */
function weekInfo() {
  const own = Object.entries(saved.track.days).map(([date, d]) => toPacket(date, d, false, Date.now()));
  const ps = cloudDays.length ? cloudDays : own, rows = dayRows(ps);
  if (!rows.length) return null;
  const now = lastDays(rows, dayKey(Date.now()), 7), w = weekTotals(now);
  if (!w.days) return null;
  const byDay = now.map((r) => ({ date: r.date, m: wasted(r.all) ?? 0 })).sort((a, b) => a.m - b.m);
  const limit = saved.settings.limit ?? 60;
  return { all: cloudDays.length > 0, days: w.days, wastePerDay: Math.round((w.doomMin ?? 0) / w.days), studyPerDay: Math.round((w.studyMin ?? 0) / w.days), screenPerDay: Math.round((w.screenMin ?? 0) / w.days),
    best: byDay[0], worst: byDay.at(-1), under: now.filter((r) => (wasted(r.all) ?? 0) <= limit).length };
}
/** Today's programs, longest first, with how Mirror sorts each (for Teach Mirror). */
function programList() {
  return [...programs].filter(([, e]) => e.secs >= 60).sort((a, b) => b[1].secs - a[1].secs).slice(0, 15).map(([exe, e]) => {
    const a = desktopActivity(exe, "", saved.settings.chromeCovered, saved.rules ?? {});
    // A browser is judged page by page, unless you set a rule for the whole program.
    const browser = !!BROWSERS[exe] && !saved.rules?.[exe];
    return { exe, min: Math.round(e.secs / 60), kind: browser ? "browser" : a.game ? "game" : a.kind, label: a.label, ruled: !!saved.rules?.[exe] };
  });
}
function push(): void {
  const day = saved.track.days[dayKey(Date.now())], k = saved.kinds[dayKey(Date.now())], a = account();
  const state = {
    score: saved.track.score, parts: saved.track.parts,
    doing: now?.act.label ?? "", kind: now?.act.kind ?? "other", covered: !!now?.act.covered, away: !now || now.look.idle >= IDLE_SEC,
    today: { screen: day?.screenMin ?? 0, doom: day?.doomMin ?? 0, study: Math.round(k?.study ?? 0), waste: Math.round(k?.waste ?? 0) },
    paused: Date.now() < saved.track.intentUntil, settings: saved.settings,
    account: a ? { email: a.session.email, lastSync: saved.lastSync, error: saved.syncError } : null,
    others: liveLines("desktop", others, Date.now()),
    hourly: day?.hourlyDoom ?? new Array<number>(24).fill(0),
    week: weekInfo(), programs: programList(), version: app.getVersion(), update: updateNote,
  };
  for (const w of [widget, mainWin]) if (w && !w.isDestroyed()) w.webContents.send("state", state);
}

// ---- Sync: daily totals join the laptop's in the report ------------------------------------------
async function sync(): Promise<void> {
  await online(async (u) => {
    try {
      const todo = Object.entries(saved.track.days).filter(([date, day]) => saved.sent[date] !== JSON.stringify(day));
      await upload(CONFIG, u, account()!.deviceId, todo.map(([date, day]) => toPacket(date, day, false, Date.now())));
      for (const [date, day] of todo) saved.sent[date] = JSON.stringify(day);
      await touchDevice(CONFIG, u, { id: account()!.deviceId, kind: "desktop", name: `Windows · ${hostname()}` });
      // Your other devices' days, for "This week" (all devices together). Kept in memory only.
      cloudDays = (await download(CONFIG, u)).packets.filter((p) => !p.demo);
      saved.lastSync = Date.now(); saved.syncError = ""; saved.failures = 0;
    } catch (e) {
      // Removed from "Your devices" on the website: sign out here.
      if (e instanceof CloudError && e.status === 410) { keepAccount(null); saved.syncError = e.message; return; }
      const gone = e instanceof CloudError && [400, 401, 403, 409].includes(e.status);
      saved.syncError = gone ? "Sign out and sign in again." : e instanceof Error ? e.message : "Sync failed.";
      saved.failures = (saved.failures ?? 0) + 1; saved.lastTry = Date.now();
    }
  });
  void save(); push();
}

ipcMain.handle("cmd", async (e, msg: { cmd: string; [k: string]: unknown }) => {
  // Only Mirror's own pages can ask for anything.
  if (!e.senderFrame?.url.startsWith("file://")) return;
  const s = saved.settings;
  switch (msg.cmd) {
    case "card": cardAction(String(msg.action)); return;
    case "alerts": s.alerts = !!msg.on; break;
    case "blunt": s.blunt = !!msg.on; break;
    case "chrome": s.chromeCovered = !!msg.on; break;
    case "login": s.atLogin = !!msg.on; app.setLoginItemSettings({ openAtLogin: s.atLogin, args: ["--hidden"] }); break;
    case "pause": saved.track.intentUntil = Date.now() + spec.nudge.intentMin * 60000; break;
    case "open": showMain(); return;
    case "show-mini": mainWin?.hide(); widget?.showInactive(); return;
    case "hide": widget?.hide(); return;
    case "mini": s.mini = !!msg.on; break;
    case "limit": s.limit = Math.max(15, Math.min(300, (s.limit ?? 60) + Number(msg.delta || 0))); break;
    case "setup-done": s.setupSeen = true; break;
    case "rule": {
      const exe = String(msg.exe).toLowerCase(), kind = msg.kind as ExeRules[string] | null;
      saved.rules = { ...(saved.rules ?? {}) };
      if (kind && ["study", "waste", "other", "game"].includes(kind)) saved.rules[exe] = kind; else delete saved.rules[exe];
      break;
    }
    case "update": await update(true); return;
    case "test": card("Still what you came for?", "This is a test nudge. Instagram for 25 seconds. You were studying a moment ago."); return;
    case "sync": await sync(); return;
    case "signin": {
      const session = await signIn(CONFIG, String(msg.email).trim(), String(msg.password));
      const vault = await getVault(CONFIG, session);
      if (!vault) throw new Error("Set up your account in the Chrome extension or on the website first, then sign in here.");
      keepAccount({ session, key: await unlock(session, vault, String(msg.words)), deviceId: (saved.deviceId ??= account()?.deviceId ?? crypto.randomUUID()) });
      await sync();
      return;
    }
    case "signout": { const a = account(); keepAccount(null); if (a) await signOut(CONFIG, a.session).catch(() => {}); break; }
  }
  void save(); push();
});

// Tests and rehearsals keep their data apart from yours.
if (process.env.MIRROR_PROFILE) app.setPath("userData", process.env.MIRROR_PROFILE);
app.requestSingleInstanceLock() || app.quit();
app.on("second-instance", () => showMain());
app.on("window-all-closed", () => {}); // stays in the tray
app.on("before-quit", () => { quitting = true; helper?.stdin.end(); });
// ---- Updates: new versions come from the project's GitHub releases -------------------------------------
let updateNote = "";
async function update(asked: boolean): Promise<void> {
  if (!app.isPackaged) { updateNote = "Updates work in the installed app."; push(); return; }
  try {
    const { autoUpdater } = await import("electron-updater");
    autoUpdater.autoDownload = true;
    autoUpdater.on("update-downloaded", (i) => { updateNote = `Version ${i.version} is ready: it installs when Mirror restarts.`; push(); });
    const r = await autoUpdater.checkForUpdates();
    updateNote = r && r.updateInfo.version !== app.getVersion() ? `Downloading version ${r.updateInfo.version}…` : asked ? "You have the latest version." : "";
  } catch (e) { updateNote = asked ? "Couldn't check for updates right now." : ""; console.error(e); }
  push();
}

void app.whenReady().then(async () => {
  app.setAppUserModelId("app.mirror.desktop");
  await load();
  makeWidget();
  // Started by Windows at sign-in: stay quiet in the corner. Started by you: open the main window.
  if (process.argv.includes("--hidden")) { if (saved.settings.mini !== false) widget?.once("ready-to-show", () => widget?.showInactive()); } else showMain();
  tray = new Tray(nativeImage.createFromPath(file("icon.png")).resize({ width: 16, height: 16 }));
  tray.setToolTip("Mirror");
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "Open Mirror", click: () => showMain() },
    { label: "Show the small window", click: () => widget?.showInactive() },
    { label: "Pause nudges for 20 minutes", click: () => { saved.track.intentUntil = Date.now() + 20 * 60000; void save(); push(); } },
    { label: "Pause nudges for an hour", click: () => { saved.track.intentUntil = Date.now() + 60 * 60000; void save(); push(); } },
    { label: "Check for updates", click: () => void update(true) },
    { type: "separator" },
    { label: "Quit Mirror", click: () => app.quit() },
  ]));
  tray.on("click", () => showMain());
  startHelper();
  // Check for a new version shortly after starting, then every 6 hours.
  setTimeout(() => void update(false), 30000);
  setInterval(() => void update(false), 6 * 3600000);
  // Every minute: sync if due (5 minutes, or backing off after failures).
  setInterval(() => { if (syncDue(saved, Date.now())) void sync(); }, 60000);
  // And at natural moments: locking or sleeping the PC (send the latest), and coming back (fetch the others').
  for (const ev of ["lock-screen", "suspend", "unlock-screen", "resume"] as const) powerMonitor.on(ev as "resume", () => void sync());
  void sync();
});
