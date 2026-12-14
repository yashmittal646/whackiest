import type { WeekModel } from "./weekly.ts";

/**
 * The weekly report as one HTML document: four A4 pages in the Poster style (Anybody and Schibsted, butter, mint,
 * pink and white pages, the eye). The phone prints it to a PDF. Fonts come in as base64; nothing is loaded from the
 * network. Blocks with no data are left out.
 */
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const hm = (m: number) => (m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`);
const clockLen = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;
const date = (d: string) => new Date(`${d}T12:00:00Z`);
const dayName = (d: string, style: "short" | "long" = "long") => date(d).toLocaleDateString("en-GB", { weekday: style, timeZone: "UTC" });
const MONTH = (d: string) => date(d).toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" });
const KIND: Record<string, [string, string]> = { shortVideo: ["Short videos", "#17101f"], social: ["social", "#ff4a26"], video: ["video", "#ffb0d0"], browse: ["browsing", "#ffd447"], news: ["news", "#2536e8"] };

function spark(values: number[] | null, color: string): string {
  if (!values || values.length < 2) return "";
  const lo = Math.min(...values), hi = Math.max(...values), span = hi - lo || 1;
  const pts = values.map((v, i) => `${2 + (i * 50) / (values.length - 1)},${18 - ((v - lo) / span) * 14}`).join(" ");
  return `<svg width="54" height="22" aria-hidden="true"><polyline points="${pts}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linecap="round"/></svg>`;
}
/** "+18% on your usual" in green when it's the good direction. */
const vs = (v: string | null, goodUp: boolean) => (v ? ` · ${/^[+−-]/.test(v) && (v.startsWith("+") === goodUp) ? `<span class="up">${esc(v.replace("-", "−"))}</span>` : esc(v.replace("-", "−"))}` : "");
/** A night as the eye: slept 7h30 or more, closed (rested); otherwise open, the lid heavier the less you slept. */
function nightEye(min: number): string {
  if (min >= 450) return `<svg width="28" height="28" viewBox="0 0 40 40"><circle cx="20" cy="20" r="18" fill="#fff"/><path d="M2 20h36" stroke="#17101f" stroke-width="3"/></svg>`;
  const lid = Math.max(6, Math.min(22, Math.round(6 + ((450 - min) / 150) * 16)));
  return `<svg width="28" height="28" viewBox="0 0 40 40"><circle cx="20" cy="20" r="18" fill="#fff"/><circle cx="20" cy="22" r="8" fill="#2536e8"/><rect y="2" width="40" height="${lid}" fill="#f0699f" style="clip-path:circle(18px at 20px 18px)"/></svg>`;
}
const EYE = `<svg width="76" height="76" viewBox="0 0 100 100" style="position:absolute;right:14px;top:36px" aria-hidden="true"><circle cx="50" cy="50" r="46" fill="#fff"/><path d="M12 40c10 2 16-6 22-2M80 22c-4 8 2 12-4 18" stroke="#f4a7b9" stroke-width="2" fill="none"/><circle cx="54" cy="56" r="24" fill="#2536e8"/><circle cx="54" cy="56" r="17" fill="none" stroke="#5a6af0" stroke-width="3"/><circle cx="54" cy="56" r="10" fill="#17101f"/><circle cx="60" cy="49" r="5" fill="#fff"/></svg>`;

const CSS = (f: { anybody: string; schibsted: string }) => `
@font-face{font-family:Anybody;src:url(data:font/woff2;base64,${f.anybody}) format("woff2");font-weight:100 900;font-stretch:50% 150%}
@font-face{font-family:Schibsted;src:url(data:font/woff2;base64,${f.schibsted}) format("woff2");font-weight:400 900}
@page{size:A4;margin:0}
html,body{margin:0;padding:0;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.page{width:262px;height:370px;zoom:3.03;position:relative;overflow:hidden;display:flex;flex-direction:column;color:#17101f;font:500 9.5px/1.35 Schibsted,sans-serif;padding:18px 16px;box-sizing:border-box;page-break-after:always;break-after:page}
.page:last-child{page-break-after:auto;break-after:auto}
.foot{margin-top:auto;margin-bottom:16px;flex-shrink:0}
.tall{font-family:Anybody,sans-serif;font-weight:900;font-stretch:62%;text-transform:uppercase;line-height:.88}
.k{font-size:7px;font-weight:800;letter-spacing:.14em;text-transform:uppercase}
.n{position:absolute;right:14px;bottom:9px;font-size:8px;font-weight:800;opacity:.55}
.bars{display:flex;align-items:flex-end;gap:6px;height:88px;border-bottom:2px solid #17101f;margin-top:12px}
.bars div{flex:1;display:flex;gap:2px;align-items:flex-end;height:100%}.bars i{flex:1;border-radius:2px 2px 0 0}
.days{display:flex;gap:6px;font-size:7.5px;font-weight:800;margin-top:3px}.days span{flex:1;text-align:center}
.s{background:#2536e8}.w{background:#ff4a26}
.box{background:#fff;box-shadow:inset 0 0 0 2px #17101f;padding:8px 9px;margin:9px 0}
.split{display:flex;height:9px;margin:4px 0 3px}.split i{display:block}
.num{display:grid;grid-template-columns:1fr auto;align-items:end;border-top:2.5px solid #17101f;padding:7px 0 6px}
.num small{display:block;font-size:8.5px;font-weight:700;opacity:.8}
.up{color:#0b5a28;font-weight:800}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:10px 8px;margin-top:12px}`;

export function reportHtml(m: WeekModel, fonts: { anybody: string; schibsted: string }): string {
  const range = `${date(m.from).getUTCDate()}${MONTH(m.from) === MONTH(m.to) ? "" : ` ${MONTH(m.from)}`}–${date(m.to).getUTCDate()} ${MONTH(m.to)}`;
  const big = (b: { min: number; vs: string | null; trend: number[] | null }, label: string, goodUp: boolean, color: string) =>
    `<div class="num"><div><div class="tall" style="font-size:28px">${hm(b.min)}</div><small>${label}${vs(b.vs, goodUp)}</small></div>${spark(b.trend, color)}</div>`;

  const p1 = `<section class="page" style="background:#ffd447">
  <div class="k">Mirror · week of ${range}</div>
  <div class="tall" style="font-size:58px;margin:8px 0 10px">Your<br>week</div>${EYE}
  ${big(m.study, "studying", true, "#2536e8")}
  ${big(m.waste, "on time-wasters", false, "#ff4a26")}
  ${m.sleep ? big(m.sleep, "sleep a night", true, "#17101f") : ""}
  ${m.check ? `<div class="foot" style="background:#17101f;color:#fff;padding:8px 10px"><div class="k" style="opacity:.75">Last week's challenge</div><b style="font-size:11px">${esc(m.check.title)}: ${m.check.done} of ${m.check.of} ${/phone/i.test(m.check.title) ? "nights" : "days"}${m.check.done * 2 > m.check.of ? " ✓" : ""}</b></div>` : ""}
  <span class="n">1</span></section>`;

  const top = Math.max(1, ...m.days.map((d) => Math.max(d.study, d.waste)));
  const bars = m.days.map((d) => (d.known ? `<div><i class="s" style="height:${Math.round((d.study / top) * 100)}%"></i><i class="w" style="height:${Math.round((d.waste / top) * 100)}%"></i></div>` : "<div></div>")).join("");
  const kinds = m.kinds ? `<div class="split" style="margin-top:7px">${m.kinds.map((k) => `<i style="flex:${k.pct};background:${KIND[k.kind]?.[1] ?? "#999"}"></i>`).join("")}</div>${m.kinds.map((k) => `${esc(KIND[k.kind]?.[0] ?? k.kind)} ${k.pct}%`).join(" · ").replace(/^./, (c) => c.toUpperCase())}` : "";
  const box = m.screen || m.devices || m.kinds ? `<div class="box">${m.screen ? `<b>${hm(m.screen.min)} on screens, ${m.screen.wastedPct}% wasted.</b>` : ""}
    ${m.devices ? `<div class="split"><i style="flex:${m.devices.phonePct};background:#ff4a26"></i><i style="flex:${100 - m.devices.phonePct};background:#2536e8"></i></div>Phone ${m.devices.phonePct}% of wasted time · laptop ${100 - m.devices.phonePct}%` : ""}${kinds}</div>` : "";
  const p2 = `<section class="page" style="background:#bfeccb">
  <div class="k">Page 2 · Your days</div>
  <div class="tall" style="font-size:48px;margin-top:6px">Day by day</div>
  <div class="bars" role="img" aria-label="Study and time-wasting by day">${bars}</div>
  <div class="days">${m.days.map((d) => `<span>${dayName(d.date, "short")}</span>`).join("")}</div>
  ${m.best && m.hardest ? `<p style="margin:6px 0 0"><b>Best:</b> ${dayName(m.best)} · <b>Hardest:</b> ${dayName(m.hardest.date)} (${hm(m.hardest.waste)} wasted)</p>` : ""}
  ${box}
  ${m.worstHours ? `<div style="background:#17101f;color:#fff;padding:7px 9px;font-weight:800;margin-top:9px">Most time-wasting: ${m.worstHours}.</div>` : ""}
  <span class="n">2</span></section>`;

  const avg = m.nights.length ? Math.round(m.nights.reduce((a, n) => a + n.min, 0) / m.nights.length) : null;
  const p3 = `<section class="page" style="background:#ffb0d0">
  <div class="k">Page 3 · Your nights</div>
  <div class="tall" style="font-size:48px;margin-top:6px">Your nights</div>
  ${m.nights.length ? `<div style="display:flex;justify-content:space-between;margin-top:12px;text-align:center">${m.nights.map((n) => `<div>${nightEye(n.min)}<br><b>${clockLen(n.min)}</b></div>`).join("")}</div>
  <div class="tall" style="font-size:30px;margin-top:12px">${hm(avg!)}</div><b>a night${m.bed && m.wake ? ` · asleep ${m.bed}, up ${m.wake}` : ""}</b>` : `<p style="margin-top:12px">No nights measured this week.</p>`}
  ${m.phoneNight && m.phoneNight.pickups !== null ? `<div class="box"><div class="k" style="margin-bottom:3px">Your phone at night</div>${m.phoneNight.pickups} pickups a day${m.phoneNight.first ? ` · first look ${m.phoneNight.first}` : ""}${m.phoneNight.last ? ` · last ${m.phoneNight.last}` : ""}</div>` : ""}
  ${m.sleepCost ? `<div class="box"><div class="k" style="margin-bottom:3px">What costs you sleep</div>${esc(m.sleepCost)}</div>` : ""}
  ${m.nights.length ? `<p style="position:absolute;left:16px;bottom:8px;margin:0;font-size:7.5px;opacity:.7">Sleep is measured from when your phone screen went dark.</p>` : ""}
  <span class="n">3</span></section>`;

  const cells = [
    m.slouchPct !== null ? [`${m.slouchPct}%`, "of checks slouching"] : null,
    m.breaks !== null ? [String(m.breaks), "breaks from the desk"] : null,
    m.blinks !== null ? [String(m.blinks), "blinks a minute (15+ is easy on the eyes)"] : null,
    m.nudges ? [`${m.nudges.back} of ${m.nudges.shown}`, "nudges sent you back"] : null,
  ].filter((c): c is string[] => !!c);
  const p4 = `<section class="page" style="background:#fff;box-shadow:inset 0 0 0 3px #17101f">
  <div class="k">Page 4 · Body and nudges</div>
  <div class="tall" style="font-size:36px;margin-top:6px">How you<br>held up</div>
  ${cells.length ? `<div class="grid">${cells.map(([n, t]) => `<div><div class="tall" style="font-size:28px">${n}</div>${t}</div>`).join("")}</div>` : `<p style="margin-top:12px">No posture checks or nudges this week.</p>`}
  ${m.bestLine ? `<div class="box"><div class="k" style="margin-bottom:3px">Words that worked</div>"${esc(m.bestLine.text)}" got you back ${m.bestLine.worked} ${m.bestLine.worked === 1 ? "time" : "times"} out of ${m.bestLine.shown}.</div>` : ""}
  <div class="foot" style="background:#2536e8;color:#fff;padding:10px">
    <div class="k" style="opacity:.8">Your challenge for next week</div><div class="tall" style="font-size:22px;margin-top:4px">${esc(m.next.title)}</div>${esc(m.next.why)}</div>
  <span class="n">4</span></section>`;

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Mirror · week of ${range}</title><style>${CSS(fonts)}</style></head><body>${p1}${p2}${p3}${p4}</body></html>`;
}
