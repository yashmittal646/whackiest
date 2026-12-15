import { classifyUrl, type Category } from "./score.ts";
import PHONE_APPS from "../phone-apps.json" with { type: "json" };

/**
 * What the person is doing in the active tab, worked out on this laptop from the address, the tab title
 * and, on YouTube, the video's own details. Nothing here is stored: only `kind` and `label` leave this function,
 * and the label names a kind of activity and why, never a page or video title.
 */
/** `game`: an app you play (Mirror asks how long first). `streaming`: Netflix and the like ("on purpose" lasts an hour). */
export interface Activity { category: Category; kind: "study" | "waste" | "news" | "other"; label: string; game?: boolean; streaming?: boolean }
export type Kind = Activity["kind"];

// ---- Titles: the same rules on every device (the phone's copy is Apps.kt, checked by judge-vectors.json) ----
/** Words that on their own mark something as studying: lecture, chapter, JEE, problem set... */
export const STUDY_WORDS = new RegExp(PHONE_APPS.studyWords, "i");
/** Subject words ("physics", "python", "explained"): one is not enough, two are. */
export const TOPIC_WORDS = new RegExp(PHONE_APPS.topicWords, "gi");
/** Entertainment markers ("prank", "reaction", "gameplay"): beat subject words, lose to study words. */
export const WASTE_WORDS = new RegExp(PHONE_APPS.wasteWords, "i");

export type Verdict = "study" | "waste" | "unsure";
/**
 * Judges a title strictly. A single subject word is not enough ("how to get rich explained" is not studying),
 * and entertainment words win unless a clear study word is there too ("JEE physics lecture" beats "funny").
 * `boost` is outside evidence that it is educational (YouTube's Education category, or a long video).
 */
export function judgeTitle(title: string, boost = false): Verdict {
  const strong = STUDY_WORDS.test(title), waste = WASTE_WORDS.test(title);
  if (strong) return "study";
  if (waste) return "waste";
  const topics = new Set([...title.matchAll(TOPIC_WORDS)].map((m) => m[0].toLowerCase())).size;
  if (topics >= 2 || (topics === 1 && boost)) return "study";
  return "unsure";
}

// ---- YouTube ----------------------------------------------------------------------------------------
export interface Video { category?: string | null; lengthSec?: number | null; channel?: string | null }
// Categories that are entertainment whatever the title says, unless it has a clear study word.
const FUN = new Set(["Gaming", "Entertainment", "Comedy", "People & Blogs", "Film & Animation", "Sports", "Autos & Vehicles", "Pets & Animals", "Travel & Events"]);
const LONG_SEC = 10 * 60;

/** A YouTube video, from its title and (on the laptop) YouTube's category and length. */
export function judgeVideo(title: string, v: Video = {}): Activity {
  const cat = v.category ?? null, len = v.lengthSec ?? null;
  if (len !== null && len > 0 && len <= 60) return { category: "shortVideo", kind: "waste", label: "YouTube: a short video" };
  // A long video only counts as evidence in a category that isn't entertainment ("lore explained" in Gaming is not study).
  const verdict = judgeTitle(title, cat === "Education" || cat === "Science & Technology" || (len !== null && len >= LONG_SEC && !(cat && FUN.has(cat))));
  const learn = (why: string) => ({ category: "neutral" as const, kind: "study" as const, label: `Learning on YouTube${why}` });
  if (verdict === "study") return learn(cat ? ` (${cat})` : "");
  // Music is usually on while doing something else, so it is neither study nor waste.
  if (cat === "Music") return { category: "neutral", kind: "other", label: "Music on YouTube" };
  if (cat === "News & Politics") return { category: "news", kind: "news", label: "News on YouTube" };
  if (verdict === "waste") return { category: "video", kind: "waste", label: "YouTube: entertainment" };
  // Unsure from the title: only a long Education video still counts as learning.
  if (cat === "Education" && len !== null && len >= LONG_SEC) return learn(" (a long Education video)");
  // Short or unclear Education / Science & Technology videos: not counted either way, so no nudge in a lecture.
  if (cat === "Education" || cat === "Science & Technology") return { category: "neutral", kind: "other", label: `YouTube: ${cat}` };
  if (cat && FUN.has(cat)) return { category: "video", kind: "waste", label: `YouTube: ${cat}` };
  return { category: "video", kind: "waste", label: cat ? `YouTube: ${cat}, nothing says it's study` : "Watching YouTube" };
}

// ---- Sites --------------------------------------------------------------------------------------------
const STUDY_SITES: [string, string][] = [
  ["docs.google.com", "Google Docs"], ["drive.google.com", "Google Drive"], ["classroom.google.com", "Google Classroom"], ["scholar.google.com", "Google Scholar"],
  ["notion.so", "Notion"], ["overleaf.com", "Overleaf"], ["coursera.org", "Coursera"], ["edx.org", "edX"], ["khanacademy.org", "Khan Academy"],
  ["udemy.com", "Udemy"], ["nptel.ac.in", "NPTEL"], ["swayam.gov.in", "SWAYAM"], ["leetcode.com", "LeetCode"], ["geeksforgeeks.org", "GeeksforGeeks"],
  ["github.com", "GitHub"], ["stackoverflow.com", "Stack Overflow"], ["wikipedia.org", "Wikipedia"], ["arxiv.org", "arXiv"], ["w3schools.com", "W3Schools"],
  ["developer.mozilla.org", "MDN"], ["office.com", "Office"], ["sharepoint.com", "Office"], ["onedrive.live.com", "OneDrive"], ["chatgpt.com", "ChatGPT"],
  ["claude.ai", "Claude"], ["wolframalpha.com", "Wolfram Alpha"], ["desmos.com", "Desmos"], ["byjus.com", "BYJU'S"], ["pw.live", "Physics Wallah"],
  ["unacademy.com", "Unacademy"], ["brilliant.org", "Brilliant"], ["codeforces.com", "Codeforces"], ["hackerrank.com", "HackerRank"], ["codechef.com", "CodeChef"],
  // Building and running your own code.
  ["localhost", "your project"], ["127.0.0.1", "your project"], ["gitlab.com", "GitLab"], ["vercel.com", "Vercel"], ["netlify.com", "Netlify"],
  ["supabase.com", "Supabase"], ["neon.tech", "Neon"], ["console.cloud.google.com", "Google Cloud"], ["console.aws.amazon.com", "AWS"], ["portal.azure.com", "Azure"],
  ["platform.claude.com", "Claude Console"], ["console.anthropic.com", "Claude Console"], ["aistudio.google.com", "Google AI Studio"], ["platform.openai.com", "OpenAI Platform"],
  ["colab.research.google.com", "Colab"], ["kaggle.com", "Kaggle"], ["replit.com", "Replit"], ["codepen.io", "CodePen"],
];
const NAMES: [string, string][] = [
  ["instagram.com", "Instagram"], ["tiktok.com", "TikTok"], ["x.com", "X"], ["twitter.com", "X"], ["reddit.com", "Reddit"], ["facebook.com", "Facebook"],
  ["threads.net", "Threads"], ["threads.com", "Threads"], ["bsky.app", "Bluesky"], ["pinterest.com", "Pinterest"], ["tumblr.com", "Tumblr"], ["9gag.com", "9GAG"],
  ["linkedin.com", "LinkedIn"], ["snapchat.com", "Snapchat"],
  ["netflix.com", "Netflix"], ["primevideo.com", "Prime Video"], ["hotstar.com", "Hotstar"], ["twitch.tv", "Twitch"], ["jiocinema.com", "JioCinema"],
  ["sonyliv.com", "SonyLIV"], ["zee5.com", "ZEE5"], ["crunchyroll.com", "Crunchyroll"], ["mxplayer.in", "MX Player"], ["disneyplus.com", "Disney+"],
];
const STREAMING = new Set(["Netflix", "Prime Video", "Hotstar", "Twitch", "JioCinema", "SonyLIV", "ZEE5", "Crunchyroll", "MX Player", "Disney+"]);
// Not feeds, but easy hours: shopping, scores, games, celebrity news.
const BROWSE: [string, string][] = [
  ["amazon.in", "Shopping"], ["amazon.com", "Shopping"], ["flipkart.com", "Shopping"], ["myntra.com", "Shopping"], ["meesho.com", "Shopping"], ["ajio.com", "Shopping"],
  ["nykaa.com", "Shopping"], ["ebay.com", "Shopping"], ["aliexpress.com", "Shopping"], ["etsy.com", "Shopping"], ["shein.com", "Shopping"],
  ["cricbuzz.com", "Sports scores"], ["espncricinfo.com", "Sports scores"], ["espn.com", "Sports scores"], ["goal.com", "Sports scores"],
  ["poki.com", "Online games"], ["crazygames.com", "Online games"], ["miniclip.com", "Online games"], ["chess.com", "Chess"], ["lichess.org", "Chess"],
  ["imdb.com", "Film and TV"], ["pinkvilla.com", "Celebrity news"], ["bollywoodhungama.com", "Celebrity news"],
];
// Chatting is not scrolling: messages count as neither study nor waste.
const MESSAGES: [string, RegExp | null][] = [
  ["web.whatsapp.com", null], ["web.telegram.org", null], ["messenger.com", null], ["mail.google.com", null], ["outlook.live.com", null], ["outlook.office.com", null],
  ["instagram.com", /^\/direct(\/|$)/], ["x.com", /^\/messages(\/|$)/], ["twitter.com", /^\/messages(\/|$)/], ["facebook.com", /^\/messages(\/|$)/],
  ["linkedin.com", /^\/messaging(\/|$)/], ["discord.com", /^\/channels\/@me(\/|$)/],
];

function parse(raw: string | undefined): URL | null {
  try { return new URL(raw ?? ""); } catch { return null; }
}
const on = (u: URL, d: string) => u.hostname === d || u.hostname.endsWith("." + d);
const kindOf = (c: Category): Kind => (c === "news" ? "news" : c === "neutral" ? "other" : "waste");

/** Your own corrections, kept on this device only: a site (hostname) or a YouTube channel, and what it is. */
export interface Rules { sites: Record<string, Kind>; channels: Record<string, Kind> }
/** "This is study" on a nudge covers one visit: being away this long ends it. Kotlin: Sort.VISIT_GAP. */
export const VISIT_GAP_MS = 2 * 60000;
/**
 * What a visit is to: the video's channel or the site. A YouTube page whose channel isn't known (Shorts, the home
 * feed) is its own address, so one study Short doesn't cover the rest.
 */
export function visitKey(url: string | undefined, channel: string | null): string | null {
  const t = ruleTarget(url, channel);
  return t?.type === "site" && /(^|\.)youtube\.com$/.test(t.key) ? url! : t?.key ?? null;
}
export const noRules = (): Rules => ({ sites: {}, channels: {} });
const ruled = (kind: Kind, label: string): Activity => ({ category: kind === "waste" ? "video" : kind === "news" ? "news" : "neutral", kind, label: `${label} (your rule)` });
/** The place a rule is about: the YouTube channel for a video, otherwise the site. */
export function ruleTarget(url: string | undefined, channel: string | null): { type: "site" | "channel"; key: string } | null {
  const u = parse(url);
  if (!u || (u.protocol !== "https:" && u.protocol !== "http:")) return null;
  if (channel && (on(u, "youtube.com") || on(u, "youtu.be"))) return { type: "channel", key: channel };
  return { type: "site", key: u.hostname.replace(/^www\./, "") };
}

/** `video` is YouTube's own details for the open video, when they could be read. */
export function activity(url: string | undefined, title = "", video: Video | string | null = null, rules: Rules = noRules()): Activity {
  const v: Video = typeof video === "string" ? { category: video } : (video ?? {});
  const u = parse(url);
  if (!u) return { category: "neutral", kind: "other", label: "" };
  const path = u.pathname.toLowerCase(), hostKey = u.hostname.replace(/^www\./, "");
  if (v.channel && rules.channels[v.channel]) return ruled(rules.channels[v.channel]!, "This channel");
  if (rules.sites[hostKey]) return ruled(rules.sites[hostKey]!, "This site");
  // Chrome's PDF viewer keeps the file's address; local files count too.
  if (path.endsWith(".pdf") || /\.pdf\b/i.test(title)) return { category: "neutral", kind: "study", label: "Reading a PDF" };
  for (const [d, re] of MESSAGES) if (on(u, d) && (!re || re.test(u.pathname))) return { category: "neutral", kind: "other", label: "Messages or email" };
  if (on(u, "youtube.com") || on(u, "youtu.be")) {
    if (/^\/shorts(\/|$)/.test(u.pathname)) return { category: "shortVideo", kind: "waste", label: "YouTube Shorts" };
    if (u.pathname === "/watch" || on(u, "youtu.be")) return judgeVideo(title.replace(/^\(\d+\)\s*/, "").replace(/\s+-\s+YouTube$/, ""), v);
    if (u.pathname.startsWith("/results")) return { category: "neutral", kind: "other", label: "Searching YouTube" };
    if (u.pathname.startsWith("/playlist")) return { category: "neutral", kind: "other", label: "A YouTube playlist" };
    return { category: "video", kind: "waste", label: "Browsing YouTube" };
  }
  // Inside study sites, a few corners are browsing rather than work.
  if (on(u, "github.com") && /^\/(trending|explore|topics|collections)(\/|$)/.test(u.pathname)) return { category: "neutral", kind: "other", label: "Browsing GitHub" };
  if (on(u, "wikipedia.org") && /Special:Random/i.test(u.pathname)) return { category: "neutral", kind: "other", label: "Random Wikipedia" };
  if (on(u, "drive.google.com") && /\.(mp4|mkv|avi|mov)\b/i.test(title)) return { category: "video", kind: "waste", label: "A video file in Drive" };
  for (const [d, name] of STUDY_SITES) if (on(u, d)) return { category: "neutral", kind: "study", label: `Studying: ${name}` };
  const name = NAMES.find(([d]) => on(u, d))?.[1];
  if (name && STREAMING.has(name)) return { category: "video", kind: "waste", label: name, streaming: true };
  if (name === "LinkedIn") return /^\/feed(\/|$)/.test(u.pathname) || u.pathname === "/" ? { category: "social", kind: "waste", label: "LinkedIn feed" } : { category: "neutral", kind: "other", label: "LinkedIn" };
  if (on(u, "discord.com")) return { category: "social", kind: "waste", label: "Discord servers" };
  if (on(u, "amazon.in") && /^\/(gp\/video|minitv)/.test(u.pathname)) return { category: "video", kind: "waste", label: "Prime Video", streaming: true };
  const browse = BROWSE.find(([d]) => on(u, d))?.[1];
  // Game sites: the label names the site, so a session belongs to that game site.
  if (browse === "Online games" || browse === "Chess") return { category: "browse", kind: "waste", label: BROWSE.find(([d]) => on(u, d))![0].replace(/\.[a-z]+$/, "").replace(/^./, (c) => c.toUpperCase()), game: true };
  if (browse) return { category: "browse", kind: "waste", label: browse };
  const category = classifyUrl(url);
  if (category === "neutral") return showTitle(title) ?? { category, kind: "other", label: "" };
  return { category, kind: kindOf(category), label: name ?? (category === "news" ? "News" : "A feed") };
}

// ---- Sites Mirror doesn't know: the page's own description ---------------------------------------------
/**
 * What an unknown page says about itself: its meta description, its Open Graph type ("video.movie", "product",
 * "article"), its schema.org types ("Course", "Product", "VideoObject") and whether a video is playing.
 * Read on this computer when you allow it, used once here, never stored.
 */
export interface PageInfo { description: string; ogType: string; types: string[]; video: boolean }
const LEARN_TYPES = /^(Course|CourseInstance|LearningResource|Quiz|ScholarlyArticle|TechArticle|EducationalOccupationalProgram|Syllabus|MathSolver|Dataset)$/;
const SHOP_TYPES = /^(Product|ProductGroup|Offer|AggregateOffer|IndividualProduct|ProductModel)$/;
const WATCH_TYPES = /^(Movie|TVSeries|TVSeason|TVEpisode|VideoGame|MusicVideoObject|Episode|Clip)$/;

/** Judges an unknown page from its title and its own description. Unsure stays "other", never study. */
export function judgePage(title: string, p: PageInfo): Activity {
  const types = p.types.map((t) => t.replace(/^https?:\/\/schema\.org\//, ""));
  const og = p.ogType.toLowerCase(), text = `${title} ${p.description}`;
  if (types.some((t) => LEARN_TYPES.test(t))) return { category: "neutral", kind: "study", label: "A course or study page" };
  if (types.some((t) => SHOP_TYPES.test(t)) || og === "product" || og.startsWith("product.")) return { category: "browse", kind: "waste", label: "Shopping" };
  const verdict = judgeTitle(text);
  if (types.some((t) => WATCH_TYPES.test(t)) || /^video\.(movie|episode|tv_show)$/.test(og)) {
    return verdict === "study" ? { category: "neutral", kind: "study", label: "A study video" } : { category: "video", kind: "waste", label: "A film or show" };
  }
  if (verdict === "study") return { category: "neutral", kind: "study", label: "Reading study material" };
  if (verdict === "waste") return { category: p.video || og.startsWith("video") ? "video" : "browse", kind: "waste", label: "Looks like entertainment" };
  if (p.video || og.startsWith("video")) return { category: "neutral", kind: "other", label: "A video on a site Mirror doesn't know" };
  return { category: "neutral", kind: "other", label: "" };
}
/** Episode and film markers in a title ("S01E03", "Season 2 Episode 4", "Watch … online free"). */
const SHOW = /\bS\d{1,2}\s?E\d{1,3}\b|\bseason \d+|\bepisode \d+|\bep\.? ?\d+\b|\bwatch\b.*\bonline\b|\bweb series\b|\bfull movie\b|\b(?:hindi|english|tamil|telugu) dubbed\b|\b(?:eng|english) sub(?:bed)?\b|\banime\b/i;
/** A film or show on a site the lists don't know. A lecture series ("Episode 3: Linear algebra") stays study. Null = not a show. */
export function showTitle(title: string): Activity | null {
  if (!SHOW.test(title)) return null;
  return judgeTitle(title) === "study" ? { category: "neutral", kind: "study", label: "A study video" } : { category: "video", kind: "waste", label: "A film or show" };
}
/** The show and episode number in a title ("Panchayat S03E02", "Episode 4"), or null. */
export function episode(title: string): { show: string; n: number } | null {
  const m = /^(.*?)[\s:|·-]*\bS(\d{1,2})\s?E(\d{1,3})\b/i.exec(title) ?? /^(.*?)[\s:|·-]*\b(?:Season (\d+)\s*[,:|·-]?\s*)?(?:Episode|Ep\.?)\s?(\d{1,3})\b/i.exec(title);
  if (!m) return null;
  return { show: m[1]!.trim().toLowerCase().replace(/^watch\s+/, "").slice(0, 60), n: Number(m[2] ?? 1) * 1000 + Number(m[3]) };
}
/** "That was episode 3": the next episode of the same show started. Null otherwise. */
export function nextEpisode(before: string | null | undefined, now: string): { title: string; text: string } | null {
  const a = before ? episode(before) : null, b = episode(now);
  // Going back an episode, or two titles that are only "Episode N", is not a binge.
  if (!a || !b || !a.show || a.show !== b.show || b.n <= a.n) return null;
  return { title: "Another episode?", text: `That was episode ${a.n % 1000}. Watch another, or stop here?` };
}
/** One tab's or window's episode: its title, when it came on, and when you were last there watching it. */
export interface EpisodeSeen { title: string; since: number; seen: number }
export const EPISODE = { watchedMs: 10 * 60_000, gapMs: 15 * 60_000 };
/**
 * Follows one tab or window. "Another episode?" only in a binge: the episode before was watched (you were there, in
 * front) for 10+ minutes and was still on within the last 15. Coming back to a series a day later, or skipping a
 * restored tab ahead to where you really were, isn't one. `there`: in front with you present (input or sound).
 */
export function episodeStep(prev: EpisodeSeen | undefined, title: string, now: number, there: boolean): { state: EpisodeSeen; next: { title: string; text: string } | null } {
  if (prev && prev.title === title) return { state: there ? { ...prev, seen: now } : prev, next: null };
  const binge = !!prev && now - prev.seen <= EPISODE.gapMs && prev.seen - prev.since >= EPISODE.watchedMs;
  return { state: { title, since: now, seen: now }, next: binge ? nextEpisode(prev.title, title) : null };
}
/** True for a page the built-in lists don't know, where reading its description could help. */
export const unknownPage = (url: string | undefined, a: Activity): boolean => a.kind === "other" && a.label === "" && /^https?:\/\//.test(url ?? "");

/**
 * True when it is worth a quick word: arriving at a time-waster from something else. Moving between
 * time-wasters (the next video, the next post) is staying, not arriving.
 */
export const wasteSwitch = (from: Activity | null, to: Activity): boolean => to.kind === "waste" && from?.kind !== "waste";
