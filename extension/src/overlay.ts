// Drawn into a time-wasting page by the background, with chrome.scripting. It must not use anything from
// outside this function: it is copied into the page on its own. It reads nothing from the page.
/** `care`: a nudge about you (posture, eyes, drowsiness), named so "Not for an hour" mutes that kind. */
/** `rest`: the longest break to offer on the wheel; 0 when today's are used up. */
/** `look`: scroll, posture, eyes, game or timeup, each with its own colours and label. */
export interface Card { title: string; text: string; back: boolean; demo: boolean; care?: string; look?: string; rest?: number; breakNow?: number; buttons?: { label: string; action: string; main?: boolean; resume?: boolean }[] }

export function showCard(card: Card): void {
  document.getElementById("mirror-nudge-card")?.remove();
  const host = document.createElement("div");
  host.id = "mirror-nudge-card";
  host.style.cssText = "all:initial;position:fixed;inset:0;z-index:2147483647";
  const root = host.attachShadow({ mode: "closed" });
  const paused: HTMLMediaElement[] = [];
  for (const m of document.querySelectorAll<HTMLMediaElement>("video,audio")) if (!m.paused) { m.pause(); paused.push(m); }
  root.innerHTML = `<style>
    :host{all:initial}
    .back{position:fixed;inset:0;background:rgba(23,16,31,.72);backdrop-filter:blur(10px);display:grid;place-items:center;font:500 17px/1.4 system-ui,sans-serif;color:#17101f;animation:fade .25s ease-out}
    .card{width:min(520px,calc(100vw - 32px));background:#ffd447;padding:28px 26px 24px;box-shadow:12px 12px 0 #ff4a26;animation:pop .45s cubic-bezier(.34,1.56,.64,1)}
    .tag{font:800 13px/1 system-ui,sans-serif;letter-spacing:.14em;text-transform:uppercase;margin:0 0 14px}
    h1{margin:0 0 12px;font:900 clamp(34px,7vw,54px)/.92 Impact,"Arial Black",system-ui,sans-serif;text-transform:uppercase;letter-spacing:-.01em}
    p.text{margin:0 0 22px;font-size:18px}
    .buttons{display:grid;gap:10px}
    button{all:unset;box-sizing:border-box;cursor:pointer;text-align:center;padding:15px 18px;font:800 17px/1.1 system-ui,sans-serif;box-shadow:inset 0 0 0 3px #17101f;color:#17101f;transition:transform .2s}
    button:hover{transform:scale(1.02)}button:focus-visible{outline:3px solid #2536e8;outline-offset:3px}
    button.main{background:#17101f;color:#fff;box-shadow:none}
    .wheel{height:156px;overflow-y:auto;scroll-snap-type:y mandatory;scrollbar-width:none;padding:52px 0;box-sizing:border-box;outline:none;background:linear-gradient(transparent 52px,rgba(23,16,31,.13) 52px,rgba(23,16,31,.13) 104px,transparent 104px);-webkit-mask-image:linear-gradient(transparent,#000 30%,#000 70%,transparent);mask-image:linear-gradient(transparent,#000 30%,#000 70%,transparent)}
    .wheel::-webkit-scrollbar{display:none}.wheel div{height:52px;scroll-snap-align:center;display:grid;place-items:center;font:900 30px/1 system-ui,sans-serif}
    .wheel:focus-visible{box-shadow:inset 0 0 0 3px #2536e8}
    @keyframes pop{from{transform:scale(.6) rotate(-3deg);opacity:0}}@keyframes fade{from{opacity:0}}
    @media (prefers-reduced-motion:reduce){.back,.card{animation:none}}
  </style>
  <div class="back" role="alertdialog" aria-modal="true" aria-labelledby="t" aria-describedby="d">
    <div class="card"><p class="tag"></p><h1 id="t"></h1><p class="text" id="d"></p><div class="buttons"></div></div>
  </div>`;
  const looks: Record<string, [string, string, string]> = { scroll: ["#ffd447", "#ff4a26", "Scrolling"], posture: ["#bfeccb", "#1e7a4a", "Posture"], eyes: ["#d6dcff", "#2536e8", "Eyes"], game: ["#e6d9ff", "#6b2fd9", "Game time"], timeup: ["#ffc4b5", "#b81f05", "Time's up"] };
  const [bg, edge, tag] = looks[card.look ?? (card.care ? (card.care === "posture" || card.care === "stand" ? "posture" : "eyes") : "scroll")] ?? looks.scroll!;
  const box = root.querySelector<HTMLElement>(".card")!;
  box.style.background = bg; box.style.boxShadow = `12px 12px 0 ${edge}`;
  root.querySelector(".tag")!.textContent = `Mirror · ${tag}${card.demo ? " (demo)" : ""}`;
  root.querySelector("h1")!.textContent = card.title;
  root.querySelector(".text")!.textContent = card.text;
  const done = (action: string, resume: boolean) => {
    host.remove();
    if (resume) for (const m of paused) void m.play().catch(() => {});
    void chrome.runtime.sendMessage({ cmd: "card", action });
  };
  const add = (label: string, action: string, main = false, resume = false) => {
    const b = document.createElement("button");
    b.textContent = label;
    if (main) b.className = "main";
    b.onclick = () => done(action, resume);
    root.querySelector(".buttons")!.append(b);
    return b;
  };
  // Posture, eyes and drowsiness are about you, not the page: no "close this tab" or "on a break" for those.
  // Asking how long you'll play, or saying time's up: the buttons come with the card.
  if (card.buttons) {
    const made = card.buttons.map((b) => add(b.label, b.action, !!b.main, !!b.resume));
    document.documentElement.append(host);
    (made.find((_, i) => card.buttons![i]!.main) ?? made[0])?.focus();
    return;
  }
  if (card.care) {
    const ok = add("Done", "done", true, true);
    add("Not for an hour", `mute:${card.care}`, false, true);
    document.documentElement.append(host);
    ok.focus();
    return;
  }
  const list = root.querySelector(".buttons")!;
  const choices = () => {
    list.replaceChildren();
    const first = card.back ? add("Back to studying", "back", true) : add("Close this tab", "close", true);
    if (card.back) add("Close this tab", "close");
    // A break: how long is picked on a wheel, 1 to 30 minutes (longer ones from the Mirror popup).
    if (card.breakNow) add(`I'm on a break (${card.breakNow} min)`, "").onclick = () => done(`break:${card.breakNow}`, true);
    else if (card.rest) add("I'm on a break", "").onclick = () => wheel(card.rest!);
    add("Not now", "purpose", false, true);
    // Mirror got it wrong: this is study, for this visit.
    add("This is study", "study", false, true);
    return first;
  };
  const wheel = (max: number) => {
    list.replaceChildren();
    const H = 52, w = document.createElement("div");
    w.className = "wheel"; w.tabIndex = 0; w.setAttribute("role", "spinbutton"); w.setAttribute("aria-label", "Break length in minutes");
    w.setAttribute("aria-valuemin", "1"); w.setAttribute("aria-valuemax", String(max));
    for (let i = 1; i <= max; i++) { const o = document.createElement("div"); o.textContent = `${i} min`; w.append(o); }
    const at = () => Math.min(max, Math.max(1, Math.round(w.scrollTop / H) + 1));
    w.onscroll = () => w.setAttribute("aria-valuenow", String(at()));
    w.onkeydown = (e) => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); w.scrollBy({ top: e.key === "ArrowDown" ? H : -H, behavior: "smooth" }); }
      if (e.key === "Enter") done(`break:${at()}`, true);
    };
    list.append(w);
    w.scrollTop = (Math.min(15, max) - 1) * H; w.setAttribute("aria-valuenow", String(at()));
    add("Start break", "", true).onclick = () => done(`break:${at()}`, true);
    add("Back", "").onclick = () => choices().focus();
    w.focus();
  };
  const first = choices();
  document.documentElement.append(host);
  first.focus();
}
