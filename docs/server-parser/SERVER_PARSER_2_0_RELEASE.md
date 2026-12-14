# CS2 PRO — Server Parser 2.0 (motor B no parser oficial)

**Missão:** Server Parser 2.0 (autorização do dono, 2026-12-14). **PR de integração:** #636. **Laboratório:** #635 (Lab 1.0/1.1).

**Procedimento de release:** o R5.8.x de `docs/WORKER_DEPLOYMENT_RUNBOOK.md`:
1. merge sem deploy;
2. variáveis com deploy pulado;
3. um único deployment;
4. re-pin;
5. valores do app;
6. attestation;
7. validação.

## 1. Arquitetura (inalterada)

`.dem` → upload TUS → Storage privado → job → PGMQ → worker Railway (`cs2-demo-parser`, 1 réplica, 8 vCPU / 8 GB) → processo filho isolado (demoparser2) → RAW em chunks → HOT → app (CANONICAL, Metrics Engine) → dashboard.

Nenhum componente foi trocado. O motor B muda só o código **dentro** do filho e a gravação do RAW no pai. Não mudam:
- contratos;
- formatos;
- `adapter.py`, `worker.py`, `settings.py`;
- a fila;
- a ponte.

## 2. O que entra em produção

| Otimização | Arquivo | O que faz | Prova de equivalência |
| --- | --- | --- | --- |
| B1 | `parser.py` | eventos simples em lote (`parse_events`); erro comum → caminho original evento a evento; falha de processo propaga | 28/28 demos; testes de falha |
| B2 | `raw_evidence.py` | cobertura de campos e faixa de ticks em uma passagem | 28/28; teste contra o `raw_evidence.py` de 4f7466ec |
| B3 | `parser_child.py` | escrita do resultado em blocos com o encoder C | 28/28; teste contra `json.dump` |
| B4 | `forensic_audit.py`, `raw_evidence.py` | SHA-256 forense em streaming | 28/28; teste contra o digest original |
| B5/B6 | `parser.py` | registros coluna a coluna, strings e números iguais compartilhados | 28/28; teste contra `to_dict` |
| P1 | `raw_artifact.py` | não comprime de novo cada linha abaixo do teto provado do zlib | 28/28 (RAW, chunks, manifesto, raiz); teste do teto |
| P4 | `raw_artifact.py` | registro plano serializado direto | 28/28; teste contra o `raw_artifact.py` de 4f7466ec (inclui aninhamento até 6.000 níveis) |
| Lock | `Dockerfile`, `requirements.lock.txt` | 30 distribuições com sha256, base por digest, verificação do ambiente instalado | lock = conjunto do build de produção `c372485e` (PR #619) |

**Trava de versões:** B1/B5/B6 só ligam com demoparser2 0.42.2, pandas 3.1.1 e numpy 2.5.5. Com qualquer outra versão, o código volta ao caminho original. O lock garante essas versões.

**Rejeitado:** P5 (transporte ASCII filho→pai). Reduz 17–20% a memória do pai com HOT/RAW idênticos em 28/28, mas diverge no caminho de erro com surrogate isolado: A falha e P5 seguiria. Fica fora até essa divergência ser resolvida e provada.

## 3. Build reproduzível

Base: `python:3.12-slim@sha256:191083cd…51b4b` (Python 3.12.16).

O `pip install --no-cache-dir --no-deps --require-hashes -r requirements.lock.txt` é seguido de `pip check` e de uma verificação que falha o build se:
- faltar uma distribuição;
- sobrar uma distribuição;
- uma versão divergir do lock;
- `requirements.txt` fixar algo diferente do lock.

**Testes negativos locais:**
- pandas 3.1.2 no lock → falha em `pandas`;
- pacote extra → falha;
- ambiente vazio → falha.

**CI com o mesmo lock:** suítes do parser, F553 (agora em CPython 3.12) e queue probe.

**Achado:** antes deste PR, o F553 rodava o worker em Python 3.14 do runner ubuntu-26.04, com versões resolvidas na hora.

## 4. Revisão independente (agente separado, sem ver o desenvolvimento)

| Achado | Severidade | Tratamento |
| --- | --- | --- |
| `docs/reference/parser_field_catalog.json` fixa o blob de `raw_evidence.py`; gate "Release governance tests" vermelho | MAJOR (CI) | regenerado; só `source_blob` e `digest` mudam, nenhum campo muda de classe |
| B2 converte todos os ticks antes; tick > 1e308 dá `OverflowError` onde o original não dava | MINOR | inalcançável (ticks do demoparser2 são int32); documentado no teste |
| B3: dado circular dá `RecursionError` em vez de `ValueError`; aninhamento máximo 992 → 990/991 | MINOR | as duas viram `INVALID_OUTPUT`; saída do parser não é circular nem tão profunda |
| B2 e o fallback de B1 sem teste que pegue regressão | MINOR | B2: teste novo (mutantes pegos); fallback B1: provado no laboratório (`records_error_check.py`), sem teste unitário no worker |
| docstrings citam ferramentas do laboratório | MINOR | mantido para não alterar os arquivos homologados |

O revisor também comparou 3 demos reais ponta a ponta (bytes idênticos, parse −62% a −67%) e conferiu os 30 hashes do lock contra o PyPI.

## 5. Revisão do parser e partidas antigas

A nova revisão é `git:<commit de merge do #636>`:
- **Partidas antigas** continuam com `parser_revision = git:4f7466ec…`. Nada é apagado nem reprocessado automaticamente.
- **`parserUpgradeRequired`** passa a indicar que foram processadas por uma versão anterior. Um reprocessamento pedido pelo jogador vira uma tentativa nova (upload, job e RAW novos), sem apagar a antiga. É o comportamento D24 das releases R5.8.16 → R5.8.32.
- **Conteúdo:** como B produz bytes idênticos, uma partida antiga reprocessada teria o mesmo conteúdo. Só a revisão registrada muda.


## 6. Homologação final (código final, lock final, 8 vCPU / 8 GB, região sfo)

**Serviço de laboratório `parser-homolog`, janela 2, 2026-12-14 15:54–19:25 UTC:**
- imagem do lab em `cd4cc8bb`; motor B idêntico byte a byte aos 24 arquivos do #636;
- mesma base e mesmo lock;
- runtime observado: Python 3.12.16, fingerprint `0f6d6949…` (30 pacotes).

**Demos:** a pública e as privadas D01, D11, D23, D26 e D27, que o dono autorizou só para esse serviço. O SHA-256 foi conferido no envio, e as demos foram apagadas no fim (`removed_files=12`, `left=[]`).

**Medição:** job completo do worker, com filho, pai (leitura, `json.loads`, HOT) e gravação do RAW com upload simulado. A e B rodam alternados; a tabela traz a mediana das rodadas medidas, sem a de aquecimento.

| Demo | MB | Motor | n | Job mediana (s) | mín–máx (s) | CPU filho (s) | CPU pai (s) | Pico filho (MiB) | Pico pai (MiB) | Falhas |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| public-test60 | 60.6 | A | 5 | 50.1 | 48.5–59.2 | 56.4 | 14.1 | 1047 | 499 | 0 |
| public-test60 | 60.6 | B | 5 | 33.3 | 28.5–43.1 | 27.1 | 11.6 | 775 | 499 | 0 |
| D01 | 112.2 | A | 3 | 57.0 | 54.4–57.7 | 92.2 | 16.9 | 1356 | 616 | 0 |
| D01 | 112.2 | B | 3 | 29.4 | 28.8–30.1 | 29.2 | 13.8 | 1033 | 615 | 0 |
| D11 | 247.8 | A | 3 | 133.2 | 120.1–157.3 | 206.8 | 35.4 | 2597 | 1254 | 0 |
| D11 | 247.8 | B | 3 | 67.2 | 67.1–69.4 | 67.6 | 27.8 | 2134 | 1253 | 0 |
| D23 | 382.0 | A | 2 | 205.4 | 193.5–217.2 | 274.2 | 63.1 | 3958 | 2088 | 0 |
| D23 | 382.0 | B | 2 | 118.2 | 111.3–125.1 | 109.3 | 49.0 | 3123 | 2088 | 0 |
| D26 | 415.8 | A | 2 | 242.0 | 236.3–247.7 | 321.0 | 75.0 | 4521 | 2488 | 0 |
| D26 | 415.8 | B | 2 | 130.2 | 128.2–132.2 | 118.5 | 56.7 | 3562 | 2488 | 0 |
| D27 | 473.7 | A | 2 | 331.6 | 326.7–336.5 | 389.8 | 109.4 | 6069 | 3580 | 0 |
| D27 | 473.7 | B | 2 | 172.1 | 165.5–178.7 | 138.2 | 79.7 | 4664 | 3579 | 0 |

| Demo | Job B vs A (mediana) | Saídas do filho, HOT, chunks e raiz RAW idênticos em todas as execuções de A e B (aquecimento incluído) |
| --- | --- | --- |
| public-test60 | -33.5% | sim (12 execuções) |
| D01 | -48.5% | sim (8 execuções) |
| D11 | -49.6% | sim (8 execuções) |
| D23 | -42.4% | sim (6 execuções) |
| D26 | -46.2% | sim (6 execuções) |
| D27 | -48.1% | sim (6 execuções) |

**Equivalência:**
- 46/46 execuções;
- uma única tupla (saída do filho, HOT, chunks RAW, raiz RAW) por demo, igual entre A e B;
- igual também à homologação H-2 da manhã.

**Falhas:** 12/12 cenários com o mesmo desfecho em A e B:
- válida;
- vazia;
- só o magic;
- aleatória;
- zip;
- truncada a 50%;
- cauda truncada;
- 64 bit flips;
- limite de memória de 300 MiB;
- timeout de 3 s;
- filho morto;
- repetição.

## 7. Capacidade e concorrência adotada

Concorrência no mesmo contêiner (8 vCPU / 8 GB, processos independentes):

| Cenário | B | A |
| --- | --- | --- |
| Pública × 1 / 2 / 4 / 8 jobs | 140 / 259 / 473 / 704 demos/h; soma dos picos com 8 jobs: 6.197 MiB | 87 / 137 / 214 / 394 demos/h; com 8 jobs: 8.350 MiB |
| D23 × 2 | 107 demos/h; 6.270 MiB; ok | 46 demos/h; 7.787 MiB; ok |
| D27 × 2 | **falhou** (`all_ok=false`; picos de 4.403 + 4.168 MiB, mais o pai de ~3,6 GB por job) | não executado |

**Decisão: 1 job por réplica**, como hoje.
- **Por que não 2:** demos grandes ultrapassam 8 GB, porque o pai mantém até ~3,6 GB por job (D27) e o worker é um único processo com laço serial. Dois jobs grandes no mesmo contêiner perderiam os dois.
- **O que ganha mesmo assim:** cada job fica ~45% mais curto, então a espera na fila também cai, sem custo nem risco novo.
- **Quando revisitar:** 2 jobs só com admissão por tamanho de demo e com o P5 (pai −17 a −20%), numa missão própria.

**Linha de base da produção (motor A, `demo_jobs`, jobs recentes):**
- execução de 110–249 s para demos de 177–386 MiB;
- até 18 min de espera quando três demos chegam juntas.
