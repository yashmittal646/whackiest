// Drawn into a time-wasting page by the background, with chrome.scripting. It must not use anything from
// outside this function: it is copied into the page on its own. It reads nothing from the page.
/** `care`: a nudge about you (posture, eyes, drowsiness), named so "Not for an hour" mutes that kind. */
/** `look`: scroll, posture, eyes, game or timeup, each with its own colours and label. */
export interface Card { title: string; text: string; back: boolean; demo: boolean; care?: string; look?: string; buttons?: { label: string; action: string; main?: boolean; resume?: boolean }[] }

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
  // Posture, eyes and drowsiness are about you, not the page: no "close this tab" or "on purpose" for those.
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
  const first = card.back ? add("Back to studying", "back", true) : add("Close this tab", "close", true);
  if (card.back) add("Close this tab", "close");
  add("I'm here on purpose", "purpose", false, true);
  // Mirror got it wrong: this is study. Makes the rule and takes back the minutes.
  add("This is study", "study", false, true);
  document.documentElement.append(host);
  first.focus();
}
