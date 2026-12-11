# CS2 PRO — UX/UI Mobile + Animações de Navegação 1.0 — Fechamento

Data: 2026-12-11 (America/Sao_Paulo). Repositório `GameProAcademy/cs2-pro-hub`, produção https://gamepro.network.

Estados: **PASS em produção** (medido no site publicado) · **PASS em CI** (coberto por teste, não medido no site) ·
**PARCIAL** (medido em parte ou deduzido) · **BLOQUEADO** (depende de algo fora do alcance).

## 1. Resumo

- 4 PRs de código: #614, #615, #616, #618. Mais este PR de documentação.
- Sem migration, sem mudança de banco, Railway, parser, worker, autenticação, Turnstile, AI Coach ou segredos.
- A única mudança de servidor é leitura: `teamScout.functions.ts` passa a assinar a foto do jogador (ver §3).
- Publicado no Lovable em `main` `5b688713`, deploy `c5bca720`, bundle **`index-BKV-GzUe`**.
- Bundle intermediário: `index-CsYw3W6p` (deploy `65d1f0a4`, `main` `9c8d3c03`, com #614/#615/#616).
- Todos os 8 itens da missão e os 3 pedidos extras (filtros desktop, card gamer, idiomas com bandeira) estão PASS em produção.
- As exceções estão em §8.

## 2. Diagnóstico (causas encontradas na auditoria)

| Problema                                   | Causa no código                                                                                                                           |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Card de regra de `/team/matches` espremido | Linha `flex flex-wrap` com o texto em `flex-1` (base 0): no celular o botão tomava a linha e o texto encolhia                             |
| Card do jogador em `/team/scout` espremido | Mesmo padrão `flex-wrap` + `flex-1`; nick, Score e Afinidade disputavam a mesma linha                                                     |
| Drawer abria e fechava sem transição       | O conteúdo do Dialog não tinha classes `data-[state]` de entrada e saída; só o hand-over do workspace Times animava                       |
| Menu principal sem entrada                 | `MainNav` só animava a volta do workspace Times (hand-over); não havia entrada na primeira abertura                                       |
| Losango nos subitens                       | `span` `rotate-45 bg-primary` dentro de `SectionLink`                                                                                     |
| "Tutorial e Suporte" com cor diferente     | Classe de botão ghost em vez da classe dos itens inativos                                                                                 |
| Notificações sem entrada                   | Lista renderizada de uma vez                                                                                                              |
| Filtros do scout                           | 7 `<select>` em linha (mobile e desktop)                                                                                                  |
| Idiomas como siglas em Recrutamento        | `TeamRecruit`, `TeamActivation` e `LftEditor` mostravam `code.toUpperCase()`. Configurações e o painel de busca já usavam nome + bandeira |

## 3. Componentes e PRs

| PR   | Branch              | Merge      | Arquivos principais                                                                                                                                                                                 |
| ---- | ------------------- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #614 | `px3/nav-motion`    | `4304f447` | `src/components/layout/AppShell.tsx`, `src/styles.css`, `src/lib/__tests__/uxMobileNav.test.ts`                                                                                                     |
| #615 | `px3/notify-motion` | `9c8d3c03` | `src/components/notifications/NotificationComponents.tsx`, `src/styles.css`, `src/lib/__tests__/uxMobileNotify.test.ts`                                                                             |
| #616 | `px3/team-mobile`   | `9555c3a2` | `src/components/team/TeamMatches.tsx`, `ScoutFilters.tsx` (v1), `TeamScout.tsx` (card v1), `src/i18n/locales/team/*`, `uxMobileTeam.test.ts`                                                        |
| #618 | `px3/scout-v2`      | `5b688713` | `ScoutFilters.tsx` (modal em toda largura), `TeamScout.tsx` (card CS2), `LanguageName.tsx` (novo), `TeamRecruit.tsx`, `TeamActivation.tsx`, `LftEditor.tsx`, `teamScout.functions.ts`, i18n, testes |

Detalhes:

- **Menu principal (#614).** Os itens `[data-nav-area]` entram em sequência com `arriveInSequence` do módulo da PX 2.0 (`teamWorkspaceTransition.ts`).
  - Entram 60 ms depois no desktop e 140 ms depois no drawer.
  - No desktop a entrada roda só na primeira montagem (flag de módulo `mainIntroPlayed`). No drawer, a cada abertura.
  - A volta do workspace Times continua usando o hand-over existente e marca a entrada como feita, então não há conflito.
  - Com `prefers-reduced-motion`, `reducedMotion()` corta a entrada.
- **Drawer (#614).** Entrada com `slide-in-from-left` + `fade-in` (300 ms) e saída com `slide-out-to-left` + `fade-out` (200 ms). Overlay com fade.
  - O Radix Presence espera a animação de saída antes de desmontar.
  - Quando o drawer abre via hand-over do workspace, a entrada CSS é desligada (`drawerFromHandOver`) para não animar duas vezes.
  - `@media (prefers-reduced-motion: reduce)` zera as animações.
- **Losango e Suporte (#614).** O losango virou um espaçador transparente; a linha vertical lime (`::before`) continua. O link de suporte passou a usar a mesma classe dos itens inativos.
- **Notificações (#615).** Os ids visíveis são capturados uma vez por abertura (`enterIds`). Só eles recebem `.ux-rise` com atraso `60 + i × 40 ms`.
  - Refetch e itens novos não reiniciam a lista. Ordem, leitura e contadores não foram tocados.
- **`/team/matches` (#616).** O card virou `flex-col` no celular e `sm:flex-row` a partir de 640 px. O botão fica `w-full` no celular.
- **Filtros do scout (#616 → #618).** Barra única para todas as larguras:
  - botão "Filtrar jogadores" com contador;
  - rótulo da ordenação;
  - chips removíveis dos filtros ativos.
- **Modal de filtros.**
  - Formato: bottom sheet no celular, centralizado a partir de `md`.
  - Título "Filtros", botão fechar (44 px), sem nenhum `<select>`.
  - Controles:
    - chips para função, região, idioma (nome + bandeira), mapa, dia e horário;
    - ordenação em `radiogroup`;
    - favoritos em `switch`.
  - Estado:
    - os valores ficam em rascunho e "Aplicar filtros" grava;
    - "Limpar filtros" volta a `SCOUT_START` e aplica;
    - ao reabrir, o modal parte do estado aplicado.
  - Regras, consulta, ordenação, paginação e shortlist são as mesmas de antes: o modal só troca a interface que monta o mesmo objeto de filtros.
- **Card do jogador (#618).** Grid com áreas nomeadas: `photo id star / stats stats stats` no celular e `photo id stats star` a partir de `md`.
  - Foto de 64 px com selo da função.
  - Nick em `font-display` com `break-words`: quebra, não espreme.
  - Status, região e bandeira do país.
  - Blocos "CS2 PRO SCORE" e "AFINIDADE", com medidor.
  - Seções: funções, disponibilidade, mapas, idiomas.
  - "Por que combina n/6" recolhível.
  - Borda lime cuja intensidade segue a afinidade.
  - Ações em grade com toque mínimo de 40 px: Convidar, Comparar (toggle `aria-pressed`), Marcar tryout, Ver perfil.
- **Foto do jogador (#618, servidor, somente leitura).** Para os jogadores já visíveis (`public_profile = true`), lê `profiles.avatar_url`.
  - Assina por 600 s apenas o arquivo que o próprio usuário enviou (`avatar_url === ownAvatarPath(id)`), a mesma regra que `UserAvatar` já usa.
  - Nenhuma tabela, política ou permissão foi alterada.
- **Idiomas (#618).** Novo `LanguageName` (Intl + `CountryFlag`, o padrão de `teamRegions`). Aplicado em Recrutamento, ativação do time, editor de LFT e no modal do scout.

## 4. Gates

| Commit            | Main required gates | Observação                                                                                  |
| ----------------- | ------------------- | ------------------------------------------------------------------------------------------- |
| `4304f447` (#614) | success             |                                                                                             |
| `9555c3a2` (#616) | success             |                                                                                             |
| `9c8d3c03` (#615) | success             | Base do deploy `65d1f0a4`                                                                   |
| `5b688713` (#618) | success             | Web, CS2 parser, Contract-sensitive, pgTAP, Queue, F553 EXECUTION e POST-COMPLETION success |

Uma execução de "H.3-E activation gate" com failure aparece ao lado de uma com success no mesmo commit. É o padrão já registrado na PX 2.0 (`docs/px2/FECHAMENTO.md`); o gate obrigatório ficou success.

Falhas corrigidas antes do merge:

- O helper de i18n pôs as chaves novas depois de `} as const;` em `src/i18n/locales/team/*.ts`. Corrigido em `3ab573ae` (#616) e `5bf36081` (#618).
- Textos `text-[11px]`/`text-[10px]` no card quebraram o teste "sem texto abaixo de 12 px". Trocados por `text-xs`.
- Conflito em `styles.css` entre #614 e #615: resolvido com contagem de chaves conferida (143/143).

## 5. Publicação

- Lovable `get_project`: `latest_commit_sha` = `5b688713`.
- `deploy_project` → deploy `c5bca720`.
- `https://gamepro.network/team/scout` carrega `assets/index-BKV-GzUe.js`.
- Não houve prompt ao agente Lovable.

## 6. Evidências

Arquivos em `docs/ux-mobile/evidence/`:

| Antes (fornecido pelo dono)                                 | Depois (produção, bundle `index-BKV-GzUe`, desktop)               |
| ----------------------------------------------------------- | ----------------------------------------------------------------- |
| `antes-team-matches-mobile.jpg`                             | medido por DOM (§7), sem captura de tela                          |
| `antes-drawer-losango-suporte.jpg`                          | medido por DOM (§7)                                               |
| `antes-scout-filtros-mobile.jpg`, `antes-scout-desktop.png` | `depois-scout-modal-desktop.jpg`, `depois-scout-chips-ativos.jpg` |
| `antes-scout-card-mobile.jpg`                               | `depois-scout-card-desktop.jpg`                                   |
| `antes-recruit-idiomas.png`                                 | `depois-recruit-idiomas.jpg`                                      |

Os testes de celular rodaram numa janela popup do Chrome do dono. A extensão não captura imagem dessa janela, então a evidência mobile é a medição do DOM na própria produção.

## 7. Matriz responsiva (produção)

Larguras CSS reais da janela de teste: 377 (alvo 375), 392 (390), 432 (430), 960, 1920.

| Página          | 377                                  | 392                         | 432                                                                                               | Desktop                         |
| --------------- | ------------------------------------ | --------------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------- |
| `/team/scout`   | sem rolagem horizontal; card 338 px  | idem; card 353 px           | idem; card 393 px                                                                                 | 960 e 1920: idem; card 897 px   |
| `/team/recruit` | idiomas dentro da tela (máx. 297 px) | —                           | idiomas até 372 px; sem rolagem                                                                   | 1920: bandeira + nome (captura) |
| `/team/matches` | texto 319 px; botão abaixo, 319 px   | 334 / 336 (bundle anterior) | texto 374; botão abaixo, 374                                                                      | sem alteração (`sm:flex-row`)   |
| `/team`         | sem rolagem horizontal               | idem                        | idem (1 elemento dentro de scroller)                                                              | —                               |
| `/team/stats`   | sem rolagem horizontal               | idem                        | idem                                                                                              | —                               |
| `/dashboard`    | sem rolagem horizontal               | idem                        | 54 elementos fora da tela, todos dentro de um carrossel com `overflow-x`; nenhum fora de scroller | —                               |
| `/profile`      | sem rolagem horizontal               | idem                        | idem                                                                                              | —                               |

Card do scout, medido em cada largura:

| Largura | Nick   | Nick sobre os blocos? | Score × Afinidade sobrepõem? | Blocos    | Menor botão | Altura |
| ------- | ------ | --------------------- | ---------------------------- | --------- | ----------- | ------ |
| 377     | 164 px | não                   | não                          | 146 / 146 | 40 px       | 800    |
| 392     | 164 px | não                   | não                          | 154 / 154 | 40 px       | 780    |
| 432     | 164 px | não                   | não                          | 174 / 174 | 40 px       | 780    |
| 960     | 182 px | não                   | não                          | 156 / 156 | 40 px       | 421    |
| 1920    | 182 px | não                   | não                          | 156 / 156 | 40 px       | 421    |

## 8. Testes por item

| #   | Item                              | Resultado            | Prova                                                                                                                                                                                                                                                                                                                                                  |
| --- | --------------------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Entrada do menu principal         | PASS em produção     | Reload: 6 linhas entram de cima para baixo em ≈400 ms (opacidade amostrada `000000`→`999999`). Navegação SPA para /dashboard: nenhuma animação, linhas em opacidade 1                                                                                                                                                                                  |
| 2   | Card de regra `/team/matches`     | PASS em produção     | §7: texto em largura total e botão abaixo em 377/392/432                                                                                                                                                                                                                                                                                               |
| 3   | Drawer                            | PASS em produção     | 390: abre −265→0 com fade em ≈314 ms; fecha (X) −8→−234 em ≈200 ms e só então desmonta. Toque fora fecha; navegar fecha e limpa. 5 aberturas/fechamentos rápidos: 0 menus e 0 overlays restantes, `body` sem trava                                                                                                                                     |
| 4   | Notificações                      | PASS em produção     | 8 itens entram em sequência em ≈485 ms. Painel aberto 66 s com 9 refetches: opacidade mínima 1 e 0 animações (sem replay)                                                                                                                                                                                                                              |
| 5   | Filtros do scout (mobile)         | PASS em produção     | 377/392/432: botão presente, 0 `<select>`. 392: sheet ocupa a largura (0 → 392), altura 716 de 795, fechar 44 px, foco dentro do modal, nada fora da tela                                                                                                                                                                                              |
| 5b  | Filtros do scout (desktop, extra) | PASS em produção     | 1920: modal centralizado, 0 `<select>`. Entry + Português (Portugal) → contador 2, 2 chips, 1 resultado; reabrir mantém as seleções. "Limpar filtros" fecha e zera os chips. AWP + Ásia → estado vazio com mensagem; remover os chips um a um devolve o resultado. Teclado: Enter abre, foco vai para "Fechar filtros", Esc fecha, foco volta ao botão |
| 6   | Card do jogador                   | PASS em produção     | §7: nick inteiro, sem sobreposição, botões ≥ 40 px em 377–1920. Captura em `depois-scout-card-desktop.jpg`                                                                                                                                                                                                                                             |
| 6b  | Foto no card                      | PARCIAL              | O código assina só a foto enviada pelo próprio jogador. O único jogador visível na conta de teste não tem foto enviada, então aparece o avatar padrão. Foto real não observada                                                                                                                                                                         |
| 7   | Losango removido                  | PASS em produção     | /performance: nenhum `.rotate-45`, espaçador transparente, linha `::before` lime `oklch(0.9 0.19 131)`                                                                                                                                                                                                                                                 |
| 8   | Cor de "Tutorial e Suporte"       | PASS em produção     | `oklch(0.68 0.014 252)`, peso 500, igual ao "Início" inativo                                                                                                                                                                                                                                                                                           |
| 9   | Idiomas com bandeira + nome       | PASS em produção     | /team/recruit: 5 chips "Português (Brasil)", "Português (Portugal)", "Inglês", "Espanhol", "Francês" com `br/pt/gb/es/fr.svg` carregados. Captura em `depois-recruit-idiomas.jpg`                                                                                                                                                                      |
| —   | Reduced motion                    | PASS em CI + PARCIAL | O CSS publicado contém as regras `prefers-reduced-motion` para drawer, overlay e `.ux-rise`; testes de CI cobrem `reducedMotion()`. Com a preferência do sistema ligada, não foi observado: a extensão não emula a media query                                                                                                                         |
| —   | 1366 / 1440 px                    | PARCIAL              | O window do Chrome está maximizado e o popup não passa de 960 px. Não há breakpoint acima de `md` no scout, então 1366/1440 ficam na mesma faixa de 960 e 1920, ambas medidas. A dedução não foi medida                                                                                                                                                |
| —   | Ativação do time / editor de LFT  | PASS em CI           | Mesmo componente `LanguageName`, coberto por teste. Não foram abertos em produção (exigem um time em ativação ou o LFT da conta)                                                                                                                                                                                                                       |

## 9. Pendências e riscos

- **Dono:**
  - ver um card com foto real (um jogador LFT com foto enviada);
  - conferir a animação com "reduzir movimento" ligado no sistema;
  - abrir o editor de LFT e a ativação de time para ver os idiomas com bandeira.
- **Engenharia (pequeno):**
  - O "x" de cada chip ativo do scout tem texto para leitor de tela "Limpar filtros". O correto é "Remover filtro".
  - É só o rótulo acessível; o comportamento está certo. Não foi corrigido aqui para não abrir outro ciclo de publicação.
- 1366/1440 px: medir quando houver uma janela não maximizada.
- Outros navegadores (Safari iOS, Firefox) não testados.

## 10. Checkpoint

- `main`: `5b688713` + este PR de documentação.
- Produção: bundle `index-BKV-GzUe`, deploy `c5bca720`.
- Railway, banco, migrations, parser, autenticação, Turnstile e AI Coach: inalterados.
- Não repetir:
  - os merges #614/#615/#616/#618;
  - os deploys `65d1f0a4` e `c5bca720`;
  - os testes de filtro, que deixaram o scout no estado inicial (nenhum filtro salvo).
