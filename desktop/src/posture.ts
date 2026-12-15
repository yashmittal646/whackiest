// The Posture page: see what the camera sees, and save one or more good postures to compare with.
import { nearest, reasons, smooth, typical, unsteady, type Point, type Pose } from "@mirror/shared";
import type { PoseLandmarker } from "@mediapipe/tasks-vision";
import { $, mirror } from "./bridge.ts";
import { explain, look, openCamera, poseModel } from "./camera.ts";
import type { State } from "./state.ts";

const video = $<HTMLVideoElement>("p-v"), canvas = $<HTMLCanvasElement>("p-dots");
let close: (() => void) | null = null, model: PoseLandmarker | null = null, timer = 0, recent: Pose[] = [], saving: Pose[] | null = null, bases: Pose[] = [];

function draw(points: Point[] | null, bad: boolean): void {
  const c = canvas.getContext("2d")!;
  canvas.width = video.videoWidth; canvas.height = video.videoHeight;
  c.clearRect(0, 0, canvas.width, canvas.height);
  if (!points) return;
  const at = (i: number) => { const p = points[i]; return p && (p.visibility ?? 0) > 0.5 ? [p.x * canvas.width, p.y * canvas.height] as const : null; };
  c.strokeStyle = c.fillStyle = bad ? "#ff4a26" : "#bfeccb";
  c.lineWidth = 5;
  for (const [a, b] of [[7, 8], [11, 12], [7, 11], [8, 12]] as const) { const p = at(a), q = at(b); if (p && q) { c.beginPath(); c.moveTo(...p); c.lineTo(...q); c.stroke(); } }
  for (const i of [0, 7, 8, 11, 12]) { const p = at(i); if (p) { c.beginPath(); c.arc(p[0], p[1], 9, 0, 7); c.fill(); } }
}
function tick(): void {
  if (!model || !close) return;
  const l = look(model, video);
  recent = l.pose ? [...recent, l.pose].slice(-5) : [];
  if (saving && l.pose) saving.push(l.pose);
  const now = smooth(recent), why = now && bases.length ? reasons(now, nearest(now, bases)) : [];
  draw(l.points, why.length > 0);
  $("p-live").textContent = !now ? (l.seen ? "Can't see both ears. Face the screen." : "Nobody in view.")
    : !bases.length ? "Ready. Sit well, then press “This is my good posture”." : why.length ? `Slouching: ${why.join(", ")}` : "Sitting well";
}
const shown = () => { $("p-cam").hidden = !close; $("p-start").hidden = !!close; $("p-close").hidden = $("p-save").hidden = !close; $("p-add").hidden = !close || !bases.length; };
function stop(): void {
  clearInterval(timer); close?.(); close = null; model?.close(); model = null; recent = []; saving = null;
  $("p-live").textContent = "";
  void mirror.send({ cmd: "posture-live", on: false });
  shown();
}
$("p-start").onclick = async () => {
  $("p-error").textContent = "";
  // The automatic check waits while the camera is open here.
  await mirror.send({ cmd: "posture-live", on: true });
  try { close = await openCamera(video); model = await poseModel(); timer = setInterval(tick, 400) as unknown as number; }
  catch (e) { $("p-error").textContent = explain(e); stop(); }
  shown();
};
async function capture(add: boolean): Promise<void> {
  const b = $<HTMLButtonElement>(add ? "p-add" : "p-save"), label = b.textContent;
  $("p-error").textContent = ""; b.disabled = true; b.textContent = "Hold still…";
  saving = [];
  await new Promise((r) => setTimeout(r, 6000));
  const got = saving ?? []; saving = null;
  const problem = unsteady(got);
  if (problem) $("p-error").textContent = problem;
  else await mirror.send({ cmd: "posture-base", base: typical(got), add });
  b.disabled = false; b.textContent = label;
}
$("p-save").onclick = () => void capture(false);
$("p-add").onclick = () => void capture(true);
$("p-close").onclick = stop;
$("p-off").onclick = () => { stop(); void mirror.send({ cmd: "posture-off" }); };
// Leaving the Posture page turns the camera off.
document.addEventListener("click", (e) => { const a = (e.target as HTMLElement).closest<HTMLAnchorElement>(".side a"); if (a && a.hash !== "#posture" && close) stop(); });
addEventListener("pagehide", stop);
// Closing the window only hides it (Mirror stays in the tray), so pagehide never comes: turn the camera off when hidden.
document.addEventListener("visibilitychange", () => { if (document.hidden && close) stop(); });

const time = (t: number) => new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
mirror.on("state", (s: State) => {
  const p = s.posture;
  bases = p.bases;
  $("p-save").textContent = bases.length ? "Set my good posture again" : "This is my good posture";
  $("p-off").hidden = !bases.length;
  shown();
  $("p-state").textContent = !bases.length ? "Posture is off. Turn on the camera, sit well, and save your good posture."
    : p.error ? p.error
    : `${bases.length > 1 ? `${bases.length} good postures saved; each check uses the closest. ` : ""}${!p.last ? "The first check happens within a minute." : `Last check ${time(p.last.at)}: ${!p.last.present ? "nobody at the desk" : p.last.slouching === null ? "not sure either way" : p.last.slouching ? "slouching" : "sitting well"}.`}${p.hits ? ` Checking again every 30 seconds: slouching seen ${p.hits} of 3 times.` : ""}`;
  $("p-count").textContent = bases.length ? `${p.today} posture nudge${p.today === 1 ? "" : "s"} today.` : "";
  $("p-log").replaceChildren(...p.log.map((x) => Object.assign(document.createElement("li"), { textContent: `${time(x.at)}: ${x.why.join(", ") || "slouching"}. Confirmed by ${x.checks} checks, ${x.sure}% sure.` })));
});
