import { STUDY_WORDS, type Activity } from "./activity.ts";

/**
 * Sorts the active Windows window for the desktop companion. Only the program name and window title are
 * available (no web addresses), so browsers are judged by the page title Windows shows. Titles are used
 * here and dropped; only the returned kind and label are kept.
 */
export const BROWSERS: Record<string, string> = {
  "chrome.exe": "Chrome", "msedge.exe": "Edge", "firefox.exe": "Firefox", "brave.exe": "Brave", "opera.exe": "Opera", "vivaldi.exe": "Vivaldi", "arc.exe": "Arc",
};

const STUDY_APPS: Record<string, string> = {
  "code.exe": "VS Code", "winword.exe": "Word", "excel.exe": "Excel", "powerpnt.exe": "PowerPoint", "onenote.exe": "OneNote",
  "acrobat.exe": "Acrobat", "acrord32.exe": "Acrobat Reader", "sumatrapdf.exe": "SumatraPDF", "notion.exe": "Notion", "obsidian.exe": "Obsidian",
  "idea64.exe": "IntelliJ", "pycharm64.exe": "PyCharm", "devenv.exe": "Visual Studio", "rstudio.exe": "RStudio", "matlab.exe": "MATLAB",
  "zotero.exe": "Zotero", "anki.exe": "Anki",
};
const WASTE_APPS: Record<string, [Activity["category"], string]> = {
  "discord.exe": ["social", "Discord"], "steam.exe": ["video", "Steam"], "steamwebhelper.exe": ["video", "Steam"], "epicgameslauncher.exe": ["video", "Epic Games"],
  "riotclientservices.exe": ["video", "Riot Client"], "netflix.exe": ["video", "Netflix"],
};

// Sites and Store apps, recognised by name in the window title.
const WASTE_TITLES: [RegExp, Activity["category"], string][] = [
  [/\bInstagram\b/, "social", "Instagram"], [/\bTikTok\b/, "shortVideo", "TikTok"], [/\bReddit\b/, "social", "Reddit"], [/\bFacebook\b/, "social", "Facebook"],
  [/(^|[\s/] )X$|\bTwitter\b|\/ X$/, "social", "X"], [/\bThreads\b/, "social", "Threads"], [/\bPinterest\b/, "social", "Pinterest"], [/\b9GAG\b/i, "social", "9GAG"],
  [/\bNetflix\b/, "video", "Netflix"], [/\bPrime Video\b/, "video", "Prime Video"], [/\bHotstar\b/i, "video", "Hotstar"], [/\bTwitch\b/, "video", "Twitch"],
];
const STUDY_TITLES: [RegExp, string][] = [
  [/\bGoogle Docs\b/, "Google Docs"], [/\bGoogle Drive\b/, "Google Drive"], [/\bGoogle Slides\b/, "Google Slides"], [/\bGoogle Sheets\b/, "Google Sheets"],
  [/\bGoogle Classroom\b|\bClassroom\b/, "Classroom"], [/\bNotion\b/, "Notion"], [/\bOverleaf\b/, "Overleaf"], [/\bCoursera\b/, "Coursera"], [/\bKhan Academy\b/, "Khan Academy"],
  [/\bUdemy\b/, "Udemy"], [/\bNPTEL\b/, "NPTEL"], [/\bLeetCode\b/, "LeetCode"], [/\bGeeksforGeeks\b/, "GeeksforGeeks"], [/\bGitHub\b/, "GitHub"], [/\bStack Overflow\b/, "Stack Overflow"],
  [/\bWikipedia\b/, "Wikipedia"], [/\barXiv\b/, "arXiv"],
];

/** Takes the browser's own name off the end: "Cats - YouTube - Google Chrome" becomes "Cats - YouTube". */
export function pageTitle(title: string): string {
  const edge = String.raw`(?:(?:Personal|Work|School|Guest|Default|Profile \d+|\[InPrivate\])\s[-—–]\s)?Microsoft Edge`;
  return title.replace(/[\u200b\u200e]/g, "").replace(new RegExp(String.raw`\s+[-—–]\s+(Google Chrome|Mozilla Firefox|Firefox|Brave|Opera|Vivaldi|Arc|${edge})(\sPrivate Browsing)?\s*$`, "i"), "").trim();
}

/**
 * `covered`: Chrome is already measured by the Mirror extension, which sees web addresses and YouTube's
 * own categories. The companion then leaves Chrome alone so nothing is counted twice.
 */
export function desktopActivity(exe: string, title: string, chromeCovered: boolean): Activity & { covered?: boolean } {
  const app = exe.toLowerCase();
  if (app === "chrome.exe" && chromeCovered) return { category: "neutral", kind: "other", label: "Chrome (measured by the extension)", covered: true };
  const browser = BROWSERS[app];
  const page = browser ? pageTitle(title) : title;
  if (STUDY_APPS[app]) return { category: "neutral", kind: "study", label: `Studying: ${STUDY_APPS[app]}` };
  if (/\.pdf\b/i.test(page)) return { category: "neutral", kind: "study", label: "Reading a PDF" };
  if (/\bYouTube\b/.test(page)) {
    if (/#shorts\b|\bShorts\b/i.test(page)) return { category: "shortVideo", kind: "waste", label: "YouTube Shorts" };
    const video = page.replace(/\s+[-—–]\s+YouTube\s*$/, "");
    if (STUDY_WORDS.test(video)) return { category: "neutral", kind: "study", label: "Learning on YouTube" };
    // The YouTube home page title is just "YouTube".
    return { category: "video", kind: "waste", label: video === "YouTube" ? "Browsing YouTube" : "Watching YouTube" };
  }
  for (const [re, name] of STUDY_TITLES) if (re.test(page)) return { category: "neutral", kind: "study", label: `Studying: ${name}` };
  if (WASTE_APPS[app]) { const [category, name] = WASTE_APPS[app]; return { category, kind: "waste", label: name }; }
  for (const [re, category, name] of WASTE_TITLES) if (re.test(page)) return { category, kind: "waste", label: browser ? `${name} in ${browser}` : name };
  return { category: "neutral", kind: "other", label: "" };
}
