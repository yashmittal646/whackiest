import { eye, setEye, watch } from "../../ui/eye.ts";
import { $, mirror } from "./bridge.ts";

interface State {
  score: number; doing: string; kind: string; covered: boolean; away: boolean; paused: boolean;
  today: { screen: number; doom: number; study: number; waste: number };
  settings: { alerts: boolean; chromeCovered: boolean; atLogin: boolean };
  account: { email: string; lastSync: number; error: string } | null;
  others: string[];
}
const face = eye({ lid: "#86d39d", label: "Mirror is watching your screen" });
$("eye").append(face);
watch([face]);
let open = false;

const attempt = async (fn: () => Promise<void>) => {
  $("error").textContent = "";
  try { await fn(); } catch (e) { $("error").textContent = (e instanceof Error ? e.message : String(e)).replace(/^Error invoking remote method 'cmd': (Error: )?/, ""); }
};

mirror.on("state", (s: State) => {
  $("score").textContent = String(s.score);
  document.body.classList.toggle("warm", s.score >= 35 && s.score < 60);
  document.body.classList.toggle("high", s.score >= 60);
  setEye(face, s.away ? 1 : Math.max(0, 0.34 * (1 - s.score / 40)), Math.min(1, Math.max(0, (s.score - 35) / 45)));
  $("doing").textContent = s.away ? "Away" : s.covered ? "In Chrome: the extension is measuring" : s.doing ? `Now: ${s.doing}` : "Now: nothing Mirror sorts";
  $("doing").className = s.kind;
  $("state-line").textContent = s.paused ? "nudges paused" : "";
  $("others").textContent = s.others.join("\n");
  $("others").hidden = !s.others.length;
  $("doom").textContent = String(s.today.doom);
  $("study").textContent = `${s.today.study}m`;
  $("waste").textContent = `${s.today.waste}m`;
  $<HTMLInputElement>("alerts").checked = s.settings.alerts;
  $<HTMLInputElement>("chrome").checked = s.settings.chromeCovered;
  $<HTMLInputElement>("login").checked = s.settings.atLogin;
  $("signin").hidden = !!s.account;
  const a = $("acct");
  if (!s.account) { a.replaceChildren(); return; }
  const p = document.createElement("p"), row = document.createElement("div"), sync = document.createElement("button"), out = document.createElement("button");
  const when = s.account.lastSync ? `synced ${new Date(s.account.lastSync).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : "not synced yet";
  p.textContent = `${s.account.email} · ${when}${s.account.error ? ` · ${s.account.error}` : ""}`;
  sync.textContent = "Sync now"; sync.className = "main"; sync.onclick = () => void attempt(() => mirror.send({ cmd: "sync" }));
  out.textContent = "Sign out"; out.onclick = () => void attempt(() => mirror.send({ cmd: "signout" }));
  row.className = "row two"; row.append(sync, out);
  a.replaceChildren(p, row);
});

$("gear").onclick = () => { open = !open; $("panel").hidden = !open; $("gear").setAttribute("aria-expanded", String(open)); void mirror.send({ cmd: "size", open }); };
$("hide").onclick = () => void mirror.send({ cmd: "hide" });
$("pause").onclick = () => void mirror.send({ cmd: "pause" });
$("test").onclick = () => void mirror.send({ cmd: "test" });
for (const id of ["alerts", "chrome", "login"]) $<HTMLInputElement>(id).onchange = (e) => void mirror.send({ cmd: id, on: (e.target as HTMLInputElement).checked });
$<HTMLFormElement>("signin").onsubmit = (e) => {
  e.preventDefault();
  void attempt(async () => {
    await mirror.send({ cmd: "signin", email: $<HTMLInputElement>("email").value, password: $<HTMLInputElement>("password").value, words: $<HTMLInputElement>("words").value });
    $<HTMLInputElement>("password").value = "";
    $<HTMLInputElement>("words").value = "";
  });
};
