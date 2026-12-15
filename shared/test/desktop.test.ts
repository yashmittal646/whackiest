import test from "node:test";
import assert from "node:assert/strict";
import { desktopActivity, pageTitle } from "@mirror/shared";

const k = (exe: string, title: string, covered = true) => { const a = desktopActivity(exe, title, covered); return `${a.kind}/${a.category}/${a.label}`; };

test("browser names come off the end of the title", () => {
  assert.equal(pageTitle("Funny cats - YouTube - Google Chrome"), "Funny cats - YouTube");
  assert.equal(pageTitle("Home / X — Mozilla Firefox"), "Home / X");
  assert.equal(pageTitle("Reddit - Dive into anything - Personal - Microsoft​ Edge"), "Reddit - Dive into anything");
});
test("Chrome is left to the extension unless it isn't installed", () => {
  assert.equal(desktopActivity("chrome.exe", "Instagram - Google Chrome", true).covered, true);
  assert.equal(k("chrome.exe", "Instagram - Google Chrome", false), "waste/social/Instagram in Chrome");
});
test("other browsers, including private windows, are judged by page title", () => {
  assert.equal(k("msedge.exe", "Reddit - Dive into anything - Microsoft​ Edge"), "waste/social/Reddit in Edge");
  assert.equal(k("firefox.exe", "Home / X — Mozilla Firefox Private Browsing"), "waste/social/X in Firefox");
  assert.equal(k("msedge.exe", "Thermodynamics Lecture 3 | JEE Physics - YouTube - Microsoft​ Edge"), "study/neutral/Learning on YouTube");
  assert.equal(k("firefox.exe", "Best fails 2026 - YouTube — Mozilla Firefox"), "waste/video/YouTube: entertainment");
  assert.equal(k("brave.exe", "YouTube - Brave"), "waste/video/Browsing YouTube");
  assert.equal(k("msedge.exe", "chapter3.pdf - Microsoft​ Edge"), "study/neutral/Reading a PDF");
  assert.equal(k("msedge.exe", "Untitled document - Google Docs - Microsoft​ Edge"), "study/neutral/Studying: Google Docs");
});
test("desktop apps", () => {
  assert.equal(k("Code.exe", "main.ts - mirror - Visual Studio Code"), "study/neutral/Studying: VS Code");
  assert.equal(k("WINWORD.EXE", "Essay.docx - Word"), "study/neutral/Studying: Word");
  assert.equal(k("Discord.exe", "#general | Friends - Discord"), "waste/social/Discord");
  assert.equal(k("ApplicationFrameHost.exe", "Instagram"), "waste/social/Instagram");
  assert.equal(k("Spotify.exe", "Spotify Premium"), "other/neutral/Music");
  assert.equal(k("explorer.exe", "Downloads"), "other/neutral/");
});
test("a word inside another word is not a site", () => {
  assert.equal(k("notepad.exe", "Extra notes.txt - Notepad"), "other/neutral/");
  assert.equal(k("notepad.exe", "facebook-ads-plan.txt - Notepad"), "other/neutral/");
});
test("private windows in Edge are recognised too", () => {
  assert.equal(k("msedge.exe", "Instagram - [InPrivate] - Microsoft​ Edge"), "waste/social/Instagram in Edge");
});
test("messages, video players and games on Windows", () => {
  assert.equal(k("WhatsApp.exe", "WhatsApp"), "other/neutral/Messages: WhatsApp");
  assert.equal(k("vlc.exe", "Lecture 12 - Electrostatics.mp4 - VLC media player"), "study/neutral/Watching a lecture file");
  assert.equal(k("vlc.exe", "Some.Movie.2024.1080p.mkv - VLC media player"), "waste/video/Watching a video in VLC");
  assert.equal(k("RobloxPlayerBeta.exe", "Roblox"), "waste/video/Roblox");
  assert.equal(k("msedge.exe", "iPhone 18 unboxing - YouTube - Personal - Microsoft Edge"), "waste/video/YouTube: entertainment");
  assert.equal(k("msedge.exe", "How to get rich - YouTube - Personal - Microsoft Edge"), "waste/video/Watching YouTube");
});

test("your corrections win on Windows, and any program can be marked as a game", () => {
  assert.equal(desktopActivity("notepad.exe", "x", true, { "notepad.exe": "study" }).kind, "study");
  const g = desktopActivity("hollowknight.exe", "Hollow Knight", true, { "hollowknight.exe": "game" });
  assert.deepEqual([g.kind, g.game, g.label], ["waste", true, "Hollowknight"]);
});

test("series on sites Mirror doesn't know, other browsers, and WhatsApp under a host program", () => {
  const s = desktopActivity("brave.exe", "Panchayat Season 3 Episode 2 - Watch Online Free - Brave", true);
  assert.deepEqual([s.kind, s.category, s.label, s.streaming], ["waste", "video", "A film or show in Brave", true]);
  assert.equal(desktopActivity("comet.exe", "Mirzapur S02E05 Hindi Dubbed", true).kind, "waste");
  assert.equal(desktopActivity("firefox.exe", "Lecture Episode 3: Linear algebra - Mozilla Firefox", true).kind, "study");
  assert.equal(desktopActivity("msedge.exe", "JioCinema - Watch Movies - Microsoft Edge", true).streaming, true);
  assert.deepEqual([desktopActivity("msedgewebview2.exe", "WhatsApp", true).kind, desktopActivity("msedgewebview2.exe", "WhatsApp", true).label], ["other", "Messages: WhatsApp"]);
  assert.equal(desktopActivity("firefox.exe", "Weather today - Mozilla Firefox", true).kind, "other");
});

test("shopping, scores and Reddit posts in any browser; Xbox, EA FC and games in game folders", () => {
  assert.equal(k("brave.exe", "Live Cricket Score, IND vs AUS | Cricbuzz.com - Brave"), "waste/browse/Sports scores in Brave");
  assert.equal(k("msedge.exe", "Amazon.in: Buy boAt Airdopes : Electronics - Personal - Microsoft Edge"), "waste/browse/Shopping in Edge");
  assert.equal(k("brave.exe", "Online Shopping Site for Mobiles, Electronics | Flipkart.com - Brave"), "waste/browse/Shopping in Brave");
  assert.equal(k("msedge.exe", "Kohli's knock yesterday : r/Cricket - Microsoft Edge"), "waste/social/Reddit in Edge");
  assert.equal(k("msedge.exe", "EC2 Management Console - Microsoft Edge"), "other/neutral/", "AWS is not Amazon shopping");
  assert.equal(k("xboxpcapp.exe", "Xbox"), "waste/video/Xbox");
  const fc = desktopActivity("FC25.exe", "EA SPORTS FC™ 25", true);
  assert.deepEqual([fc.kind, fc.label, fc.game], ["waste", "EA SPORTS FC 25", true]);
  assert.equal(desktopActivity("hollowknight.exe", "Hollow Knight", true, {}, true).game, true, "in a game library folder");
  assert.equal(desktopActivity("hollowknight.exe", "Hollow Knight", true).kind, "other", "unknown, outside game folders");
  assert.equal(desktopActivity("hollowknight.exe", "Hollow Knight", true, { "hollowknight.exe": "study" }, true).kind, "study", "your rule wins");
});

test("a study word beats a site name in a browser title; dev sites count as study", () => {
  for (const t of ["Netflix Engineering blog: system design - Google Chrome", "Java Threads Tutorial - Google Chrome", "Reddit API documentation - Mozilla Firefox"]) assert.equal(desktopActivity("firefox.exe", t, true).kind, "study", t);
  assert.equal(desktopActivity("chrome.exe", "Netflix - Google Chrome", false).kind, "waste");
  // ...but not a post on a time-waster that happens to say "tutorial" or "lecture".
  for (const t of ["tutorial hell is real lol : r/ProgrammerHumor - Reddit - Google Chrome", "Makeup tutorial for beginners | Instagram - Google Chrome", "Fortnite building tutorial - Twitch - Google Chrome", "Physics lecture memes (@physicsmemes) / X - Google Chrome", "Learn to dance tutorial #fyp | TikTok - Google Chrome"]) assert.equal(desktopActivity("chrome.exe", t, false).kind, "waste", t);
  assert.equal(desktopActivity("chrome.exe", "Stranger Things Season 2 Episode 3 | Netflix - Google Chrome", false).kind, "waste");
  assert.equal(desktopActivity("msedge.exe", "Overview - Supabase - Microsoft Edge", true).kind, "study");
});
