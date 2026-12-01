// The main Mirror window: today, your devices, nudge settings, account and privacy.
import { eye, setEye, watch } from "../../ui/eye.ts";
import { $, mirror } from "./bridge.ts";
import type { State } from "./state.ts";

const face = eye({ lid: "#86d39d", label: "Mirror is watching your screen" });
$("eye").append(face);
watch([face]);

const attempt = async (fn: () => Promise<void>) => {
  $("error").textContent = "";
  try { await fn(); } catch (e) { $("error").textContent = (e instanceof Error ? e.message : String(e)).replace(/^Error invoking remote method 'cmd': (Error: )?/, ""); }
};

// Hours run from 04:00, like a Mirror day.
const HOURS = Array.from({ length: 24 }, (_, i) => (i + 4) % 24);
const bars = HOURS.map((h) => { const b = document.createElement("i"); b.title = `${String(h).padStart(2, "0")}:00`; $("hours").append(b); return b; });

mirror.on("state", (s: State) => {
  $("score").textContent = String(s.score);
  document.body.classList.toggle("warm", s.score >= 35 && s.score < 60);
  document.body.classList.toggle("high", s.score >= 60);
  setEye(face, s.away ? 1 : Math.max(0, 0.34 * (1 - s.score / 40)), Math.min(1, Math.max(0, (s.score - 35) / 45)));
  $("doing").textContent = s.away ? "Away from the computer" : s.covered ? "In Chrome: the extension is measuring" : s.doing ? `Now: ${s.doing}` : "Now: nothing Mirror sorts";
  $("doing").className = s.kind;
  $("paused").hidden = !s.paused;
  $("doom").textContent = String(s.today.doom);
  $("study").textContent = String(s.today.study);
  $("waste").textContent = String(s.today.waste);
  $("screen").textContent = String(s.today.screen);
  const top = Math.max(10, ...s.hourly);
  $("hours").classList.toggle("empty", !s.hourly.some((v) => v > 0));
  HOURS.forEach((h, i) => { const v = s.hourly[h] ?? 0; bars[i]!.style.height = `${(v / top) * 100}%`; bars[i]!.title = `${String(h).padStart(2, "0")}:00 · ${v} min`; });
  $("others").replaceChildren(...(s.others.length ? s.others : ["Sign in on your other devices to see them here."]).map((t) => Object.assign(document.createElement("li"), { textContent: t })));
  $<HTMLInputElement>("alerts").checked = s.settings.alerts;
  $<HTMLInputElement>("blunt").checked = s.settings.blunt !== false;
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

$("mini").onclick = () => void mirror.send({ cmd: "show-mini" });
$("pause").onclick = () => void mirror.send({ cmd: "pause" });
$("test").onclick = () => void mirror.send({ cmd: "test" });
for (const id of ["alerts", "chrome", "login", "blunt"]) $<HTMLInputElement>(id).onchange = (e) => void mirror.send({ cmd: id, on: (e.target as HTMLInputElement).checked });
$<HTMLInputElement>("mini-on").onchange = (e) => void mirror.send({ cmd: "mini", on: (e.target as HTMLInputElement).checked });
$<HTMLFormElement>("signin").onsubmit = (e) => {
  e.preventDefault();
  void attempt(async () => {
    await mirror.send({ cmd: "signin", email: $<HTMLInputElement>("email").value, password: $<HTMLInputElement>("password").value, words: $<HTMLInputElement>("words").value });
    $<HTMLInputElement>("password").value = "";
    $<HTMLInputElement>("words").value = "";
  });
};
// The side menu marks the section you're looking at.
const links = [...document.querySelectorAll<HTMLAnchorElement>(".side a")];
const io = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) for (const a of links) a.classList.toggle("on", a.hash === `#${e.target.id}`); }, { root: document.querySelector(".pages"), rootMargin: "-30% 0px -65% 0px" });
for (const s of document.querySelectorAll(".page-sec")) io.observe(s);
// The last section can't scroll up to the marker line, so the bottom of the page marks it.
const pages = document.querySelector<HTMLElement>(".pages")!;
pages.addEventListener("scroll", () => { if (pages.scrollTop + pages.clientHeight >= pages.scrollHeight - 4) for (const a of links) a.classList.toggle("on", a === links[links.length - 1]); }, { passive: true });
