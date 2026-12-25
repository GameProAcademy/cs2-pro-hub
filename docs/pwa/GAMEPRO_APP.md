# App GamePro no Insights (25/12/2026)

Pedido do dono (25/12/2026, 19:32 BRT): um só app para gamepro.network, gamepro.academy, lobby.gamepro.gg e id.gamepro.gg.
O app é `https://id.gamepro.gg/app` (código em `gamepro-core`, `apps/core/src/webapp/`). Substitui o convite do PWA Install 2.0.

- `src/routes/__root.tsx` carrega `https://id.gamepro.gg/assets/app.js` em todas as páginas. O script cuida do convite (a cada 2 dias,
  mesmo fechado, por 30 dias desde a primeira vez) e da instalação. Não aparece em `GAMEPRO_APP_SKIP` nem enquanto existir
  `[data-gp-app-hold]` (configuração inicial em andamento e telas do Coach).
- Menu: `InstallAppButton`, abaixo de Tutorial e Suporte. Some com o app instalado; dentro dele vira "Trocar de área".
- `public/.well-known/web-app-origin-association`: tira a barra de endereço dentro do app no computador.
- `public/gamepro-app.webmanifest`: não é instalável; só aponta para o app único.
- O app antigo "CS2 INSIGHTS" (`manifest.webmanifest`, `sw.js`) continua funcionando para quem já o tem, e essa pessoa recebe o convite do novo.

Volta: reverter o PR.
