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
- `public/cs2/agents/operators.webp` e `operators-sm.webp`: origem e direitos em `docs/reference/CS2_ASSETS.md`.
- Testes: `vgl6Finishing.test.tsx` (asset local, sem espelhamento, sem "vs" na cena, um único `<img>` de operadores) e `adjust20261129.test.tsx` (lista de arquivos).

## O que não mudou

Dados e regras: `useSideRows` é o mesmo (rounds e rating de `x.sides`, o resto de `x.roundContext` / round-context-v2, taxas só com `rateStatus` DERIVED, mensagem de amostra insuficiente, aviso de dano parcial, nota de versão). Nenhum arquivo de parser, pipeline, métricas, banco ou rating foi tocado.

## Validação

Ver o PR e o relatório da sessão (gates, publicação, capturas em produção).
