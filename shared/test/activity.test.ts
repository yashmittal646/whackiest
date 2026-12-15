import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { activity, judgeTitle, judgeVideo, noRules, ruleTarget, wasteSwitch, type Rules } from "@mirror/shared";

const k = (url: string, title = "", v: Parameters<typeof activity>[2] = null, rules?: Rules) => { const a = activity(url, title, v, rules); return `${a.kind}/${a.category}/${a.label}`; };
const W = "https://www.youtube.com/watch?v=1";
const vectors = JSON.parse(readFileSync(new URL("../judge-vectors.json", import.meta.url), "utf8")) as { titles: [string, string][]; phone: [string, string, string][] };

test("titles: one subject word is not enough, entertainment words beat subjects, study words beat both", () => {
  for (const [title, want] of vectors.titles) assert.equal(judgeTitle(title), want, title);
  // Outside evidence (Education category, a long video) lets one subject word count.
  assert.equal(judgeTitle("Physics", true), "study");
});
test("phone and Windows see only titles, and unsure is not study", () => {
  for (const [title, kind, label] of vectors.phone) { const a = judgeVideo(title); assert.deepEqual([a.kind, a.label], [kind, label], title); }
});

test("YouTube: category, length and title together", () => {
  assert.equal(k(W, "Rotational Motion | Lecture 4 | JEE Physics - YouTube", { category: "Education", lengthSec: 3600 }), "study/neutral/Learning on YouTube (Education)");
  // Education alone is not enough for a short clip with nothing study-like in the title, but it isn't time-wasting either.
  assert.equal(k(W, "10 facts that will blow your mind", { category: "Education", lengthSec: 300 }), "other/neutral/YouTube: Education");
  assert.equal(k(W, "How does HTTPS actually work?", { category: "Science & Technology", lengthSec: 400 }), "other/neutral/YouTube: Science & Technology");
  assert.equal(k(W, "The story of the Roman Empire", { category: "Education", lengthSec: 2400 }), "study/neutral/Learning on YouTube (a long Education video)");
  // Science & Technology is often gadget reviews.
  assert.equal(k(W, "iPhone 18 unboxing", { category: "Science & Technology", lengthSec: 900 }), "waste/video/YouTube: entertainment");
  assert.equal(k(W, "Neural networks explained", { category: "Science & Technology", lengthSec: 900 }), "study/neutral/Learning on YouTube (Science & Technology)");
  assert.equal(k(W, "How to do a smoky eye", { category: "Howto & Style", lengthSec: 600 }), "waste/video/YouTube: Howto & Style, nothing says it's study");
  assert.equal(k(W, "x", { category: "Gaming", lengthSec: 900 }), "waste/video/YouTube: Gaming");
  assert.equal(k(W, "Organic chemistry lecture 3", { category: "Entertainment" }), "study/neutral/Learning on YouTube (Entertainment)");
  assert.equal(k(W, "x", { category: "Music", lengthSec: 200 }), "other/neutral/Music on YouTube");
  assert.equal(k(W, "x", "News & Politics"), "news/news/News on YouTube");
  assert.equal(k(W, "x", { category: "Comedy", lengthSec: 45 }), "waste/shortVideo/YouTube: a short video");
  assert.equal(k(W, "(3) Funniest fails of the week - YouTube"), "waste/video/YouTube: entertainment");
  assert.equal(k("https://www.youtube.com/shorts/abc"), "waste/shortVideo/YouTube Shorts");
  assert.equal(k("https://www.youtube.com/"), "waste/video/Browsing YouTube");
  assert.equal(k("https://www.youtube.com/results?search_query=calculus"), "other/neutral/Searching YouTube");
});
test("PDFs, Drive and course sites are study; their browsing corners are not", () => {
  assert.equal(k("file:///C:/notes/ch3.pdf"), "study/neutral/Reading a PDF");
  assert.equal(k("https://example.edu/files/syllabus.PDF"), "study/neutral/Reading a PDF");
  assert.equal(k("https://drive.google.com/file/d/1/view", "Notes.pdf - Google Drive"), "study/neutral/Reading a PDF");
  assert.equal(k("https://drive.google.com/file/d/1/view", "Movie.mkv - Google Drive"), "waste/video/A video file in Drive");
  assert.equal(k("https://docs.google.com/document/d/1"), "study/neutral/Studying: Google Docs");
  assert.equal(k("https://www.coursera.org/learn/ml"), "study/neutral/Studying: Coursera");
  assert.equal(k("https://github.com/trending"), "other/neutral/Browsing GitHub");
  assert.equal(k("https://github.com/me/project"), "study/neutral/Studying: GitHub");
  assert.equal(k("http://localhost:5173/"), "study/neutral/Studying: your project");
  assert.equal(k("https://console.aws.amazon.com/ec2"), "study/neutral/Studying: AWS");
});
test("feeds, streaming, shopping and games are time-wasters; messages and ordinary sites are not", () => {
  assert.equal(k("https://www.instagram.com/"), "waste/social/Instagram");
  assert.equal(k("https://www.instagram.com/direct/t/1"), "other/neutral/Messages or email");
  assert.equal(k("https://web.whatsapp.com/"), "other/neutral/Messages or email");
  assert.equal(k("https://www.linkedin.com/feed/"), "waste/social/LinkedIn feed");
  assert.equal(k("https://www.linkedin.com/jobs/"), "other/neutral/LinkedIn");
  assert.equal(k("https://www.netflix.com/browse"), "waste/video/Netflix");
  assert.equal(k("https://www.flipkart.com/phones"), "waste/browse/Shopping");
  assert.equal(k("https://www.cricbuzz.com/live"), "waste/browse/Sports scores");
  assert.equal(k("https://example.com/"), "other/neutral/");
  assert.equal(k("chrome://newtab/"), "other/neutral/");
});
test("your own rules win, for a site or a YouTube channel", () => {
  const rules: Rules = { sites: { "example.com": "study", "chess.com": "other" }, channels: { UC1: "waste" } };
  assert.equal(k("https://www.example.com/x", "", null, rules), "study/neutral/This site (your rule)");
  assert.equal(k("https://www.chess.com/play", "", null, rules), "other/neutral/This site (your rule)");
  assert.equal(k(W, "Lecture 1", { category: "Education", channel: "UC1" }, rules), "waste/video/This channel (your rule)");
  assert.equal(k(W, "Lecture 1", { category: "Education", channel: "UC2" }, rules), "study/neutral/Learning on YouTube (Education)");
  assert.deepEqual(ruleTarget(W, "UC1"), { type: "channel", key: "UC1" });
  assert.deepEqual(ruleTarget("https://www.example.com/a", null), { type: "site", key: "example.com" });
  assert.equal(ruleTarget("chrome://newtab/", null), null);
  assert.deepEqual(noRules(), { sites: {}, channels: {} });
});
test("alerts fire on arriving at a time-waster, not while staying", () => {
  const study = activity("https://docs.google.com/document/d/1"), insta = activity("https://www.instagram.com/");
  assert.equal(wasteSwitch(study, insta), true);
  assert.equal(wasteSwitch(insta, activity("https://www.instagram.com/p/2")), false);
  assert.equal(wasteSwitch(activity(W, "x"), activity("https://www.youtube.com/watch?v=2", "x", "Gaming")), false);
  assert.equal(wasteSwitch(activity(W, "x", "Music"), activity("https://www.youtube.com/watch?v=2", "x", "Gaming")), true);
  assert.equal(wasteSwitch(insta, study), false);
});

test("unknown pages: judged from their own description, and unsure is not study", async () => {
  const { judgePage, unknownPage } = await import("@mirror/shared");
  const p = (description: string, ogType = "", types: string[] = [], video = false) => ({ description, ogType, types, video });
  const j = (title: string, info: ReturnType<typeof p>) => { const a = judgePage(title, info); return `${a.kind}/${a.category}/${a.label}`; };
  assert.equal(j("Intro to Algorithms", p("", "", ["Course"])), "study/neutral/A course or study page");
  assert.equal(j("Running shoes", p("Buy now", "product")), "waste/browse/Shopping");
  assert.equal(j("x", p("", "", ["https://schema.org/Product"])), "waste/browse/Shopping");
  assert.equal(j("Some Show S2", p("Watch episode 3 online", "video.episode")), "waste/video/A film or show");
  assert.equal(j("Electrostatics lecture 4", p("", "video.other", [], true)), "study/neutral/Reading study material");
  assert.equal(j("Notes", p("Chapter 3 thermodynamics notes for JEE")), "study/neutral/Reading study material");
  assert.equal(j("Celebrity gossip today", p("All the drama")), "waste/browse/Looks like entertainment");
  assert.equal(j("Untitled", p("", "video.other", [], true)), "other/neutral/A video on a site Mirror doesn't know");
  assert.equal(j("A blog", p("Thoughts about life")), "other/neutral/");
  assert.equal(unknownPage("https://blog.example/", { category: "neutral", kind: "other", label: "" }), true);
  assert.equal(unknownPage("https://www.instagram.com/", { category: "social", kind: "waste", label: "Instagram" }), false);
  assert.equal(unknownPage("chrome://settings", { category: "neutral", kind: "other", label: "" }), false);
});

test("a series on a site the lists don't know counts as a show", async () => {
  const { activity } = await import("@mirror/shared");
  assert.equal(activity("https://example-stream.to/watch/123", "Watch Money Heist S01E03 online free").kind, "waste");
  assert.equal(activity("https://example.org/a", "A quiet article").kind, "other");
});

test("the next episode of the same show is noticed; other changes are not", async () => {
  const { nextEpisode, episode } = await import("@mirror/shared");
  assert.deepEqual(episode("Panchayat S03E02 - Prime Video"), { show: "panchayat", n: 3002 });
  assert.match(nextEpisode("Panchayat S03E02 - Prime Video", "Panchayat S03E03 - Prime Video")!.text, /episode 2\./);
  assert.ok(nextEpisode("Watch Mirzapur Season 2 Episode 4 online", "Watch Mirzapur Season 2 Episode 5 online"));
  assert.equal(nextEpisode("Panchayat S03E02", "Panchayat S03E02"), null, "same episode");
  assert.equal(nextEpisode("Panchayat S03E02", "Mirzapur S01E01"), null, "another show");
  assert.equal(nextEpisode("Cats - YouTube", "Panchayat S03E02"), null);
});

test("another episode only in a binge: the one before watched 10+ minutes and on within the last 15", async () => {
  const { episodeStep } = await import("@mirror/shared");
  const m = 60_000, watch = (title: string, from: number, to: number) => {
    let s = episodeStep(undefined, title, from, true).state;
    for (let t = from + m; t <= to; t += m) s = episodeStep(s, title, t, true).state;
    return s;
  };
  const ep2 = watch("Panchayat S01E02", 0, 40 * m);
  assert.ok(episodeStep(ep2, "Panchayat S01E03", 41 * m, true).next, "straight on to the next one");
  assert.equal(episodeStep(ep2, "Panchayat S01E03", 40 * m + 34 * 60 * m, true).next, null, "a day and a half later");
  assert.equal(episodeStep(watch("Panchayat S01E02", 0, 2 * m), "Panchayat S01E03", 3 * m, true).next, null, "restored tab skipped ahead");
  // Left open in the background: being on the page isn't watching it.
  let bg = episodeStep(undefined, "Panchayat S01E02", 0, false).state;
  for (let t = m; t <= 40 * m; t += m) bg = episodeStep(bg, "Panchayat S01E02", t, false).state;
  assert.equal(episodeStep(bg, "Panchayat S01E03", 41 * m, true).next, null);
  assert.equal(episodeStep(ep2, "Mirzapur S01E01", 41 * m, true).next, null, "another show");
});

test("\"This is study\" covers a channel or a site, but only one Short", async () => {
  const { visitKey } = await import("@mirror/shared");
  assert.equal(visitKey("https://www.youtube.com/watch?v=a", "UC1"), visitKey("https://www.youtube.com/watch?v=b", "UC1"));
  assert.notEqual(visitKey("https://www.youtube.com/shorts/a", null), visitKey("https://www.youtube.com/shorts/b", null));
  assert.equal(visitKey("https://www.instagram.com/p/1", null), visitKey("https://www.instagram.com/p/2", null));
  assert.equal(visitKey("chrome://newtab", null), null);
});

test("a long video in an entertainment category is not study on one topic word", () => {
  assert.equal(judgeVideo("Dark Souls lore explained", { category: "Gaming", lengthSec: 1500 }).kind, "waste");
  assert.equal(judgeVideo("How to get rich explained", { category: "People & Blogs", lengthSec: 600 }).kind, "waste");
  assert.equal(judgeVideo("Neural networks explained", { category: "Howto & Style", lengthSec: 900 }).kind, "study");
});
