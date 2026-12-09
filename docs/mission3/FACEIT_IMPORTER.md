# Missão 3 · F5 — Importador FACEIT

## Restrições (todas cumpridas)

A extensão não usa:

- a FACEIT Downloads API, nem endpoint privado ou interno;
- leitura de páginas ou APIs da FACEIT;
- cookies, senha ou token guardado;
- login automatizado nem contorno de CAPTCHA.

A identidade nunca é decidida por nickname.

## Fluxo

1. O jogador abre a partida em faceit.com e baixa a demo pelo botão da própria FACEIT.
2. A extensão (1.1.0, permissão `downloads`) recebe `chrome.downloads.onChanged` com
   `state = complete`. Se a URL final for `https://*.faceit-cdn.net/…​.dem(.zst|.gz|.bz2)`
   (`adapters/faceit.js` → `isFaceitDemoUrl`), ela cria uma oferta
   `{offerId (UUID), url, fileName, size, at}`:
   - fica em `chrome.storage.session` (memória, nunca em disco);
   - vale 15 min, com no máximo 10 ofertas;
   - o ícone mostra um badge.
3. Em CS2 PRO → Contas Conectadas → FACEIT → "Enviar demo da FACEIT" (`FaceitImportPanel`), a página
   pede `faceitOffers`. Recebe só `{offerId, fileName, size, at}`, nunca a URL.
4. "Enviar" pede o arquivo por `offerId`. A extensão baixa de novo a mesma URL com
   `credentials: "omit"`, sem redirect (`fileRedirect: "error"`), e transmite os bytes à página.
5. O app (`src/lib/importer/faceit.ts`):
   - `prepareDemoBytes` detecta o formato pelo conteúdo: zstd `28 b5 2f fd` via `fzstd` em
     streaming com limite de tamanho, gzip, bzip2 ou `.dem`;
   - valida o cabeçalho `PBDEMS2`;
   - cria o arquivo `faceit_<timestamp>.dem`, sem o nome original, que pode ter nicknames;
   - envia por `submitDemo`, o fluxo de upload existente.
6. O pipeline normal decide qual jogador é o usuário, pela SteamID verificada.

## Compatibilidade

- A página só oferece FACEIT para a extensão ≥ 1.1.0 (`supportsFaceit`). Versões antigas veem
  "Atualize a extensão".
- `MATCH_IMPORTER_VERSION` continua em `1.0.0` (versão publicada) até a loja aprovar a 1.1.0.

## Pacote e Chrome Web Store

- O pacote está em `docs/match-importer/store/cs2pro-match-importer-1.1.0-webstore.zip`. O pacote
  para modo desenvolvedor fica em `public/downloads/cs2pro-match-importer-1.1.0.zip`.
- Os passos exatos de submissão e as justificativas de permissão estão em
  `docs/match-importer/CHROME_WEB_STORE.md` §1.1.0.
- A submissão **não foi feita**: depende da autorização do dono.

## Testes

- `src/lib/importer/__tests__/faceit.test.ts` cobre:
  - as regras de URL do adapter;
  - frames zstd, incluindo multi-bloco, limite de tamanho, frame corrompido e conteúdo que não é
    demo;
  - o fluxo de importação, os códigos de erro e o gate de versão.
- `guarantees.test.ts` foi atualizado: permissões exatas, só `chrome.storage.session` e nenhum host
  ou API FACEIT no código.

## Limitação

Ainda não foi testado com uma conta FACEIT real. Se o link do CDN for de uso único ou exigir cookie,
o novo download falha com um código e nada é enviado. O jogador ainda pode enviar o arquivo baixado
pelo /upload.
