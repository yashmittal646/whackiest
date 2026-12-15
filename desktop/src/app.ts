// The main Mirror window: today, your devices, nudge settings, account and privacy.
import { eye, setEye, watch } from "../../ui/eye.ts";
import { $, mirror } from "./bridge.ts";
import { showTour } from "../../ui/tour.ts";
import "./posture.ts";
import type { State } from "./state.ts";

const face = eye({ lid: "#86d39d", label: "Mirror is watching your screen" });
$("eye").append(face);
watch([face]);

const attempt = async (fn: () => Promise<unknown>) => {
  $("error").textContent = "";
  try { await fn(); } catch (e) { $("error").textContent = (e instanceof Error ? e.message : String(e)).replace(/^Error invoking remote method 'cmd': (Error: )?/, ""); }
};

// Hours run from 04:00, like a Mirror day.
const HOURS = Array.from({ length: 24 }, (_, i) => (i + 4) % 24);
const at = (h: number) => `${String(h).padStart(2, "0")}:00`;
/**
 * Draws a bar chart: one column per entry, each a stack (or, with `pair`, side-by-side bars) of coloured parts.
 * Redrawn only when the numbers change, so the grow-in plays once and not every second.
 */
const drawn = new Map<string, string>();
type Col = { tip: string; parts: [number, string][]; none?: boolean };
function chart(id: string, cols: Col[], max: number, label: string, empty: string, pair = false): void {
  const sig = JSON.stringify([cols, max]);
  if (drawn.get(id) === sig) return;
  drawn.set(id, sig);
  const el = $(id);
  el.setAttribute("aria-label", label);
  el.dataset.empty = empty;
  el.classList.toggle("empty", !cols.some((c) => c.parts.some(([v]) => v > 0)));
  el.replaceChildren(...cols.map((c, n) => {
    const col = document.createElement("div");
    col.className = `col${pair ? " pair" : ""}${c.none ? " none" : ""}`; col.title = c.tip;
    for (const [v, cls] of c.parts) if (v > 0 || pair) {
      const i = document.createElement("i");
      i.className = cls; i.style.height = `${Math.min(100, (v / max) * 100)}%`; i.style.setProperty("--n", String(n));
      col.append(i);
    }
    return col;
  }));
}

mirror.on("state", (s: State) => {
  // The headline is the one wasted-time number: minutes on time-wasters today.
  $("score").textContent = String(s.today.waste);
  $("live-score").textContent = String(s.score);
  const limit = s.settings.limit ?? 60, left = limit - s.today.waste;
  $("limit-line").textContent = left >= 0 ? `${left} min left of your ${limit}-minute limit` : `${-left} min over your ${limit}-minute limit`;
  $("limit").textContent = `${limit} min`;
  $("setup").hidden = !!s.settings.setupSeen;
  if (s.settings.tourSeen === false && !touring) tour(true);
  $<HTMLInputElement>("s-login").checked = s.settings.atLogin;
  $<HTMLInputElement>("s-chrome").checked = s.settings.chromeCovered;
  $("version").textContent = `Mirror ${s.version}`;
  $("update-note").textContent = s.update;
  week(s);
  programs(s);
  document.body.classList.toggle("warm", s.score >= 35 && s.score < 60);
  document.body.classList.toggle("high", s.score >= 60);
  setEye(face, s.away ? 1 : Math.max(0, 0.34 * (1 - s.score / 40)), Math.min(1, Math.max(0, (s.score - 35) / 45)));
  $("doing").textContent = s.away ? "Away from the computer" : s.covered ? "In Chrome: the extension is measuring" : s.doing ? `Now: ${s.doing}` : "Now: nothing Mirror sorts";
  $("doing").className = s.kind;
  $("paused").hidden = !s.paused;
  $("rest-q").textContent = s.rest.until ? `On a break until ${new Date(s.rest.until).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}. No nudges, and nothing counts as wasted.` : s.rest.left ? `Take a break (${s.rest.left} min left today)` : "You've had 2 hours of breaks today. You can still take one.";
  for (const b of document.querySelectorAll<HTMLButtonElement>("#rest button")) b.hidden = b.dataset.min === "0" ? !s.rest.until : !!s.rest.until;
  $("doom").textContent = String(s.today.doom);
  $("study").textContent = String(s.today.studyAll);
  $("study-note").textContent = (s.today.studyAll > s.today.study ? `all devices (${s.today.study} here)` : "min studying") + (s.off.today ? `, ${s.off.today} off-screen` : "");
  offPanel(s);
  $("screen").textContent = String(s.today.screen);
  today(s);
  slouchHours(s);
  $("others").replaceChildren(...(s.others.length ? s.others : ["Sign in on your other devices to see them here."]).map((t) => Object.assign(document.createElement("li"), { textContent: t })));
  $<HTMLInputElement>("alerts").checked = s.settings.alerts;
  $<HTMLInputElement>("lockAfterBreak").checked = s.settings.lockAfterBreak !== false;
  $<HTMLSelectElement>("voice").value = s.settings.voice ?? (s.settings.blunt === false ? "plain" : "blunt");
  if ($<HTMLSelectElement>("voice").selectedIndex < 0) $<HTMLSelectElement>("voice").value = "plain"; // shayari, no longer offered
  $<HTMLInputElement>("chrome").checked = s.settings.chromeCovered;
  $<HTMLInputElement>("login").checked = s.settings.atLogin;
  $<HTMLInputElement>("mini-on").checked = s.settings.mini !== false;
  $("signin").hidden = !!s.account;
  if (!s.account) { $("acct").replaceChildren(); return; }
  const p = document.createElement("p"), row = document.createElement("div"), sync = document.createElement("button"), out = document.createElement("button");
  const when = `${s.account.lastSync ? `last synced ${new Date(s.account.lastSync).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : "not synced yet"} · syncs by itself every 5 minutes and when you lock the PC`;
  p.innerHTML = "";
  p.append(Object.assign(document.createElement("b"), { textContent: s.account.email }), ` · ${when}${s.account.error ? ` · ${s.account.error}` : ""}`);
  sync.textContent = "Sync now"; sync.onclick = () => void attempt(() => mirror.send({ cmd: "sync" }));
  out.textContent = "Sign out"; out.onclick = () => void attempt(() => mirror.send({ cmd: "signout" }));
  row.className = "row two"; row.append(sync, out);
  $("acct").replaceChildren(p, row);
});

/** Today: the day hour by hour, the top time-wasters, and nudges. */
function today(s: State): void {
  const st = (h: number) => s.band.study[h] ?? 0, wa = (h: number) => s.band.waste[h] ?? 0;
  chart("band", HOURS.map((h) => ({ tip: `${at(h)} · ${st(h)} min study, ${wa(h)} min on time-wasters`, parts: [[st(h), "s"], [wa(h), "w"]] })), 60,
    "Study and time-waste minutes by hour today on this computer", "Your day fills in here as you use this computer");
  const most = (f: (h: number) => number) => HOURS.reduce((a, h) => (f(h) > f(a) ? h : a), HOURS[0]!);
  const ms = most(st), mw = most(wa);
  $("band-note").textContent = `This computer, 04:00 to 04:00.${st(ms) ? ` Most study ${at(ms)}–${at((ms + 1) % 24)} (${st(ms)} min).` : ""}${wa(mw) ? ` Most time-wasting ${at(mw)}–${at((mw + 1) % 24)} (${wa(mw)} min).` : ""}`;
  const top = s.wasters[0]?.min ?? 1, sig = JSON.stringify(s.wasters);
  if (drawn.get("top3") !== sig) drawn.set("top3", sig), $("top3").replaceChildren(...(s.wasters.length ? s.wasters.map((x) => {
    const li = document.createElement("li"), bar = document.createElement("i");
    bar.style.width = `${Math.max(4, (x.min / top) * 100)}%`;
    li.append(Object.assign(document.createElement("span"), { textContent: x.label }), Object.assign(document.createElement("span"), { textContent: hm(x.min) }), bar);
    return li;
  }) : [Object.assign(document.createElement("li"), { textContent: "None on this computer yet today." })]));
  // Nudges from every device when signed in, else this computer's.
  const n = s.week?.all && s.week.nudgesToday ? s.week.nudgesToday : s.nudges, where = s.week?.all && s.week.nudgesToday ? "on all your devices" : "on this computer";
  $("n-shown").textContent = String(n.shown);
  $("n-note").textContent = n.shown ? `${n.shown === 1 ? "nudge" : "nudges"} ${where}. ${n.back} sent you back to study within 3 minutes.` : `No scrolling nudges ${where} yet today.`;
}

/** Posture: the share of sure checks that found you slouching, hour by hour. */
function slouchHours(s: State): void {
  const sure = s.posture.sure, slouch = s.posture.slouch ?? [];
  const checks = sure?.reduce((a, b) => a + b, 0) ?? 0, bad = slouch.reduce((a, b) => a + b, 0);
  $("p-today-box").hidden = !checks;
  if (!sure || !checks) return;
  const pct = (h: number) => (sure[h] ? Math.round((100 * (slouch[h] ?? 0)) / sure[h]!) : 0);
  chart("p-hours", HOURS.map((h) => ({ tip: sure[h] ? `${at(h)} · slouching in ${slouch[h] ?? 0} of ${sure[h]} checks (${pct(h)}%)` : `${at(h)} · no checks`, parts: [[pct(h), "w"]], none: !sure[h] })), 100,
    "Share of posture checks that found you slouching, by hour today", "No sure checks yet today");
  const worst = HOURS.filter((h) => (sure[h] ?? 0) >= 3).reduce<number | null>((a, h) => (a === null || pct(h) > pct(a) ? h : a), null);
  $("p-today").textContent = `Slouching in ${bad} of ${checks} sure checks today (${Math.round((100 * bad) / checks)}%).${worst !== null && pct(worst) >= 50 ? ` Worst around ${at(worst)} (${pct(worst)}%).` : ""} If it says slouching while you sit well, save that as another good posture.`;
}

const hm = (m: number) => (m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`);
const dayName = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString([], { weekday: "long" });
function week(s: State): void {
  const w = s.week;
  if (!w) { $("week-sub").textContent = "Your week appears here after a day of using this computer with Mirror running."; $("week-tiles").replaceChildren(); $("week-days").textContent = ""; $("week-facts").replaceChildren(); return; }
  $("week-sub").textContent = `${w.all ? "All your devices" : "This computer"}, last ${w.days} day${w.days === 1 ? "" : "s"}.${w.all ? "" : " Sign in to include your phone and laptop."}`;
  const tile = (v: string, label: string) => { const d = document.createElement("div"), b = document.createElement("b"); b.textContent = v; d.append(b, label); return d; };
  $("week-tiles").replaceChildren(tile(hm(w.wastePerDay), "on time-wasters a day"), tile(hm(w.studyPerDay), "studying a day"), tile(hm(w.screenPerDay), "on screens a day"), tile(`${w.under}/${w.days}`, "days within your limit"));
  chart("week-bars", w.bars.map((b) => ({ tip: `${dayName(b.date)} · ${hm(b.study)} study, ${hm(b.waste)} on time-wasters`, parts: [[b.study, "s"], [b.waste, "w"]], none: !b.known })),
    Math.max(60, ...w.bars.map((b) => Math.max(b.study, b.waste))), "Study and time-waste by day, last 7 days", "No days yet", true);
  $("week-names").replaceChildren(...w.bars.map((b) => Object.assign(document.createElement("span"), { textContent: new Date(`${b.date}T12:00:00`).toLocaleDateString([], { weekday: "short" }) })));
  const fact = (big: string, text: string) => { const li = document.createElement("li"); li.append(Object.assign(document.createElement("b"), { textContent: big }), text); return li; };
  const vs = (p: number | null, what: string) => (p === null ? null : fact(`${p > 0 ? "+" : ""}${p}%`, `${what} a day than the week before${p === 0 ? " (the same)" : ""}.`));
  $("week-facts").replaceChildren(...[
    vs(w.vsStudy, "study"), vs(w.vsWaste, "time on time-wasters"),
    fact(String(w.streak), `day${w.streak === 1 ? "" : "s"} in a row within your daily limit.`),
    w.worstHours && w.worstHours.worstMin >= 5 ? fact(`${at(w.worstHours.worst)}–${at((w.worstHours.worst + 2) % 24)}`, `is when most of your time-wasting happens (${w.worstHours.worstMin} min a day on average).`) : null,
  ].filter((x): x is HTMLLIElement => !!x));
  $("week-days").textContent = w.best && w.worst ? `Best day: ${dayName(w.best.date)} (${hm(w.best.m)}). Worst: ${dayName(w.worst.date)} (${hm(w.worst.m)}).` : "";
}
const KIND: Record<string, string> = { study: "Study", waste: "Time-waster", other: "Neither", game: "Game", news: "News", browser: "Sorted page by page" };
function programs(s: State): void {
  const list = s.programs;
  if (!list.length) { $("programs").replaceChildren(Object.assign(document.createElement("li"), { textContent: "Programs you use for a minute or more today appear here." })); return; }
  $("programs").replaceChildren(...list.map((p) => {
    const li = document.createElement("li"), head = document.createElement("p"), row = document.createElement("div");
    head.append(Object.assign(document.createElement("b"), { textContent: p.exe.replace(/\.exe$/i, "") }), ` · ${p.min} min · ${KIND[p.kind] ?? p.kind}${p.ruled ? " (yours)" : ""}`);
    row.className = "choices";
    for (const k of ["study", "waste", "other", "game"]) {
      const b = document.createElement("button");
      b.textContent = KIND[k]!; if (p.kind === k) b.className = "main";
      b.onclick = () => void mirror.send({ cmd: "rule", exe: p.exe, kind: k });
      row.append(b);
    }
    if (p.ruled) { const u = document.createElement("button"); u.textContent = "Undo"; u.onclick = () => void mirror.send({ cmd: "rule", exe: p.exe, kind: null }); row.append(u); }
    li.append(head, row);
    return li;
  }));
}
// ---- Studying off-screen ----
let offAmount = 30, offRunning = false;
function offPanel(s: State): void {
  const st = s.off.st;
  offRunning = !!st?.running;
  $("off-min").hidden = !st;
  $("off-min").textContent = st ? `${st.min} min` : "";
  $("off-state").textContent = st ? (st.auto && st.running ? `${st.words} (started by Mirror)` : st.words) : s.off.today ? `${s.off.today} min today` : "";
  $("off-go").textContent = offRunning ? "Stop" : "Start the timer";
  $<HTMLSelectElement>("offcam").value = s.settings.offCam ?? "ask";
  $("off-amount").textContent = `${offAmount} min`;
}
$("off-go").onclick = () => void mirror.send({ cmd: "off", on: !offRunning });
$("wipe").onclick = () => { if (confirm("Delete everything Mirror has stored on this computer, and sign out?")) void mirror.send({ cmd: "wipe" }); };
$("off-down").onclick = () => { offAmount = Math.max(15, offAmount - 15); $("off-amount").textContent = `${offAmount} min`; };
$("off-up").onclick = () => { offAmount = Math.min(720, offAmount + 15); $("off-amount").textContent = `${offAmount} min`; };
$("off-add").onclick = async () => {
  const day = $<HTMLSelectElement>("off-day").value, added = Number(await mirror.send({ cmd: "off-add", day, min: offAmount })) || 0;
  $("off-added").textContent = added === offAmount ? `Added ${added} min to ${day}.` : added ? `Added ${added} min to ${day}: at most 12 hours a day, and never more than the time you weren't on this computer.` : `Nothing added: ${day} already has 12 hours, or no time left off this computer.`;
};
$<HTMLSelectElement>("offcam").onchange = (e) => void mirror.send({ cmd: "offcam", mode: (e.target as HTMLSelectElement).value });
$("limit-down").onclick = () => void mirror.send({ cmd: "limit", delta: -15 });
$("limit-up").onclick = () => void mirror.send({ cmd: "limit", delta: 15 });
$("update").onclick = () => void mirror.send({ cmd: "update" });
$("setup-done").onclick = () => void mirror.send({ cmd: "setup-done" });
$<HTMLInputElement>("s-login").onchange = (e) => void mirror.send({ cmd: "login", on: (e.target as HTMLInputElement).checked });
$<HTMLInputElement>("s-chrome").onchange = (e) => void mirror.send({ cmd: "chrome", on: (e.target as HTMLInputElement).checked });
$("mini").onclick = () => void mirror.send({ cmd: "show-mini" });
for (const b of document.querySelectorAll<HTMLButtonElement>("#rest button")) b.onclick = () => void mirror.send({ cmd: "break", min: Number(b.dataset.min) });
$("pause").onclick = () => void mirror.send({ cmd: "pause" });
$("test").onclick = () => void mirror.send({ cmd: "test" });
$<HTMLSelectElement>("voice").onchange = (e) => void mirror.send({ cmd: "voice", voice: (e.target as HTMLSelectElement).value });
for (const id of ["alerts", "lockAfterBreak", "chrome", "login"]) $<HTMLInputElement>(id).onchange = (e) => void mirror.send({ cmd: id, on: (e.target as HTMLInputElement).checked });
$<HTMLInputElement>("mini-on").onchange = (e) => void mirror.send({ cmd: "mini", on: (e.target as HTMLInputElement).checked });
$<HTMLFormElement>("signin").onsubmit = (e) => {
  e.preventDefault();
  void attempt(async () => {
    await mirror.send({ cmd: "signin", email: $<HTMLInputElement>("email").value, password: $<HTMLInputElement>("password").value, words: $<HTMLInputElement>("words").value });
    $<HTMLInputElement>("password").value = "";
    $<HTMLInputElement>("words").value = "";
  });
};
// One page at a time: the side menu opens a page instead of scrolling to it.
const links = [...document.querySelectorAll<HTMLAnchorElement>(".side a")];
const pages = document.querySelector<HTMLElement>(".pages")!;
function openPage(id: string): void {
  if (!document.getElementById(id)?.classList.contains("page-sec")) id = "today";
  for (const sec of document.querySelectorAll<HTMLElement>(".page-sec")) sec.classList.toggle("off", sec.id !== id);
  for (const a of links) { a.classList.toggle("on", a.hash === `#${id}`); if (a.hash === `#${id}`) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); }
  pages.scrollTop = 0;
}
// Every in-window link (the menu, "Sign in below"…) opens its page.
document.addEventListener("click", (e) => {
  const a = (e.target as HTMLElement).closest<HTMLAnchorElement>('a[href^="#"]');
  if (!a) return;
  e.preventDefault();
  openPage(a.hash.slice(1));
});
openPage(location.hash.slice(1) || "today");
addEventListener("hashchange", () => openPage(location.hash.slice(1)));

// The first-run tour, over everything; "Show the tour again" replays it without changing settings.
let touring = false, toured = false;
function tour(first: boolean): void {
  if (first && toured) return;
  touring = toured = true;
  const box = $("tour"); box.hidden = false;
  showTour(box, "desktop", () => { box.hidden = true; box.replaceChildren(); touring = false; if (first) void mirror.send({ cmd: "tour-done" }); });
}
$("tour-again").onclick = () => tour(false);
