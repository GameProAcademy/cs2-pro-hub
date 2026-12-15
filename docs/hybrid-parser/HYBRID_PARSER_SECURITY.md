# Segurança

| Item                                                    | Estado                                                       | Evidência                                                                                             |
| ------------------------------------------------------- | ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| Navegador não publica RAW/HOT/CANONICAL                 | CONFIRMADO no contrato                                       | `classify` nunca devolve publisher navegador; teste estático: nenhum `*.server.ts` importa o contrato |
| Fronteira `canonical-admission.md`                      | preservada                                                   | nenhum endpoint, tabela ou RPC novo                                                                   |
| POC do navegador fora das rotas de produção (AGENTS.md) | preservado                                                   | nada desta branch toca `/client-parser-poc` nem o flag `VITE_CLIENT_DEM_PARSER_POC_ENABLED`           |
| Formatos fechados                                       | ZIP/RAR/7z recusados sem abrir                               | testes `refuses zip/rar/7z`                                                                           |
| Bombas                                                  | parada em streaming, razão 16×                               | testes `*_bomb` (8 MiB de zeros em bz2/zst/gz)                                                        |
| Respostas HTML/JSON/XML                                 | `HTML_RESPONSE`                                              | testes `html_login`, `json_error`, `xml_s3_error`                                                     |
| Logs / erros                                            | só códigos; sem bytes, URLs, cookies, SteamID                | `NormalizeError.message === code` (teste)                                                             |
| Chave de idempotência                                   | componentes validados por regex; sem separador injetável     | teste `refuses malformed parts`                                                                       |
| Extensão                                                | inalterada (allowlist, sem cookies, sem download automático) | nenhum arquivo em `extensions/` alterado                                                              |
| Segredos Railway/Lovable                                | não lidos, não alterados                                     | só leitura de projetos/deployments                                                                    |
| Demos privadas                                          | não usadas                                                   | fixtures SIMULATED geradas por script; medição de razão só na demo pública test60                     |
| Lacuna                                                  | checksum zstd não verificado                                 | ver UNIVERSAL_DEMO_NORMALIZER.md                                                                      |
