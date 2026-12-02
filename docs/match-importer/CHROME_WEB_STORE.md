# CS2 PRO — Match Importer · Chrome Web Store submission kit (v1.0.0)

The Chrome Web Store developer console cannot be driven by any extension (Chrome: "The extensions gallery cannot
be scripted"), so the owner submits it by hand with the values below. Everything here matches the code in
`extensions/match-importer/` and the privacy policy at https://gamepro.network/extension-privacy.

## Files

| Field                    | File                                                                                      |
| ------------------------ | ----------------------------------------------------------------------------------------- |
| Package (upload)         | `cs2pro-match-importer-1.0.0-webstore.zip` (built by `scripts/package-match-importer.sh`) |
| Store icon 128×128       | `icon128.png` (same as `extensions/match-importer/icons/icon128.png`)                     |
| Screenshot(s) 1280×800   | `screenshot-1.png`, `screenshot-2.png`                                                    |
| Small promo tile 440×280 | `promo-small-440x280.png`                                                                 |

## 1. Store listing (Ficha da loja)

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

## 2. Privacy practices (Práticas de privacidade)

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

## 3. Distribution (Distribuição)

- Visibilidade: Pública
- Regiões: todas (o produto é focado no Brasil; manter todas não muda nada no código)

## 4. Owner-only steps (account holder)

Items the store may ask that only the account holder can answer: developer contact e-mail verification, EU trader /
non-trader declaration, any fee or identity verification, and accepting the developer agreement.

## What is NOT claimed in the listing

- No claim of a real end-to-end import with a fresh match of a common user; the listing describes behaviour only.
- No FACEIT feature (FACEIT is connected in the app via OAuth, not through the extension).
