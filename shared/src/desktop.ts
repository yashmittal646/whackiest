import { judgeTitle, judgeVideo, showTitle, type Activity } from "./activity.ts";

/**
 * Sorts the active Windows window for the desktop companion. Only the program name and window title are
 * available (no web addresses), so browsers are judged by the page title Windows shows. Titles are used
 * here and dropped; only the returned kind and label are kept.
 */
export const BROWSERS: Record<string, string> = {
  "chrome.exe": "Chrome", "msedge.exe": "Edge", "firefox.exe": "Firefox", "brave.exe": "Brave", "opera.exe": "Opera", "vivaldi.exe": "Vivaldi", "arc.exe": "Arc",
  "comet.exe": "Comet", "zen.exe": "Zen", "floorp.exe": "Floorp", "librewolf.exe": "LibreWolf", "waterfox.exe": "Waterfox", "chromium.exe": "Chromium", "thorium.exe": "Thorium", "browser.exe": "Yandex",
};

const STUDY_APPS: Record<string, string> = {
  "code.exe": "VS Code", "winword.exe": "Word", "excel.exe": "Excel", "powerpnt.exe": "PowerPoint", "onenote.exe": "OneNote",
  "acrobat.exe": "Acrobat", "acrord32.exe": "Acrobat Reader", "sumatrapdf.exe": "SumatraPDF", "notion.exe": "Notion", "obsidian.exe": "Obsidian",
  "idea64.exe": "IntelliJ", "pycharm64.exe": "PyCharm", "devenv.exe": "Visual Studio", "rstudio.exe": "RStudio", "matlab.exe": "MATLAB",
  "zotero.exe": "Zotero", "anki.exe": "Anki",
};
const WASTE_APPS: Record<string, [Activity["category"], string]> = {
  "discord.exe": ["social", "Discord"], "steam.exe": ["video", "Steam"], "steamwebhelper.exe": ["video", "Steam"], "epicgameslauncher.exe": ["video", "Epic Games"],
  "riotclientservices.exe": ["video", "Riot Client"], "netflix.exe": ["video", "Netflix"],   "battle.net.exe": ["video", "Battle.net"], "minecraft.exe": ["video", "Minecraft"], "javaw.exe": ["video", "A Java game"], "robloxplayerbeta.exe": ["video", "Roblox"],
  "valorant.exe": ["video", "Valorant"], "valorant-win64-shipping.exe": ["video", "Valorant"], "fortniteclient-win64-shipping.exe": ["video", "Fortnite"],
  "gta5.exe": ["video", "GTA V"], "leagueclient.exe": ["video", "League of Legends"],
  "xboxpcapp.exe": ["video", "Xbox"], "eadesktop.exe": ["video", "EA app"], "ubisoftconnect.exe": ["video", "Ubisoft Connect"], "goggalaxy.exe": ["video", "GOG Galaxy"],
  "cs2.exe": ["video", "Counter-Strike 2"], "dota2.exe": ["video", "Dota 2"], "r5apex.exe": ["video", "Apex Legends"], "rocketleague.exe": ["video", "Rocket League"],
  "overwatch.exe": ["video", "Overwatch"], "cod.exe": ["video", "Call of Duty"], "bgmi.exe": ["video", "BGMI"], "genshinimpact.exe": ["video", "Genshin Impact"], "primevideo.exe": ["video", "Prime Video"], "instagram.exe": ["social", "Instagram"],
};
// Games themselves (not their launchers, where you browse and buy): Mirror asks how long you want to play.
const GAMES = new Set(["minecraft.exe", "javaw.exe", "robloxplayerbeta.exe", "valorant.exe", "valorant-win64-shipping.exe", "fortniteclient-win64-shipping.exe", "gta5.exe", "leagueclient.exe",
  "cs2.exe", "dota2.exe", "r5apex.exe", "rocketleague.exe", "overwatch.exe", "cod.exe", "bgmi.exe", "genshinimpact.exe"]);
// EA SPORTS FC and FIFA: one program per year (FC25.exe, FIFA23.exe).
const YEARLY_GAME = /^(fc|fifa)\d{2}\.exe$/;
// Chatting is not scrolling.
const MESSAGE_APPS: Record<string, string> = {
  "whatsapp.exe": "WhatsApp", "whatsapp.root.exe": "WhatsApp", "telegram.exe": "Telegram", "signal.exe": "Signal", "outlook.exe": "Outlook", "olk.exe": "Outlook",
  "thunderbird.exe": "Thunderbird", "ms-teams.exe": "Teams", "teams.exe": "Teams", "slack.exe": "Slack", "zoom.exe": "Zoom",
};
// Video players: what is playing decides, by the file name in the title.
const PLAYERS: Record<string, string> = { "vlc.exe": "VLC", "mpc-hc64.exe": "MPC", "potplayermini64.exe": "PotPlayer", "wmplayer.exe": "Media Player", "microsoft.media.player.exe": "Media Player" };
const MUSIC_APPS = new Set(["spotify.exe", "applemusic.exe", "itunes.exe"]);

// Sites and Store apps, recognised by name in the window title.
const WASTE_TITLES: [RegExp, Activity["category"], string][] = [
  [/\bInstagram\b/, "social", "Instagram"], [/\bTikTok\b/, "shortVideo", "TikTok"], [/\bReddit\b/, "social", "Reddit"], [/\bFacebook\b/, "social", "Facebook"],
  [/(^|[\s/] )X$|\bTwitter\b|\/ X$/, "social", "X"], [/\bThreads\b/, "social", "Threads"], [/\bPinterest\b/, "social", "Pinterest"], [/\b9GAG\b/i, "social", "9GAG"],
  [/\bNetflix\b/, "video", "Netflix"], [/\bPrime Video\b/, "video", "Prime Video"], [/\bHotstar\b/i, "video", "Hotstar"], [/\bTwitch\b/, "video", "Twitch"],
  // Reddit posts are titled "Post title : r/india", with no "Reddit".
  [/(^|\s:\s)r\/\w+$/, "social", "Reddit"],
  // Not feeds, but easy hours (the same sites Chrome counts as browsing): shopping, scores, browser games.
  [/\bAmazon\.(in|com)\b/i, "browse", "Shopping"], [/\bFlipkart\b/i, "browse", "Shopping"], [/\bMyntra\b/i, "browse", "Shopping"], [/\bMeesho\b/i, "browse", "Shopping"],
  [/\bAJIO\b/, "browse", "Shopping"], [/\bNykaa\b/i, "browse", "Shopping"], [/\bCricbuzz\b/i, "browse", "Sports scores"], [/\bESPNcricinfo\b/i, "browse", "Sports scores"],
  [/\bPoki\b/, "browse", "Online games"], [/\bCrazyGames\b/i, "browse", "Online games"], [/\bPinkvilla\b/i, "browse", "Celebrity news"],
  [/\bJioCinema\b/i, "video", "JioCinema"], [/\bSony ?LIV\b/i, "video", "SonyLIV"], [/\bZEE5\b/i, "video", "ZEE5"], [/\bCrunchyroll\b/, "video", "Crunchyroll"], [/\bMX Player\b/i, "video", "MX Player"], [/\bDisney\+/, "video", "Disney+"],
];
const STUDY_TITLES: [RegExp, string][] = [
  [/\bGoogle Docs\b/, "Google Docs"], [/\bGoogle Drive\b/, "Google Drive"], [/\bGoogle Slides\b/, "Google Slides"], [/\bGoogle Sheets\b/, "Google Sheets"],
  [/\bGoogle Classroom\b|\bClassroom\b/, "Classroom"], [/\bNotion\b/, "Notion"], [/\bOverleaf\b/, "Overleaf"], [/\bCoursera\b/, "Coursera"], [/\bKhan Academy\b/, "Khan Academy"],
  [/\bUdemy\b/, "Udemy"], [/\bNPTEL\b/, "NPTEL"], [/\bLeetCode\b/, "LeetCode"], [/\bGeeksforGeeks\b/, "GeeksforGeeks"], [/\bGitHub\b/, "GitHub"], [/\bStack Overflow\b/, "Stack Overflow"],
  [/\bWikipedia\b/, "Wikipedia"], [/\barXiv\b/, "arXiv"],
  // Building and running your own code (the same places Chrome counts as study).
  [/\bVercel\b/, "Vercel"], [/\bSupabase\b/, "Supabase"], [/\bColab\b/, "Colab"], [/\bKaggle\b/, "Kaggle"], [/\bChatGPT\b/, "ChatGPT"], [/\blocalhost\b/, "your project"],
];

const STUDY_DOCS = /\b(documentation|docs|api reference|engineering blog)\b/i;
const SHOW = /\bS\d{1,2}\s?E\d{1,3}\b|\bseason \d+|\bepisode \d+|\bwatch\b.*\bonline\b/i;
/** Takes the browser's own name off the end: "Cats - YouTube - Google Chrome" becomes "Cats - YouTube". */
export function pageTitle(title: string): string {
  const edge = String.raw`(?:(?:Personal|Work|School|Guest|Default|Profile \d+|\[InPrivate\])\s[-—–]\s)?Microsoft Edge`;
  return title.replace(/[\u200b\u200e]/g, "").replace(new RegExp(String.raw`\s+[-—–]\s+(Google Chrome|Mozilla Firefox|Firefox|Brave|Opera|Vivaldi|Arc|Comet|Zen Browser|Floorp|LibreWolf|Waterfox|Chromium|Thorium|Yandex|${edge})(\sPrivate Browsing)?\s*$`, "i"), "").trim();
}

/**
 * `covered`: Chrome is already measured by the Mirror extension, which sees web addresses and YouTube's
 * own categories. The companion then leaves Chrome alone so nothing is counted twice.
 */
/** Your corrections on this computer, by program (exe): study, time-waster, neither, or a game. Never uploaded. */
export type ExeRules = Record<string, "study" | "waste" | "other" | "game">;
const PRETTY = (exe: string) => exe.replace(/\.exe$/i, "").replace(/^./, (c) => c.toUpperCase());
/** `gameFolder`: the program runs from a game library (Steam, Xbox, Epic, EA, Riot), so it's a game even if no list knows it. */
export function desktopActivity(exe: string, title: string, chromeCovered: boolean, rules: ExeRules = {}, gameFolder = false): Activity & { covered?: boolean } {
  const app = exe.toLowerCase();
  const r = rules[app];
  if (r === "game") return { category: "video", kind: "waste", label: WASTE_APPS[app]?.[1] ?? PRETTY(exe), game: true };
  if (r) return { category: r === "waste" ? "browse" : "neutral", kind: r, label: `${STUDY_APPS[app] ?? WASTE_APPS[app]?.[1] ?? PRETTY(exe)} (your rule)` };
  if (app === "chrome.exe" && chromeCovered) return { category: "neutral", kind: "other", label: "Chrome (measured by the extension)", covered: true };
  const browser = BROWSERS[app];
  const page = browser ? pageTitle(title) : title;
  if (STUDY_APPS[app]) return { category: "neutral", kind: "study", label: `Studying: ${STUDY_APPS[app]}` };
  if (MESSAGE_APPS[app]) return { category: "neutral", kind: "other", label: `Messages: ${MESSAGE_APPS[app]}` };
  // Store apps (WhatsApp, Telegram) can show up under a host program: the window title still names them.
  const chat = /^(WhatsApp|Telegram|Signal|Messenger)\b/.exec(page)?.[1];
  if (chat) return { category: "neutral", kind: "other", label: `Messages: ${chat}` };
  if (MUSIC_APPS.has(app)) return { category: "neutral", kind: "other", label: "Music" };
  if (PLAYERS[app]) {
    const file = title.replace(/\s+[-—–]\s+[^-—–]*$/, "");
    return judgeTitle(file) === "study" ? { category: "neutral", kind: "study", label: "Watching a lecture file" } : { category: "video", kind: "waste", label: `Watching a video in ${PLAYERS[app]}` };
  }
  if (/\.pdf\b/i.test(page)) return { category: "neutral", kind: "study", label: "Reading a PDF" };
  if (/\bYouTube\b/.test(page)) {
    if (/#shorts\b|\bShorts\b/i.test(page)) return { category: "shortVideo", kind: "waste", label: "YouTube Shorts" };
    const video = page.replace(/^\(\d+\)\s*/, "").replace(/\s+[-—–]\s+YouTube\s*$/, "");
    // The YouTube home page title is just "YouTube".
    if (video === "YouTube") return { category: "video", kind: "waste", label: "Browsing YouTube" };
    // Only the title is visible here, so the same strict title rules as the phone.
    return judgeVideo(video);
  }
  for (const [re, name] of STUDY_TITLES) if (re.test(page)) return { category: "neutral", kind: "study", label: `Studying: ${name}` };
  if (YEARLY_GAME.test(app)) return { category: "video", kind: "waste", label: app.startsWith("fc") ? `EA SPORTS FC ${app.slice(2, 4)}` : `FIFA ${app.slice(4, 6)}`, game: true };
  if (gameFolder && !WASTE_APPS[app] && !BROWSERS[app]) return { category: "video", kind: "waste", label: PRETTY(exe), game: true };
  if (WASTE_APPS[app]) { const [category, name] = WASTE_APPS[app]; return { category, kind: "waste", label: name, ...(GAMES.has(app) ? { game: true } : name === "Netflix" || name === "Prime Video" ? { streaming: true } : {}) }; }
  // ...unless the page is a post on a time-waster ("Makeup tutorial | Instagram", "tutorial memes : r/ProgrammerHumor").
  const ON_WASTER = /(\s[-|·—–:]\s|\s\/\s)(Instagram|TikTok|Reddit|Facebook|X|Twitter|Threads|Pinterest|Twitch|Netflix|YouTube)$|(^|\s:\s)r\/\w+$/;
  const STREAM = new Set(["Netflix", "Prime Video", "Hotstar", "JioCinema", "SonyLIV", "ZEE5", "Crunchyroll", "MX Player", "Disney+"]);
  // A study word beats a site name in the page title ("Java Threads Tutorial", "Reddit API documentation"); not a film's own title.
  if (browser && (STUDY_DOCS.test(page) || judgeTitle(page) === "study") && !SHOW.test(page) && !ON_WASTER.test(page)) return { category: "neutral", kind: "study", label: "Reading study material" };
  for (const [re, category, name] of WASTE_TITLES) if (re.test(page)) return { category, kind: "waste", label: browser ? `${name} in ${browser}` : name, ...(STREAM.has(name) ? { streaming: true } : {}) };
  // A film or series on a site the lists don't know.
  const show = browser ? showTitle(page) : null;
  if (show) return show.kind === "waste" ? { ...show, label: `A film or show in ${browser}`, streaming: true } : show;
  return { category: "neutral", kind: "other", label: "" };
}
