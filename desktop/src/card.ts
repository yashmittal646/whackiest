import { $, mirror } from "./bridge.ts";

mirror.on("card", (c: { title: string; text: string; back: string | null; look?: string; buttons?: { label: string; action: string; main?: boolean }[] }) => {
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
  const first = c.back ? add(`Back to ${c.back}`, "back", true) : add("Minimise this window", "away", true);
  if (c.back) add("Minimise this window", "away");
  add("I'm here on purpose", "purpose");
  // Mirror got it wrong: this is study. Makes the rule and takes back the minutes.
  add("This is study", "study");
  first.focus();
});
addEventListener("keydown", (e) => { if (e.key === "Escape") void mirror.send({ cmd: "card", action: "purpose" }); });
