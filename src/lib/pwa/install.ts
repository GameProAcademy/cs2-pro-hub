/**
 * Operating system and browser from the user agent (used by the Match Importer guide). The app
 * install itself is the GamePro App (see gameproApp.ts); this file has no install logic any more.
 */
export type PwaOs =
  "windows" | "macos" | "android" | "ios" | "ipados" | "linux" | "chromeos" | "other";
export type PwaBrowser =
  "edge" | "chrome" | "samsung" | "opera" | "firefox" | "safari" | "in-app" | "other";

export function detectOs(ua: string, maxTouchPoints: number): PwaOs {
  if (/iPhone|iPod/i.test(ua)) return "ios";
  if (/iPad/i.test(ua)) return "ipados";
  // iPadOS 13+ asks for the desktop site and reports "Macintosh" — touch points give it away.
  if (/Macintosh/i.test(ua) && maxTouchPoints > 1) return "ipados";
  if (/Android/i.test(ua)) return "android";
  if (/CrOS/i.test(ua)) return "chromeos";
  if (/Windows/i.test(ua)) return "windows";
  if (/Macintosh|Mac OS X/i.test(ua)) return "macos";
  if (/Linux/i.test(ua)) return "linux";
  return "other";
}

/** Built-in browsers of social / messaging apps (they never install web apps). */
const IN_APP =
  /FBAN|FBAV|FB_IAB|Instagram|Line\/|TikTok|musical_ly|BytedanceWebview|Snapchat|Twitter|LinkedInApp|Pinterest|; wv\)|GSA\//i;

export function detectBrowser(ua: string): PwaBrowser {
  if (IN_APP.test(ua)) return "in-app";
  if (/Edg(e|A|iOS)?\//i.test(ua)) return "edge";
  if (/SamsungBrowser/i.test(ua)) return "samsung";
  if (/OPR\/|Opera/i.test(ua)) return "opera";
  if (/Firefox\/|FxiOS/i.test(ua)) return "firefox";
  if (/Chrome\/|CriOS|Chromium/i.test(ua)) return "chrome";
  if (/Safari\//i.test(ua)) return "safari";
  return "other";
}
