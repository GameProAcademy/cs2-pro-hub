# CS2 PRO — Server Parser Lab 1.1 — Resultados da homologação em 8 vCPU (H-2)

**Autorização do dono:** H-2, com a demo pública e as demos privadas **D01, D11, D23, D26 e D27**, só para este serviço isolado.

## Ambiente

| Item | Valor |
| --- | --- |
| Serviço | `parser-homolog` (`4c4158ae-…`), projeto de laboratório `cs2-pro-parser-lab`, ambiente `lab`. **Nunca** o serviço de produção |
| Recursos | 8 vCPU (`cpu.max 800000 100000`), 8 GB (`memory.max 8000000000`), 1 réplica, região `sfo` (a mesma da produção), volume de 5.000 MB (teto do plano Hobby; os 10 GB planejados não eram permitidos) |
| Imagem | commit `2a3cb63d`, digest `sha256:8b0ba7e7…a618541`; base `python:3.12-slim@sha256:191083cd…` + lock de 30 pacotes com `--require-hashes` e `pip check` ok |
| Runtime visto pelo serviço | Python **3.12.16**, fingerprint dos pacotes `0f6d6949…` (igual ao do laboratório), `nproc` 48 (o host) com cota de 8 vCPU |
| Credenciais | só `HOMOLOG_TOKEN` (gerado na criação, guardado no Railway e num arquivo local com permissão 600); **nenhuma** credencial da ponte, do Supabase ou do Storage de produção |
| Código dos motores | A = cópia de `4f7466ec`; B = B1–B6 + P1 + a **primeira** versão de P4 (antes da correção de profundidade da revisão independente). A correção foi provada depois, localmente, em 28/28 demos (`SERVER_PARSER_LAB_1_1_PARENT_EXPERIMENTS.md`) |
| Janela | criado às 05:35 UTC; planos às 05:35 (demo pública), 06:03 (limite de memória) e 06:10–07:45 (privadas); demos apagadas às 07:46 UTC |

**Envio das demos privadas:** cópias do laboratório, nomes trocados por IDs, SHA-256 conferido pelo serviço ao receber:

| Demo | Bytes | SHA-256 conferido no recebimento |
| --- | --- | --- |
| D01.dem | 112.183.291 | `985f5b7884700373…` |
| D11.dem | 247.789.569 | `b5918fe119db47ef…` |
| D23.dem | 382.007.151 | `1d98f8b6d937ddbd…` |
| D26.dem | 415.821.339 | `5aa76d2e988137b6…` |
| D27.dem | 473.748.061 | `0caa7c9744deec10…` |

**Antes desse envio**, a política de rede da sessão bloqueou o domínio até o dono liberá-lo. O primeiro teste depois da liberação ainda deu 403; o seguinte passou.

## 1. Job completo (filho + pai: leitura, `json.loads`, HOT, gravação do RAW com upload simulado)

- **Rodadas:** demo pública com aquecimento + 5 rodadas; D01 e D11 com aquecimento + 3; D23, D26 e D27 com aquecimento + 2.
- **Ordem:** A e B alternados a cada rodada, com horário registrado.
- **Tabela:** mediana das rodadas medidas, sem o aquecimento.

| Demo | MB | Motor | n | Job mediana (s) | mín–máx (s) | CPU filho (s) | CPU pai (s) | Pico filho (MiB) | Pico pai (MiB) | Falhas |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| public-test60 | 60.6 | A | 5 | 55.5 | 51.0–55.6 | 58.6 | 15.0 | 1044 | 499 | 0 |
| public-test60 | 60.6 | B | 5 | 33.7 | 32.7–35.7 | 27.9 | 10.9 | 778 | 499 | 0 |
| D01 | 112.2 | A | 3 | 71.3 | 63.8–77.1 | 98.0 | 17.6 | 1367 | 615 | 0 |
| D01 | 112.2 | B | 3 | 37.0 | 34.5–41.4 | 31.5 | 13.9 | 1015 | 615 | 0 |
| D11 | 247.8 | A | 3 | 157.6 | 156.9–159.1 | 213.3 | 39.1 | 2574 | 1254 | 0 |
| D11 | 247.8 | B | 3 | 82.3 | 76.6–95.2 | 74.2 | 28.8 | 2095 | 1254 | 0 |
| D23 | 382.0 | A | 2 | 246.4 | 241.4–251.3 | 301.4 | 66.8 | 3928 | 2089 | 0 |
| D23 | 382.0 | B | 2 | 126.7 | 124.8–128.7 | 112.7 | 46.0 | 3125 | 2088 | 0 |
| D26 | 415.8 | A | 2 | 266.6 | 265.9–267.3 | 339.8 | 74.9 | 4501 | 2488 | 0 |
| D26 | 415.8 | B | 2 | 143.9 | 143.0–144.9 | 125.5 | 51.3 | 3551 | 2489 | 0 |
| D27 | 473.7 | A | 2 | 349.6 | 347.3–351.9 | 402.9 | 107.3 | 6022 | 3580 | 0 |
| D27 | 473.7 | B | 2 | 172.6 | 169.4–175.8 | 140.0 | 75.2 | 4662 | 3580 | 0 |

| Demo | Job B vs A (mediana) | Saídas do filho, HOT, chunks e raiz RAW idênticos em todas as execuções de A e B (aquecimento incluído) |
| --- | --- | --- |
| public-test60 | -39.3% | sim (12 execuções) |
| D01 | -48.0% | sim (8 execuções) |
| D11 | -47.8% | sim (8 execuções) |
| D23 | -48.6% | sim (6 execuções) |
| D26 | -46.0% | sim (6 execuções) |
| D27 | -50.6% | sim (6 execuções) |

**Leitura:**
- **Tempo:** o job inteiro de B é **39% a 51% mais rápido** que o de A em 8 vCPU.
- **Equivalência:** **46 execuções** em 6 demos, com o mesmo SHA-256 da saída do filho, do HOT, dos chunks e da raiz RAW entre A e B.
- **Velocidade do núcleo:** cada segundo de CPU do Railway rende menos que o do contêiner de laboratório (público, A: 58,6 s de CPU do filho contra ~36 s locais). Os tempos absolutos só valem para o Railway.
- **Pico de memória:**
  - filho: −18,6% a −25,7% (por exemplo D23: 3.928 → 3.125 MiB; D27: 6.022 → 4.662 MiB);
  - pai: igual em A e B, porque P1/P4 não mudam memória.

## 2. Concorrência e limite de memória (8 GB)

| Demo | Motor | Jobs | Makespan (s) | Demos/h | Tempo por job (s) | Pico por job (MiB) | Soma dos picos (MiB) | Todos ok | Saídas idênticas |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| public-test60 | B | 1 | 23.07 | 156.1 | 23–23 | 761–761 | 761 | sim | sim |
| public-test60 | B | 2 | 27.89 | 258.2 | 26–27 | 768–771 | 1538 | sim | sim |
| public-test60 | B | 4 | 32.94 | 437.2 | 30–32 | 752–779 | 3082 | sim | sim |
| public-test60 | A | 1 | 41.74 | 86.2 | 41–41 | 1046–1046 | 1046 | sim | sim |
| public-test60 | A | 2 | 42.12 | 170.9 | 41–42 | 1034–1073 | 2106 | sim | sim |
| public-test60 | A | 4 | 55.68 | 258.6 | 53–55 | 1045–1057 | 4202 | sim | sim |
| public-test60 | B | 8 | 44.58 | 646.0 | 35–43 | 758–805 | 6221 | sim | sim |
| public-test60 | A | 8 | 88.2 | 326.5 | 82–88 | 1022–1065 | 8352 | sim | sim |
| D23 | B | 2 | 89.95 | 80.0 | 88–89 | 3106–3134 | 6240 | sim | sim |
| D23 | A | 2 | 197.91 | 36.4 | 188–197 | 3909–3943 | 7852 | sim | sim |

**Leitura:**
- **Escala:** em 8 vCPU a vazão cresce com jobs simultâneos. Não era assim em 2 vCPU.
- **Sem OOM:** nenhum job foi morto por falta de memória, nem com 8 jobs da demo pública em A (picos somados 8.352 MiB, mas não simultâneos) nem com 2 jobs de D23 em A (7.852 MiB somados).
- **Pico do serviço:** a métrica do Railway marcou **6,92 GB** de pico de memória na janela.
- **Margem em produção:** 2 jobs simultâneos de demos grandes com A ficam a menos de 1 GB do limite. Com B (6.240 MiB) a margem é maior.

## 3. Falhas (12 cenários pela fronteira de produção, demo pública)

| Cenário | A | B | Mesmo desfecho |
| --- | --- | --- | --- |
| valid | result (45.52 s) | result (28.3 s) | sim |
| empty | CorruptedDemoError (1.02 s) | CorruptedDemoError (0.77 s) | sim |
| magic_only | CorruptedDemoError (0.92 s) | CorruptedDemoError (1.07 s) | sim |
| random_with_magic | CorruptedDemoError (0.88 s) | CorruptedDemoError (0.88 s) | sim |
| not_a_demo_zip | CorruptedDemoError (0.97 s) | CorruptedDemoError (0.67 s) | sim |
| truncated_50pct | CorruptedDemoError (0.79 s) | CorruptedDemoError (1.04 s) | sim |
| truncated_tail_4k | CorruptedDemoError (0.82 s) | CorruptedDemoError (1.22 s) | sim |
| bitflips_64 | CorruptedDemoError (0.93 s) | CorruptedDemoError (1.03 s) | sim |
| memory_limit_300MiB | WorkerError PARSER_ERROR/PARSER_FAILURE (143.36 s) | WorkerError PARSER_ERROR/PARSER_FAILURE (17.76 s) | sim |
| timeout_3s | WorkerError PARSE_TIMEOUT/RESOURCE_EXHAUSTED (3.07 s) | WorkerError PARSE_TIMEOUT/RESOURCE_EXHAUSTED (3.04 s) | sim |
| child_killed_5s | WorkerError PARSER_ERROR/RESOURCE_EXHAUSTED (5.09 s) | WorkerError PARSER_ERROR/RESOURCE_EXHAUSTED (5.1 s) | sim |
| valid_repeat | result (51.18 s) | result (29.08 s) | sim |

**12/12** com o mesmo desfecho, sem processos órfãos.

**Observação:** com limite de memória de 300 MiB (`RLIMIT_AS`), A leva **143 s** para falhar no Railway e B 18 s (local: ~2 s). Sob falta de memória, o caminho original insiste evento a evento. É um comportamento existente de A, e o timeout de produção é de 240 s.

## 4. Consumo e custo real

| Medida | Valor |
| --- | --- |
| CPU (métrica Railway, janela de 3 h) | média 1,02 vCPU, máximo 7,57 |
| Memória | média 2,09 GB, máximo 6,92 GB |
| Rede | entrada de 1,65 GB (as demos enviadas), saída de 0,009 GB |
| Disco do volume | máximo 2,52 GB |
| Uso da conta (`get-bill`) | US$ 2,39 antes da criação → **US$ 2,58** depois dos testes (+US$ 0,19, incluindo ~2,5 h do uso normal da produção) |
| Estimativa do serviço (preços de tabela × médias × 132 min) | ≈ US$ 0,06 de CPU + US$ 0,06 de memória + volume desprezível ≈ **US$ 0,13** |
| Fatura | **US$ 5,00, inalterada** (o uso continua dentro dos US$ 5 incluídos no plano Hobby) |
| Teto autorizado | US$ 1,50 em 4 h; usado ≈ 9% |

## 5. Encerramento

| Passo | Situação | Evidência |
| --- | --- | --- |
| Demos apagadas do volume | **feito**, 07:46 UTC | harness: `delete_demos removed_files=12 left=[]` (6 demos + 6 arquivos de hash) |
| Exclusão do serviço e do volume | **pendente**: a aprovação da exclusão no Railway foi recusada no prompt. Nada foi apagado e não tentei de novo sem nova confirmação do dono | `SERVER_PARSER_LAB_1_1_FINAL_REPORT.md` |
