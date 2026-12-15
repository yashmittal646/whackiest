import { voiceOf, type Break, type Live, type OffNote, type OffSession, type Gap, offState, offWords, breakLeft, breakUntil, dayKey, describe, spec, type ScoreParts } from "@mirror/shared";
import { eye, setEye, watch } from "../../ui/eye.ts";
import { $, el, onState } from "./dom.ts";
import { clock, current, load, loadPosture, send } from "./store.ts";
import { newDay } from "./tracker.ts";

const LABELS: Record<keyof ScoreParts, string> = { content: "Feed content", switching: "Tab hopping", duration: "Time on feeds", lateNight: "Late night", slouch: "Posture" };

const face = eye({ lid: "#bfeccb", label: "Mirror is watching the scroll" });
$("eye").append(face);
watch([face]);
let shown = 0, goal = 0, raf = 0;
const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
function tick(): void {
  shown += (goal - shown) * (still ? 1 : 0.16);
  if (Math.abs(goal - shown) < 0.4) shown = goal;
  $("score").textContent = String(Math.round(shown));
  $("score").style.fontStretch = `${50 + shown * 0.5}%`;
  raf = shown === goal ? 0 : requestAnimationFrame(tick);
}

onState(async () => {
  const s = await load(), t = current(s), now = clock(s);
  const d = t.days[dayKey(now)] ?? newDay();
  const high = t.score >= spec.nudge.threshold;
  goal = t.score;
  if (!raf) raf = requestAnimationFrame(tick);
  const breaks = ((await chrome.storage.local.get("breaks")).breaks as Break[] | undefined) ?? [], until = breakUntil(breaks, Date.now()), spare = breakLeft(breaks, Date.now());
  $("rest-q").textContent = until ? `On a break until ${new Date(until).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}. No nudges, and nothing counts as wasted. It ends early if you stay off time-wasters for 2 minutes.` : spare ? `Take a break (${spare} min left today):` : "You've used today's 2 hours of breaks.";
  $("rest-row").hidden = !!until || !spare;
  for (const b of document.querySelectorAll<HTMLButtonElement>("#rest-row button")) b.hidden = Number(b.dataset.min) > spare;
  $("rest-end").hidden = !until;
  // Studying off-screen: the session your devices share, as the background last saw it.
  const off = (await chrome.storage.local.get("off")).off as { s: OffSession | null; gaps: Gap[] } | undefined, others = ((await chrome.storage.session.get("others")).others as Live[] | undefined) ?? [];
  const notes: OffNote[] = [...(off?.s ? [{ d: "browser" as const, s: off.s, gaps: off.gaps, at: Date.now() }] : []), ...others.flatMap((l) => (l.offStudy && l.device !== "browser" ? [l.offStudy] : []))];
  const st = offState(notes, breaks, Date.now()), show = st && (st.running || Date.now() - (st.endAt ?? 0) < 30 * 60000) && st.endAt !== st.s.since;
  offRunning = !!st?.running;
  $("off-q").textContent = show ? `Off-screen study: ${st.min} min. ${offWords(st, notes)}.` : (d.offMin ? `${d.offMin} min off-screen today. ` : "") + "Studying from books or notes?";
  $("off-go").textContent = offRunning ? "Stop" : "Start off-screen study";
  const asleep = t.parts === null || t.intentUntil > now || until > 0;
  setEye(face, asleep ? 1 : Math.max(0, 0.34 * (1 - t.score / 40)), Math.min(1, Math.max(0, (t.score - 35) / 45)));
  document.body.classList.toggle("warm", t.score >= 35 && !high);
  document.body.classList.toggle("high", high);
  $("status").textContent = t.parts === null ? "Waiting for activity in Chrome" : high ? "Doom-scrolling" : t.parts.content ? "On a feed" : "Looking fine";
  const parts = Object.entries(t.parts ?? {}).filter(([, v]) => Math.round(v) > 0) as [keyof ScoreParts, number][];
  $("why").replaceChildren(...parts.map(([k, v]) => { const li = el("li", LABELS[k]); li.append(el("b", `+${Math.round(v)}`)); return li; }));
  $("screen").textContent = String(d.screenMin);
  $("doom").textContent = String(d.doomMin);
  $("late").textContent = String(d.lateNightMin);
  const seen = (await loadPosture()).face, fresh = seen && Date.now() - seen.at < 30 * 60000;
  $("doing").textContent = [s.doing ? `Now: ${s.doing.label}` : "", fresh ? `Face: ${describe(seen)}` : ""].filter(Boolean).join("\n");
  $("doing").className = s.doing?.kind ?? "";
  $<HTMLInputElement>("alerts").checked = (((await chrome.storage.local.get("alerts")).alerts as { on: boolean } | undefined)?.on ?? true);
  $("demo").textContent = s.demo ? "Stop demo" : "Start demo";
  $("banner").hidden = !s.demo;
  if (s.demo) $("demo-left").textContent = `· stops by itself in ${Math.max(1, Math.ceil((15 * 60000 - (Date.now() - (s.demoStarted ?? Date.now()))) / 60000))} min`;
  $("time").textContent = new Date(now).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
});

// Tough love: on unless switched off.
// How nudges speak. The old tough-love switch (on unless turned off) becomes Tough love or Plain.
void chrome.storage.local.get(["voice", "blunt"]).then(({ voice, blunt }) => { $<HTMLSelectElement>("voice").value = voiceOf(voice, blunt); });
$<HTMLSelectElement>("voice").onchange = (e) => void chrome.storage.local.set({ voice: (e.target as HTMLSelectElement).value });
$<HTMLInputElement>("alerts").onchange = (e) => void send({ cmd: (e.target as HTMLInputElement).checked ? "alerts-on" : "alerts-off" });
// On unless switched off (undefined = on).
void chrome.storage.local.get("lockAfterBreak").then(({ lockAfterBreak }) => { $<HTMLInputElement>("lock").checked = lockAfterBreak !== false; });
$<HTMLInputElement>("lock").onchange = (e) => void chrome.storage.local.set({ lockAfterBreak: (e.target as HTMLInputElement).checked });
$("demo-stop").onclick = () => void send({ cmd: "demo-off" });
void chrome.storage.local.get("account").then(({ account }) => { const a = account as { lastSync: number } | undefined; if (a && Date.now() - a.lastSync > 2 * 60000) void send({ cmd: "sync" }); });
// Your other devices, right now.
void chrome.runtime.sendMessage({ cmd: "live" }).then((r: { lines: string[] | null } | undefined) => {
  if (!r?.lines?.length) return;
  $("others").textContent = r.lines.join("\n");
  $("others").hidden = false;
});
for (const b of document.querySelectorAll<HTMLButtonElement>("#rest-row button")) b.onclick = () => void send({ cmd: "break", min: Number(b.dataset.min) });
$("rest-end").onclick = () => void send({ cmd: "break", min: 0 });
let offRunning = false;
$("off-go").onclick = () => void send({ cmd: "off", on: !offRunning });
$("off-add").onclick = async () => {
  const yesterday = $<HTMLSelectElement>("off-day").value === "1", min = Number($<HTMLSelectElement>("off-min").value);
  const r = (await send({ cmd: "off-add", yesterday, min })) as { added?: number } | undefined, added = r?.added ?? 0, day = yesterday ? "yesterday" : "today";
  $("off-added").textContent = added === min ? `Added ${added} min to ${day}.` : added ? `Added ${added} min: at most 12 hours a day, and never more than your time off this laptop.` : `Nothing added: ${day} is full.`;
};
$("demo").onclick = async () => { await send({ cmd: (await load()).demo ? "demo-off" : "demo-on" }); };
$("share").onclick = () => void chrome.tabs.create({ url: "account.html" });
$("posture").onclick = () => void chrome.tabs.create({ url: "posture.html" });
$("privacy").onclick = () => void chrome.tabs.create({ url: "privacy.html" });
// Shown once after this browser was removed from the account on the website.
void chrome.storage.local.get("removedNotice").then(({ removedNotice }) => {
  if (typeof removedNotice !== "string") return;
  const p = Object.assign(document.createElement("p"), { textContent: removedNotice, className: "removed" });
  p.setAttribute("role", "alert");
  document.body.prepend(p);
  void chrome.storage.local.remove("removedNotice");
});

// "Mirror got this wrong": your own rule for this site or YouTube channel, kept in this browser only.
async function teach(): Promise<void> {
  const r = (await chrome.runtime.sendMessage({ cmd: "rule-target" })) as { target: { type: "site" | "channel"; key: string } | null; kind: string | null } | undefined;
  $("teach").hidden = !r?.target;
  if (!r?.target) return;
  const what = r.target.type === "channel" ? "this YouTube channel" : r.target.key;
  $("teach-q").textContent = r.kind ? `Your rule for ${what}:` : `Wrong? Tell Mirror what ${what} is:`;
  for (const b of document.querySelectorAll<HTMLButtonElement>("#teach button[data-k]")) {
    b.setAttribute("aria-pressed", String(b.dataset.k === r.kind));
    b.onclick = () => void chrome.runtime.sendMessage({ cmd: "rule", kind: b.dataset.k }).then(teach);
  }
  $("teach-undo").hidden = !r.kind;
  $("teach-undo").onclick = () => void chrome.runtime.sendMessage({ cmd: "rule", kind: null }).then(teach);
}
void teach();

// Reading unknown pages' descriptions needs Chrome's permission for all sites, asked for only when you switch it on.
const ANY_SITE = { origins: ["https://*/*"] };
const describe_ = $<HTMLInputElement>("describe");
void chrome.permissions.contains(ANY_SITE).then((on) => { describe_.checked = on; });
describe_.onchange = () => void (describe_.checked ? chrome.permissions.request(ANY_SITE) : chrome.permissions.remove(ANY_SITE).then(() => false)).then((on) => { describe_.checked = on; });
