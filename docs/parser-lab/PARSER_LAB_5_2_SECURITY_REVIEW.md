# CS2 PRO — Parser Lab 5.2 — Revisão de segurança e integridade

Branch `lab/parser-lab-5-2`. Somente laboratório.

**Premissa:** o resultado do navegador é **não confiável** até ser validado no servidor (ver o documento de prontidão híbrida, §5).

| Tema | Situação no Lab 5.2 | Estado |
|---|---|---|
| Integridade do arquivo original | SHA-256 da demo calculado na página antes do início (`sha256Hex`); a identidade do run é a do hash, não do nome | PROVADO (FÍS + HL) |
| Validação de entrada | O limite do cliente (128 MiB) é verificado antes de ler. A integridade oficial (`demo_integrity.py`) roda dentro do Python oficial. Uma demo ilegível para o adaptador faz todas as chamadas falharem (falha fechada) | PROVADO: sintético de 128 MiB + 1 recusado (FÍS); `zero4k`, truncados e `bitflip64` (ver a matriz de equivalência §5) |
| Arquivos truncados ou corrompidos | Desfecho comparado com o oficial (matriz §5) | PARCIAL (1 divergência no caminho de erro, herdada do 5.1, documentada) |
| Limites de memória | Recusa precoce: limite do cliente + `estimatePeakBytes` (só para recusar). OOM do motor = falha do Worker → `failed` (supervisor) | Modelo e recusa PROVADOS; OOM físico NÃO TESTADO |
| Isolamento do Worker | O motor roda num Worker aninhado sem acesso ao IndexedDB nem ao DOM; a demo não sai dele; o único dado enviado ao supervisor é o digest dos resultados, nunca dados de jogadores | PROVADO pelo código (`engine-worker.ts`) |
| Persistência local | IndexedDB `cs2pro-parser-lab-5-2`: registro do run (estado, eventos, digests, tempos). Não guarda a demo nem o HOT | PROVADO pelo código; dados residuais = só digests e tempos |
| Dados residuais | Os registros ficam até serem apagados. No produto: limpar os runs `done` depois que o servidor aceitar, ou após N dias (decisão da próxima fase) | DOC |
| Cancelamento | `terminate()` do motor; commit atômico perde para um cancelamento gravado | PROVADO (UNIT, HL, FÍS: 107 ms) |
| Recuperação | `interrupted` nunca é retomado sozinho; nova tentativa com novo lease | PROVADO (UNIT, HL, FÍS) |
| Manipulação de estado | O registro está no IndexedDB do próprio usuário, que pode editá-lo. **Por isso o resultado do navegador nunca é autoridade:** o servidor recalcula (validação shadow) e compara fingerprints | DOC (decisão de arquitetura) |
| Concorrência | `ensure` numa única transação; `claim` transacional; lease em toda escrita | PROVADO (UNIT, HL, FÍS) |
| Dependências | cs2parser 3.1.1 fixado (lockfile + hashes dos arquivos dist no teste de contrato); fake-indexeddb só em desenvolvimento. Pyodide e wheels: pins SHA-256 do produto (`browserOfficial.constants.ts`) conferidos pelo motor antes do uso, mesmo vindo do jsDelivr | PROVADO (o motor físico passou nas checagens; um asset alterado falharia) |
| Cadeia de suprimentos do teste físico | Bundles do laboratório vindos de `raw.githubusercontent.com` no commit fixo, com SHA-256 conferido pelo bootstrap antes de executar | PROVADO (o bootstrap falha se o hash difere) |
| Compatibilidade entre versões | `parser_engine` + `parser_version` entram na chave de idempotência (resultados de motores ou versões diferentes nunca se misturam) | DOC + teste unitário (`tests/hybridContracts.test.ts`) |
| Logs | O log da página e os relatórios não têm tokens, credenciais, SteamIDs nem nomes de jogadores. Os relatórios citam só hashes, contagens e caminhos estruturais (`compare.py` não grava valores) | PROVADO por inspeção |
| Demos privadas | cache112, mirage266, demo362 e mirage391 só no contêiner do laboratório; nenhuma no GitHub, na CI, em serviço externo ou no teste físico. O fingerprint de cache112 no bundle é um hash dos resultados, sem dados | PROVADO |
| Produção | Nada alterado. Detalhe no relatório final §H | PROVADO |

## Pontos de atenção para a próxima fase

1. **O fingerprint não prova honestidade.** Um cliente adulterado pode mandar o fingerprint certo junto com um HOT falso. A validação tem que recalcular no servidor, ou conferir o HOT recebido contra o digest calculado pelo servidor. Nunca aceitar o fingerprint declarado.
2. O teste físico usou a origem do laboratório Railway, sem CSP. **No produto:** a origem própria do app, com CSP que permita `worker-src blob:` e `wasm-unsafe-eval`.
3. `engineSilenceMs` (300 s) e `STALE_MS` (30 s) são parâmetros de produto. Devem virar configuração revisada, não constantes.
