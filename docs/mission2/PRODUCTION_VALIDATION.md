# Missão 2 — production validation (2026-12-07/08, America/Sao_Paulo)

- **Bundle:** `index-Cv7z9xw2`.
- **Deploy:** `cb886f30` from main `03b897d7`; Lovable `latest_commit_sha` was equal to main before publishing.
- **Account:** "Teste Cron" (test account, grandfathered).
- **Browser:** Claude in Chrome, desktop 1536 px; widths emulated in iframes.

| Check                                                                                                                                                            | Result                                                                            |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Open gamepro.network with a persisted session → lands on /dashboard without the form (`getUser` validated)                                                       | OK                                                                                |
| Grandfathered account: no forced tour, no gate                                                                                                                   | OK                                                                                |
| Menu "Tutorial e Suporte"; `/academy` → `/support`; 12 tutorials + bug form                                                                                      | OK                                                                                |
| Mapas: "Perguntar sobre este mapa" inside the map card                                                                                                           | OK                                                                                |
| Arsenal: 7 rows + "Ver mais (11)"                                                                                                                                | OK                                                                                |
| /upload: 4 cards + "Ver mais (10)"; no "Não vinculada / Confiança" strip                                                                                         | OK                                                                                |
| Player DNA radar = column width (685/685 px), no overflow                                                                                                        | OK                                                                                |
| /notifications: no preferences box                                                                                                                               | OK                                                                                |
| Contas conectadas: Gamers Club text updated; Steam and FACEIT capability lists; old Steam sentence gone                                                          | OK                                                                                |
| Raio-X: `operators-v3.webp`, top gradient, centre split (screenshot)                                                                                             | OK                                                                                |
| Coach drawer 730 px at 1536 px (584 × 1.25)                                                                                                                      | OK                                                                                |
| "Meu Treinador" opens the selection; 6 temperaments, no Parceiro/Comandante                                                                                      | OK                                                                                |
| Send: spinner + "Pensando...", textarea and send disabled; answer in 18.8 s; thread scrolled to the answer's start (offset 16 px); input released, no focus jump | OK                                                                                |
| Coach photo in the reply opens the configuration (Personalizar), not the selection                                                                               | OK                                                                                |
| Public id: 5/5 profiles on 6 chars, legacy kept; `/p/V3JPF-B8ZPF` → `/p/VVHH3Y` and the profile renders                                                          | OK                                                                                |
| /setup, /support, /player-dna, /notifications at 375/390/768/1440: no horizontal overflow                                                                        | OK (emulated)                                                                     |
| Bug report real submission                                                                                                                                       | Not run (blocked by the automatic safety check: real e-mail to the support inbox) |
| New-account flow (setup, processing popup, nickname, 3/3, redirect, mandatory tours)                                                                             | Not run (needs an inbox to confirm a new account)                                 |
