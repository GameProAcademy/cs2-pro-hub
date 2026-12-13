# CS2 PRO PARSER LAB — Fase 0: auditoria e inventário (2026-12-12)

Estado real verificado no GitHub e no Railway (somente leitura) antes de qualquer construção.

## GitHub

| Item             | Estado verificado                                                                                  |
| ---------------- | -------------------------------------------------------------------------------------------------- |
| Branch principal | `main` @ `f5e774a0` (merge do PR #628, 2026-12-12 01:34 -03)                                       |
| PR #604          | aberto, Draft, `feat/p1-1-wasm-0422-hardening` @ `7bcad0bd` — P1.1 WASM 0.42.2                     |
| PR #612          | aberto, Draft, `feat/p2-browser-parser-memory-optimization` @ `9b8fa650` — P2 memória/admissão     |
| PR #619          | aberto, Draft, `feat/production-parser-backup-recovery-1-0` @ `a6b3f54b` — backup do parser        |
| PR #625          | aberto, Draft, `feat/data-layer-backup-recovery-1-0` @ `dc5df573` — backup da camada de dados      |
| PR #629          | aberto, Draft, `feat/browser-parser-p3-p8` @ `0e9223b6` — P3–P8 (parser oficial no navegador)      |
| PR #630          | aberto, Draft, `feat/browser-parser-performance-hardening` @ `98e7f6bc` — hardening (base de #629) |

Dependências: #630 contém #629; #629 contém o trabalho de #604/#612 que o motor do navegador
usa (artefato WASM 0.42.2 experimental, admissão, Worker). O laboratório parte de `98e7f6bc`
(#630) numa branch própria, `lab/parser-lab-1-0`; nenhum PR existente foi alterado.

## Parser oficial (produção)

| Item                                                          | Valor                                                                                                                                                                                                                                                                                                                    | Fonte                       |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------- |
| Serviço                                                       | `cs2-demo-parser` (projeto Railway "CS2 Pro Parser Worker")                                                                                                                                                                                                                                                              | Railway, leitura            |
| Deployment ativo                                              | `c372485e-b6b4-4209-8c6b-c4d16678b52d`, SUCCESS, 2026-11-25                                                                                                                                                                                                                                                              | Railway                     |
| Commit                                                        | `4f7466ec448ed5736ca337224890cd56aae10b85` (branch `main`, root `services/cs2-demo-parser`)                                                                                                                                                                                                                              | Railway                     |
| Diferença do código do parser entre `4f7466ec` e `main` atual | nenhuma (`git diff --stat` vazio em `services/cs2-demo-parser`)                                                                                                                                                                                                                                                          | git                         |
| Imagem base                                                   | `python:3.12-slim@sha256:191083cd…` = Python 3.12.16                                                                                                                                                                                                                                                                     | log de build (rodada 3)     |
| Pacotes                                                       | `lab/parser-lab/requirements.lock.txt` (30 pacotes resolvidos no build)                                                                                                                                                                                                                                                  | log de build                |
| Limites                                                       | 8 vCPU, 8 GB, 1 réplica (sfo), healthcheck `/health`                                                                                                                                                                                                                                                                     | Railway                     |
| Variáveis (só nomes)                                          | DEMO_PARSER_TOKEN, DEMO_PIPELINE_BRIDGE_SECRET, DEMO_PIPELINE_BRIDGE_URL, DOWNLOAD_TIMEOUT_SECONDS, ENVIRONMENT, GATE_1E1_DEPLOY_NONCE, MAX_DEMO_BYTES, MAX_DEMO_SIZE_BYTES, MAX_PAYLOAD_BYTES, MAX_RESPONSE_BYTES, PARSER_BUILD_REVISION, PARSER_CONTRACT_VERSION, PARSER_REVISION, PARSER_TOKEN, PARSE_TIMEOUT_SECONDS | Railway (valores não lidos) |
| Limite de memória do processo filho                           | `PARSER_CHILD_MEMORY_BYTES` não definido em produção (sem teto)                                                                                                                                                                                                                                                          | lista de nomes              |

Caminho de processamento (`app._parse_downloaded`): download → SHA-256/tamanho → assinatura CS2 →
`parse_demo_file_isolated` (processo filho `parser_child`, ida e volta em JSON) → payload →
`prepare_evidence`/`finalize_evidence` (RAW) → `build_hot_payload` (HOT) → upload do RAW e
resposta ao bridge H3E91 → app: `assertHotDemoPayload` → normalização → CANONICAL →
integridade → métricas.

Contratos: HOT v1 (`contract_version` 1, `hot_payload.py`), RAW (`raw_evidence.py`,
`raw_artifact.py`), validadores do app em `src/lib/pipeline/*` e `src/lib/canonical/*`.

## Railway

| Item                                   | Valor                                                                                                                       |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Conta                                  | GamePro (`ia@gamepro.academy`), workspace "GamePro CS2"                                                                     |
| Plano                                  | Hobby: US$ 5/mês, inclui US$ 5 de uso                                                                                       |
| Uso no período 2026-11-16 → 2026-12-16 | US$ 2,22 até 89,6% do período; projeção US$ 2,54                                                                            |
| Limite de uso                          | nenhum configurado (uso acima de US$ 5 seria cobrado)                                                                       |
| Projetos existentes                    | "CS2 Pro Parser Worker" (produção) e "br-a5-recovery-drill-temp" (vazio, criado em 2026-12-12 por outra sessão; não tocado) |

## O que o laboratório reproduz

1. Motor A: os 17 módulos de runtime da imagem oficial (lista do `Dockerfile` oficial) copiados
   byte a byte de `4f7466ec`, na mesma imagem base e com os mesmos pacotes, chamados pela mesma
   fronteira de processo filho.
2. Motor B: o Browser Parser de #630 (Pyodide 314.0.8 + demoparser2 0.42.2 WASM experimental),
   executado no navegador de quem opera o laboratório.
3. Comparador: os mesmos validadores e o mesmo motor de métricas do app, sobre o HOT de cada
   motor, sem nenhum acesso a banco, fila ou Storage.

Não reproduzido (por decisão de isolamento): download do Storage, fila PGMQ, bridge H3E91,
gravação de RAW/HOT/CANONICAL e o ledger de execução. Esses são recursos de produção.
