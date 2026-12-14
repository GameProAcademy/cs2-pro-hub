# CS2 PRO — Server Parser Lab 1.0 — Fase 11: equivalência A × B

## Método

- **Critério de equivalência:** o arquivo que o processo filho entrega ao worker deve ser idêntico **byte a byte** entre A e B.
  - É o `{"ok": true, "result": ...}` escrito por `parser_child.run`.
  - Todo o resto do worker lê só esse arquivo.
  - Bytes idênticos implicam HOT, RAW, digests forenses, catálogo de capacidades, eventos, rounds, kills, granadas, economia e posições idênticos.
  - Não há comparação "por tolerância".
- **Mesmo arquivo nos dois motores:** o SHA-256 da demo é conferido antes de cada execução (`tools/run_engine.py`).
- **Ambiente:**
  - mesmo interpretador: venv com Python 3.12.13 e o lock de produção instalado com `--require-hashes`;
  - mesma máquina (contêiner, 2 vCPU, 7,8 GiB);
  - execuções em sequência, nunca simultâneas.
- **Motor B com verificação sombra** (`LAB_VERIFY_RECORDS=1`, `tools/verify_records.py`). Cada caminho rápido é checado contra o caminho original durante a própria execução:
  - cada lista de registros rápida (B5/B6) contra `DataFrame.to_dict("records")`, com tipos, NaN e −0.0;
  - cada evento ausente do lote (B1b) contra uma chamada real `parse_event`, que precisa devolver `[]`;
  - opcionalmente (`LAB_VERIFY_BATCH=1`), cada frame devolvido pelo lote (B1) contra uma chamada real `parse_event(nome)`: mesma ordem de colunas, mesmos dtypes e mesmos registros. Custa uma passada extra por evento, por isso foi usado num subconjunto de demos (seção "Rodada final").
  - **Correção após a revisão independente:** nas rodadas 1 e 2, a falha da verificação era um `AssertionError`. No caminho evento a evento, esse erro podia ser engolido pelo `except Exception` do parser e virar "evento indisponível". Nesse caso a saída mudaria e a comparação de SHA-256 pegaria a diferença, mas o processo não abortaria. Agora a falha é `ShadowMismatch` (subclasse de `SystemExit`), que nenhum `except Exception` captura.
- **Motor A não foi alterado** (cópia byte a byte de `4f7466ec`; ver AUDIT).
- **Ferramenta:** `tools/equivalence_run.py`. Resultados brutos em JSONL fora do repositório, com as demos do dono.

## Resultado: 28 de 28 demos com saída idêntica — rodado três vezes

1. **Rodada completa A × B** (`tools/equivalence_run.py`), com o motor B ainda em B1–B5: A e B executados em cada demo e os arquivos comparados com `cmp`. A tabela abaixo é desta rodada.
2. **Rodada do motor B final (B1–B6)** (`tools/equivalence_b_only.py`). A mudança B6 só altera B, e A não mudou e é determinístico: todas as rodadas do benchmark dão um único SHA-256 por demo. Por isso só B foi reexecutado, com verificação sombra, e o SHA-256 da saída foi comparado com o de A da rodada 1.
   - Resultado: **28/28 EQUIVALENT**.
   - Verificação sombra em 27 demos: 1.457 frames, 51.144.767 linhas, 16 eventos vazios, 0 diferenças.
   - A demo de 473,7 MB foi rodada sem verificação sombra, pelo mesmo limite de memória explicado na nota 1. Saída `e72ae8f140aa…`, igual a A.
3. **Rodada final, depois das correções da revisão independente** (MAJOR-1: `try` na conversão dos frames do lote; MAJOR-2: trava de versões das dependências; verificação sombra que não pode ser engolida):
   - **28/28 EQUIVALENT** (`equivalence_final.jsonl`), com verificação sombra em 27 demos: 1.457 frames, 51.144.767 linhas, 16 eventos vazios, 0 diferenças;
   - na demo de 473,7 MB, registro completo da execução (exit 0, SHA-256 da demo conferido, saída `e72ae8f140aa…` = A, pico 4.633 MiB). Isso substitui a linha escrita à mão da rodada 1, apontada como evidência fraca pela revisão.
   - **Frames do lote contra `parse_event` real** (`LAB_VERIFY_BATCH=1`) em 4 demos:

     | Demo          | Frames do lote conferidos | Saída = A   |
     | ------------- | ------------------------- | ----------- |
     | public-test60 | 45                        | `4de85ca5…` |
     | D01 (112 MB)  | 43                        | `569d9e5a…` |
     | D11 (248 MB)  | 47                        | `dfe6f1c6…` |
     | D23 (382 MB)  | 39                        | `362f0f75…` |

     Total: 174 frames, mesma ordem de colunas, mesmos dtypes e mesmos registros. A revisão independente também conferiu 45/45 em public-test60 por conta própria.

| Demo              | MB    | SHA-256 da demo | Veredito                                        | SHA-256 da saída (A = B) | Frames checados (B5) | Linhas checadas | Eventos vazios checados (B1b) |
| ----------------- | ----- | --------------- | ----------------------------------------------- | ------------------------ | -------------------- | --------------- | ----------------------------- |
| public-test60.dem | 60.6  | `84a1a4191302`  | EQUIVALENT                                      | `4de85ca5ef9e`           | 52                   | 552116          | 0                             |
| D01               | 112.2 | `985f5b788470`  | EQUIVALENT                                      | `569d9e5a63a0`           | 49                   | 717601          | 1                             |
| D02               | 148.7 | `1742c5fc8d8e`  | EQUIVALENT                                      | `47ba25ec9915`           | 56                   | 941864          | 1                             |
| D03               | 150.9 | `f87fa5dfad11`  | EQUIVALENT                                      | `6ffce2dbf504`           | 57                   | 929133          | 1                             |
| D04               | 186.6 | `484af2ec8203`  | EQUIVALENT                                      | `0b8965eeffc1`           | 53                   | 1358780         | 0                             |
| D05               | 191.5 | `9deab19a5ee2`  | EQUIVALENT                                      | `7bd6fc42b2ac`           | 55                   | 1228977         | 0                             |
| D06               | 193.2 | `1e8906229a77`  | EQUIVALENT                                      | `dff8fa5e2d4b`           | 52                   | 1471428         | 1                             |
| D07               | 196.7 | `a462e5c0f745`  | EQUIVALENT                                      | `f18573adc415`           | 56                   | 1214179         | 1                             |
| D08               | 219.5 | `08a6007d0c40`  | EQUIVALENT                                      | `f84fcd29ed7d`           | 53                   | 1557223         | 0                             |
| D09               | 228.8 | `0b3bf61ada73`  | EQUIVALENT                                      | `4708a59e5a16`           | 56                   | 1576607         | 0                             |
| D10               | 247.5 | `a999bc74df7d`  | EQUIVALENT                                      | `3dbef2b18b71`           | 54                   | 1620705         | 1                             |
| D11               | 247.8 | `b5918fe119db`  | EQUIVALENT                                      | `dfe6f1c60c51`           | 55                   | 1668329         | 0                             |
| D12               | 252.7 | `907801d8fff8`  | EQUIVALENT                                      | `3c0502e506fa`           | 56                   | 1695834         | 0                             |
| D13               | 266.5 | `a52b3f2c5d50`  | EQUIVALENT                                      | `4657685aa967`           | 55                   | 1946194         | 1                             |
| D14               | 276.6 | `3f9e38135376`  | EQUIVALENT                                      | `e9b716d1d737`           | 55                   | 2302321         | 1                             |
| D15               | 288.0 | `fc94e117a582`  | EQUIVALENT                                      | `2291aa095d06`           | 55                   | 1874893         | 1                             |
| D16               | 303.9 | `c62881ee16fd`  | EQUIVALENT                                      | `e812524d8dd4`           | 53                   | 2080458         | 1                             |
| D17               | 305.7 | `ec9d4c92a1f8`  | EQUIVALENT                                      | `24e80bcc77bc`           | 54                   | 2017822         | 1                             |
| D18               | 311.0 | `1c2710967417`  | EQUIVALENT                                      | `aaa0b78d7263`           | 48                   | 2341740         | 0                             |
| D19               | 313.4 | `ecd5f9656495`  | EQUIVALENT                                      | `9bac887b7656`           | 57                   | 1930979         | 1                             |
| D20               | 362.2 | `8425f49ce38f`  | EQUIVALENT                                      | `de1e366f8f2c`           | 55                   | 2136760         | 1                             |
| D21               | 365.2 | `64f8ed88432e`  | EQUIVALENT                                      | `4be64d13b7fc`           | 54                   | 2799728         | 0                             |
| D22               | 371.0 | `02355a6e974f`  | EQUIVALENT                                      | `4ef095c239b7`           | 58                   | 3377105         | 1                             |
| D23               | 382.0 | `1d98f8b6d937`  | EQUIVALENT                                      | `362f0f75ddf5`           | 47                   | 2854079         | 0                             |
| D24               | 383.1 | `8edc35380a45`  | EQUIVALENT                                      | `7a99afa2ae45`           | 56                   | 2635891         | 1                             |
| D25               | 390.8 | `1ef9baebd969`  | EQUIVALENT                                      | `9872be00f84a`           | 58                   | 2904930         | 1                             |
| D26               | 415.8 | `5aa76d2e9881`  | EQUIVALENT                                      | `b783479b2cc9`           | 48                   | 3409091         | 0                             |
| D27               | 473.7 | `0caa7c9744de`  | **EQUIVALENT, sem verificação sombra** (nota 1) | `e72ae8f140aa`           | —                    | —               | —                             |

Totais com verificação sombra: 27 demos, 1.457 frames e 51.144.767 linhas comparadas com o caminho original, e 16 eventos vazios conferidos contra `parse_event` real. Nenhuma diferença.

**Nota 1 — demo de 473,7 MB:**

- A execução de B _com_ verificação sombra foi morta por falta de memória: chegou a 6,1 GB, e o contêiner tem limite de 8 GB.
  - A verificação mantém uma segunda cópia dos registros, e o motor A sozinho chega a 6,09 GB nessa demo.
  - Isso é custo da ferramenta de verificação, que não existe em produção.
  - A execução normal de B (sem verificação) chegou a 4,77 GB.
- B sem verificação: saída idêntica byte a byte (`cmp`), SHA-256 `e72ae8f140aac7a4…` em A e B.
- **Evidência que falta:** a verificação sombra registro a registro nessa demo específica. A igualdade da saída final está comprovada.

**Nota 2 — falso alarme investigado:**

- Na primeira reexecução manual da demo de 473,7 MB, B foi rodado com o `python3` do sistema (3.13), não com o venv do laboratório.
- A saída diferiu só no campo `installed_runtime_surface.module_path` (o caminho do pacote instalado).
- Reexecutado com o mesmo venv de A, o resultado foi byte a byte idêntico.
- Conclusão: o catálogo de capacidades registra o ambiente. A e B só são comparáveis no mesmo interpretador, como foram todos os números deste documento.

## Verificações adicionais

| Verificação                                                                                                                                        | Resultado                                                                                                         |
| -------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| **Fallback do lote** (`tools/fallback_check.py`): `parse_events` forçado a falhar em B, o que obriga todos os eventos a voltar ao caminho original | byte a byte idêntico a A (public-test60)                                                                          |
| Escrita em stream (B3): 200 estruturas aleatórias contra `json.dump`                                                                               | 0 diferenças                                                                                                      |
| Hash em stream (B4): 47 casos contra `json.dumps` + SHA-256, incluindo o tipo de erro em valores inválidos                                         | 0 diferenças                                                                                                      |
| Determinismo: rodadas repetidas do benchmark gravam o SHA-256 de cada saída                                                                        | 8 demos × (aquecimento + 3 ou 5 rodadas) × A e B: **1 SHA-256 por demo** (`SERVER_PARSER_LAB_1_BENCHMARKS.md`)    |
| B5/B6 contra `to_dict` (`tools/test_fast_records.py`): 300 frames aleatórios com −0.0, NaN, ±inf, uint64 enorme, strings ausentes e coluna object  | 0 diferenças. **Teste de mutação:** remover a proteção do zero produz 61 diferenças, então o teste detecta o erro |
| Falhas (12 cenários pela fronteira de produção)                                                                                                    | mesmo resultado em A e B (`SERVER_PARSER_LAB_1_RESILIENCE.md`)                                                    |

## Testes de regressão no repositório

Estão em `lab/server-parser/tools/`:

- `test_stream_writer.py`;
- `test_stream_digest.py`;
- `verify_records.py`, a verificação sombra;
- `fallback_check.py`;
- `test_fast_records.py`;
- `equivalence_run.py`;
- `equivalence_b_only.py`.

Não entram no CI público porque dependem das demos do dono, que não podem sair do ambiente local. Os testes de stream e `test_fast_records.py` não usam demo e podem rodar em qualquer lugar.
