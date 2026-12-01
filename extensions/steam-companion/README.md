# CS2 PRO Steam Companion (browser extension, Manifest V3)

Lets CS2 PRO import the replays of **your own** CS2 matchmaking matches using **your own Steam
session in this browser**. Design and security rationale: `docs/steam-auto-import/ACQUISITION.md`.

## What it does

When a CS2 PRO page (https://gamepro.network, https://gameprohub.lovable.app, or localhost) asks, it:

1. reads your Steam "Personal Game Data" match pages (Premier, Competitive, Wingman),
2. reads your Steam profile XML to tell CS2 PRO which Steam account is logged in here,
3. downloads a Valve replay file (`replayN.valve.net/730/…dem.bz2`) listed on those pages,

and hands the result back to that CS2 PRO page, which decompresses it and sends it through the normal
CS2 PRO demo upload.

## What it never does

- read, copy or send cookies, passwords, Steam Guard codes or tokens;
- fetch anything outside `allowlist.js`;
- talk to any server other than Steam/Valve (it never calls CS2 PRO's API itself);
- store anything (`permissions: []`: no storage, no cookies API, no tabs, no history).

## Install (developer mode, until it is published)

1. Download this folder (`extensions/steam-companion`).
2. Open `chrome://extensions`, enable **Developer mode**.
3. **Load unpacked** → select the folder.
4. Make sure you are logged into Steam (steamcommunity.com) in the same browser.
5. Open CS2 PRO → Importar partidas da Steam; step 3 shows "extension active".

Works in Chromium browsers ≥ 116 (Chrome, Edge, Brave, Opera).
