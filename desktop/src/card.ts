import { $, mirror } from "./bridge.ts";

mirror.on("card", (c: { title: string; text: string; back: string | null }) => {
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
  const first = c.back ? add(`Back to ${c.back}`, "back", true) : add("Minimise this window", "away", true);
  if (c.back) add("Minimise this window", "away");
  add("I'm here on purpose", "purpose");
  first.focus();
});
addEventListener("keydown", (e) => { if (e.key === "Escape") void mirror.send({ cmd: "card", action: "purpose" }); });
