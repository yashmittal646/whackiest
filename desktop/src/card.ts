import { $, mirror } from "./bridge.ts";

mirror.on("card", (c: { title: string; text: string; back: string | null; look?: string; rest?: number; breakNow?: number; buttons?: { label: string; action: string; main?: boolean }[] }) => {
  // Each kind of nudge has its own colours and label.
  const looks: Record<string, [string, string, string]> = { scroll: ["#ffd447", "#ff4a26", "Scrolling"], game: ["#e6d9ff", "#6b2fd9", "Game time"], timeup: ["#ffc4b5", "#b81f05", "Time's up"], posture: ["#bfeccb", "#17101f", "Posture"] };
  const [bg, edge, tag] = looks[c.look ?? "scroll"] ?? looks.scroll!;
  const frame = document.querySelector<HTMLElement>(".card")!;
  frame.style.background = bg; frame.style.boxShadow = `12px 12px 0 ${edge}`;
  const label = document.querySelector(".tag"); if (label) label.textContent = `Mirror · ${tag}`;
  $("t").textContent = c.title;
  $("d").textContent = c.text;
  const box = document.querySelector(".buttons")!;
  box.replaceChildren();
  const add = (label: string, action: string, main = false) => {
    const b = document.createElement("button");
    b.textContent = label;
    if (main) b.className = "main";
    b.onclick = () => void mirror.send({ cmd: "card", action });
    box.append(b);
    return b;
  };
  // Asking how long you'll play, or saying time's up: the buttons come with the card.
  if (c.buttons) { const made = c.buttons.map((b) => add(b.label, b.action, !!b.main)); (made[c.buttons.findIndex((b) => b.main)] ?? made[0])?.focus(); return; }
  const choices = () => {
    box.replaceChildren();
    const first = c.back ? add(`Back to ${c.back}`, "back", true) : add("Minimise this window", "away", true);
    if (c.back) add("Minimise this window", "away");
    // A break: how long is picked on a wheel, 1 to 30 minutes (longer ones on the Today page).
    // Streaming: an hour at once, no wheel.
    if (c.breakNow) add(`I'm on a break (${c.breakNow} min)`, `break:${c.breakNow}`);
    else if (c.rest) add("I'm on a break", "").onclick = () => wheel(c.rest!);
    add("Not now", "purpose");
    // Mirror got it wrong: this is study, for this visit.
    add("This is study", "study");
    return first;
  };
  const wheel = (max: number) => {
    box.replaceChildren();
    const H = 52, w = document.createElement("div");
    w.className = "wheel"; w.tabIndex = 0; w.setAttribute("role", "spinbutton"); w.setAttribute("aria-label", "Break length in minutes");
    w.setAttribute("aria-valuemin", "1"); w.setAttribute("aria-valuemax", String(max));
    for (let i = 1; i <= max; i++) { const o = document.createElement("div"); o.textContent = `${i} min`; w.append(o); }
    const at = () => Math.min(max, Math.max(1, Math.round(w.scrollTop / H) + 1));
    const start = () => void mirror.send({ cmd: "card", action: `break:${at()}` });
    w.onscroll = () => w.setAttribute("aria-valuenow", String(at()));
    w.onkeydown = (e) => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); w.scrollBy({ top: e.key === "ArrowDown" ? H : -H, behavior: "smooth" }); }
      if (e.key === "Enter") start();
    };
    box.append(w);
    w.scrollTop = (Math.min(15, max) - 1) * H; w.setAttribute("aria-valuenow", String(at()));
    add("Start break", "", true).onclick = start;
    add("Back", "").onclick = () => choices().focus();
    w.focus();
  };
  choices().focus();
});
addEventListener("keydown", (e) => { if (e.key === "Escape") void mirror.send({ cmd: "card", action: "purpose" }); });
