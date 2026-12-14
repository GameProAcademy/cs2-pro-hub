# CS2 PRO — Server Parser Lab 1.0 — Fase 9: throughput da fila

Escopo: auditoria e modelo. A PGMQ e a ponte **não foram alteradas**, como a missão proíbe.

## Fatos (código e produção)

| Item          | Valor                                                                                    | Fonte                                          |
| ------------- | ---------------------------------------------------------------------------------------- | ---------------------------------------------- |
| Consumidor    | 1 laço serial por processo, 1 réplica                                                    | `worker.py` linhas 73–237; Railway (1 réplica) |
| Poll ocioso   | 5 s                                                                                      | `settings.py` linha 87                         |
| Heartbeat     | 60 s durante o parse                                                                     | `settings.py` linha 88                         |
| Acesso à fila | indireto, via ponte (`claim` / `heartbeat` / `complete`); o worker não chama `pgmq.read` | `worker.py` linha 80                           |
| Volume real   | 28 jobs em 45 dias                                                                       | `SERVER_PARSER_LAB_1_AUDIT.md`                 |

## Throughput máximo de uma réplica serial

O throughput é ≈ 1 / (tempo médio do job). O tempo do job é a soma de download, parse e persistência.

| Motor | Tempo de parse usado no modelo                            | Jobs/hora por réplica (só parse)          |
| ----- | --------------------------------------------------------- | ----------------------------------------- |
| A     | 36,2 s (p50 de produção, 8 vCPU)                          | ≈ 99                                      |
| B     | p50 × (tempo B / tempo A medido no lab, mediana por demo) | ver `SERVER_PARSER_LAB_1_FINAL_REPORT.md` |

**Hipótese (não medida em produção):** a razão B/A medida em 2 vCPU vale também em 8 vCPU.

- O demoparser2 usa várias threads.
- Por isso o ganho de B1 (menos passadas) deve se manter, mas o valor exato em 8 vCPU não foi medido.

## Técnicas PGMQ pesquisadas (não aplicadas)

- `read(queue, vt, qty>1)`: leitura em lote.
- `read_with_poll`: long-poll em vez de sleep.
- `set_vt`: estender a visibilidade em vez de heartbeat próprio.

Todas exigem mudar a ponte ou a PGMQ, o que está fora do escopo. Com o volume atual (menos de 1 job por hora), o poll de 5 s não é gargalo: no pior caso, acrescenta até 5 s de espera por job.
