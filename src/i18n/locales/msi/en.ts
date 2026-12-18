/** Steam Dual Connect, import environment and FACEIT match intelligence — en. */
export const msiEn = {
  "env.badge.desktopOnly": "Available on a computer",
  "env.copy": "Copy the CS2 INSIGHTS address",
  "env.copied": "Address copied",
  "env.copyFailed": "Could not copy: the address is gamepro.network",
  "env.open": "Open in the browser",
  "env.recheck": "I installed it — check again",
  "env.rest":
    "The rest of CS2 INSIGHTS keeps working here as usual: matches, analysis, Player DNA and Coach.",
  "env.use_computer.eyebrow": "CS2 INSIGHTS Match Importer — available on a computer",
  "env.use_computer.title": "Import your demos from a computer",
  "env.use_computer.text":
    "The CS2 INSIGHTS Match Importer extension works in desktop browsers. To import your Steam or Gamers Club matches with it, open your CS2 INSIGHTS account in Chrome or Edge on a computer.",
  "env.use_computer.short":
    "Importing with the extension happens on a computer (Chrome or Edge). On this phone you keep using the rest of CS2 INSIGHTS as usual.",
  "env.use_computer_app.eyebrow": "You are on CS2 INSIGHTS mobile",
  "env.use_computer_app.title": "Import your demos from a computer",
  "env.use_computer_app.text":
    "The Match Importer extension needs a desktop browser. You can keep using CS2 INSIGHTS on your phone as usual, but to import demos with the extension you need to open CS2 INSIGHTS on a computer.",
  "env.use_computer_app.short":
    "The extension does not work in the phone app: import demos from CS2 INSIGHTS on a computer (Chrome or Edge).",
  "env.open_in_browser.eyebrow": "App installed on this computer",
  "env.open_in_browser.title": "To import demos, open CS2 INSIGHTS in the browser",
  "env.open_in_browser.text":
    "Match Importer needs to talk to the browser and its extension. In this installed-app window that connection did not answer. Open CS2 INSIGHTS in Chrome or Edge on this computer to import your matches.",
  "env.open_in_browser.menuHint":
    "If the button opens another app window, use this window's ⋮ menu → “Open in Chrome” / “Open in Edge”, or paste the copied address into a normal tab.",
  "env.open_in_browser.short":
    "The extension did not answer in this installed-app window. Open CS2 INSIGHTS in a normal Chrome or Edge tab to import.",
  "env.unsupported_browser.eyebrow": "Browser without extension support",
  "env.unsupported_browser.title": "Use Chrome or Edge to import",
  "env.unsupported_browser.text":
    "CS2 INSIGHTS Match Importer is built for Chrome and Edge on a computer. Open CS2 INSIGHTS in one of them to install the extension and import your matches.",
  "env.unsupported_browser.short":
    "The extension is for Chrome or Edge on a computer; it is not available in this browser.",
  "steamdual.title": "Steam — connect your account",
  "steamdual.subtitle":
    "Your verified Steam account is your identity. Choose how to bring your matches in: with Steam codes, with the extension, or both.",
  "steamdual.choose": "Pick a method — or use both",
  "steamdual.m1.eyebrow": "Method 1",
  "steamdual.m1.title": "Connect with Steam codes",
  "steamdual.m1.text":
    "The CS2 INSIGHTS server looks for your new matches on its own, even with the browser closed. Needs the authentication code and the last match code.",
  "steamdual.m2.eyebrow": "Method 2",
  "steamdual.m2.title": "Install CS2 INSIGHTS Match Importer",
  "steamdual.m2.text":
    "No codes: the extension uses your Steam session in this desktop browser to find matches, download the demos and send them. It runs when you start an import or open this page.",
  "steamdual.m2.howto": "How to install",
  "steamdual.together":
    "Both methods use the same verified Steam account and complement each other: the codes discover matches automatically; the extension downloads the demos. A match found by both appears only once.",
  "steamdual.state.not_configured": "Not set up",
  "steamdual.state.configured": "Set up",
  "steamdual.state.needs_auth": "Needs new codes",
  "steamdual.state.desktop_only": "Available on a computer",
  "steamdual.state.detecting": "Checking extension",
  "steamdual.state.not_installed": "Extension not installed",
  "steamdual.state.installed": "Extension installed",
  "steamdual.state.running": "Import in progress",
  "steamdual.state.done": "Import finished",
  "steamdual.state.session_unavailable": "Sign in to Steam in this browser",
  "steamdual.state.error": "Recoverable error — try again",
  "msi.eyebrow": "Sources of this match",
  "msi.sources": "Sources",
  "msi.source.faceit": "FACEIT",
  "msi.source.demo": "Demo",
  "msi.source.other": "Other source",
  "msi.send": "Send this match's demo",
  "msi.invite.title": "Complete this match's data",
  "msi.invite.text":
    "FACEIT provided the competitive information, but a demo can reveal more about your performance.",
  "msi.invite.gains": "The demo adds: {list}",
  "msi.invite.safety":
    "The demo only joins this match if the map, time, score and your verified Steam account check out. Otherwise it becomes a separate match — nothing gets mixed.",
  "msi.retry.title": "That demo did not join this match",
  "msi.progress.hashing": "Checking the file…",
  "msi.progress.uploading": "Uploading the demo: {percent}%",
  "msi.request.requested": "Demo registered for this match; waiting for the upload.",
  "msi.request.queued": "Demo queued for processing.",
  "msi.request.processing": "Processing the demo and checking it belongs to this match…",
  "msi.error.upload": "The demo could not be sent ({code}). Try again.",
  "msi.attached":
    "Demo validated and merged into this match: Match Room, Player DNA and Coach now use its data.",
  "msi.consolidation.text":
    "Values from each source. For in-game measurements the validated demo wins; the FACEIT value is kept.",
  "msi.col.field": "Field",
  "msi.col.final": "Value used",
  "msi.divergent": "differs",
  "msi.decision.REJECT_MAP": "The demo's map differs from this match's map.",
  "msi.decision.REJECT_TIME": "The demo is from another time: it is not this match.",
  "msi.decision.REJECT_PLAYER_ABSENT": "Your verified Steam account is not in that demo.",
  "msi.decision.REJECT_SCORE": "The demo's score contradicts this match's score.",
  "msi.decision.REJECT_ROSTER": "The demo's players are not this match's players.",
  "msi.decision.UNVERIFIABLE":
    "We could not confirm the demo belongs to this match; it was kept as a separate match.",
  "msi.decision.DUPLICATE_DEMO":
    "That demo was already sent and is in another match of your history.",
  "msi.decision.FAILED": "Processing the demo failed. You can try again.",
  "msi.field.kills": "Kills",
  "msi.field.deaths": "Deaths",
  "msi.field.assists": "Assists",
  "msi.field.adr": "ADR",
  "msi.field.kast": "KAST",
  "msi.field.hs_percent": "Headshot %",
  "msi.field.multi_kills": "Multi-kills",
  "msi.field.rounds_played": "Rounds played",
  "msi.field.first_kills": "Opening kills",
  "msi.field.first_deaths": "Opening deaths",
  "msi.field.trade_kills": "Trade kills",
  "msi.field.clutch_wins": "Clutches won",
  "msi.field.flash_assists": "Flash assists",
  "msi.field.utility_damage": "Utility damage",
  "msi.field.grenade_damage": "Grenade damage",
  "msi.field.damage_taken": "Damage taken",
  "msi.field.round_timeline": "Round timeline",
  "msi.field.round_events": "Round events",
  "importer.store.cta": "Install from the Chrome Web Store",
  "importer.store.update": "Open in the Chrome Web Store",
  "importer.store.step1": "Click “Install from the Chrome Web Store”.",
  "importer.store.step2": "On the store page, click “Add to Chrome” and confirm “Add extension”.",
  "importer.store.step3":
    "Come back to this page and click “I installed it — check again”: the extension shows as active. It also works in the CS2 INSIGHTS app installed on your computer.",
  "importer.store.edge":
    "In Microsoft Edge: on the store page, accept “Allow extensions from other stores”, then click “Get”.",
  "importer.store.privacy":
    "Official extension published on the Chrome Web Store. It uses your own sessions in this browser, stores nothing and never reads passwords or cookies. Demos go through the same upload as a manual upload.",
} as const;
