// The second website design's landing: menu, scroll reveals and the live formula. The app itself is main.ts.
import { doomScore, spec, type Category } from "../../shared/src/score.ts";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;

// Per-element values (bar heights, reveal delays) come from data-vars, because the page's strict security policy
// blocks style attributes in the HTML but allows setting them from this script.
for (const el of document.querySelectorAll<HTMLElement>("[data-vars]"))
  for (const pair of el.dataset.vars!.split(";")) { const [k, v] = pair.split(":"); if (k && v) el.style.setProperty(k.trim(), v.trim()); }

// ---- Mobile menu: the burger turns into an X and the links rise in ----
const burger = $<HTMLButtonElement>("burger"), menu = $("menu");
function setMenu(open: boolean): void {
  menu.hidden = !open;
  // One frame later, so the links animate in rather than appear.
  requestAnimationFrame(() => document.body.classList.toggle("menu-open", open));
  burger.setAttribute("aria-expanded", String(open));
  burger.setAttribute("aria-label", open ? "Close menu" : "Open menu");
}
burger.onclick = () => setMenu(menu.hidden);
menu.addEventListener("click", (e) => { if ((e.target as HTMLElement).closest("a")) setMenu(false); });
addEventListener("keydown", (e) => { if (e.key === "Escape" && !menu.hidden) { setMenu(false); burger.focus(); } });

// ---- Scroll reveal: each element fades up once, as it comes into view ----
const items = document.querySelectorAll<HTMLElement>("[data-reveal]");
if (calm || !("IntersectionObserver" in window)) items.forEach((el) => el.classList.add("in"));
else {
  const io = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); } }, { rootMargin: "0px 0px -8% 0px", threshold: 0.12 });
  items.forEach((el) => io.observe(el));
}

// ---- The real formula, live ----
let kind: Category = "neutral";
const feed = $<HTMLInputElement>("try-feed"), hop = $<HTMLInputElement>("try-hop"), night = $<HTMLInputElement>("try-night");
function score(): void {
  const s = doomScore({ category: kind, feedMin: kind === "neutral" ? 0 : Number(feed.value), switchesPerMin: Number(hop.value), hour: night.checked ? 0 : 20, slouching: null });
  $("t-feed").textContent = feed.value;
  $("t-hops").textContent = hop.value;
  $("try-out").textContent = String(s);
  $("try-ring").style.setProperty("--p", String(s / 100));
  $("try-say").textContent = s >= spec.nudge.threshold ? "Doom-scrolling. A nudge would appear now." : s >= 35 ? "Drifting. Mirror is paying attention." : kind === "neutral" ? "Working. Late or not, it won't mind." : "Looking fine.";
}
for (const b of document.querySelectorAll<HTMLButtonElement>("#try-kind button")) b.onclick = () => {
  kind = b.value as Category;
  for (const x of document.querySelectorAll("#try-kind button")) x.setAttribute("aria-pressed", String(x === b));
  score();
};
for (const el of [feed, hop, night]) el.oninput = score;
score();
