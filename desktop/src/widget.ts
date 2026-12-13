// The small corner window: an at-a-glance view while the main window is closed. Everything else is in the main window.
import { eye, setEye, watch } from "../../ui/eye.ts";
import { $, mirror } from "./bridge.ts";
import type { State } from "./state.ts";

const face = eye({ lid: "#86d39d", label: "Mirror is watching your screen" });
$("eye").append(face);
watch([face]);

mirror.on("state", (s: State) => {
  $("score").textContent = String(s.today.waste);
  document.body.classList.toggle("warm", s.score >= 35 && s.score < 60);
  document.body.classList.toggle("high", s.score >= 60);
  setEye(face, s.away ? 1 : Math.max(0, 0.34 * (1 - s.score / 40)), Math.min(1, Math.max(0, (s.score - 35) / 45)));
  $("doing").textContent = s.away ? "Away" : s.covered ? "In Chrome: the extension is measuring" : s.doing ? `Now: ${s.doing}` : "Now: nothing Mirror sorts";
  $("doing").className = s.kind;
  $("state-line").textContent = s.rest.until ? "on a break" : s.paused ? "nudges paused" : "";
  $("others").textContent = s.others.join("\n");
  $("others").hidden = !s.others.length;
  $("off-w").hidden = !s.off.st?.running;
  if (s.off.st?.running) $("off-w").textContent = `Off-screen study: ${s.off.st.min} min · ${s.off.st.words}`;
  $("doom").textContent = String(s.today.doom);
  $("study").textContent = `${s.today.study}m`;
  $("waste").textContent = `${s.today.waste}m`;
});

// Clicking anywhere but the buttons opens the main window too.
$("gear").onclick = () => void mirror.send({ cmd: "open" });
$("hide").onclick = () => void mirror.send({ cmd: "hide" });
document.querySelector("main")!.addEventListener("dblclick", () => void mirror.send({ cmd: "open" }));
