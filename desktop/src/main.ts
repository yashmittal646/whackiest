// Mirror for the Windows desktop. It watches which window is in front, scores it with the same code as
// the extension and phone, nudges you, and syncs daily totals as part of the laptop. Window titles are
// sorted in memory and dropped; only daily totals and settings are written to disk.
import { app, BrowserWindow, ipcMain, Menu, nativeImage, safeStorage, screen, Tray } from "electron";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createInterface } from "node:readline";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { syncDue, crossContext, LIVE_HEARTBEAT_MS, liveLines, publishLive, readLive, welcomeBack, type Live, CloudError, dayKey, desktopActivity, fresh, getVault, newTrack, signIn, signOut, spec, step, toPacket, unlock, upload, wasteSwitch, type Activity, type CloudConfig, type Session, type Track } from "@mirror/shared";

declare const __CONFIG__: CloudConfig;
const CONFIG = __CONFIG__;
const IDLE_SEC = 120, ALERT_MS = spec.switchAlertSec * 1000, ALERT_GAP_MS = spec.switchAlertGapMin * 60000;
const file = (name: string) => join(__dirname, name);
// Inside an installed app most files live in an archive; the helper script is kept outside it so PowerShell can read it.
const unpacked = (name: string) => file(name).replace(/app\.asar([\\/])/, "app.asar.unpacked$1");

interface Account { session: Session; key: string; deviceId: string }
interface Saved {
  track: Track;
  /** Minutes studying and on time-wasters per day. Kinds only, never what the window was. */
  kinds: Record<string, { study: number; waste: number }>;
  settings: { chromeCovered: boolean; alerts: boolean; widget: { x: number; y: number } | null; atLogin: boolean };
  /** The account, encrypted with Windows' own per-user protection (DPAPI). */
  account: string | null;
  sent: Record<string, string>;
  lastSync: number;
  syncError: string;
  /** This computer's id, kept through sign-outs so re-uploaded days replace themselves. */
  deviceId?: string;
  failures?: number;
  lastTry?: number;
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

function see(look: Look): void {
  if (mine(look)) return; // our own widget and card are not something you are doing
  const act = desktopActivity(look.exe, look.title, saved.settings.chromeCovered);
  const present = look.idle < IDLE_SEC && !!look.exe && look.exe.toLowerCase() !== "lockapp.exe";
  now = { look, act };
  minute.seconds++;
  if (present && !act.covered) {
    minute.active++;
    minute.cats.set(act.category, (minute.cats.get(act.category) ?? 0) + 1);
    if (act.kind === "study" || act.kind === "waste") minute.kinds[act.kind]++;
  }
  if (look.window !== lastWindow) { if (lastWindow && !act.covered) minute.switches++; lastWindow = look.window; }
  if (act.kind === "study") lastStudy = { window: look.window, label: act.label.replace(/^Studying: /, "") };
  // A blank title is a window on its way somewhere, not a place you were.
  if (act.label || act.kind !== "other") {
    if (wasteSwitch(before, act) && present) pending = { window: look.window, label: act.label, at: Date.now() + ALERT_MS, fromStudy: before?.kind === "study" };
    before = act;
  }
  if (pending && (look.window !== pending.window || act.kind !== "waste")) pending = null;
  if (pending && Date.now() >= pending.at) { const p = pending; pending = null; void switchAlert(p); }
  if (minute.seconds >= 60) tick();
  push();
}

function tick(): void {
  const m = minute;
  minute = { seconds: 0, active: 0, switches: 0, cats: new Map(), kinds: { study: 0, waste: 0 } };
  const main = [...m.cats].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "neutral";
  const { track, nudge } = step(saved.track, { now: Date.now(), active: m.active >= 30, category: main, switches: m.switches, slouching: null });
  saved.track = track;
  const k = (saved.kinds[dayKey(Date.now())] ??= { study: 0, waste: 0 });
  k.study += m.kinds.study / 60; k.waste += m.kinds.waste / 60;
  void save();
  if (nudge && now && !okay.has(now.act.label)) card("Still what you came for?", `You've been on ${now.act.label || "time-wasters"} for a while.`);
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

async function switchAlert(p: { window: number; label: string; fromStudy: boolean }): Promise<void> {
  const t = Date.now();
  if (!saved.settings.alerts || okay.has(p.label) || t < saved.track.intentUntil || t - lastAlert < ALERT_GAP_MS) return;
  lastAlert = t;
  const elsewhere = crossContext("desktop", (await online((u) => readLive(CONFIG, u))) ?? others, t);
  card("Still what you came for?", `${p.label} for ${spec.switchAlertSec} seconds.${p.fromStudy ? " You were studying a moment ago." : elsewhere ? ` ${elsewhere}` : ""}`);
}

// ---- Windows: the floating widget and the nudge card ---------------------------------------------
let widget: BrowserWindow | null = null, cardWin: BrowserWindow | null = null, tray: Tray | null = null, quitting = false;
const prefs = { preload: file("preload.cjs"), contextIsolation: true, sandbox: true, nodeIntegration: false };

function makeWidget(): void {
  const area = screen.getPrimaryDisplay().workArea, pos = saved.settings.widget ?? { x: area.x + area.width - 340, y: area.y + 20 };
  widget = new BrowserWindow({ ...pos, width: 320, height: 214, icon: file("icon.png"), frame: false, resizable: false, alwaysOnTop: true, skipTaskbar: true, show: false, backgroundColor: "#bfeccb", title: "Mirror", webPreferences: prefs });
  widget.setAlwaysOnTop(true, "floating");
  void widget.loadFile(file("widget.html"));
  widget.once("ready-to-show", () => widget?.showInactive());
  widget.on("moved", () => { const [x, y] = widget!.getPosition(); saved.settings.widget = { x: x!, y: y! }; void save(); });
  widget.on("close", (e) => { if (!quitting) { e.preventDefault(); widget?.hide(); } });
}

function card(title: string, text: string): void {
  const target = now?.look.window ?? 0, back = lastStudy && lastStudy.window !== target ? lastStudy : null;
  cardWin?.destroy();
  const d = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).bounds;
  cardWin = new BrowserWindow({ ...d, frame: false, transparent: true, resizable: false, movable: false, alwaysOnTop: true, skipTaskbar: true, show: false, title: "Mirror nudge", webPreferences: prefs });
  cardWin.setAlwaysOnTop(true, "screen-saver");
  void cardWin.loadFile(file("card.html"));
  cardWin.webContents.once("did-finish-load", () => {
    cardWin?.webContents.send("card", { title, text, back: back?.label ?? null });
    cardWin?.show(); cardWin?.focus();
  });
  cardAction = (action) => {
    cardWin?.destroy(); cardWin = null;
    if (action === "back" && back) tell(`focus ${back.window}`);
    if (action === "away" && target) tell(`min ${target}`);
    if (action === "purpose") { saved.track.intentUntil = Date.now() + spec.nudge.intentMin * 60000; if (now?.act.label) okay.add(now.act.label); void save(); }
  };
}
let cardAction: (a: string) => void = () => {};

function push(): void {
  if (!widget || widget.isDestroyed()) return;
  const day = saved.track.days[dayKey(Date.now())], k = saved.kinds[dayKey(Date.now())], a = account();
  widget.webContents.send("state", {
    score: saved.track.score, parts: saved.track.parts,
    doing: now?.act.label ?? "", kind: now?.act.kind ?? "other", covered: !!now?.act.covered, away: !now || now.look.idle >= IDLE_SEC,
    today: { screen: day?.screenMin ?? 0, doom: day?.doomMin ?? 0, study: Math.round(k?.study ?? 0), waste: Math.round(k?.waste ?? 0) },
    paused: Date.now() < saved.track.intentUntil, settings: saved.settings,
    account: a ? { email: a.session.email, lastSync: saved.lastSync, error: saved.syncError } : null,
    others: liveLines("desktop", others, Date.now()),
  });
}

// ---- Sync: daily totals join the laptop's in the report ------------------------------------------
async function sync(): Promise<void> {
  await online(async (u) => {
    try {
      const todo = Object.entries(saved.track.days).filter(([date, day]) => saved.sent[date] !== JSON.stringify(day));
      await upload(CONFIG, u, account()!.deviceId, todo.map(([date, day]) => toPacket(date, day, false, Date.now())));
      for (const [date, day] of todo) saved.sent[date] = JSON.stringify(day);
      saved.lastSync = Date.now(); saved.syncError = ""; saved.failures = 0;
    } catch (e) {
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
    case "chrome": s.chromeCovered = !!msg.on; break;
    case "login": s.atLogin = !!msg.on; app.setLoginItemSettings({ openAtLogin: s.atLogin }); break;
    case "pause": saved.track.intentUntil = Date.now() + spec.nudge.intentMin * 60000; break;
    case "size": widget?.setSize(320, msg.open ? 600 : 214); return;
    case "hide": widget?.hide(); return;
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
app.on("second-instance", () => widget?.show());
app.on("window-all-closed", () => {}); // stays in the tray
app.on("before-quit", () => { quitting = true; helper?.stdin.end(); });
void app.whenReady().then(async () => {
  app.setAppUserModelId("app.mirror.desktop");
  await load();
  makeWidget();
  tray = new Tray(nativeImage.createFromPath(file("icon.png")).resize({ width: 16, height: 16 }));
  tray.setToolTip("Mirror");
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "Show Mirror", click: () => widget?.show() },
    { label: "Pause nudges for 20 minutes", click: () => { saved.track.intentUntil = Date.now() + spec.nudge.intentMin * 60000; void save(); push(); } },
    { type: "separator" },
    { label: "Quit Mirror", click: () => app.quit() },
  ]));
  tray.on("click", () => widget?.show());
  startHelper();
  // Every minute: sync if due (10 minutes, or backing off after failures).
  setInterval(() => { if (syncDue(saved, Date.now())) void sync(); }, 60000);
  void sync();
});
