# CS2 PRO — Match Importer · Chrome Web Store kit — v1.3.0

**Status: ready, NOT submitted.** Submission and publication are owner-only (owner's Google account, Google
review). Store item `ofmepknbbknjckefipocnmgecalcdegg` — https://chromewebstore.google.com/detail/ofmepknbbknjckefipocnmgecalcdegg —
publishes **1.0.0**. 1.1.0 and 1.2.0 were packaged and never submitted; **1.3.0 replaces them** and includes
everything they had.

## Files (1.3.0)

| Item                                        | Path                                                                                                                                                                                                                                                                                       |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Package (upload this)                       | `docs/match-importer/store/1.3.0/cs2pro-match-importer-1.3.0-webstore.zip` — 45,611 bytes — SHA-256 `5e8dd565a4fd7ad51dbb316404dfb37b1109f798f6b8ea85b4e6c41d98f184ad`                                                                                                                     |
| Developer package (load unpacked)           | `public/downloads/cs2pro-match-importer-1.3.0.zip` — SHA-256 `c8064de62ec4ceb06c7c076caab4c21e510ffe700d6a28e3cb3dfd446da3c7bd` (not offered in the app UI)                                                                                                                                |
| Checksums                                   | `docs/match-importer/store/1.3.0/SHA256SUMS.txt`                                                                                                                                                                                                                                           |
| Store icon 128×128                          | `docs/match-importer/store/1.3.0/promo/store-icon-128x128.png` (= `extensions/match-importer/icons/icon128.png`)                                                                                                                                                                           |
| Screenshots 1280×800                        | `store/1.3.0/en/screenshot-1-1280x800.png`; `store/1.3.0/pt-BR/screenshot-1…3-1280x800.png`; `store/1.3.0/pt-PT/screenshot-1-1280x800.png`; `store/1.3.0/es/screenshot-1-1280x800.png`; `store/1.3.0/fr/screenshot-1-1280x800.png` — real 1.3.0 popup captures from the packaged-build E2E |
| Small promo tile 440×280 (language-neutral) | `store/1.3.0/promo/promo-small-440x280.png`                                                                                                                                                                                                                                                |
| Listing texts (5 languages)                 | `store/1.3.0/LISTING.md`                                                                                                                                                                                                                                                                   |
| E2E evidence                                | `store/1.3.0/e2e/e2e-results.json` (20/20) + `popup-*.png` — `scripts/match-importer-e2e/run_v13.py`                                                                                                                                                                                       |

Which file goes where in the Developer Dashboard (Store listing → language selector):
English (default) → `en/` + EN text; Português (Brasil) → `pt-BR/` + PT-BR text; Português (Portugal) →
`pt-PT/`; Español → `es/`; Français → `fr/`. Promo tile and icon are shared.

Rebuild: `bash scripts/package-match-importer.sh`; assets: `python3 scripts/match-importer-e2e/make_store_assets_v13.py <repo>`.

## What changed vs the published 1.0.0

- 1.1.0: FACEIT (downloads the player made with FACEIT's own button); permissions `downloads`, `storage` (session); host `*.faceit-cdn.net`.
- 1.2.0: contextual popup, per-tab badge/title, FACEIT download states, 5 languages, new icons.
- **1.3.0 — direct import**: the player selects up to 3 demos in the popup and clicks once; the extension hands
  the selection to the open, signed-in CS2 PRO tab, which runs the existing importer and upload pipeline and
  reports real progress back (getting the demo → uploading → sending to analysis → processing → completed /
  already imported / needs identification / failed / cancelled). Popup can be closed. No signed-in tab → CS2 PRO
  opens on its sign-in and asks the player to confirm afterwards. Cancel supported until the upload is committed.
- **No new permission and no new host in 1.3.0** (same as 1.1.0/1.2.0).

## Privacy practices (1.3.0)

**Single purpose**

```
Import into the user's CS2 PRO account the demos of the user's own Counter-Strike 2 matches from Steam, Gamers Club and FACEIT. The user selects the demos in the extension or on CS2 PRO and the upload is made by the user's signed-in CS2 PRO page.
```

**Permission justifications**

- `activeTab`: `When the user clicks the icon, the popup reads only the current tab's address to show whether it is Steam, Gamers Club, FACEIT or CS2 PRO and whether it is the matches page. No page content is read.`
- `downloads`: `Notices when a download the user started themselves from FACEIT's demo CDN (*.faceit-cdn.net) is in progress, completes or fails, so the user can send that demo to CS2 PRO. The extension never starts, opens, removes or reads any other download.`
- `storage`: `chrome.storage.session only (memory, cleared when the browser closes): FACEIT download offers (1 hour), the UI language, the match list the user asked to see in the popup, which CS2 PRO tabs are signed in, and the progress of imports started from the popup (2 hours). Nothing is written to disk.`
- Hosts: unchanged from 1.2.0 (see the History section below for the exact texts).
- Content script on `gamepro.network`, `www.gamepro.network`, `gameprohub.lovable.app`: `Bridge between the CS2 PRO page and the extension; answers only these origins. It passes the user's import selection to the signed-in CS2 PRO page and the import progress back to the popup, and reads only the page's lang attribute. It never reads or sends credentials.`

**Remote code**: No. **Data usage**: unchanged from 1.0.0 (personally identifiable information: SteamID64, Gamers
Club player number; website content: match list, demo files). Not authentication information. Privacy policy
`https://gamepro.network/extension-privacy` (updated 2026-12-10 for 1.3.0: popup-initiated imports and session
storage). Homepage `https://gamepro.network/connected-accounts`; support `https://gamepro.network/extension-privacy`.

## Submission steps (owner only)

1. https://chrome.google.com/webstore/devconsole → item `ofmepknbbknjckefipocnmgecalcdegg`.
2. **Package → Upload new package** → `cs2pro-match-importer-1.3.0-webstore.zip` (check SHA-256 above).
3. **Store listing**: default language English; add Português (Brasil), Português (Portugal), Español, Français;
   paste each description from `store/1.3.0/LISTING.md`; upload each language's screenshots, the icon and the promo tile.
4. **Privacy practices**: paste the single purpose and the `downloads` / `storage` / `activeTab` / content-script texts above.
5. **Submit for review**. Do not change the app until approval.

## Post-approval activation (separate PR, only after the owner confirms the store published 1.3.0)

1. `src/components/integrations/MatchImporter.tsx`: `MATCH_IMPORTER_VERSION = "1.3.0"`.
2. Users with 1.0.0/1.2.0 keep working: the app compares with `versionBelow` and only shows an
   "update available" hint; every page-side flow (`/upload?import=…`, Connected Accounts panels) still works
   with older versions, and the direct import is used only when 1.3.0 is installed (older versions never send
   `directImport`).
3. Run the tests, open the PR, deploy, check `/connected-accounts` with the installed store version.

## Still external / not proven here

- Real player sessions on Steam, Gamers Club and FACEIT (the E2E uses local fakes with real demo files).
- The app side (bridge) in production with the real extension: requires 1.3.0 installed in a browser — only
  possible unpacked (developer mode) before the store approves it.
- Store review outcome.

---

## History — v1.2.0 kit

**Status: ready, NOT submitted.** Submitting needs the owner's authorization and the owner's own sign-in to the
developer dashboard (the Web Store console cannot be scripted). The store currently publishes **1.0.0**
(item `ofmepknbbknjckefipocnmgecalcdegg`, 2026-12-03). 1.1.0 (FACEIT) was packaged but never submitted; **1.2.0
replaces it** and includes everything from 1.1.0.

## Files

| Field                             | File                                                                                                                                |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Package (Web Store upload)        | `store/1.2.0/cs2pro-match-importer-1.2.0-webstore.zip` — SHA-256 `265b22ed58a4adca606bf5476168af2cf1d3b42215833674550bfa7ce92f03fa` |
| Developer package (load unpacked) | `public/downloads/cs2pro-match-importer-1.2.0.zip` — SHA-256 `ba0b497a860f231f54199e2221278242d9545fafa17e3f97b588c3fddd72efa2`     |
| Store icon 128×128                | `extensions/match-importer/icons/icon128.png` (new in 1.2.0)                                                                        |
| Screenshots 1280×800 (PT)         | `store/1.2.0/screenshot-1-pt.png`, `-2-pt.png`, `-3-pt.png`                                                                         |
| Screenshots 1280×800 (EN)         | `store/1.2.0/screenshot-1-en.png`, `-2-en.png`, `-3-en.png`                                                                         |
| Small promo tile 440×280          | `store/1.2.0/promo-small-440x280.png`                                                                                               |
| Packaged-build E2E evidence       | `store/1.2.0/e2e/result.json` + `popup-*.png` (`scripts/match-importer-e2e/run_v12.py`)                                             |

Rebuild: `bash scripts/package-match-importer.sh` (writes `dist/…-webstore.zip`, `dist/…zip`,
`public/downloads/…zip`). The Web Store zip has `manifest.json` at the root and no README.

## What changed vs the published 1.0.0

- FACEIT (from 1.1.0): demos the player downloads with FACEIT's own button can be sent to CS2 PRO. New
  permissions `downloads` and `storage` (session only) and host `https://*.faceit-cdn.net/*`.
- 1.2.0: contextual popup (states A–F: platform recognized, wrong page + "Acessar partidas", import area, demo
  ready, unavailable tab, CS2 PRO active), per-tab toolbar badge/title (✓ on the matches area, SPA route
  changes followed), FACEIT download states (in progress → ready → expired; failed → manual upload), popup and
  titles in 5 languages (the language used on CS2 PRO, else the browser's), `_locales` for name/description,
  new icons. Sending always happens on CS2 PRO (`/upload?import=…`), after the player's click.
- **No new permission in 1.2.0** (same `activeTab`, `downloads`, `storage` and the same hosts as 1.1.0).

## 1. Store listing

- **Default language**: English (`default_locale: en`); localized name/description come from `_locales`
  (en, pt_BR, pt_PT, es, fr). Add the PT-BR listing as an extra language in the console.
- **Name**: `CS2 PRO — Match Importer` (same in every language)
- **Summary** (from `_locales`, ≤ 132 chars):
  - en: `Import your own CS2 demos from Steam, Gamers Club and FACEIT into CS2 PRO. You confirm every upload on CS2 PRO.`
  - pt-BR: `Importe suas demos de CS2 da Steam, Gamers Club e FACEIT para o CS2 PRO. Você confirma cada envio no CS2 PRO.`
- **Category**: Tools · **Homepage**: `https://gamepro.network/connected-accounts` · **Support**:
  `https://gamepro.network/extension-privacy`
- **Description (PT-BR)**:

```
A extensão oficial do CS2 PRO para importar as demos das suas próprias partidas de Counter-Strike 2.

• Steam (Premier, Competitivo e Wingman): o CS2 PRO lista suas partidas e você escolhe quais demos enviar.
• Gamers Club: suas partidas recentes (a Gamers Club mantém cada demo por 7 dias).
• FACEIT: baixe a demo pelo botão oficial da FACEIT; a extensão avisa quando o download termina e leva a demo para análise no CS2 PRO.

Saiba onde você está
Ao clicar no ícone, a extensão mostra se você está na Steam, na Gamers Club, na FACEIT ou no CS2 PRO, se aquela é a página de partidas e o que fazer: "Acessar partidas", "Importar no CS2 PRO" ou "Enviar demo para análise". O ícone mostra ✓ na área de partidas e avisa quando uma demo da FACEIT está pronta.

Você confirma cada envio
A extensão não envia nada sozinha: o envio acontece no CS2 PRO, pelo mesmo upload do envio manual (verificação do arquivo, sem duplicar demos). Só importa partidas da mesma Steam verificada na sua conta.

Segurança e privacidade
• Nunca pede, lê ou guarda senhas, cookies, códigos do Steam Guard ou tokens.
• Não lê páginas nem APIs da FACEIT; usa apenas os downloads que você mesmo fez.
• Não guarda nada em disco nem coleta histórico de navegação.

Disponível em português (Brasil e Portugal), inglês, espanhol e francês.
Requer uma conta CS2 PRO com a Steam vinculada.
Política de privacidade: https://gamepro.network/extension-privacy
```

- **Description (EN)**:

```
The official CS2 PRO extension to import the demos of your own Counter-Strike 2 matches.

• Steam (Premier, Competitive, Wingman): CS2 PRO lists your matches and you pick which demos to send.
• Gamers Club: your recent matches (Gamers Club keeps each demo for 7 days).
• FACEIT: download the demo with FACEIT's official button; the extension tells you when the download is done and takes the demo to CS2 PRO for analysis.

Know where you are
Click the icon to see whether you are on Steam, Gamers Club, FACEIT or CS2 PRO, whether it is the matches page and what to do next: "Go to matches", "Import on CS2 PRO" or "Send demo for analysis". The icon shows ✓ on the matches area and tells you when a FACEIT demo is ready.

You confirm every upload
The extension never sends anything by itself: uploads happen on CS2 PRO, through the same path as a manual upload (file checks, no duplicate demos). Only matches from the Steam account verified on your CS2 PRO account are imported.

Security and privacy
• Never asks for, reads or stores passwords, cookies, Steam Guard codes or tokens.
• Reads no FACEIT page or API; only uses downloads you made yourself.
• Stores nothing on disk and collects no browsing history.

Available in Portuguese (Brazil and Portugal), English, Spanish and French.
Requires a CS2 PRO account with Steam linked.
Privacy policy: https://gamepro.network/extension-privacy
```

## 2. Privacy practices

**Single purpose**

```
Import into the user's CS2 PRO account the demos of the user's own Counter-Strike 2 matches from Steam, Gamers Club and FACEIT, and show the user where on those platforms the import can be done. Uploads always happen on a CS2 PRO page, after the user's click.
```

**Permission justifications**

- `activeTab`: `When the user clicks the icon, the popup reads only the current tab's address to show whether it is Steam, Gamers Club, FACEIT or CS2 PRO and whether it is the matches page. No page content is read.`
- `downloads`: `Notices when a download the user started themselves from FACEIT's demo CDN (*.faceit-cdn.net) is in progress, completes or fails, so the user can send that demo to CS2 PRO. The extension never starts, opens, removes or reads any other download.`
- `storage`: `chrome.storage.session only (memory, cleared when the browser closes): up to 10 FACEIT download offers (kept 1 hour, sendable for 15 minutes) and the UI language. Nothing is written to disk.`
- Hosts:
  ```
  steamcommunity.com: the user's own CS2 match list (/my/gcpd/730) and SteamID64 (/my/?xml=1); its tab address is also used to show ✓ on the matches page.
  login.steampowered.com: refresh the user's existing Steam session through Steam's official endpoint.
  *.valve.net (http and https): download the match replay files (Valve serves some over http).
  gamersclub.com.br: the user's account id and SteamID64, recent matches and demo links; tab address used for the ✓ hint.
  demos.gamersclub.com.br: download those .dem files.
  *.faceit-cdn.net: re-download, without cookies, the FACEIT demo file the user just downloaded, to stream it to the CS2 PRO page the user opened.
  Every address is checked against a fixed allowlist inside the extension; anything else is refused.
  ```
- Content script on `gamepro.network`, `www.gamepro.network`, `gameprohub.lovable.app`: `Bridge between the CS2 PRO page and the extension; answers only these origins. It reads only the page's lang attribute (UI language).`

**Remote code**: No. **Data usage** (unchanged from 1.0.0): personally identifiable information (SteamID64, Gamers
Club player number — used to confirm the account matches the verified Steam) and website content (match list,
demo files). Not: authentication information, health, financial, personal communications, location, web
history, user activity. Tick the three certifications. Privacy policy:
`https://gamepro.network/extension-privacy` (updated 2026-12-10 for 1.2.0).

## 3. Submission steps (owner, after authorizing)

1. https://chrome.google.com/webstore/devconsole → item `ofmepknbbknjckefipocnmgecalcdegg`.
2. **Package → Upload new package** → `cs2pro-match-importer-1.2.0-webstore.zip`.
3. **Store listing**: replace icon, screenshots (PT set for pt-BR, EN set for English) and promo tile; paste the
   descriptions above.
4. **Privacy practices**: add the `downloads` and `storage` justifications and the `*.faceit-cdn.net` host;
   update the single purpose and the `activeTab` text.
5. **Submit for review**. After approval, set `MATCH_IMPORTER_VERSION = "1.2.0"` in
   `src/components/integrations/MatchImporter.tsx` so the app asks 1.0.0 users to update.

## Still external / not proven here

- A real FACEIT download from faceit.com: the E2E uses a local copy of a FACEIT-like room page and CDN with a real
  305 MB CS2 demo; the real FACEIT button and CDN headers were not exercised.
- Store review outcome, and the owner-only console items (trader declaration, contact verification).

---

## History — v1.0.0 submission kit (published 2026-12-03)

The Chrome Web Store developer console cannot be driven by any extension (Chrome: "The extensions gallery cannot
be scripted"), so the owner submits it by hand with the values below. Everything here matches the code in
`extensions/match-importer/` and the privacy policy at https://gamepro.network/extension-privacy.

### Files

| Field                    | File                                                                                      |
| ------------------------ | ----------------------------------------------------------------------------------------- |
| Package (upload)         | `cs2pro-match-importer-1.0.0-webstore.zip` (built by `scripts/package-match-importer.sh`) |
| Store icon 128×128       | `icon128.png` (same as `extensions/match-importer/icons/icon128.png`)                     |
| Screenshot(s) 1280×800   | `store/screenshot-1.png`, `store/screenshot-2.png`                                        |
| Small promo tile 440×280 | `store/promo-small-440x280.png`                                                           |

### 1. Store listing (Ficha da loja)

- **Idioma**: Português (Brasil)
- **Nome**: comes from the manifest — `CS2 PRO — Match Importer`
- **Resumo** (manifest): `Imports the demos of your own CS2 matches from Steam and Gamers Club into CS2 PRO, using your own browser sessions.`
- **Categoria**: Ferramentas (Tools)
- **Site oficial / homepage**: `https://gamepro.network/connected-accounts`
- **URL de suporte**: `https://gamepro.network/extension-privacy` (has the contact e-mail)
- **Descrição**:

```
A extensão oficial do CS2 PRO para importar as demos das suas próprias partidas de Counter-Strike 2.

• Steam (matchmaking Premier, Competitivo e Wingman): encontra suas partidas na sua página "Dados pessoais do jogo" e baixa as replays da Valve.
• Gamers Club: encontra suas partidas recentes e baixa as demos disponíveis (a Gamers Club mantém cada demo por 7 dias).

Como funciona
1. Instale a extensão e entre no CS2 PRO (gamepro.network).
2. Em Contas Conectadas, inicie a importação.
3. A extensão usa as sessões que você já tem abertas neste navegador na Steam e na Gamers Club, baixa as demos e as entrega à página do CS2 PRO, que as envia pelo mesmo caminho do upload manual.

Segurança
• Nunca pede, lê ou guarda senhas, cookies ou códigos do Steam Guard.
• Só importa partidas se a conta da Steam/Gamers Club for a mesma Steam verificada na sua conta CS2 PRO.
• Só acessa endereços da Steam, da Valve e da Gamers Club necessários para a importação; não guarda nada no navegador.

Requer uma conta CS2 PRO com a Steam vinculada.
Política de privacidade: https://gamepro.network/extension-privacy

---

The official CS2 PRO extension to import the demos of your own Counter-Strike 2 matches from Steam (Premier, Competitive, Wingman) and Gamers Club into your CS2 PRO account, using the sessions you already have in this browser. It never asks for, reads or stores passwords, cookies or Steam Guard codes, and only imports when the account matches the Steam account verified on CS2 PRO.
```

### 2. Privacy practices (Práticas de privacidade)

**Finalidade única (single purpose)**

```
Importar para a conta do usuário no CS2 PRO as demos das partidas de Counter-Strike 2 do próprio usuário na Steam e na Gamers Club, a pedido do usuário em uma página do CS2 PRO.
```

**Justificativa das permissões**

- `activeTab`:
  ```
  Ao clicar no ícone, o popup lê apenas o endereço da aba atual para mostrar se o usuário está na Steam, na Gamers Club ou no CS2 PRO. Nenhum conteúdo da aba é lido.
  ```
- Permissões de host (`steamcommunity.com`, `login.steampowered.com`, `*.valve.net` http/https, `gamersclub.com.br`, `demos.gamersclub.com.br`):
  ```
  steamcommunity.com: ler a lista de partidas de CS2 do próprio usuário (página "Dados pessoais do jogo", /my/gcpd/730) e o SteamID64 do perfil (/my/?xml=1).
  login.steampowered.com: renovar a sessão Steam já existente do usuário pelo endpoint oficial da Steam quando ela expira.
  *.valve.net (http e https): baixar os arquivos de replay das partidas (replayN.valve.net/730/…dem.bz2); a Valve serve parte deles por http.
  gamersclub.com.br: ler a identificação da conta (id e SteamID64), a lista de partidas recentes e os detalhes/links de demo das partidas do próprio usuário.
  demos.gamersclub.com.br: baixar os arquivos .dem dessas partidas.
  Cada endereço é conferido contra uma lista fixa de caminhos dentro da extensão; qualquer outro é recusado.
  ```
- Content script em `gamepro.network`, `www.gamepro.network`, `gameprohub.lovable.app` (no justification field, but if asked):
  ```
  Ponte entre a página do CS2 PRO e a extensão: só responde a pedidos dessas origens.
  ```

**Código remoto**: Não, não uso código remoto. (All JS is in the package; no `eval`, no remote scripts.)

**Uso de dados — marcar**

- [x] Informações de identificação pessoal — SteamID64 e número de jogador da Gamers Club (usados para confirmar que a conta é a mesma Steam verificada no CS2 PRO).
- [x] Conteúdo do site — lista de partidas (id, data, mapa, disponibilidade) e os arquivos de demo.
- [ ] Informações de autenticação — **não** (a extensão não lê senhas, cookies nem tokens; o navegador envia a sessão sozinho).
- [ ] Todas as demais categorias (saúde, financeiras, comunicações pessoais, localização, histórico da web, atividade do usuário) — **não**.

**Certificações (marcar as três)**

- Não vendo nem transfiro dados de usuários a terceiros fora dos casos de uso aprovados.
- Não uso nem transfiro dados de usuários para finalidades não relacionadas à finalidade única do item.
- Não uso nem transfiro dados de usuários para determinar capacidade de crédito ou para empréstimos.

**URL da política de privacidade**: `https://gamepro.network/extension-privacy`

### 3. Distribution (Distribuição)

- Visibilidade: Pública
- Regiões: todas (o produto é focado no Brasil; manter todas não muda nada no código)

### 4. Owner-only steps (account holder)

Items the store may ask that only the account holder can answer: developer contact e-mail verification, EU trader /
non-trader declaration, any fee or identity verification, and accepting the developer agreement.

### What is NOT claimed in the listing

- No claim of a real end-to-end import with a fresh match of a common user; the listing describes behaviour only.
- No FACEIT feature (FACEIT is connected in the app via OAuth, not through the extension).

### Version 1.1.0 — FACEIT (Missão 3 · F5) — awaiting owner authorization to submit

Package: `docs/match-importer/store/cs2pro-match-importer-1.1.0-webstore.zip`
(rebuild with `bash scripts/package-match-importer.sh` → `dist/cs2pro-match-importer-1.1.0-webstore.zip`;
`manifest.json` at the zip root, README excluded).

Changes vs 1.0.0: FACEIT adapter; new permissions `downloads` and `storage`; new host
`https://*.faceit-cdn.net/*`; description updated (128 chars ≤ 132).

### Exact submission steps (owner, signed in to the developer dashboard)

1. https://chrome.google.com/webstore/devconsole → item `ofmepknbbknjckefipocnmgecalcdegg`.
2. **Package → Upload new package** → choose the 1.1.0 webstore zip.
3. **Store listing**: add to the description: "FACEIT: after you download a demo with FACEIT's own
   button, send it to CS2 PRO in one click. The extension never reads FACEIT pages, APIs, cookies or
   passwords." Screenshots/promo can stay.
4. **Privacy practices → Permission justifications** (new):
   - `downloads`: "Detects when a download the user started themselves on FACEIT's demo CDN
     (*.faceit-cdn.net) finishes, so the user can send that demo to CS2 PRO. The extension never
     starts, opens, removes or reads other downloads."
   - `storage`: "chrome.storage.session only (memory, cleared when the browser closes): keeps at most
     10 FACEIT download offers for 15 minutes. Nothing is written to disk."
   - host `https://*.faceit-cdn.net/*`: "Re-downloads, without cookies, the FACEIT demo file the user
     just downloaded, to stream it to the CS2 PRO page the user opened."
5. **Data usage**: unchanged categories (website content: demo files); certify the three disclosures.
   Privacy policy URL unchanged: https://gamepro.network/extension-privacy (updated 2026-12-09).
6. **Submit for review**. After approval, bump `MATCH_IMPORTER_VERSION` in
   `src/components/integrations/MatchImporter.tsx` to `"1.1.0"` so the app asks 1.0.0 users to update.
