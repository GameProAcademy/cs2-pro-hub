# cs2.match-result.v1 — Relatório de produção (2026-11-29)

Estado: **VALIDADO EM PRODUÇÃO** (conta de validação teste@gamepro.academy, navegador embutido, `gamepro.network`).

## Entrega

| Item                                                 | Evidência                                                                                                                                                               |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PR #464 (motor, leitura, integração, UI, i18n, docs) | CI verde (incl. F553 R11.2 e Queue recovery E2E); merge `4bde6046`                                                                                                      |
| PR #465 (correções achadas na validação)             | CI verde; merge `1c5f7867`                                                                                                                                              |
| Migration `20261129160000_match_result_inputs`       | aplicada a partir da main `4bde6046`; `schema_migrations` registrada (`direct-main-4bde6046-20261129160000`); `prosecdef=false`, anon EXECUTE=false, authenticated=true |
| Lovable                                              | `latest_commit_sha=1c5f7867`; deploys `93c56e6d` (#464) e `99c7f135` (#465); bundle servido `index-C01VOTyb.js`                                                         |

## Validação real

| Tela                                                                        | Resultado                                                                                                                                                                                                                                |
| --------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Histórico (`/matches`)                                                      | 12/12 partidas com resultado e chip "Reconstruído" (tooltip "Resultado reconstruído a partir dos rounds válidos da demo."): 5 vitórias, 7 derrotas; placares 14–16, 5–13, 13–6, 3–13, 9–13, 13–7, 8–13, 16–14, 11–13, 10–13, 13–4, 13–11 |
| Conferência independente (SQL: lado do próprio jogador × vencedor do round) | Anubis `b68b00f0` 16 de 30 ✔ (16–14); Mirage `e6dd2fa4` 5 de 18 ✔ (5–13); Nuke `1fc89ca2` 14 de 30 ✔ (14–16)                                                                                                                             |
| Sala da partida                                                             | painel "Resultado da partida": VITÓRIA, Reconstruído, Prorrogação · 6 rounds, 16 : 14, 30 rounds, 0 sem vencedor, Encerramento oficial, confiança Média (vencedores legados)                                                             |
| Cabeçalho da sala                                                           | "Vitória 16–14 · Reconstruído" (após #465; antes mostrava a chave crua `real.result.win`)                                                                                                                                                |
| Dashboard                                                                   | Taxa de vitória 42% = 5/12, "12 reconstruída(s) pelos rounds"                                                                                                                                                                            |
| Perfil público                                                              | Taxa 42%; 5 resultados recentes com contorno tracejado + nota; nenhum SteamID no HTML                                                                                                                                                    |
| Idiomas                                                                     | pt-BR, en, es, fr, pt-PT: painel traduzido, sem chave crua (após #465), sem overflow a 375 px                                                                                                                                            |
| Mobile 375 px                                                               | `scrollWidth` = 375, painel 351 px, 0 elementos transbordando                                                                                                                                                                            |
| Rede                                                                        | server functions 200                                                                                                                                                                                                                     |
| Console                                                                     | apenas React #418 (hidratação), presente também nos bundles anteriores (`D7OECHYm`, VGL 6.0) — não introduzido aqui                                                                                                                      |

## Cobertura histórica (produção)

| Grupo                                          | Partidas | Estado                                                     |
| ---------------------------------------------- | -------- | ---------------------------------------------------------- |
| Integridade `MATCH_COMPLETED`                  | 12       | `ROUND_DERIVED` (validadas acima)                          |
| Sem decisão de integridade (anteriores ao PM6) | 8        | `INCOMPLETE` — fim não comprovado; fora da taxa de vitória |
| Parcial sem lados por round (`a7b27f16`)       | 1        | `UNKNOWN`                                                  |
| Resultados oficiais                            | 0        | —                                                          |
| Conflitos                                      | 0        | —                                                          |

As 8 partidas legadas e a parcial pertencem a outra conta (não é a de validação); o comportamento `INCOMPLETE`/`UNKNOWN` está coberto por testes de integração e de render nos 5 idiomas, mas não foi visto na tela de produção.

## Testes

- Motor: 49 casos; integração/render/i18n/regressão: 22 casos (71 no total em `src/lib/matchResult`).
- Suíte completa local: 3.541 passando; 1 falha só local conhecida (`uploadLifecycleConcurrency.integration`, exige Postgres descartável; verde no CI).
- tsc limpo, eslint 0 erros, prettier ok, build ok.

## Preservação

Parser, worker, Railway, demoparser2, RAW/CANONICAL, Admission V3 (L04 continua gravando `null`), Match Integrity (reutilizado sem mudança), Pro Score, Player DNA, AI Coach (recebe só resultados gravados), OpenRouter, FACEIT, upload, Arsenal/VGL: inalterados.

## Pendências reais

1. **AI Coach:** usar resultados reconstruídos exige mudar o texto do contexto do Coach (hoje diz que o resultado é indisponível por L04) — mudança de prompt, só com autorização.
2. **8 partidas legadas** ficam `INCOMPLETE` até um reprocessamento autorizado (o contrato de integridade não existia quando foram processadas).
3. **Rendição em produção:** caminho validado só em testes (nenhuma partida de produção terminou por rendição).
4. **Resultado oficial FACEIT × demo:** caminho de conflito validado só em testes (não há partida FACEIT importada em produção).
5. **React #418** pré-existente, origem não provada.
