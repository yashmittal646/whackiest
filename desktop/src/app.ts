// The main Mirror window: today, your devices, nudge settings, account and privacy.
import { eye, setEye, watch } from "../../ui/eye.ts";
import { $, mirror } from "./bridge.ts";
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
const bars = HOURS.map((h) => { const b = document.createElement("i"); b.title = `${String(h).padStart(2, "0")}:00`; $("hours").append(b); return b; });

mirror.on("state", (s: State) => {
  // The headline is the one wasted-time number: minutes on time-wasters today.
  $("score").textContent = String(s.today.waste);
  $("live-score").textContent = String(s.score);
  const limit = s.settings.limit ?? 60, left = limit - s.today.waste;
  $("limit-line").textContent = left >= 0 ? `${left} min left of your ${limit}-minute limit` : `${-left} min over your ${limit}-minute limit`;
  $("limit").textContent = `${limit} min`;
  $("setup").hidden = !!s.settings.setupSeen;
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
  $("rest-q").textContent = s.rest.until ? `On a break until ${new Date(s.rest.until).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}. No nudges, and nothing counts as wasted.` : s.rest.left ? `Take a break (${s.rest.left} min left today)` : "You've used today's 2 hours of breaks.";
  for (const b of document.querySelectorAll<HTMLButtonElement>("#rest button")) b.hidden = b.dataset.min === "0" ? !s.rest.until : !!s.rest.until || !s.rest.left;
  $("doom").textContent = String(s.today.doom);
  $("study").textContent = String(s.today.studyAll);
  $("study-note").textContent = s.today.studyAll > s.today.study ? `all devices (${s.today.study} here)` : "min studying";
  $("screen").textContent = String(s.today.screen);
  const top = Math.max(10, ...s.hourly);
  $("hours").classList.toggle("empty", !s.hourly.some((v) => v > 0));
  HOURS.forEach((h, i) => { const v = s.hourly[h] ?? 0; bars[i]!.style.height = `${(v / top) * 100}%`; bars[i]!.title = `${String(h).padStart(2, "0")}:00 · ${v} min`; });
  $("others").replaceChildren(...(s.others.length ? s.others : ["Sign in on your other devices to see them here."]).map((t) => Object.assign(document.createElement("li"), { textContent: t })));
  $<HTMLInputElement>("alerts").checked = s.settings.alerts;
  $<HTMLSelectElement>("voice").value = s.settings.voice ?? (s.settings.blunt === false ? "plain" : "blunt");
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

const hm = (m: number) => (m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`);
const dayName = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString([], { weekday: "long" });
function week(s: State): void {
  const w = s.week;
  if (!w) { $("week-sub").textContent = "Your week appears here after a day of using this computer with Mirror running."; $("week-tiles").replaceChildren(); $("week-days").textContent = ""; return; }
  $("week-sub").textContent = `${w.all ? "All your devices" : "This computer"}, last ${w.days} day${w.days === 1 ? "" : "s"}.${w.all ? "" : " Sign in to include your phone and laptop."}`;
  const tile = (v: string, label: string) => { const d = document.createElement("div"), b = document.createElement("b"); b.textContent = v; d.append(b, label); return d; };
  $("week-tiles").replaceChildren(tile(hm(w.wastePerDay), "on time-wasters a day"), tile(hm(w.studyPerDay), "studying a day"), tile(hm(w.screenPerDay), "on screens a day"), tile(`${w.under}/${w.days}`, "days within your limit"));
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
for (const id of ["alerts", "chrome", "login"]) $<HTMLInputElement>(id).onchange = (e) => void mirror.send({ cmd: id, on: (e.target as HTMLInputElement).checked });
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
