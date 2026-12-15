import { sleepCost, sleepCostText, dayRows, desk, faceSummary, nudgeStats, phoneUse, wasteKinds, week as weekTotals, window as lastDays, changeWords, deleteOrphans, orphanRecords, readDevices, removeDevice, type Device, liveLines, readLive, buildReport, deleteAccount, download, fresh, getVault, hourly, MIN_NIGHTS, parsePacket, samplePackets, setUpVault, signIn, signOut, signUp, unlock, type CloudConfig, type DevicePacket, type Session, type Unlocked, type Vault } from "@mirror/shared";
import { startLanding } from "./landing.ts";
import { hours, nightEye } from "./moon.ts";
import { drawHandoff, hourLabel, HOURS, minutes } from "./chart.ts";

declare const __CONFIG__: CloudConfig;
const C = __CONFIG__;
function $<T extends HTMLElement = HTMLElement>(id: string): T {
  const e = document.getElementById(id);
  if (!e) throw new Error(`Missing #${id}`);
  return e as T;
}
const val = (id: string) => $<HTMLInputElement>(id).value;

let session: Session | null = null, vault: Vault | null = null, pendingKey = "";
let me: Unlocked | null = null, cloud: DevicePacket[] = [], imported: DevicePacket[] = [], sampleRow: string | null = null;
const source = $<HTMLSelectElement>("source"), night = $<HTMLSelectElement>("night-pick");

// Kept for this browser tab only, so a reload does not ask again.
const SLOT = "mirror";
function remember(): void { try { if (me) sessionStorage.setItem(SLOT, JSON.stringify(me)); else sessionStorage.removeItem(SLOT); } catch { /* storage blocked */ } }
function recall(): Unlocked | null { try { return JSON.parse(sessionStorage.getItem(SLOT) ?? "null") as Unlocked | null; } catch { return null; } }

let started = false;
type View = "start" | "unlock" | "words" | "report";
function show(v: View): void {
  const report = v === "report", door = $<HTMLDialogElement>("door");
  if ($("report").hidden === report) window.scrollTo({ top: 0, behavior: "instant" });
  $("start").hidden = report;
  $("report").hidden = !report;
  document.body.classList.toggle("in-report", report);
  $("sign").hidden = v === "unlock" || v === "words";
  $("unlock").hidden = v !== "unlock";
  $("words").hidden = v !== "words";
  if (report || v === "start") door.close(); else if (!door.open) door.showModal();
  $("signin").hidden = !!me;
  // Pages with their own landing (next.html) say so on <body data-landing>.
  if (v === "start" && !started) { started = true; if (!document.body.dataset.landing) startLanding(); }
  $("out").hidden = !session && !me;
  $("lock").hidden = !me;
  $("who").textContent = (me?.session ?? session)?.email ?? "";
  $("refresh").hidden = $("delete").hidden = !me;
  $("raw-box").hidden = !sampleRow;
  $("raw").textContent = sampleRow ?? "";
}
async function attempt(fn: () => Promise<void>): Promise<void> {
  const buttons = [...document.querySelectorAll("button")];
  $("error").textContent = $("door-error").textContent = "";
  for (const b of buttons) b.disabled = true;
  try { await fn(); } catch (e) { $($<HTMLDialogElement>("door").open ? "door-error" : "error").textContent = e instanceof Error ? e.message : "Something went wrong."; }
  for (const b of buttons) b.disabled = false;
}

async function enter(get: typeof signIn): Promise<void> {
  session = await get(C, val("email").trim(), val("password"));
  $<HTMLInputElement>("password").value = "";
  vault = await getVault(C, session);
  if (vault) return show("unlock");
  const made = await setUpVault(C, session);
  pendingKey = made.key;
  $("phrase").textContent = made.phrase;
  show("words");
}
async function open(key: string): Promise<void> {
  me = { session: session!, key };
  session = null; pendingKey = "";
  $("phrase").textContent = "";
  $<HTMLInputElement>("words-in").value = "";
  await refresh();
  source.value = cloud.some((p) => !p.demo) || !cloud.length ? "real" : "demo";
  render();
}
async function refresh(): Promise<void> {
  me!.session = await fresh(C, me!.session);
  remember();
  const d = await download(C, me!);
  lastDownload = Date.now();
  $("refresh").title = `Updated ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}. The report updates by itself.`;
  cloud = d.packets;
  sampleRow = d.sample;
  if (d.unreadable) $("error").textContent = `${d.unreadable} record(s) could not be read and were skipped.`;
  render();
  startLive();
  void showDevices().catch(() => {});
}

/** "Right now": what each of your devices is doing, refreshed while the report is open. */
let livePoll = 0, liveBusy = false, lastDownload = 0;
async function showLive(): Promise<void> {
  if (!me || liveBusy || document.hidden) return;
  liveBusy = true;
  try {
    me.session = await fresh(C, me.session);
    remember();
    const notes = await readLive(C, me), lines = liveLines(null, notes, Date.now());
    // Another device just changed or stepped away (and so just synced), so download its new numbers, no button needed.
    const newest = Math.max(0, ...notes.map((n) => n.at));
    if (newest > lastDownload && Date.now() - lastDownload > 60000) { liveBusy = false; void refresh(); return; }
    $("live-lines").replaceChildren(...lines.map((l) => { const li = document.createElement("li"); li.textContent = l; return li; }));
    $("live").hidden = !lines.length;
  } catch { /* the next refresh will try again */ }
  liveBusy = false;
}
// Comes back up to date by itself: when you return to the tab, and every 5 minutes while you look at it.
document.addEventListener("visibilitychange", () => { if (!document.hidden && me && Date.now() - lastDownload > 60000) void attempt(refresh); });
setInterval(() => { if (!document.hidden && me && Date.now() - lastDownload > 5 * 60000) void attempt(refresh); }, 60000);
function startLive(): void { clearInterval(livePoll); void showLive(); livePoll = window.setInterval(() => void showLive(), 30000); }

function packets(): DevicePacket[] {
  const mine = [...cloud, ...imported].filter((p) => p.demo === (source.value === "demo"));
  if (source.value === "real") return mine;
  // Live demo records replace the sample for the same device and day.
  const taken = new Set(mine.map((p) => p.device + p.date));
  return [...samplePackets(Date.now()).filter((p) => !taken.has(p.device + p.date)), ...mine];
}

function table(head: string[], rows: string[][]): HTMLTableElement {
  const t = document.createElement("table");
  const add = (cells: string[], tag: "th" | "td") => {
    const tr = document.createElement("tr");
    for (const c of cells) { const e = document.createElement(tag); e.textContent = c; tr.append(e); }
    t.append(tr);
  };
  add(head, "th");
  for (const r of rows) add(r, "td");
  return t;
}
function card(text: string, note: string): HTMLElement {
  const d = document.createElement("div"), a = document.createElement("p"), b = document.createElement("p");
  d.className = "card"; a.className = "insight"; b.className = "note";
  a.textContent = text.replaceAll("-", "\u2011"); b.textContent = note;
  d.append(a, b);
  return d;
}

/** "This week": the same numbers as the phone's report, from shared/src/summary.ts. */
function week(ps: DevicePacket[]): void {
  const rows = dayRows(ps);
  $("week").hidden = !rows.length;
  if (!rows.length) return;
  const end = rows.at(-1)!.date, now = lastDays(rows, end, 7), w = weekTotals(now);
  const hm = (m: number | null | undefined) => (m == null ? null : m);
  const big = (v: string | null, label: string) => { const d = document.createElement("div"), b = document.createElement("b"), s = document.createElement("span"); b.textContent = v ?? "–"; s.textContent = label; d.append(b, s); return d; };
  const h = (m: number | null | undefined) => (m == null ? null : m < 60 ? `${Math.round(m)}m` : `${Math.floor(m / 60)}h ${String(Math.round(m % 60)).padStart(2, "0")}m`);
  const per = (m: number | null) => (m == null || !w.days ? null : m / w.days);
  $("week-tiles").replaceChildren(big(h(per(w.doomMin)), "on time-wasters a day"), big(h(per(w.screenMin)), "on screens a day"), big(w.doomShare == null ? null : `${w.doomShare}%`, "of screen time on time-wasters"), big(h(hm(w.sleepAvg)), "sleep a night"));
  const study = w.studyMin ?? 0, waste = w.wasteMin ?? 0, all = Math.max(1, study + waste);
  const bar = document.createElement("div");
  bar.id = "split";
  const si = document.createElement("i"), wi = document.createElement("i");
  si.className = "s"; wi.className = "w"; si.style.width = `${(100 * study) / all}%`; wi.style.width = `${(100 * waste) / all}%`;
  bar.append(si, wi);
  const key = document.createElement("p"); key.className = "split-key"; key.textContent = `Studying ${h(study)} · Time-wasters ${h(waste)}`;
  $("split").replaceWith(bar); bar.after(key);
  const kinds = wasteKinds(now), names: Record<string, string> = { shortVideo: "Short videos", social: "Social feeds", video: "Video and streaming", browse: "Shopping, scores, games", news: "News" };
  const top = Math.max(1, ...Object.values(kinds ?? {}));
  $("kinds").replaceChildren(...Object.entries(kinds ?? {}).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).map(([k, v]) => {
    const li = document.createElement("li"), t = document.createElement("span"), i = document.createElement("i");
    t.textContent = `${names[k] ?? k} — ${h(v)}`; i.style.width = `${(100 * v) / top}%`; li.append(t, i); return li;
  }));
  const use = phoneUse(now), n = nudgeStats(now), posture = now.reduce((a, r) => a + (r.all.postureNudges ?? 0), 0);
  $("phone-tiles").replaceChildren(big(use.pickups == null ? null : String(use.pickups), "pickups a day"), big(n ? String(n.shown) : null, "scrolling nudges"), big(n?.shown ? `${Math.round((100 * n.worked) / n.shown)}%` : null, "sent you back to study"));
  const dl = desk(now, "laptop"), dp = desk(now, "phone");
  $("posture-tiles").replaceChildren(big(String(posture), "posture nudges"), big(dl?.slouchPct == null ? null : `${dl.slouchPct}%`, "slouching at the laptop"), big(dp?.slouchPct == null ? null : `${dp.slouchPct}%`, "slouching on the phone"));
  const f = faceSummary(now);
  $("face-tiles").replaceChildren(big(f ? `${f.focus}%` : null, "facing the screen"), big(f ? `${f.drowsyPct}%` : null, "of checks drowsy"), big(f?.smilingPct == null ? null : `${f.smilingPct}%`, "smiling"));
}
function render(): void {
  const ps = packets(), demo = source.value === "demo", r = buildReport(ps, demo), keep = night.value;
  night.replaceChildren(new Option("Average of all nights", ""), ...[...r.dates].reverse().map((d) => new Option(d, d)));
  night.value = r.dates.includes(keep) ? keep : "";
  $("banner").hidden = !demo;

  const ready = r.nights.filter((n) => n.sleepMin !== null && n.laptopLateMin !== null && n.phoneLateMin !== null).length;
  $("cards").replaceChildren(...(r.insights.length
    ? r.insights.slice(0, 4).map((i) => card(i.text, `${i.demo ? "Sample data. " : ""}An association, not proof of cause. r = ${i.r.toFixed(2)}, adjusted p ${i.pAdjusted < 0.001 ? "< 0.001" : "= " + i.pAdjusted.toFixed(3)}.`))
    : [card(ps.length ? "No clear pattern yet." : "Nothing synced yet.", ps.length ? `${ready} of at least ${MIN_NIGHTS} nights have laptop, phone and sleep records.` : "Connect the extension or phone app, then refresh.")]));

  const date = night.value || null, l = hourly(ps, "laptop", date), p = hourly(ps, "phone", date);
  const missing = [l ? "" : "laptop", p ? "" : "phone"].filter(Boolean).join(" or ");
  $("sub").textContent = `Doom-scrolling minutes per hour, ${date ? `day of ${date}, 04:00 to 04:00` : `average of ${r.dates.length} days`}.${missing ? ` No ${missing} records.` : ""}`;
  $("chart").hidden = !l && !p;
  $("chart-empty").hidden = !!(l || p);
  drawHandoff($("chart"), $("tip"), l, p);
  $("table").replaceChildren(table(["Hour", "Laptop", "Phone"], HOURS.map((h) => [hourLabel(h), minutes(l?.[h] ?? null), minutes(p?.[h] ?? null)])));
  // What costs you sleep: from the daily records' sleep lengths (exact times stay on the phone).
  const cost = sleepCost(dayRows(ps), []), says = cost ? sleepCostText(cost) : [];
  $("sleepcost").replaceChildren(...(says.length ? [Object.assign(document.createElement("h3"), { textContent: "What costs you sleep" }), ...says.map((t) => Object.assign(document.createElement("p"), { textContent: t }))] : []));
  $("moons").replaceChildren(...[...r.nights].reverse().map((n, i) => {
    const b = document.createElement("button"), t = document.createElement("b");
    b.style.setProperty("--i", String(i));
    b.setAttribute("aria-pressed", String(n.date === date));
    t.textContent = new Date(n.date + "T12:00").toLocaleDateString([], { day: "numeric", month: "short" });
    b.append(nightEye(n.sleepMin), t, hours(n.sleepMin));
    b.onclick = () => { night.value = n.date === date ? "" : n.date; render(); };
    return b;
  }));
  const m = (v: number | null | undefined) => (v === null || v === undefined ? "no record" : String(v));
  const mean = (f: (n: (typeof r.nights)[number]) => number | null | undefined) => { const v = r.nights.map(f).filter((x): x is number => x !== null && x !== undefined); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  const tile = (v: number | null, unit: string, label: string) => { const d = document.createElement("div"), b = document.createElement("b"), s = document.createElement("span"); b.textContent = v === null ? "–" : `${v}${unit}`; s.textContent = v === null ? `${label}: no camera checks yet` : label; d.append(b, s); return d; };
  const slouch = mean((n) => n.slouchPct), desk = mean((n) => n.deskMin), breaks = mean((n) => n.breaks), blink = mean((n) => n.blinkPerMin);
  week(ps);
  $("desk").replaceChildren(tile(slouch === null ? null : Math.round(slouch), "%", "of desk time slouching"), tile(desk === null ? null : Math.round(desk / 6) / 10, "h", "at the desk a day"),
    tile(breaks === null ? null : Math.round(breaks * 10) / 10, "", "breaks a day"), tile(blink === null ? null : Math.round(blink), "", "blinks a minute"));
  $("desk-days").replaceChildren(table(["Day", "Slouching", "Desk min", "Breaks", "Blinks a minute"], [...r.nights].reverse().map((n) => [n.date, n.slouchPct === null || n.slouchPct === undefined ? "no record" : `${n.slouchPct}%`, m(n.deskMin), m(n.breaks), m(n.blinkPerMin)])));
  $("nights").replaceChildren(table(["Night", "Laptop late min", "Phone late min", "Doom min", "Sleep min"], [...r.nights].reverse().map((n) => [n.date, m(n.laptopLateMin), m(n.phoneLateMin), m(n.doomMin), m(n.sleepMin)])));
  show("report");
}

// ---- Lock: forget the key on this computer, keep the sign-in ------------------------------------------
const LOCK_AFTER_MS = 15 * 60000;
let lastActive = Date.now();
for (const ev of ["pointerdown", "keydown", "scroll", "pointermove"]) addEventListener(ev, () => { lastActive = Date.now(); }, { passive: true });
async function lock(): Promise<void> {
  if (!me) return;
  session = me.session; me = null; cloud = []; sampleRow = null; clearInterval(livePoll);
  remember();
  $("devices").replaceChildren(); $("new-words").hidden = true; $("new-phrase").textContent = "";
  try { vault = await getVault(C, session); } catch { vault = null; }
  if (vault) { show("unlock"); $("door-error").textContent = "Locked. Enter your recovery words to see your report again."; } else reset();
}
// Locks itself after 15 idle minutes, or 15 minutes after the tab was left in the background.
setInterval(() => { if (me && Date.now() - lastActive > LOCK_AFTER_MS) void lock(); }, 30000);

// ---- Your devices -------------------------------------------------------------------------------------------
const KIND: Record<Device["kind"], string> = { browser: "Chrome extension", desktop: "Windows app", phone: "Phone app" };
async function showDevices(): Promise<void> {
  if (!me) return;
  const list = (await readDevices(C, me)).filter((d) => !d.removed).sort((a, b) => b.last - a.last);
  $("devices-box").hidden = $("change-box").hidden = false;
  $("devices").replaceChildren(...(list.length ? list.map((d) => {
    const li = document.createElement("li"), text = document.createElement("span"), name = document.createElement("b"), when = document.createElement("small"), rm = document.createElement("button");
    name.textContent = `${d.name} · ${KIND[d.kind]}`;
    const days = Math.floor((Date.now() - d.last) / 86400000);
    when.textContent = `Last synced ${days < 1 ? "today" : days === 1 ? "yesterday" : `${days} days ago`} · first seen ${new Date(d.first).toLocaleDateString()}`;
    text.append(name, when);
    rm.className = "btn danger"; rm.textContent = "Remove";
    rm.onclick = () => { if (confirm(`Remove "${d.name}"? Everything it uploaded is deleted, and it signs itself out next time it syncs.`)) void attempt(async () => { me!.session = await fresh(C, me!.session); await removeDevice(C, me!, d.id); await refresh(); }); };
    li.append(text, rm);
    return li;
  }) : [Object.assign(document.createElement("li"), { textContent: "No devices have synced since device lists were added. Each one appears after its next sync." })]));
  // Records from installs before device ids were kept (they made days count twice).
  const orphans = list.length ? await orphanRecords(C, me) : [];
  $("orphans").hidden = !orphans.length;
  $("orphans-text").textContent = `${orphans.length} record${orphans.length === 1 ? "" : "s"} belong to no listed device: left over from old installs, and they can make days count twice. Only delete them once every device you still use is listed above.`;
  $("clean").onclick = () => { if (confirm(`Delete ${orphans.length} leftover record(s)?`)) void attempt(async () => { me!.session = await fresh(C, me!.session); await deleteOrphans(C, me!, orphans); await refresh(); }); };
}

function reset(): void {
  me = null; session = null; vault = null; pendingKey = ""; cloud = []; imported = []; sampleRow = null;
  remember();
  show("start");
}

$<HTMLFormElement>("login").onsubmit = (e) => {
  e.preventDefault();
  const create = (e.submitter as HTMLButtonElement | null)?.id === "create";
  void attempt(() => enter(create ? signUp : signIn));
};
$<HTMLFormElement>("unlock-form").onsubmit = (e) => {
  e.preventDefault();
  void attempt(async () => open(await unlock(session!, vault!, val("words-in"))));
};
$("saved").onclick = () => void attempt(() => open(pendingKey));
$("sample").onclick = () => {
  source.value = "demo";
  if (document.startViewTransition) document.startViewTransition(render); else render();
};
for (const id of ["signin", "join", "join2"]) $(id).onclick = () => $<HTMLDialogElement>("door").showModal();
// The account already exists once the words are shown: closing the dialog now would lose them for good.
const keepOpen = (): boolean => { if (!pendingKey) return false; $("door-error").textContent = "Write the recovery words down first, then press \"I've written them down\"."; return true; };
$("shut").onclick = () => { if (!keepOpen()) $<HTMLDialogElement>("door").close(); };
$<HTMLDialogElement>("door").oncancel = (e) => { if (keepOpen()) e.preventDefault(); };
window.addEventListener("beforeunload", (e) => { if (pendingKey) e.preventDefault(); });
// Lost the words: nothing on the server can be opened without them, so the way out is to start over.
$("lost").onclick = () => {
  if (!confirm("Delete this account and everything on the server, so you can start again? This cannot be undone.")) return;
  void attempt(async () => { session = await fresh(C, session!); await deleteAccount(C, session); reset(); $("error").textContent = "Account deleted. You can create a new one."; });
};
$<HTMLDialogElement>("door").onclose = () => {
  // Walking away before unlocking forgets the half-finished sign-in.
  if (!me && session) { session = null; vault = null; pendingKey = ""; $("phrase").textContent = ""; show($("report").hidden ? "start" : "report"); }
};
$("refresh").onclick = () => void attempt(refresh);
$("lock").onclick = () => void attempt(lock);
$<HTMLFormElement>("change-form").onsubmit = (e) => {
  e.preventDefault();
  void attempt(async () => {
    me!.session = await fresh(C, me!.session);
    const phrase = await changeWords(C, me!.session, val("old-words"));
    $<HTMLInputElement>("old-words").value = "";
    $("new-phrase").textContent = phrase;
    $("new-words").hidden = false;
  });
};
source.onchange = night.onchange = render;
$("out").onclick = () => void attempt(async () => {
  const s = me?.session ?? session;
  reset();
  if (s) await signOut(C, s).catch(() => {});
});
$("export").onclick = () => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify([...cloud, ...imported], null, 2)], { type: "application/json" }));
  a.download = "mirror-export.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
$("file").onclick = () => $("file-in").click();
$<HTMLInputElement>("file-in").onchange = (e) => void attempt(async () => {
  const input = e.target as HTMLInputElement, f = input.files?.[0];
  if (!f) return;
  const v = parsePacket(f.size > 8192 ? "" : await f.text());
  input.value = "";
  if (!v.ok) throw new Error(v.error);
  imported = [...imported.filter((p) => p.date !== v.packet.date || p.device !== v.packet.device || p.demo !== v.packet.demo), v.packet];
  source.value = v.packet.demo ? "demo" : "real";
  render();
});
$("delete").onclick = () => {
  if (!confirm("Delete your account and every record on the server? This cannot be undone.")) return;
  void attempt(async () => {
    me!.session = await fresh(C, me!.session);
    await deleteAccount(C, me!.session);
    reset();
    $("error").textContent = "Account and cloud data deleted. Wipe each device to clear its own copy.";
  });
};

$("login").hidden = !C.url;
$("off").hidden = !!C.url;
// Back from the link in the confirmation email. Supabase puts a session in the address; Mirror doesn't use it
// (signing in also needs your recovery words), so it is cleared from the address bar straight away.
const back = new URLSearchParams(location.hash.slice(1));
if (back.has("access_token") || back.has("error_description")) {
  history.replaceState(null, "", location.pathname + location.search);
  queueMicrotask(() => {
    $<HTMLDialogElement>("door").showModal();
    $("door-error").textContent = back.get("error_description")?.replace(/\+/g, " ") ?? "Email confirmed. Sign in to finish setting up.";
  });
}
me = recall();
if (me) void attempt(refresh).then(() => { if ($("report").hidden) reset(); });
else show("start");

// The download section is its own page: "Download" (#get) shows only it; anything else shows the normal site.
function downloadPage(): void {
  const on = location.hash === "#get";
  if (on !== document.body.classList.contains("dl-page")) window.scrollTo({ top: 0, behavior: "instant" });
  document.body.classList.toggle("dl-page", on);
}
addEventListener("hashchange", downloadPage);
downloadPage();
