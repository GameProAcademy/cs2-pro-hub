# Meu Raio-X — card CT vs TR com operadores (2026-12-02)

## Pedido

Trocar as silhuetas abstratas do primeiro card de `/analysis` por operadores táticos, seguindo a imagem de referência do dono: CT à esquerda virado para a esquerda, TR à direita virado para a direita, de costas um para o outro, sem título central.

## O que mudou

- `src/components/xray/SidesFaceoff.tsx`:
  - cena central (`Stage`): arte de mapa em cinza com luz azul/âmbar, grade VGL e os operadores (`AGENT_ART`);
  - painéis com cantos cortados no lado interno, borda neon na cor do lado, emblema CT/T e o nome do lado;
  - saem as linhas que ligavam as silhuetas aos indicadores e o selo "vs" do centro;
  - layout: 3 colunas em `xl` (os painéis cobrem a borda da cena, como na referência); de `md` a `lg` a cena fica em cima e os painéis em 2 colunas; abaixo de `md`, tudo em 1 coluna. A arte nunca fica sobre números.
  - animação: os operadores sobem e os valores aparecem uma vez; com `prefers-reduced-motion`, tudo estático. O fallback de visibilidade continua.
- `src/components/xray/AgentSilhouette.tsx`: removido (sem outros usos).
- `src/lib/cs2/assets.ts`: `AGENT_ART`.
- `public/cs2/agents/operators-v2.webp` e `operators-v2-sm.webp` (o nome leva a versão: `/cs2/*` fica em cache na borda pelo caminho, e a troca do arquivo com o mesmo nome continuou servindo a versão antiga em produção): origem e direitos em `docs/reference/CS2_ASSETS.md`.
- Testes: `vgl6Finishing.test.tsx` (asset local, sem espelhamento, sem "vs" na cena, um único `<img>` de operadores) e `adjust20261129.test.tsx` (lista de arquivos).

## O que não mudou

Dados e regras: `useSideRows` é o mesmo (rounds e rating de `x.sides`, o resto de `x.roundContext` / round-context-v2, taxas só com `rateStatus` DERIVED, mensagem de amostra insuficiente, aviso de dano parcial, nota de versão). Nenhum arquivo de parser, pipeline, métricas, banco ou rating foi tocado.

## Validação em produção (2026-12-02)

- PR #495 (merge `2e02504e`), deploy Lovable `fc205174` com `latest_commit_sha = 2e02504e`.
- `/analysis` no Chrome (conta `teste@gamepro.academy`): os 18 valores dos painéis são idênticos aos de antes da mudança; nota round-context-v2 e aviso de dano parcial presentes; sem "vs" na cena; sem overflow horizontal em 1920, 1024 e 390 px; erros de console só da extensão do navegador.
- Corte reto na ponta do fuzil do TR visível em 1024 px → corrigido no #496 (degradê embutido no asset). O arquivo com o mesmo nome continuou saindo do cache da borda com a versão antiga (ETag antigo sem query, novo com `?x=`), então o #497 versiona o nome do arquivo.

- VGL smoke `46998640297` em `2e02504e`: `/analysis` com 0 overflow e 0 texto < 12 px nas 7 larguras (360–1440); 811 requisições de asset, 0 falhas; 0 erros de página. O run falhou por `/dashboard` (6 textos < 12 px) e `/upload` (4), ambos preexistentes (abaixo).

## Problemas preexistentes encontrados (não corrigidos aqui)

`text-[0.68rem]` (≈ 10,9 px) em rótulos fora deste card, medidos no Chrome em produção:

- `/dashboard`: 6 rótulos da faixa do Arsenal ("Meu Arsenal", "Minha arma mais eficiente", "Pistola principal", "O que mais me mata", "Estatística em destaque", "Estatísticas avançadas"), em `src/components/arsenal/ArsenalDashboard.tsx` (linha 70 e vizinhas), de `1e504f0c` (VGL 6.0, 2026-11-29).
- `/upload`: o caso abaixo.

O upload smoke (`46998644315`) falhou em 360 px com 4 textos < 12 px. Não vem desta mudança: é o rótulo "Identidade do jogador" em `src/components/pipeline/DataSourcesBoard.tsx:121` (`text-[0.68rem]` ≈ 10,9 px), introduzido em `7a7c9d08` (VGL 5.2, 2026-11-28). O último upload smoke verde é de 2026-11-27 (`46048807329`). Correção sugerida: `text-xs`. Não aplicada porque a área do /upload está congelada e fora do escopo deste card.
