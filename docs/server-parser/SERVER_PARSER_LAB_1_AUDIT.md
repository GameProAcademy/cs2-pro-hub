# CS2 PRO — Server Parser Optimization Lab 1.0 — Fase 0: auditoria do parser oficial

Data: 2026-12-13 (America/Sao_Paulo). Branch: `lab/server-parser-optimization-1-0`.
Somente leitura em produção. Tudo abaixo foi conferido nesta sessão; o que não pôde ser medido está marcado.

## 1. Identidade do parser oficial

| Item                  | Valor                                                                                                                                                                                                                                                                                               | Fonte              |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ |
| Serviço Railway       | `cs2-demo-parser` (`706fa246…`), projeto `CS2 Pro Parser Worker` (`aa2176ec…`), ambiente `production`                                                                                                                                                                                               | `describe-service` |
| Deployment ativo      | `c372485e-b6b4-4209-8c6b-c4d16678b52d`, SUCCESS desde 2026-11-25T19:26Z                                                                                                                                                                                                                             | `describe-service` |
| Commit                | `4f7466ec448ed5736ca337224890cd56aae10b85` (branch `main`, root `services/cs2-demo-parser`)                                                                                                                                                                                                         | `describe-service` |
| Código em `main` hoje | idêntico a `4f7466ec` em `services/cs2-demo-parser` (`git diff 4f7466ec main -- services/cs2-demo-parser` vazio)                                                                                                                                                                                    | git                |
| Imagem                | `sha256:10ece680…` (registrado no PR #619, `docs/backup-recovery`)                                                                                                                                                                                                                                  | PR #619            |
| Base                  | `python:3.12-slim@sha256:191083cd…`; Python 3.12.16 no build de produção                                                                                                                                                                                                                            | PR #619            |
| Dependências          | 30 pacotes travados em `tools/backup-recovery/locks/worker-4f7466ec.requirements.lock.txt` (PR #619). Diretos: `demoparser2==0.42.2`, `fastapi==0.115.6`, `uvicorn[standard]==0.34.0`, `httpx==0.28.1`. Transitivos relevantes: `pandas==3.1.1`, `numpy==2.5.5`, `polars==2.2.0`, `pyarrow==26.0.1` | lock               |
| Recursos              | `limitOverride`: 8 vCPU, 8.000.000.000 B de RAM; 1 réplica (`sfo`)                                                                                                                                                                                                                                  | `describe-service` |
| Política de restart   | `ALWAYS`; healthcheck `/health`, 30 s                                                                                                                                                                                                                                                               | `describe-service` |
| Variáveis             | 15 nomes (valores não lidos). `PARSER_CHILD_MEMORY_BYTES` não existe, então o filho roda sem `RLIMIT_AS`                                                                                                                                                                                            | `describe-service` |

## 2. Arquitetura de execução (lida no código de `4f7466ec`)

1. **Fila durável.**
   - `worker.durable_consumer_loop` pede um job à ponte (`claim`) e registra `EXECUTION_INTENT` / `EXECUTION_STARTED`.
   - Baixa a demo e confere tamanho, SHA-256 e magic `PBDEMS2`.
   - Roda o parser e grava o RAW em chunks (`raw_artifact.RawArtifactWriter`) e o HOT.
   - O laço é **serial: um job por vez por processo**, com poll de 5 s e heartbeat de 60 s.
2. **Fronteira de processo** (`parser_isolated.py`).
   - Cada parse roda num **processo filho novo** (`parser_child.py`), em grupo próprio, com `PR_SET_PDEATHSIG`.
   - Timeout ou cancelamento mata o grupo.
   - O filho grava o resultado num arquivo JSON (`json.dump`, `ensure_ascii=False`, `allow_nan=True`); o pai lê com `json.loads`.
3. **Parse** (`parser.parse_demo_file`):
   - `validate_demo_structure`, depois `DemoParser(path)`, que faz **mmap** da demo;
   - `extract_raw_material`:
     - header e `list_updated_fields`;
     - `list_game_events`;
     - **um `parse_event` por evento anunciado**;
     - `parse_player_info`, `parse_ticks` amostrado e auditoria de domínio;
     - `parse_grenades` e estado de round;
   - depois contrato, lados, economia, evidência RAW e trajetórias.
4. **Pós-parse no pai** (`app._parse_durable_request`):
   - `build_hot_payload`;
   - `RawArtifactWriter.write`, que manda os chunks para o Storage pela ponte;
   - limite de 8 MiB no HOT.

**Caminhos de ingestão.** O upload normal (TUS) e a extensão Chrome chegam ao mesmo job `demo_jobs` e à mesma fila. O worker não distingue a origem.

**O que esta missão pode otimizar:** o passo 3 e a escrita do resultado no passo 2. Contratos, ponte, fila, Storage e banco ficam fora.

## 3. Uso real em produção (somente leitura)

| Medida                  | Valor                                                                                                                           | Fonte                       |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| CPU, 7 dias             | média 0,006 vCPU, **pico 3,32 vCPU** de 8                                                                                       | `get-service-metrics` 168 h |
| Memória, 7 dias         | média 0,29 GB, **pico 4,82 GB** de 8                                                                                            | idem                        |
| Jobs, 45 dias           | 28 jobs: 24 `processed`, 4 `blocked_raw_audit` (bloqueio de auditoria, não falha do parser)                                     | `demo_jobs` (agregado)      |
| Duração dos `processed` | média 47,1 s, mediana 36,2 s, máximo 106,8 s                                                                                    | `demo_jobs.duration_ms`     |
| Tamanho das demos       | média 266 MB, máximo 404 MB (`processed`); 416 MB (`blocked_raw_audit`)                                                         | `demo_jobs.file_size`       |
| Jobs simultâneos        | 1 (laço serial, 1 réplica)                                                                                                      | código + config             |
| Logs de parse           | não há `hot_payload_ready` na janela de logs disponível (últimos jobs em 2026-12-08); só `/health`, `/version` e tentativas 401 | `get-logs`                  |

**Falta evidência para:**

- tempo por etapa e RAM por demo em produção (os logs desses jobs saíram da janela);
- taxa de falha por classe de erro (amostra pequena: 28 jobs).

## 4. Cópias do motor no laboratório

| Cópia                                                          | Resultado                                                                                                                                                                            |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `lab/server-parser/engine_a` (esta missão)                     | **25/25 arquivos com SHA-256 igual** ao `services/cs2-demo-parser` de `4f7466ec` (tests/ e docs/ excluídos, como no Dockerfile)                                                      |
| `lab/parser-lab/engine_a/official` (Lab 1.0–3.0, PR #631–#633) | 18/18 blobs iguais aos de `4f7466ec`. Não foi alterada                                                                                                                               |
| Serviço Railway do laboratório                                 | `cs2-pro-parser-lab` / `parser-lab` (`88c937cd…`), ambiente `lab`, 2 vCPU / 4 GB, volume de 2 GB, `sleepApplication: true`, branch `lab/parser-lab-3-0`. Não foi alterado nesta fase |

## 5. Ambiente de medição desta missão

| Ambiente               | Detalhe                                                                                                                                                                                        |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L-CPU (medições A × B) | contêiner Linux do agente, **2 vCPU, 7,8 GiB**, Python **3.12.13** (produção: 3.12.16), as 30 dependências instaladas com `--require-hashes` do lock de produção                               |
| Diferença conhecida    | patch do CPython (3.12.13 × 3.12.16) e 2 vCPU (produção 8). O demoparser2 usa várias threads, então os tempos absolutos daqui não valem para produção; as razões A × B no mesmo ambiente valem |
| Demos                  | 27 da pasta Downloads do dono (112–474 MB) e a demo pública test60 (60,6 MB, SHA `84a1a419…`, commit fixado do demoparser). Inventário em `SERVER_PARSER_LAB_1_BENCHMARKS.md`                  |

As duas demos acima de 400 MB passam do limite de 400 MB por arquivo da transferência. Foram copiadas em 2 partes para `Downloads\_cs2pro_server_parser_lab_tmp\` e remontadas aqui. O SHA-256 remontado é igual ao calculado no computador do dono:

- `5aa76d2e…` (D26, 415,8 MB);
- `0caa7c97…` (D27, 473,7 MB).

As demos não foram enviadas ao GitHub nem à CI.
