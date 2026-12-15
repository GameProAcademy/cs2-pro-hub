# Matriz de fallback (modo shadow permanente)

Fonte: `FALLBACK_MATRIX` em `src/lib/hybrid-parser/contract.ts`. Em todas as linhas o job do servidor é enfileirado pelo fluxo de upload existente. Nenhuma linha pula, adia ou substitui o servidor (teste: nenhum valor `SKIP_SERVER`).

| Código                  | Detectado por                                        | Ação             | Efeito no servidor        |
| ----------------------- | ---------------------------------------------------- | ---------------- | ------------------------- |
| SHADOW_DISABLED         | kill switch                                          | SERVER_ONLY      | nenhum                    |
| DEMO_TOO_LARGE          | `demoBytes > 128 MiB`, ≤0 ou NaN                     | SERVER_ONLY      | nenhum                    |
| LOW_MEMORY              | `deviceMemory × 2³⁰ < 2 × pico estimado` (só recusa) | SERVER_ONLY      | nenhum                    |
| UNSUPPORTED_BROWSER     | família ≠ Chrome/Edge (Firefox/Safari NÃO TESTADOS)  | SERVER_ONLY      | nenhum                    |
| WORKER_UNAVAILABLE      | sem Worker ou Worker de módulo                       | SERVER_ONLY      | nenhum                    |
| WASM_UNAVAILABLE        | sem WebAssembly                                      | SERVER_ONLY      | nenhum                    |
| INDEXEDDB_UNAVAILABLE   | sem IndexedDB (modo privado)                         | SERVER_ONLY      | nenhum                    |
| NETWORK_UNAVAILABLE     | `navigator.onLine === false`                         | SERVER_ONLY      | nenhum                    |
| PARSER_VERSION_MISMATCH | versão do bundle ≠ versão fixada                     | SERVER_ONLY      | nenhum                    |
| ASSET_FETCH_FAILED      | falha ao baixar assets do motor                      | SERVER_CONTINUES | nenhum                    |
| USER_CANCELLED          | usuário cancela a prévia                             | SERVER_CONTINUES | nenhum                    |
| ENGINE_TIMEOUT          | silêncio do motor                                    | SERVER_CONTINUES | nenhum                    |
| ENGINE_CRASH            | erro do Worker / OOM                                 | SERVER_CONTINUES | nenhum                    |
| RESULT_INVALID          | candidato com contrato diferente                     | RECORD_ONLY      | nenhum                    |
| RESULT_DIVERGENT        | digest navegador ≠ digest servidor                   | RECORD_ONLY      | servidor continua oficial |

Simulação de hardware (testes): 16 GiB e 8 GiB aceitam a demo de 60 MB (pico estimado ≈ 2,25 GiB); 4 GiB recusa. `deviceMemory` nulo não recusa.

"Fallback idempotente que reutiliza o upload normalizado" fica trivialmente satisfeito: o upload acontece uma vez, antes de qualquer motor, e o servidor sempre processa.
