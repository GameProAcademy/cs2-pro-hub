# PWA Install 2.0 — report

## Audit (main 7df6a600)
- Manifest `public/manifest.webmanifest`: id `/`, start_url `/dashboard?source=pwa`, scope `/`,
  standalone + window-controls-overlay, icons 192/512/maskable, apple-touch-icon in `__root`.
  No screenshots. Kept as is; only `related_applications` (self) added.
- Service worker `public/sw.js`: small, network-first navigations, caches hashed assets and public
  art. **Not changed.**
- `src/lib/pwa/install.ts` + `usePwaInstall.ts`: captured `beforeinstallprompt`, `appinstalled`,
  display-mode/`navigator.standalone`. Problems: a localStorage flag (`cs2pro.pwa.installed`),
  set also on `userChoice: accepted`, was treated as proof of installation; the invite appeared
  on the first visit as a centered panel over the content (mobile screenshot of 2026-12-10); no
  handling of in-app browsers.

## Changes
- Install states: `installed | installable | manual_install_required | unsupported | unknown`
  (`installState`). Installed only from standalone display, `appinstalled`, or
  `navigator.getInstalledRelatedApps()` (Chromium). The legacy flag is deleted on start, never read.
  `userChoice: accepted` closes the banner but does not mark the app installed.
- Native install: where `beforeinstallprompt` was captured (Chrome/Edge desktop, Chrome Android,
  Samsung Internet), the menu button and the banner call `prompt()` directly on the click.
- Manual: iOS/iPadOS (Share → Add to Home Screen → Add), Safari macOS (File → Add to Dock),
  Chromium without prompt (address bar / menu), Android browsers (menu → Install app), in-app
  browsers (Instagram, Facebook, TikTok, LINE, Android WebView, Google app: open in Chrome/Safari
  first), Firefox desktop (unsupported: use Chrome or Edge).
- Placement: desktop sidebar below "Tutorial e Suporte", above the account; mobile inside the
  drawer; never in the bottom navigation. Hidden only when installed.
- Banner: slim bar (mobile above the bottom navigation, clear of the Coach button; desktop at the
  bottom of the content column). Never on the first visit, not during setup, after a close: 7 days,
  then 30 days, then never (the menu entry remains).

## Tests
`src/lib/pwa/__tests__/pwa.test.ts` — platform detection (9 UAs + in-app), install states,
"localStorage is never proof", banner frequency, placement, manifest, SW guards, wiring, texts in
5 languages.

## Browser matrix
| Browser | Expected path | Evidence |
|---|---|---|
| Chrome desktop (Windows/Linux) | native prompt | automated: unit tests; real: production check |
| Chrome Android | native prompt | unit tests only — **real device required** |
| Edge | native prompt | unit tests only — **external validation required** |
| Safari iOS / iPadOS | manual steps | unit tests only — **real device required** |
| Safari macOS | manual steps (Add to Dock) | unit tests only — **external validation required** |
| Firefox desktop | unsupported message | unit tests only |
| In-app browsers | open-in-browser steps | unit tests only |

Automated tests simulate user agents and events; they are not real installations.
