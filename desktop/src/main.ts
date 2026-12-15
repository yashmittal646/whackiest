// Mirror for the Windows desktop. It watches which window is in front, scores it with the same code as
// the extension and phone, nudges you, and syncs daily totals as part of the laptop. Window titles are
// sorted in memory and dropped; only daily totals and settings are written to disk.
import { app, BrowserWindow, ipcMain, Menu, nativeImage, Notification, powerMonitor, protocol, safeStorage, screen, Tray } from "electron";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createInterface } from "node:readline";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { hostname } from "node:os";
import { offState, mergeSession, offTrack, offCredit, offWords, addGap, closeGap, closeGaps, addOff, canAdd, dayStart, LIVE_FRESH_MS, type OffSession, type OffNote, type Gap, asBreak, breakAway, type Voice, voiceOf, VISIT_GAP_MS, breakLeft, breakOffer, breakNow, breakOver, lockFor, isLocked, lockText, lockedText, lockAction, type Lock, breakUntil, endBreak, mergeBreaks, startBreak, type Break, canExtend, lastPlay, allToday, deskSeen, SEEN_MS, postureCoach, postureQuiet, postureGapMs, unheededAfter, nudgedElsewhere, limitReached, episodeStep, type EpisodeSeen, reclaim, type Coach, addReading, FOLLOW, newDay, nudgeDetail, postureStep, postureText, usable, type Follow, type Pose, type PostureNudge, type Reading, BROWSERS, dayRows, goalStreak, worstBest, hourAverages, change, shiftDay, week as weekTotals, window as lastDays, wasted, download, type DevicePacket, type ExeRules, praiseBudget, praiseText, noteLine, nudgeBudget, nudgeText, studyPhrase, askText, choiceLabel, COOL_MS, extend, intentMinutes, phase, SESSION_CHOICES, startSession, timeUpText, type PlaySession, touchDevice, syncDue, crossContext, LIVE_HEARTBEAT_MS, liveLines, publishLive, readLive, welcomeBack, type Live, CloudError, dayKey, desktopActivity, fresh, getVault, newTrack, signIn, signOut, spec, step, toPacket, unlock, upload, wasteSwitch, type Activity, type CloudConfig, type Session, type Track } from "@mirror/shared";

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
  settings: { chromeCovered: boolean; alerts: boolean; widget: { x: number; y: number } | null; atLogin: boolean; mini?: boolean; blunt?: boolean; voice?: Voice; limit?: number; setupSeen?: boolean; tourSeen?: boolean; offCam?: "ask" | "start" | "off"; lockAfterBreak?: boolean };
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
  /** Why a nudge was held back, the last 30 (time, kind, reason). Kept on this computer only. */
  heldBack?: [number, string, string][];
  /** Per nudge message: shown, and how often it sent you back to study. */
  lineStats?: Record<string, [number, number]>;
  /** Game sessions you chose ("30 minutes of Roblox"), by game. */
  plays?: Record<string, PlaySession>;
  /** Your breaks on every device, and when the one started here ends. */
  breaks?: Break[];
  breakEnd?: number;
  /** Posture: your good postures (proportions only), the follow-up, the last result and recent nudges. Never uploaded. */
  posture?: { bases: Pose[]; follow?: Follow | null; last?: (Reading & { at: number }) | null; error?: string; nudgedAt?: number; unheeded?: number; muteUntil?: number; log?: PostureNudge[]; coach?: Coach; nudgePose?: Pose };
  /** The day Mirror said your daily limit was reached (once a day, on one device). */
  limitDay?: string;
  /**
   * Studying off-screen: the session on all your devices, this computer's own pauses, sessions already credited,
   * and the camera's record (auto-starts kept and rejected, "Not study" today, when it last asked).
   */
  off?: { s: OffSession | null; gaps: Gap[]; credited: number[]; asked?: number; told?: number; seen?: boolean; absent?: number; hits?: [number, number]; no?: [string, number]; lastAsk?: number; from?: number };
}
const fresh_ = (): Saved => ({ track: newTrack(), kinds: {}, settings: { chromeCovered: true, alerts: true, widget: null, atLogin: false }, account: null, sent: {}, lastSync: 0, syncError: "" });
let saved = fresh_();
const statePath = () => join(app.getPath("userData"), "mirror-state.json");
async function load(): Promise<void> {
  try { saved = { ...fresh_(), ...(JSON.parse(await readFile(statePath(), "utf8")) as Saved) }; } catch { saved.settings.tourSeen = false; } // first run: the tour shows once (older state files lack the key, so updates skip it)
}
let writing = Promise.resolve();
const save = () => { writing = writing.then(() => writeFile(statePath(), JSON.stringify(saved))).catch((e) => console.error(e)); return writing; };

const account = (): Account | null => {
  if (!saved.account || !safeStorage.isEncryptionAvailable()) return null;
  try { return JSON.parse(safeStorage.decryptString(Buffer.from(saved.account, "base64"))) as Account; } catch { return null; }
};
const keepAccount = (a: Account | null) => { saved.account = a ? safeStorage.encryptString(JSON.stringify(a)).toString("base64") : null; void save(); };

// ---- Watching the active window -------------------------------------------------------------------
interface Look { window: number; exe: string; title: string; idle: number; sound?: boolean; game?: boolean }
let helper: ChildProcessWithoutNullStreams | null = null;
let now: { look: Look; act: Activity & { covered?: boolean } } | null = null;
let before: Activity | null = null, lastStudy: { window: number; label: string; at: number } | null = null;
let pending: { window: number; label: string; at: number; fromStudy: boolean } | null = null;
let minute = { seconds: 0, active: 0, switches: 0, cats: new Map<Activity["category"], number>(), kinds: { study: 0, waste: 0 } };
const okay = new Set<string>(); // places you said "Not now" on, for this run only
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

let programs = new Map<string, { secs: number; title: string; game?: boolean }>(), wasters = new Map<string, number>(), programsDay = "", lastSound = 0;
function see(look: Look): void {
  if (programsDay !== dayKey(Date.now())) { programs = new Map(); wasters = new Map(); programsDay = dayKey(Date.now()); }
  breakEnded();
  if (mine(look)) return; // our own widget and card are not something you are doing
  let act = desktopActivity(look.exe, look.title, saved.settings.chromeCovered, saved.rules ?? {}, look.game);
  if (studyVisit && Date.now() - studyVisit.at >= VISIT_GAP_MS) studyVisit = null;
  if (studyVisit?.key === visitOf(look)) {
    act = { category: "neutral", kind: "study", label: "Studying: your window" };
    // An open window with nobody there isn't a visit.
    if (look.idle < IDLE_SEC || look.sound) studyVisit.at = Date.now();
  }
  episodeCheck(look, act);
  // Today's programs, for Teach Mirror. Names stay in memory only, and only for this session.
  const exe = look.exe.toLowerCase();
  if (exe && (look.idle < IDLE_SEC || look.sound) && !act.covered) { const e = programs.get(exe) ?? { secs: 0, title: "" }; e.secs++; e.game = look.game; programs.set(exe, e); }
  // Study has to be done, not just open: no keyboard or mouse for 90 seconds stops it counting (videos excepted).
  // Reading, or writing on paper: no typing, but a camera on this laptop saw you at the desk a moment ago.
  if (look.sound) lastSound = Date.now();
  const reading = act.kind === "study" && Date.now() - deskSeen("desktop", others, saved.posture?.last?.present ? saved.posture.last.at : 0) < SEEN_MS;
  // A lecture playing aloud in a browser counts too (Coursera, NPTEL): sound in the last 30 seconds is being here.
  // Only in a browser: music over an untouched code editor is not study.
  if (act.kind === "study" && look.idle >= STUDY_IDLE_SEC && !reading && (Date.now() - lastSound >= 30000 || !BROWSERS[look.exe.toLowerCase()]) && !/YouTube|lecture file|study video/.test(act.label)) act = { category: "neutral", kind: "other", label: "Study window open, but no activity" };
  // Watching a film or a lecture means not touching anything: sound in the last 30 seconds counts as being here.
  const listening = Date.now() - lastSound < 30000 && (act.kind === "waste" || act.kind === "study");
  const present = (look.idle < IDLE_SEC || listening || reading) && !!look.exe && look.exe.toLowerCase() !== "lockapp.exe";
  now = { look, act };
  minute.seconds++;
  if (present && !act.covered) {
    minute.active++;
    minute.cats.set(act.category, (minute.cats.get(act.category) ?? 0) + 1);
    if (act.kind === "study" || (act.kind === "waste" && !resting())) minute.kinds[act.kind]++;
    // Today's top time-wasters on this computer, by name. In memory only, like the program list.
    if (act.kind === "waste" && !resting()) wasters.set(act.label, (wasters.get(act.label) ?? 0) + 1);
  }
  if (look.window !== lastWindow) { if (lastWindow && !act.covered) minute.switches++; lastWindow = look.window; }
  if (act.kind === "study") { lastStudy = { window: look.window, label: act.label.replace(/^Studying: /, ""), at: Date.now() }; if (present) nudgeWorked(act); }
  // A blank title is a window on its way somewhere, not a place you were.
  if (act.label || act.kind !== "other") {
    if (wasteSwitch(before, act) && present && !act.game && !resting()) pending = { window: look.window, label: act.label, at: Date.now() + ALERT_MS, fromStudy: before?.kind === "study" };
    before = act;
  }
  if (pending && (look.window !== pending.window || act.kind !== "waste")) pending = null;
  // It stays on top of everything, so leaving for study or anything else used to leave it sitting there.
  if (cardScroll && cardWin && !cardWin.isDestroyed() && !cardWin.isFocused() && act.kind !== "waste") { cardWin.destroy(); cardWin = null; }
  if (pending && Date.now() >= pending.at) { const p = pending; pending = null; void switchAlert(p); }
  // Chrome under the extension: it judges the break there.
  if (present && !act.covered) awayCheck(act.kind === "waste");
  // Reopened during the lock: closed again, with the same 5-second guard as the games.
  if (present && !act.covered && !act.game && saved.settings.lockAfterBreak !== false && isLocked(lock, act.label, Date.now()) && Date.now() - timeUpShown >= 5000) {
    timeUpShown = Date.now();
    const { title, text } = lockedText(act.label, lock!.until);
    card(title, text, [{ label: "OK", action: "done", main: true }], "note");
    tell(`${lockAction(look.exe)} ${look.window}`);
  }
  if (present) { game(look, act); noteRun(resting() ? asBreak(act) : act); }
  offSecond(present && !act.covered ? (act.kind === "study" || act.kind === "waste" ? act.kind : "other") : null);
  if (minute.seconds >= 60) tick();
  postureCheck();
  push();
}

/** The episode per window, in memory only, to notice the next episode of a series starting in a binge (episodeStep). */
const lastTitles = new Map<number, EpisodeSeen>();
function episodeCheck(look: Look, act: Activity & { covered?: boolean }): void {
  const { state, next } = episodeStep(lastTitles.get(look.window), look.title, Date.now(), look.idle < IDLE_SEC || !!look.sound);
  lastTitles.set(look.window, state);
  if (lastTitles.size > 50) lastTitles.delete(lastTitles.keys().next().value!);
  if (next && act.kind === "waste" && !act.covered && !hush()) card(next.title, next.text, [{ label: "Stop here", action: "away", main: true }, { label: "One more", action: "done" }], "scroll");
}
/** Daily limit: once a day, when today's time-wasting on all your devices reaches it (others from their live notes). */
function limitCheck(): void {
  const t = Date.now(), mine = saved.kinds[dayKey(t)]?.waste ?? 0;
  // Only over a time-waster: on study or the desktop it reads like a nudge for nothing.
  if (mine < 1 || hush() || now?.act.kind !== "waste" || now.act.covered) return;
  const say = limitReached("desktop", others, mine, saved.settings.limit ?? 60, dayKey(t), saved.limitDay);
  if (!say) return;
  saved.limitDay = dayKey(t); lastLive.at = 0; void save();
  card(say.title, say.text, [{ label: "OK", action: "done", main: true }], "note");
}
function tick(): void {
  const m = minute;
  minute = { seconds: 0, active: 0, switches: 0, cats: new Map(), kinds: { study: 0, waste: 0 } };
  const main = [...m.cats].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "neutral";
  // The minute's kind: study or waste if that took most of the minute's active seconds.
  const kind = m.kinds.study * 2 > m.active ? "study" : m.kinds.waste * 2 > m.active ? "waste" : "other";
  const { track, nudge } = step(saved.track, { now: Date.now(), active: m.active >= 30, category: main, switches: m.switches, slouching: null, kind, rest: resting() });
  saved.track = track;
  // step() counted a nudge; it is counted again in card() only if it is really shown.
  const today = track.days[dayKey(Date.now())];
  if (nudge && today) today.nudges--;
  const k = (saved.kinds[dayKey(Date.now())] ??= { study: 0, waste: 0 });
  k.study += m.kinds.study / 60; k.waste += m.kinds.waste / 60;
  void save();
  // The minute is judged as a whole, so only nudge if a time-waster is still in front (not the study you just switched to).
  if (nudge && now && now.act.kind === "waste" && !okay.has(now.act.label) && !hush()) { const m = message(now.act, crossContext("desktop", others, Date.now())); card(m.title, m.text); saved.lineStats = noteLine(saved.lineStats ?? {}, m.id, false); lastLine = m.id; }
  offMinute();
  void tellOthers(m.active >= 30 && now && !now.act.covered ? (resting() ? asBreak(now.act) : now.act) : null);
  limitCheck();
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
  // Back after 10+ minutes: what your other devices did meanwhile, but only if you came back to a time-waster.
  // Coming back to study (or anything else) it was an interruption, and it looked like a scrolling nudge.
  const left = liveAtLeave; // the await below can let another call clear it
  if (act?.kind === "waste" && !wasActive && left && t - left.at >= 10 * 60000) {
    // Chrome under the extension is this same PC: its note ("browser") is not another device.
    const own = (l: Live) => saved.settings.chromeCovered && l.device === "browser";
    const back = await online((u) => readLive(CONFIG, u)), say = back && welcomeBack("desktop", left.notes.filter((l) => !own(l)), back.filter((l) => !own(l)), t);
    // With buttons: a note, not a scrolling nudge (no budget, no "nudged you" to other devices, no re-entry here).
    if (say && !hush()) card("Welcome back", say, [{ label: "OK", action: "done", main: true }], "note");
  }
  // Stepping away: sync now, so your other devices and the report are current.
  if (!act && wasActive) { void sync(); const notes = await online((u) => readLive(CONFIG, u)); liveAtLeave = notes ? { notes, at: t } : null; }
  if (act) liveAtLeave = act && !wasActive ? null : liveAtLeave;
  wasActive = !!act;
  if (sig !== lastLive.sig || t - lastLive.at >= LIVE_HEARTBEAT_MS) {
    lastLive = { sig, at: t };
    await online((u) => publishLive(CONFIG, u, { live: 1, device: "desktop", wasteAt, kind, label: act?.label ?? "", score: act ? saved.track.score : 0, wasteToday: Math.round(saved.kinds[dayKey(t)]?.waste ?? 0), studyToday: Math.round(saved.kinds[dayKey(t)]?.study ?? 0), at: t, ...(saved.posture?.last?.present ? { seenAt: saved.posture.last.at } : {}), ...(saved.posture?.bases.length ? { posture: 1 as const } : {}), ...(liveNudgedAt ? { nudgedAt: liveNudgedAt } : {}), ...(saved.limitDay ? { limitDay: saved.limitDay } : {}), ...(saved.breaks?.length ? { breaks: saved.breaks } : {}), ...(saved.off?.s && t - (saved.off.s.endedAt ?? t) < 3600000 ? { offStudy: { d: "desktop" as const, s: saved.off.s, gaps: saved.off.gaps, at: t } } : {}) }));
  }
  others = (await online((u) => readLive(CONFIG, u))) ?? others;
  saved.breaks = mergeBreaks(saved.breaks ?? [], others.flatMap((l) => l.breaks ?? []), Date.now());
  offLearn();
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
  const why = !saved.settings.alerts ? "switch alerts are off" : okay.has(p.label) ? "you said Not now to this" : t < saved.track.intentUntil ? "Not now, a few minutes ago" : t - lastAlert < ALERT_GAP_MS ? "another nudge under 2 minutes ago" : playing() ? "playing a game" : resting() ? "on a break" : "";
  if (why) return held("switch", why);
  lastAlert = t;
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
  mainWin.on("close", (e) => { if (quitting) return; e.preventDefault(); mainWin?.hide(); liveView = false; if (saved.settings.mini !== false) widget?.showInactive(); });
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
let studyRun: { label: string; start: number; last: number } | null = null, wasteSince = 0, wasteLast = 0;
/** Every second: remembers your study run and when this stretch of time-wasting began. In memory only. */
let praise: { day: string; count: number } | null = null, wasteLabel = "";
function noteRun(act: Activity): void {
  const t = Date.now();
  // Left a time-waster for study on your own (5+ minutes there, no nudge in the last 5): a short, gentle note.
  // Only time actually on the time-waster counts: a 2+ minute gap starts a new stretch.
  if (act.kind === "study" && wasteSince && wasteLast - wasteSince >= 5 * 60000 && t - wasteLast < VISIT_GAP_MS && (!nudgedAt || t - nudgedAt >= 5 * 60000)) {
    const b = praiseBudget(praise, dayKey(t));
    praise = b.next;
    if (b.ok) { const p = praiseText(wasteLabel || "the time-waster", Math.round((wasteLast - wasteSince) / 60000)); new Notification({ title: p.title, body: p.text, silent: true }).show(); }
  }
  if (act.kind === "waste") wasteLabel = act.label;
  if (act.kind === "study") { studyRun = studyRun && t - studyRun.last < 3 * 60000 ? { ...studyRun, label: act.label, last: t } : { label: act.label, start: t, last: t }; wasteSince = 0; }
  else if (act.kind === "waste") { if (!wasteSince || t - wasteLast >= VISIT_GAP_MS) wasteSince = t; wasteLast = t; }
  else if (act.label) wasteSince = 0;
}
/** The nudge's words, from your own data: what you were studying, how long here, how much today. */
let lastLine = "";
function message(act: Activity, elsewhere: string | null): { title: string; text: string; id: string } {
  const t = Date.now(), d = new Date(), key = dayKey(t), study = studyRun && t - studyRun.last < 30 * 60000 ? studyRun : null;
  return nudgeText({
    app: act.label, hour: d.getHours(), minute: d.getMinutes(),
    minutesHere: wasteSince && t - wasteLast < VISIT_GAP_MS ? Math.round((wasteLast - wasteSince) / 60000) : null, wasteToday: saved.kinds[key] ? allToday("desktop", others, saved.kinds[key]!.waste, key, "wasteToday") : null, // all your devices, like Today
    studyLabel: study ? studyPhrase(study.label) : null, studyMin: study ? Math.max(1, Math.round((study.last - study.start) / 60000)) : null, studyAgoMin: study ? Math.round((t - study.last) / 60000) : null,
    elsewhere, nudgesToday: saved.track.days[key]?.nudges ?? 0, voice: voiceOf(saved.settings.voice, saved.settings.blunt), stats: saved.lineStats ?? {},
    limit: saved.settings.limit ?? 60, usedToday: saved.kinds[key] ? allToday("desktop", others, saved.kinds[key]!.waste, key, "wasteToday") : null, // the limit is across devices
  });
}

// ---- Games: ask first, stay quiet, then time's up --------------------------------------------------
/** True while a game you chose to play is in front: no nudges of any kind then. */
const playing = () => !!now?.act.game && phase(lastPlay(saved.plays), Date.now()) === "play";
/** No nudges at all: you're playing a game you chose to play, or on a break. */
const hush = () => playing() || resting();
// ---- "I'm on a break": no nudges, and time-wasters don't count (shared/src/breaks.ts) ----------------
const resting = () => breakUntil(saved.breaks ?? [], Date.now()) > 0;
/** Minutes of break, or 0 to end one. Other devices hear of it within a minute or two. */
function takeBreak(min: number): void {
  const t = Date.now();
  saved.breaks = min > 0 ? startBreak(saved.breaks ?? [], min, t) : endBreak(saved.breaks ?? [], t);
  saved.breakEnd = breakUntil(saved.breaks, t);
  pending = null; lastLive.at = 0;
  void save(); push();
}
/** When a time-waster was last in front here; starting counts as one, so a restart mid-break gives you 2 minutes. */
let wasteAt = Date.now();
/** Away from time-wasters for 2 minutes on every device: the break is over (breakAway). */
function awayCheck(waste: boolean): void {
  const t = Date.now();
  if (breakAway(saved.breaks ?? [], wasteAt, others.map((l) => l.wasteAt ?? 0), t)) takeBreak(0);
  if (waste) wasteAt = t;
}
function breakEnded(): void {
  const end = saved.breakEnd;
  if (!end || Date.now() < end) return;
  saved.breakEnd = 0; void save();
  // Only if it really ran out just now: not if it was ended early on another device.
  if (!(Date.now() - end < 2 * 60000 && saved.breaks?.some(([, b]) => b === end))) return;
  const ok = [{ label: "OK", action: "done", main: true }];
  // The time-waster in front is closed (a browser is minimised) and locked; games and the extension's Chrome are not.
  if (saved.settings.lockAfterBreak !== false && now?.act.kind === "waste" && !now.act.game && !now.act.covered) {
    lock = lockFor(now.act.label, Date.now());
    const { title, text } = lockText(now.act.label, lock.until, lockAction(now.look.exe) === "min" ? "minimised" : "closed");
    timeUpShown = Date.now();
    card(title, text, ok, "note");
    tell(`${lockAction(now.look.exe)} ${now.look.window}`);
  } else card(breakOver.title, breakOver.text, ok, "note");
}
/** The app or site locked after a break ran out, in memory only. */
let lock: Lock | null = null;
let askedFor = "", timeUpShown = 0;
const pruned = () => Object.fromEntries(Object.entries(saved.plays ?? {}).filter(([, p]) => Date.now() < p.until + COOL_MS));
/** Called every second with the window in front. */
function game(look: Look, act: Activity): void {
  if (!act.game || cardWin) return;
  const s = lastPlay(saved.plays), ph = phase(s, Date.now());
  if (ph === "play") { askedFor = ""; return; }
  if (ph === "ask") {
    // Once per time the game comes to the front, not every second.
    if (askedFor === `${act.label}:${look.window}`) return;
    askedFor = `${act.label}:${look.window}`;
    const { title, text } = askText(act.label);
    card(title, text, [...SESSION_CHOICES.map((m) => ({ label: choiceLabel(m), action: `play:${m}`, main: m === 30 })), { label: "Close it", action: "close" }], "game");
    return;
  }
  // Again at once if the game is still there or reopened; a few seconds let it close.
  if (Date.now() - timeUpShown < 5000) return;
  timeUpShown = Date.now();
  const { title, text } = timeUpText(s!, Date.now());
  card(title, text, [{ label: "Close it", action: "close", main: true }, ...(canExtend(s!, Date.now()) ? [{ label: "5 more minutes", action: "more" }] : [])], "timeup");
}

let nudgeTimes: number[] = [];
const held = (kind: string, why: string) => { saved.heldBack = [...(saved.heldBack ?? []), [Date.now(), kind, why] as [number, string, string]].slice(-30); };
/** True while the card up is a scrolling nudge: it belongs to the window it came up on. */
let cardScroll = false;
function card(title: string, text: string, buttons?: { label: string; action: string; main?: boolean }[], look = "scroll"): void {
  // Three nudges an hour at most; game questions and "time's up" don't count.
  if (!buttons) {
    // Your phone or the Chrome extension nudged you a moment ago: one nudge is enough.
    if (nudgedElsewhere("desktop", others, Date.now())) return held(title, "another device nudged you just now");
    const b = nudgeBudget(nudgeTimes, Date.now()); nudgeTimes = b.times; if (!b.ok) return held(title, "three nudges in the last hour");
    liveNudgedAt = nudgedAt = Date.now(); lastLive.at = 0;
    const day = saved.track.days[dayKey(Date.now())];
    if (day) day.nudges++;
    if (now) void tellOthers(now.act);
  }
  const target = now?.look.window ?? 0, back = lastStudy && lastStudy.window !== target && Date.now() - lastStudy.at < 30 * 60000 ? lastStudy : null;
  cardWin?.destroy();
  cardScroll = !buttons;
  const d = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).bounds;
  cardWin = new BrowserWindow({ ...d, frame: false, transparent: true, resizable: false, movable: false, alwaysOnTop: true, skipTaskbar: true, show: false, title: "Mirror nudge", webPreferences: prefs });
  cardWin.setAlwaysOnTop(true, "screen-saver");
  void cardWin.loadFile(file("card.html"));
  cardWin.webContents.once("did-finish-load", () => {
    cardWin?.webContents.send("card", { title, text, back: back?.label ?? null, buttons, look, rest: breakOffer(saved.breaks ?? [], Date.now()), breakNow: now?.act.streaming ? breakNow(saved.breaks ?? [], Date.now()) : 0 });
    cardWin?.show(); cardWin?.focus();
  });
  cardAction = (action) => {
    cardWin?.destroy(); cardWin = null;
    if (action === "back" && back) tell(`focus ${back.window}`);
    if (action === "away" && target) tell(`min ${target}`);
    // Games: start or extend a session, or close the game the normal way.
    const g = now?.act.game ? now.act.label : "";
    if (action === "close" && target) { tell(`close ${target}`); askedFor = ""; timeUpShown = Date.now(); }
    if (g && action.startsWith("play:")) { saved.plays = { ...pruned(), [g]: startSession(g, Math.min(240, Math.max(5, Number(action.slice(5)) || 30)), Date.now()) }; void save(); }
    const p = lastPlay(saved.plays);
    if (g && action === "more" && p && canExtend(p, Date.now())) { saved.plays = { ...pruned(), [p.app]: extend(p, Date.now()) }; timeUpShown = 0; void save(); }
    if (action.startsWith("break:")) takeBreak(Number(action.slice(6)) || 15);
    // "Not now", once today's breaks are used up: an hour on Netflix and other streaming, otherwise the usual.
    if (action === "posture-mute" && saved.posture) { saved.posture.muteUntil = Date.now() + 3600000; void save(); }
    if (action === "posture-fine" && saved.posture?.nudgePose) { saved.posture = { ...saved.posture, bases: [...saved.posture.bases, saved.posture.nudgePose].slice(-5), nudgePose: undefined, coach: undefined, follow: null }; void save(); push(); }
    if (action === "posture-page") { showMain(); void mainWin?.webContents.executeJavaScript('location.hash = "#posture"'); }
    if (action === "study") thisIsStudy(target);
    if (action.startsWith("off-")) offCard(action);
    if (action === "purpose") { saved.track.intentUntil = Date.now() + intentMinutes(!!now?.act.streaming) * 60000; if (now?.act.label) okay.add(now.act.label); void save(); }
  };
}
let cardAction: (a: string) => void = () => {};
let liveNudgedAt = 0;
/** "This is study": the program, or in a browser the page (without its "(3)" of unread messages). In memory only, until you've been away two minutes. */
let studyVisit: { key: string; at: number } | null = null;
const visitOf = (l: Look) => (BROWSERS[l.exe.toLowerCase()] ? `${l.window}|${l.title.replace(/^\(\d+\+?\)\s*/, "")}` : l.exe.toLowerCase());
/** "This is study" on a nudge: this visit only (rules are made in Teach Mirror), and this stretch's minutes back. */
function thisIsStudy(window: number): void {
  const n = now;
  if (!n || n.look.window !== window) return;
  studyVisit = { key: visitOf(n.look), at: Date.now() };
  const min = wasteSince ? Math.ceil((wasteLast - wasteSince) / 60000) : 0, key = dayKey(Date.now());
  wasteSince = 0;
  if (min && saved.track.days[key]) saved.track.days[key] = reclaim(saved.track.days[key]!, min, n.act.category, new Date().getHours());
  const k = saved.kinds[key];
  if (min && k) { const m = Math.min(min, k.waste); k.waste -= m; k.study += m; }
  void save(); push();
}

// ---- Studying off-screen (shared/src/offstudy.ts): one session on all your devices, paused by what's in front ----
let offOther = 0, evidence = 0;
const offSaved = () => (saved.off ??= { s: null, gaps: [], credited: [] });
const offNotes = (): OffNote[] => [...(saved.off?.s ? [{ d: "desktop" as const, s: saved.off.s, gaps: saved.off.gaps, at: Date.now() }] : []), ...others.flatMap((l) => (l.offStudy && l.device !== "desktop" ? [l.offStudy] : []))];
const offNow = () => offState(offNotes(), saved.breaks ?? [], Date.now());
function offStart(since: number, auto = false): void {
  Object.assign(offSaved(), { s: { since, by: "desktop", ...(auto ? { auto: true } : {}) }, gaps: [], seen: false, absent: 0, asked: 0 });
  lastLive.at = 0; void save(); push();
}
function offEnd(at: number): void {
  const o = saved.off;
  if (!o?.s) return;
  o.s = { ...o.s, endedAt: at }; o.gaps = closeGaps(o.gaps, at);
  lastLive.at = 0; void save(); push();
}
/** Another device started, stopped or answered for the session: take the newest. */
function offLearn(): void {
  const m = others.reduce<OffSession | null>((a, l) => mergeSession(a, l.offStudy?.s ?? null), saved.off?.s ?? null);
  if (!m) return;
  const o = offSaved();
  if (m.since !== o.s?.since) Object.assign(o, { gaps: [], seen: false, absent: 0, asked: 0 });
  o.s = m;
}
/** Every second: what's in front here pauses the session (or counts as screen study). */
function offSecond(kind: "study" | "waste" | "other" | null): void {
  const o = saved.off;
  if (!o?.s || !offNow()?.running) return;
  offOther = kind === "other" ? offOther || Date.now() : 0;
  const g = offTrack(o.gaps, kind, Date.now(), offOther);
  if (JSON.stringify(g) !== JSON.stringify(o.gaps)) { o.gaps = g; lastLive.at = 0; }
}
/** Every minute: credit an ended session, ask "Still studying?", and say when a long pause ended it. */
function offMinute(): void {
  const o = saved.off, st = offNow(), t = Date.now();
  if (!o || !st) return;
  const c = offCredit(st, "desktop", t, o.credited);
  if (c) {
    const key = dayKey(c.since);
    if (c.min > 0) { saved.track.days[key] = addOff(saved.track.days[key] ?? newDay(), c.min); (saved.kinds[key] ??= { study: 0, waste: 0 }).study += c.min; }
    if (st.s.auto && c.min > 0) o.hits = [(o.hits?.[0] ?? 0) + 1, o.hits?.[1] ?? 0];
    o.credited = [...o.credited, c.since].slice(-20);
    void save();
  }
  if (st.s.by !== "desktop") return;
  if (st.running && st.askAt && t >= st.askAt && o.asked !== st.askAt) {
    o.asked = st.askAt;
    card("Still studying?", `Your off-screen study timer has run ${st.min} minutes. Still at it? With no answer in 10 minutes it stops at this point.`, [{ label: "Still studying", action: "off-ok", main: true }, { label: "Stop", action: "off-stop" }], "note");
  }
  if (!st.running && st.why === "paused" && o.told !== st.s.since && t - st.endAt! < 30 * 60000) {
    o.told = st.s.since;
    new Notification({ title: "Back to studying?", body: `Your off-screen study stopped after a 20-minute pause (${st.min} min counted). Start it again in Mirror when you're back.`, silent: true }).show();
  }
}
/** The camera's last 10 checks: at the desk or not. */
const camSeen: boolean[] = [];
function offCamera(present: boolean, t: number): void {
  camSeen.push(present);
  if (camSeen.length > 10) camSeen.shift();
  const o = offSaved(), st = offNow();
  if (st?.running) {
    // You left the desk: two checks in a row with nobody, if the camera saw you during this session.
    if (present) { o.seen = true; o.absent = 0; o.gaps = closeGap(o.gaps, t, "away"); }
    else if (o.seen) { o.absent ||= t; if (camSeen.slice(-2).every((x) => !x)) o.gaps = addGap(o.gaps, o.absent, "away"); }
    lastLive.at = 0;
    return;
  }
  // At the desk (8 of the last 10 checks), not touching the laptop, the phone not in use: maybe studying on paper.
  const idle = now?.look.idle ?? 0;
  const phoneBusy = others.some((l) => l.device === "phone" && t - l.at < LIVE_FRESH_MS && l.kind !== "away");
  if (!present || camSeen.length < 10 || camSeen.filter(Boolean).length < 8 || idle < 60 || phoneBusy) { evidence = 0; return; }
  evidence ||= Math.max(t - idle * 1000, t - 10 * 60000);
  const mode = saved.settings.offCam ?? "ask", today = dayKey(t), noes = o.no?.[0] === today ? o.no[1] : 0;
  if (mode === "off" || hush() || t - (o.lastAsk ?? 0) < 3600000 || noes >= 2 || t - evidence < (mode === "start" ? 10 : 15) * 60000) return;
  const min = Math.round((t - evidence) / 60000);
  o.lastAsk = t; o.from = evidence; evidence = 0;
  if (mode === "start") {
    offStart(o.from, true);
    card("Counting this as off-screen study", `You've been at the desk ${min} minutes without using the laptop or your phone, so Mirror started your off-screen study timer from then. It stops when you leave the desk. Not studying? Say so and it's removed.`, [{ label: "OK", action: "done", main: true }, { label: "Not study", action: "off-reject" }], "note");
  } else card("Studying off-screen?", `You've been at the desk ${min} minutes without using the laptop or your phone. Count it as off-screen study? Mirror can't see devices it isn't on.`, [{ label: "Yes, count it", action: "off-yes", main: true }, { label: "Not study", action: "off-no" }], "note");
}
function offCard(action: string): void {
  const o = offSaved(), t = Date.now();
  if (action === "off-ok" && o.s) { o.s = { ...o.s, okAt: t }; lastLive.at = 0; }
  if (action === "off-stop") offEnd(t);
  if (action === "off-yes" && o.from) offStart(o.from);
  if (action === "off-no") o.no = [dayKey(t), (o.no?.[0] === dayKey(t) ? o.no[1] : 0) + 1];
  if (action === "off-reject" && o.s) {
    offEnd(o.s.since);
    const [kept, rejected] = [o.hits?.[0] ?? 0, (o.hits?.[1] ?? 0) + 1];
    o.hits = [kept, rejected];
    // Wrong too often: ask first again, and say why.
    if (kept + rejected >= 5 && rejected / (kept + rejected) > 0.3 && saved.settings.offCam === "start") {
      saved.settings.offCam = "ask";
      new Notification({ title: "Mirror will ask first again", body: `${rejected} of the last ${kept + rejected} sessions it started weren't study, so it asks before counting from now on. You can change this on the Nudges page.`, silent: true }).show();
    }
  }
  void save(); push();
}
/** "+ Add off-screen study" for today or yesterday: 15-minute steps, at most 12 hours a day. */
function offAdd(yesterday: boolean, min: number): number {
  const key = dayKey(yesterday ? dayStart(Date.now()) - 1 : Date.now()), d = saved.track.days[key] ?? newDay();
  const add = canAdd(min, d.offMin ?? 0, d.screenMin, 0);
  if (add <= 0) return 0;
  saved.track.days[key] = addOff(d, add);
  (saved.kinds[key] ??= { study: 0, waste: 0 }).study += add;
  void save(); push();
  return add;
}
function offShow() {
  const st = offNow(), t = Date.now(), y = dayKey(dayStart(t) - 1);
  const show = st && (st.running || t - (st.endAt ?? 0) < 30 * 60000) && st.endAt !== st.s.since;
  return { st: show ? { running: st.running, min: st.min, words: offWords(st, offNotes()), auto: !!st.s.auto } : null, today: saved.track.days[dayKey(t)]?.offMin ?? 0, yesterday: saved.track.days[y]?.offMin ?? 0 };
}

// ---- Posture: a camera check every minute, judged with the same code as Chrome and the phone -------
let looking: BrowserWindow | null = null, lookedAt = 0, liveView = false;
// "I'm sitting fine": a wrong nudge saves the pose from that check as another good posture.
const POSTURE_BUTTONS = [{ label: "Done", action: "done", main: true }, { label: "I'm sitting fine", action: "posture-fine" }, { label: "Not for an hour", action: "posture-mute" }];
function postureCheck(): void {
  const p = saved.posture, t = Date.now();
  if (!p?.bases.length || looking || liveView || !now || now.look.exe.toLowerCase() === "lockapp.exe" || hush()) return;
  const following = !!p.follow && t <= p.follow.until;
  if (t - lookedAt < (following ? FOLLOW.everyMs : 60000) - 2000) return;
  lookedAt = t;
  const w = (looking = new BrowserWindow({ show: false, width: 640, height: 480, webPreferences: { ...prefs, backgroundThrottling: false } }));
  void w.loadFile(file("look.html"), { hash: encodeURIComponent(JSON.stringify({ bases: p.bases, following })) });
  // A check that hangs is closed after 30 seconds.
  setTimeout(() => { if (looking === w) { w.destroy(); looking = null; } }, 30000);
}
function postureReading(r: Reading | null, error: string): void {
  looking?.destroy(); looking = null;
  const p = saved.posture, t = Date.now();
  if (!p) return;
  p.error = error;
  if (!r) return;
  p.last = { ...r, at: t };
  offCamera(r.present, t);
  saved.track = addReading(saved.track, t, r);
  // Not at once: a sure slouch starts follow-up checks every 30 seconds, and three confirmations earn a word.
  const step_ = postureStep(p.follow, r, t);
  p.follow = step_.follow;
  const quiet = t < (p.muteUntil ?? 0) || t < saved.track.intentUntil || hush();
  const nudging = !!step_.nudge && !quiet && !postureQuiet(p.coach) && t - (p.nudgedAt ?? 0) >= postureGapMs(p.unheeded ?? 0);
  // Unclear checks, a camera that moved, and one reminder after an ignored nudge.
  const coached = postureCoach(p.coach, r, t, nudging);
  p.coach = coached.coach;
  if (coached.say && !quiet) {
    const k = coached.say.kind;
    card(coached.say.title, coached.say.text, k === "moved" ? [{ label: "Set my good posture again", action: "posture-page", main: true }, { label: "Not now", action: "done" }]
      : k === "unclear" ? [{ label: "OK", action: "done", main: true }] : POSTURE_BUTTONS, "posture");
  }
  p.unheeded = unheededAfter(p.unheeded, r.slouching, !!step_.nudge && nudging);
  if (!step_.nudge || !nudging) return;
  p.nudgedAt = t;
  if (r.pose) p.nudgePose = r.pose;
  const d = (saved.track.days[dayKey(t)] ??= newDay());
  d.postureNudges = (d.postureNudges ?? 0) + 1;
  p.log = [...(p.log ?? []), nudgeDetail(step_.nudge, t, "laptop")].slice(-50);
  card("Sit up", postureText(step_.nudge.why), POSTURE_BUTTONS, "posture");
}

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
  // Seven bars, oldest first, with empty days kept so the week reads left to right.
  const today = dayKey(Date.now()), bars = Array.from({ length: 7 }, (_, i) => shiftDay(today, i - 6)).map((date) => {
    const r = rows.find((x) => x.date === date);
    return { date, study: r?.all.studyMin ?? 0, waste: r ? wasted(r.all) ?? 0 : 0, known: !!r };
  });
  const before = weekTotals(lastDays(rows, today, 7, 1)), perDay = (m: number | null, d: number) => (m === null || !d ? null : m / d);
  const nudges = rows.find((r) => r.date === today)?.all;
  return { all: cloudDays.length > 0, days: w.days, wastePerDay: Math.round((w.doomMin ?? 0) / w.days), studyPerDay: Math.round((w.studyMin ?? 0) / w.days), screenPerDay: Math.round((w.screenMin ?? 0) / w.days),
    best: byDay[0], worst: byDay.at(-1), under: now.filter((r) => (wasted(r.all) ?? 0) <= limit).length, bars,
    vsWaste: before.days >= 4 ? change(perDay(w.doomMin, w.days), perDay(before.doomMin, before.days)) : null,
    vsStudy: before.days >= 4 ? change(perDay(w.studyMin, w.days), perDay(before.studyMin, before.days)) : null,
    streak: goalStreak(now, limit).streak, worstHours: worstBest(hourAverages(now)),
    nudgesToday: nudges ? { shown: nudges.nudges ?? 0, back: nudges.nudgeBack ?? 0 } : null };
}
/** Today's programs, longest first, with how Mirror sorts each (for Teach Mirror). */
function programList() {
  return [...programs].filter(([, e]) => e.secs >= 60).sort((a, b) => b[1].secs - a[1].secs).slice(0, 15).map(([exe, e]) => {
    const a = desktopActivity(exe, "", saved.settings.chromeCovered, saved.rules ?? {}, e.game);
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
    today: { screen: day?.screenMin ?? 0, doom: day?.doomMin ?? 0, study: Math.round(k?.study ?? 0), waste: allToday("desktop", others, k?.waste ?? 0, dayKey(Date.now()), "wasteToday"), studyAll: allToday("desktop", others, k?.study ?? 0, dayKey(Date.now()), "studyToday") },
    paused: Date.now() < saved.track.intentUntil, rest: { until: breakUntil(saved.breaks ?? [], Date.now()), left: breakLeft(saved.breaks ?? [], Date.now()) }, settings: saved.settings,
    account: a ? { email: a.session.email, lastSync: saved.lastSync, error: saved.syncError } : null,
    others: liveLines("desktop", others, Date.now()),
    hourly: day?.hourlyDoom ?? new Array<number>(24).fill(0),
    band: { study: day?.hourlyStudy ?? new Array<number>(24).fill(0), waste: day?.hourlyWaste ?? new Array<number>(24).fill(0) },
    wasters: [...wasters].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([label, secs]) => ({ label, min: Math.round(secs / 60) })).filter((x) => x.min >= 1),
    nudges: { shown: day?.nudges ?? 0, back: day?.nudgeBack ?? 0 },
    off: offShow(),
    week: weekInfo(), programs: programList(), version: app.getVersion(), update: updateNote,
    posture: { bases: saved.posture?.bases ?? [], last: saved.posture?.last ?? null, error: saved.posture?.error ?? "", hits: saved.posture?.follow && Date.now() <= saved.posture.follow.until ? saved.posture.follow.hits : 0,
      today: day?.postureNudges ?? 0, sure: day?.sureHours ?? null, slouch: day?.slouchHours ?? null, log: (saved.posture?.log ?? []).slice(-5).reverse() },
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
    case "lockAfterBreak": s.lockAfterBreak = !!msg.on; break;
    case "voice": s.voice = voiceOf(msg.voice); break;
    case "chrome": s.chromeCovered = !!msg.on; break;
    case "login": s.atLogin = !!msg.on; app.setLoginItemSettings({ openAtLogin: s.atLogin, args: ["--hidden"] }); break;
    case "break": takeBreak(Number(msg.min) || 0); return;
    case "off": if (msg.on) offStart(Date.now()); else offEnd(Date.now()); return;
    case "off-add": return offAdd(msg.day === "yesterday", Number(msg.min) || 0);
    case "offcam": if (["ask", "start", "off"].includes(String(msg.mode))) s.offCam = msg.mode as "ask"; break;
    case "pause": saved.track.intentUntil = Date.now() + spec.nudge.intentMin * 60000; break;
    case "open": showMain(); return;
    case "show-mini": mainWin?.hide(); liveView = false; widget?.showInactive(); return;
    case "hide": widget?.hide(); return;
    case "mini": s.mini = !!msg.on; break;
    case "limit": s.limit = Math.max(15, Math.min(300, (s.limit ?? 60) + Number(msg.delta || 0))); break;
    case "setup-done": s.setupSeen = true; break;
    case "tour-done": s.tourSeen = true; break;
    case "rule": {
      const exe = String(msg.exe).toLowerCase(), kind = msg.kind as ExeRules[string] | null;
      saved.rules = { ...(saved.rules ?? {}) };
      studyVisit = null;
      if (kind && ["study", "waste", "other", "game"].includes(kind)) saved.rules[exe] = kind; else delete saved.rules[exe];
      break;
    }
    case "update": await update(true); return;
    case "reading": postureReading((msg.reading as Reading | null) ?? null, String(msg.error ?? "")); break;
    case "posture-live": liveView = !!msg.on; return;
    case "posture-base": {
      if (!usable(msg.base)) return;
      const bases = msg.add && saved.posture?.bases.length ? [...saved.posture.bases, msg.base].slice(-5) : [msg.base];
      saved.posture = { ...(saved.posture ?? {}), bases, follow: null, last: null, error: "", coach: undefined };
      lastLive.at = 0; // tell the extension soon that this app checks posture now
      break;
    }
    case "posture-off": delete saved.posture; lastLive.at = 0; break;
    case "test": card("Taking a break?", "This is a test nudge. Instagram for 25 seconds. You were studying a moment ago."); return;
    case "sync": await sync(); return;
    case "signin": {
      const session = await signIn(CONFIG, String(msg.email).trim(), String(msg.password));
      const vault = await getVault(CONFIG, session);
      if (!vault) throw new Error("Set up your account in the Chrome extension or on the website first, then sign in here.");
      keepAccount({ session, key: await unlock(session, vault, String(msg.words)), deviceId: (saved.deviceId ??= account()?.deviceId ?? crypto.randomUUID()) });
      await sync();
      return;
    }
    case "wipe": {
      const a = account();
      // Everything on this PC: totals, rules, posture, breaks, account, device id. "Start at login" is Windows' setting, so it stays as it is.
      saved = { ...fresh_(), settings: { ...fresh_().settings, atLogin: saved.settings.atLogin } };
      cardWin?.destroy(); cardWin = null; looking?.destroy(); looking = null;
      liveView = false; others = []; cloudDays = []; programs = new Map(); wasters = new Map(); lock = null; studyVisit = null; pending = null;
      studyRun = null; wasteSince = wasteLast = 0; praise = null; nudgeTimes = []; lastTitles.clear(); camSeen.length = 0; liveAtLeave = null; lastLive.at = 0;
      minute = { seconds: 0, active: 0, switches: 0, cats: new Map(), kinds: { study: 0, waste: 0 } };
      if (a) await signOut(CONFIG, a.session).catch(() => {});
      break;
    }
    case "signout": { const a = account(); keepAccount(null); if (a) await signOut(CONFIG, a.session).catch(() => {}); break; }
  }
  void save(); push();
});

// Tests and rehearsals keep their data apart from yours.
if (process.env.MIRROR_PROFILE) app.setPath("userData", process.env.MIRROR_PROFILE);
// mirror://vision/<file>: the pose model's files, for the camera pages. Only that folder, only these three files.
protocol.registerSchemesAsPrivileged([{ scheme: "mirror", privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }]);
const VISION: Record<string, string> = { "vision_wasm_internal.js": "text/javascript", "vision_wasm_internal.wasm": "application/wasm", "pose_landmarker_full.task": "application/octet-stream" };
const serveVision = () => protocol.handle("mirror", async (req) => {
  const u = new URL(req.url), name = u.pathname.replace(/^\//, ""), type = VISION[name];
  if (u.host !== "vision" || !type) return new Response("Not found", { status: 404 });
  return new Response(await readFile(file(`vision/${name}`)), { headers: { "content-type": type, "access-control-allow-origin": "*" } });
});
app.requestSingleInstanceLock() || app.quit();
app.on("second-instance", () => showMain());
app.on("window-all-closed", () => {}); // stays in the tray
app.on("before-quit", () => { quitting = true; helper?.stdin.end(); });
// ---- Updates: new versions come from the project's GitHub releases -------------------------------------
let updateNote = "", updateListening = false;
async function update(asked: boolean): Promise<void> {
  if (!app.isPackaged) { updateNote = "Updates work in the installed app."; push(); return; }
  try {
    const { autoUpdater } = await import("electron-updater");
    autoUpdater.autoDownload = true;
    if (!updateListening) { updateListening = true; autoUpdater.on("update-downloaded", (i) => { updateNote = `Version ${i.version} is ready: it installs when Mirror restarts.`; push(); }); }
    const r = await autoUpdater.checkForUpdates();
    updateNote = r && r.updateInfo.version !== app.getVersion() ? `Downloading version ${r.updateInfo.version}…` : asked ? "You have the latest version." : "";
  } catch (e) { updateNote = asked ? "Couldn't check for updates right now." : ""; console.error(e); }
  push();
}

void app.whenReady().then(async () => {
  app.setAppUserModelId("app.mirror.desktop");
  serveVision();
  await load();
  makeWidget();
  // Started by Windows at sign-in: stay quiet in the corner. Started by you: open the main window.
  if (process.argv.includes("--hidden")) { if (saved.settings.mini !== false) widget?.once("ready-to-show", () => widget?.showInactive()); } else showMain();
  tray = new Tray(nativeImage.createFromPath(file("icon.png")).resize({ width: 16, height: 16 }));
  tray.setToolTip("Mirror");
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "Open Mirror", click: () => showMain() },
    { label: "Show the small window", click: () => widget?.showInactive() },
    { label: "Take a 30-minute break", click: () => takeBreak(30) },
    { label: "End the break", click: () => takeBreak(0) },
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
