# CS2 PRO — Server Parser Lab 1.0 — Fase 12: resiliência

## Método

- **Ferramenta:** `lab/server-parser/tools/resilience.py`.
- **Caminho testado:** cada cenário passa pela **fronteira real de produção** de cada motor, `parser_isolated.parse_demo_file_isolated`. É o processo filho com timeout, limite de memória, `PR_SET_PDEATHSIG` e classificação de falhas.
- **O que é registrado:** o que o worker veria.
  - Resultado: SHA-256 do resultado.
  - Exceção: classe, código de erro e classe de falha.
- **Processos órfãos:** depois de cada execução, conta-se os processos `parser_child` que sobraram.
- **Insumos:**
  - Gerados no contêiner a partir de uma **cópia** de `public-test60.dem`, que é uma demo pública.
  - Os originais do dono não foram truncados nem modificados.
  - As cópias foram apagadas no fim.
- **Ambiente:** tudo no laboratório, nada contra produção.

## Resultado: 12 de 12 cenários com o mesmo desfecho em A e B; 0 processos órfãos

Rodado duas vezes: com B1–B5 e de novo com o motor B final (B1–B6). Os dois resultados são iguais; a tabela mostra a execução final.

| Cenário                                                         | A                                                         | B                              | Mesmo resultado |
| --------------------------------------------------------------- | --------------------------------------------------------- | ------------------------------ | --------------- |
| Demo válida                                                     | resultado `0e902ae4…` (35,5 s)                            | resultado `0e902ae4…` (15,9 s) | sim             |
| Mesma demo outra vez (job duplicado)                            | resultado `0e902ae4…`                                     | resultado `0e902ae4…`          | sim             |
| Arquivo vazio                                                   | `CorruptedDemoError`                                      | `CorruptedDemoError`           | sim             |
| Só o cabeçalho `PBDEMS2`                                        | `CorruptedDemoError`                                      | `CorruptedDemoError`           | sim             |
| Cabeçalho + 1 MiB aleatório                                     | `CorruptedDemoError`                                      | `CorruptedDemoError`           | sim             |
| Arquivo ZIP (não é demo)                                        | `CorruptedDemoError`                                      | `CorruptedDemoError`           | sim             |
| Truncada em 50%                                                 | `CorruptedDemoError`                                      | `CorruptedDemoError`           | sim             |
| Truncada (−4 KiB no fim)                                        | `CorruptedDemoError`                                      | `CorruptedDemoError`           | sim             |
| 64 bytes invertidos no meio                                     | `CorruptedDemoError`                                      | `CorruptedDemoError`           | sim             |
| Limite de memória 300 MiB (`PARSER_CHILD_MEMORY_BYTES`)         | `WorkerError PARSER_ERROR / PARSER_FAILURE`               | idem                           | sim             |
| Timeout de 3 s                                                  | `WorkerError PARSE_TIMEOUT / RESOURCE_EXHAUSTED` (3,01 s) | idem (3,01 s)                  | sim             |
| Filho morto com SIGKILL aos 5 s (simula OOM killer ou reinício) | `WorkerError PARSER_ERROR / RESOURCE_EXHAUSTED`           | idem                           | sim             |

**Nenhuma falha gerou resultado de sucesso falso.** Todo insumo inválido terminou em exceção, tanto em A quanto em B.

## Injeção de falhas no código novo de B (pedido da revisão independente)

Os insumos corrompidos acima falham em 0,11–0,17 s, antes do código que difere entre A e B. Por isso as falhas também foram injetadas diretamente no código novo:

| Teste                           | O que injeta                                                                                   | Resultado                                                                 |
| ------------------------------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `tools/test_prefetch_faults.py` | `parse_events` levanta `ValueError`, `RuntimeError` ou um pânico estilo pyo3 (`BaseException`) | o lote devolve `{}` e todos os eventos vão para o caminho de A (3/3)      |
| idem                            | `MemoryError`, `KeyboardInterrupt`, `SystemExit`                                               | propagam e encerram o parse, como em A (3/3)                              |
| idem                            | lote que omite um evento; evento com posição                                                   | omitido → `[]`; `player_death` nunca entra no lote (2/2)                  |
| `tools/fallback_check.py`       | `parse_events` falha num parse real                                                            | saída idêntica a A (`4de85ca5…`)                                          |
| `tools/records_error_check.py`  | erro na conversão de registros de um evento, em A e em B                                       | saídas idênticas (`b69281f4…`), com o evento registrado como indisponível |
| `tools/version_gate_check.py`   | versões de dependência não comprovadas                                                         | B usa os caminhos de A; saída idêntica (`4de85ca5…`)                      |

## Específico do motor B

| Risco novo                                                            | Proteção                                                                                                                                                     | Prova                                                                                                                  |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| A chamada em lote `parse_events` falha                                | captura `BaseException`, aplica `_reraise_non_demo_failure` (as mesmas falhas fatais do caminho original continuam subindo) e cai no caminho evento a evento | `tools/fallback_check.py`: lote forçado a falhar → saída byte a byte idêntica a A (SHA-256 `4de85ca5…`, motor B final) |
| Um tipo de coluna novo numa versão futura do pandas ou do demoparser2 | o caminho rápido só aceita dtypes comprovados; qualquer outro usa `to_dict`                                                                                  | verificação sombra em 27 demos (`SERVER_PARSER_LAB_1_EQUIVALENCE.md`)                                                  |
| Pico de memória maior                                                 | B tem pico menor que A nas demos medidas                                                                                                                     | `SERVER_PARSER_LAB_1_MEMORY.md`                                                                                        |

## Observação sobre o código atual (não é regressão de B)

- Com `RLIMIT_AS` atingido, A e B classificam a falha como `PARSER_ERROR / PARSER_FAILURE`, não como `RESOURCE_EXHAUSTED`. O `MemoryError` sai do demoparser2 ou do pandas como erro do parser.
- O comportamento é idêntico nos dois motores e não foi alterado, porque a missão proíbe mudar contratos.
- Fica registrado como ponto a revisar numa missão futura.

## Não testado aqui (com motivo)

- **Upload interrompido, Storage indisponível, recuperação da fila, cancelamento, falha de persistência:**
  - acontecem nas etapas de download, ponte e persistência do worker;
  - o motor B não altera essas etapas (`SERVER_PARSER_LAB_1_INGESTION.md`);
  - testá-las exigiria a ponte e o banco reais, e a missão proíbe falhas deliberadas contra produção.
- **Demo acima do teto (`MAX_DEMO_BYTES` = 1500 MiB):**
  - a recusa acontece no download (`app.py` linhas 108 e 342), antes do parser;
  - código idêntico em A e B.
