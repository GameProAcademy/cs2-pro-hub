# CS2 PRO — Server Parser Lab 1.1 — Worker, fila e recuperação (execução real do worker contra ponte simulada)

## O que foi executado (e o que **não** foi)

- **Real:** o código do worker de cada motor, sem nenhuma alteração. É iniciado como em produção (`python -m uvicorn app:app`), e o laço durável (`worker.durable_consumer_loop`) faz:
  - o claim;
  - o registro H3E91;
  - o download HTTPS;
  - o parse no processo filho;
  - a gravação do RAW em chunks, com upload e verificação;
  - o heartbeat, o `complete` e o `fail`.
- **Simulado:** o lado da plataforma, em `lab/server-parser/tools/mock_bridge.py`. É um servidor HTTPS local que imita, de forma simplificada:
  - a ponte (`/api/public/pipeline-worker/$action`);
  - a fila (lease com visibilidade, heartbeat estendendo o lease, reentrega quando o lease expira, nova dispatch na reconciliação);
  - o Storage dos chunks;
  - o ledger H3E91 (`INSERTED`, depois `IDEMPOTENT_REPLAY`).

  **Não é a PGMQ, nem o Supabase, nem a ponte de produção.**
- **Não foram executados:** o upload normal, a extensão Chrome, a PGMQ real e o `processJob` do app. Ver o final deste documento.

Ferramenta: `lab/server-parser/tools/worker_queue_sim.py` (demo pública `public-test60`, uma cópia truncada dela como demo corrompida, e certificado local).

## Resultados (contêiner de 2 vCPU)

| Cenário | Motor A | Motor B | A = B |
| --- | --- | --- | --- |
| **Normal:** demo válida + demo corrompida | válida → `processed` (attempt 0), 1 `complete` aceito, 29 chunks; corrompida → `failed` `CORRUPTED_DEMO`. Ledger: INTENT, STARTED, FINISHED(PARSE_SUCCEEDED) / INTENT, STARTED, FAILED(CORRUPTED_DEMO). 48,6 s | idem, 25,4 s | **sim**: HOT `05dc3dbc…`, RAW root `acc11a71…`, os 29 chunks armazenados com o mesmo SHA-256 (`5a55318c…`) |
| **Queda do worker:** SIGKILL do grupo de processos (worker + filho) 6 s depois de `EXECUTION_STARTED`, e reinício | o lease expira, a mensagem volta, o INTENT repetido recebe `IDEMPOTENT_REPLAY`, o worker reconcilia **sem rodar o parser**, uma nova dispatch (attempt 1) é processada; **1 `complete` aceito**, 3 claims, 1 reconciliação | idem | **sim** |
| **Cancelamento na persistência:** o heartbeat final responde `cancelled=true` | nenhum `complete`; ledger `EXECUTION_FAILED(LEASE_REJECTED)` | idem | **sim** |

**Conclusão:** no caminho do worker, o motor B se comporta como o A em sucesso, falha da demo, queda com reentrega e cancelamento.

Dois pontos dessa conclusão não vêm do motor B:
- **Sem duplicidade:** cada demo válida termina com exatamente um `complete` aceito. Isso vem do próprio protocolo de execução (H3E91 + reconciliação), que o motor B não muda.
- **Erro de configuração na simulação, e o worker fechou em segurança:** na primeira tentativa, respondi `DUPLICATE` em vez de `IDEMPOTENT_REPLAY`. O worker **recusou** rodar o parser (`H3E91_RECORDING_INVALID_RESPONSE`) e não processou nada.

## Upload normal, extensão Chrome, PGMQ real e `processJob`: o que falta

| Integração | Situação | Por quê | O que destrava |
| --- | --- | --- | --- |
| Upload normal (TUS → Storage → `enqueue_demo_job`) | **BLOCKED** | precisa de um app + Supabase (Auth, Storage, PGMQ) apontando para um worker B; não há staging, e a produção é proibida nesta missão | um ambiente de staging do app (outro projeto Supabase/Lovable), ou uma janela controlada em produção depois da promoção, com uma demo pequena |
| Extensão Chrome | **BLOCKED** | a extensão só pede à aba do CS2 PRO que importe; o envio é o mesmo upload normal | idem |
| PGMQ real (claim/heartbeat/finalize/reconcile em SQL) | **NOT TESTED** contra o banco | o protocolo foi conferido no código e na migration `20261011120000` (`pgmq.read` com visibilidade, `set_vt`); a simulação reproduz a semântica, mas não é o Postgres | um Supabase local (precisa de Docker com daemon; este ambiente tem o cliente `docker`, sem daemon) ou staging |
| `processJob` (normalização, CANONICAL, métricas) | **NOT TESTED** com B | é código do app, que recebe o HOT e o RAW; HOT e RAW de B são idênticos aos de A (byte a byte nas 28 demos, pelo pai) | o mesmo staging; ou rodar `normalizeParserOutput` + `computeMetrics` em Node sobre o HOT. Com o HOT igual, o resultado é o mesmo por construção |

Nenhum desses itens foi simulado como se fosse um teste real.
