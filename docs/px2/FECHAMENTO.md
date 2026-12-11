# PX 2.0 — Fechamento, refinamento UX/UI e validação final

Data: 2026-12-11 (America/Sao_Paulo) · sessão `session_012i4uaf82YyjhPZuSt2ZHhn` · relatório anterior: `docs/px2/README.md`

Estados: **PASS** (evidência real em produção) · **PASS (CI)** (coberto por teste automatizado, sem evidência de produção) · **PARCIAL** · **BLOQUEADO** (depende de algo que esta sessão não tem).

## 1. Diagnóstico inicial (auditoria do `main` em `cacb7c54`)

| Achado                                                               | Evidência                                                                                                                                                                                                                                                                                                                     |
| -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Gates "failure" em `8574a8f5` (#601) e `efe6d536` (#603)             | Jobs `cancelled` por concorrência (runs 48727823375 / 48727900374) — o merge seguinte substituiu a execução; `cacb7c54` com Main required gates `success`. Não eram falhas de teste.                                                                                                                                          |
| Turnstile: com a Site Key ainda carregando, o envio seguia sem token | `turnstileDecision` recebia `enabled=false` enquanto `useTurnstileSiteKey().pending`; nenhum formulário lia `keyPending` (`src/components/security/Turnstile.tsx`). O servidor recusava (`verifyTurnstileToken` → `missing`), mas o formulário não esperava a proteção.                                                       |
| Painel inicial só no login com senha                                 | `markSignIn()` existia só em `src/routes/login.tsx`; FACEIT (`src/routes/auth/faceit.tsx`) e link por e-mail (`src/routes/auth/link.tsx`) não marcavam. O marcador só era consumido no `/dashboard`: um login que terminava em outra página deixava o marcador vivo por até 10 min.                                           |
| Título "Painel inicial" diferente e com linha atrás                  | `fieldset` + `legend` com `border-t` e `font-display`, contra `font-mono text-xs uppercase tracking-[0.16em]` do título "Foto de perfil" (`AvatarCard` embedded).                                                                                                                                                             |
| Saudação de madrugada reaproveitada                                  | EN "Good evening." e FR "Bonsoir." em `vgl52.greeting.night`.                                                                                                                                                                                                                                                                 |
| Workspace Times                                                      | Cada rota renderiza o próprio `<AppShell>` (31 arquivos em `src/routes`). A animação CSS `px2-team-enter` repetia em toda navegação interna; todos os grupos eram forçados abertos; o mini-card tinha `border-primary/50` + sombra interna em `/team`; a identificação "Times" sumia; o grupo 04 era "Elenco e recrutamento". |

## 2. Correções e PRs

| PR                                                             | Conteúdo                                                                                                           | Merge      | Gates do PR                                                                                                                                         |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| [#606](https://github.com/GameProAcademy/cs2-pro-hub/pull/606) | Turnstile: envio espera a Site Key                                                                                 | `8ba1fa67` | Main required gates, Web, F553, parser, contract: success                                                                                           |
| [#608](https://github.com/GameProAcademy/cs2-pro-hub/pull/608) | Madrugada EN "Good early morning." / FR "Bonne fin de nuit."                                                       | `0b1e13b2` | todos success                                                                                                                                       |
| [#609](https://github.com/GameProAcademy/cs2-pro-hub/pull/609) | Workspace Times: animação de passagem, título TIMES, acordeão, mini-card sem contorno, "Elenco"                    | `0527c20d` | todos success (1ª execução falhou em 2 testes meus, corrigidos; um teste Python de `scripts/ci` falhou uma vez e passou localmente e na reexecução) |
| [#607](https://github.com/GameProAcademy/cs2-pro-hub/pull/607) | Painel inicial em todos os fluxos de login + título igual a "Foto de perfil"                                       | `a3e29a56` | todos success (após 2 correções: `const` duplicado no teste, formatação)                                                                            |
| [#610](https://github.com/GameProAcademy/cs2-pro-hub/pull/610) | Achados da validação em produção: animação começa na hora; sobrevive à troca de `AppShell`; drawer continua aberto | `226f274b` | todos success                                                                                                                                       |
| [#611](https://github.com/GameProAcademy/cs2-pro-hub/pull/611) | Aba oculta nunca segura a navegação; foco só por teclado                                                           | `fc17f87f` | todos success                                                                                                                                       |

`main` com Main required gates `success` em cada publicação: `0527c20d`, `a3e29a56`, `226f274b`, `fc17f87f`.

Sem migration, sem alteração de Railway, parser, pipeline, contratos, secrets, permissões ou dados de produção. Nenhum prompt ou instrução enviada ao Lovable (só `deploy_project` após o sync).

## 3. Publicação

| Deploy     | Commit sincronizado | Bundle                       |
| ---------- | ------------------- | ---------------------------- |
| `a197166c` | `0527c20d`          | `index-AFjuxcWm`             |
| `1a6ef628` | `a3e29a56`          | `index-BxKDkJTG`             |
| `c4967ff9` | `226f274b`          | `index-CFBrc4Kg`             |
| `6dd00b13` | `fc17f87f`          | **`index-A5ef1lMu`** (final) |

## 4. Evidências visuais

- `/profile` → Preferências (1536 px CSS): "Foto de perfil" e "Painel inicial" com o mesmo título, sem linha — `docs/px2/evidence/profile-preferencias-desktop.png`.
- Workspace em `/team/stats`: Voltar, mini-card sem contorno, TIMES com o ícone do menu principal, só "02 COMPETIÇÃO" aberto (`docs/px2/evidence/workspace-team-stats-desktop.png`).
- Animação de entrada e de saída em quadros (`docs/px2/evidence/animacao-entrada-frames.png`, `docs/px2/evidence/animacao-saida-frames.png`) — capturados com a animação desacelerada 6× **só para a foto**; os tempos abaixo são da velocidade real.

## 5. Animação — medições em produção (amostragem a cada 25–40 ms)

Entrada, 1536 px, `index-CFBrc4Kg`: itens do menu saem de cima para baixo em 0–253 ms → rota muda em ~375 ms → título TIMES parte de y=444 (onde estava "Times") e sobe até y=266 em ~270 ms → Voltar e mini-card entram (644–801 ms) → grupos 01–05 entram um a um (752–1077 ms). A página monta o próprio `AppShell` em 999 ms e a animação **continua** (grupos `99987 → 99999`), sem recomeçar nem cortar. Total ≈ 1,08 s.

Saída (Voltar): grupos recolhem de baixo para cima, depois mini-card e Voltar (0–251 ms) → rota `/dashboard` em 370 ms → "Times" parte de y=266 e desce até y=444 → itens do menu voltam um a um. Total ≈ 1,1 s.

Drawer, 390 px: entrada completa em 1,32 s; drawer continua aberto depois da troca de `AppShell`; saída completa com o drawer aberto e o menu restaurado (`mount2` em 1235 ms).

| #   | Teste                                                         | Resultado                                                                                                                         |
| --- | ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Menu principal → Times → entrada completa                     | PASS                                                                                                                              |
| 2   | Workspace → Voltar → retorno completo                         | PASS                                                                                                                              |
| 3   | Duas páginas do mesmo grupo (`/team/matches` → `/team/stats`) | PASS — grupo fica aberto, sem animação de entrada                                                                                 |
| 4   | Página de outro grupo                                         | PASS — "01" fecha (27→0 px) e "02" abre (29→112 px) em ~300 ms                                                                    |
| 5   | Atualizar dentro de `/team/stats`                             | PASS — sem animação (só a do logo, preexistente); grupo correto aberto                                                            |
| 6   | Página interna por URL direta                                 | PASS — sem animação (mesmo caminho do item 5)                                                                                     |
| 7   | Sidebar expandida (1536, 1440, 1366)                          | PASS                                                                                                                              |
| 8   | Sidebar recolhida                                             | PASS — sem workspace e sem animação; "Times" ativo; marca só com o ícone (`aria-label` "CS2 PRO INSIGHTS")                        |
| 9   | Drawer mobile (390)                                           | PASS                                                                                                                              |
| 10  | Usuário sem time / sem autorização                            | BLOQUEADO em produção (só existe a conta de teste dona de um time). PASS (CI): `teamNavMode` + navegação simples para não-membro. |
| 11  | Associação suspensa                                           | BLOQUEADO em produção. PASS (CI): `suspended` = membro.                                                                           |
| 12  | `prefers-reduced-motion`                                      | PASS — com a preferência emulada (`matchMedia`), a rota muda em < 50 ms e o título já nasce em y=266, sem animação                |

Bundle final `index-A5ef1lMu`: entrada e saída completas com clique de ponteiro (nenhum foco movido, sem anel); com ativação por teclado o foco vai para o título TIMES na entrada e volta para "Times" na saída; com a janela **oculta** no clique, a rota chega a `/team` em 1,5 s (antes ficava parada até a janela voltar).

Achados desta validação, todos corrigidos e publicados: atraso de ~450 ms antes do primeiro movimento (#610), drawer fechando na troca de `AppShell` (#610), navegação parada com a janela oculta (#611), anel de foco deixado no link após clique de mouse (#611).

## 6. Matriz responsiva (produção; larguras CSS reais medidas)

Tela da sessão: 1920 px físicos a 125 % → 1536 px CSS. As larguras menores foram feitas numa janela popup redimensionada (`innerWidth` medido; ±2 px de arredondamento do zoom).

| Largura            | `/dashboard` (sidebar, PLAYER, INSIGHTS, nick) | `/team` workspace (TIMES, mini-card, grupos, só 1 aberto) | `/profile` Preferências | Overflow horizontal |
| ------------------ | ---------------------------------------------- | --------------------------------------------------------- | ----------------------- | ------------------- |
| 1536 (1920 físico) | PASS                                           | PASS                                                      | PASS                    | não                 |
| 1440               | PASS                                           | PASS (grupos 16 px de altura = 1 linha, nenhum cortado)   | PASS                    | não                 |
| 1366               | PASS                                           | PASS                                                      | PASS                    | não                 |
| 390                | PASS (drawer)                                  | PASS (drawer)                                             | PASS                    | não                 |
| 375 (376 medido)   | PASS (drawer)                                  | PASS (drawer)                                             | PASS                    | não                 |

1920 px **CSS** não foi testado (a tela da sessão não comporta). Só Chrome desktop.

## 7. Estados de usuário e time

| Estado                                                   | Resultado                                                                                                                                                                              |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Proprietário / membro ativo (conta de teste, time ZTS)   | PASS em produção — workspace, mini-card "Ativo"                                                                                                                                        |
| Sem time, suspenso, removido, saiu, solicitação pendente | BLOQUEADO em produção (sem contas reais nesses estados; dados falsos não foram usados). PASS (CI) pela regra pura `teamNavMode` e pelo índice único `team_members_one_active_team_idx` |

## 8. Autenticação e Turnstile

| Item                                                                                       | Resultado                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Envio enquanto a Site Key carrega                                                          | PASS (CI) — decisão `wait` + reavaliação quando a chave chega                                                                                                                                                                                                                                                                                                                                             |
| Aprovação invisível                                                                        | PASS — `/account-support` no bundle final: status `success`, sem mensagem de desafio                                                                                                                                                                                                                                                                                                                      |
| Desafio interativo, token expirado, falha de rede, script bloqueado, timeout, duplo clique | PASS (CI) — `turnstile.test.ts` (estados, callbacks, mensagens nos 5 idiomas, guarda de duplo clique)                                                                                                                                                                                                                                                                                                     |
| Login com senha em produção                                                                | **BLOQUEADO** — sem credencial nesta sessão; digitar senha não é permitido. Não foi simulado como sucesso.                                                                                                                                                                                                                                                                                                |
| Painel inicial: senha, FACEIT, link por e-mail, etapa MFA                                  | PASS (CI) — os três marcam depois do `verifyOtp`/login e antes da MFA                                                                                                                                                                                                                                                                                                                                     |
| Painel inicial em produção                                                                 | PASS com marcador **simulado** (sem login real): marcador + `/matches` → consumido sem redirecionar; marcador + preferência "time" + `/dashboard` → `/team` e marcador consumido; preferência "pessoal" → fica no `/dashboard`. Preferência da conta de teste restaurada para "pessoal". Uma execução intermediária não consumiu o marcador e não se repetiu; a conexão com o navegador caiu logo depois. |

## 9. Branding

| Item                                                           | Resultado                                                                                                                                      |
| -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Logo CS2 PRO / INSIGHTS (sidebar expandida e recolhida, login) | PASS                                                                                                                                           |
| PWA manifest                                                   | PASS — `name` "CS2 PRO Insights", `short_name` "CS2 PRO" (o nome exibido após instalar depende do sistema; a instalação em si não foi testada) |
| Templates de e-mail                                            | PASS (repositório) — `docs/email/supabase-auth/**` com "CS2 PRO INSIGHTS"; envio real não testado                                              |
| Chat AI Coach                                                  | inalterado                                                                                                                                     |

## 10. Pendências que não puderam ser verificadas

1. Login real com senha e Turnstile em fluxo de login real (credencial).
2. Estados de time além de proprietário (contas reais).
3. 1920 px CSS e outros navegadores (Safari, Firefox, Edge) e dispositivos móveis reais.
4. Nome do app depois de instalar o PWA.
5. Greeting: no primeiro carregamento, o nome pode aparecer como o nome da conta ("Teste Cron") por um instante, antes do nick do perfil de jogador carregar (observado uma vez a 376 px; fora do escopo desta missão).
