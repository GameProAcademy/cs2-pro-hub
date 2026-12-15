# Implantação

| Camada                    | Ação nesta missão                                              | Observação                                                                                                                                                     |
| ------------------------- | -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Railway `cs2-demo-parser` | **nenhuma**                                                    | deploy ativo `5808f41e` (main `d8d7688`, #636), SUCCESS, verificado por leitura em 2026-12-14. A branch não toca `services/` nem caminhos que entram na imagem |
| Banco (Lovable Cloud)     | **nenhuma migration**                                          | modo shadow não precisa de tabela; ver HYBRID_PARSER_FINAL_REPORT §Fase 7                                                                                      |
| App (Lovable)             | merge em `main` → sincronização normal do Lovable → publicação | mudanças de cliente: normalizador nos fluxos FACEIT/GC/Steam; contrato puro sem rota                                                                           |
| Extensão                  | nenhuma                                                        | Match Importer 1.3.0 já em `main`                                                                                                                              |
| Motor do navegador        | **não implantado**                                             | regra do AGENTS.md + pendências da Fase 3                                                                                                                      |

Railway: as watch paths documentadas em `docs/WORKER_DEPLOYMENT_RUNBOOK.md` são `services/cs2-demo-parser/**`, `/src/lib/pipeline/**`, `/scripts/queue/**`, `/supabase/migrations/**`, `/.github/workflows/**`. Esta branch não altera nenhuma delas, então o merge não deve disparar deploy do parser.
