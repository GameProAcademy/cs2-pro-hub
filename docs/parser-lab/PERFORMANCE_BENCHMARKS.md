# CS2 PRO PARSER LAB 2.0 — benchmarks por demo (2026-12-13)

Fonte única: a tabela `benchmarks` do laboratório (`GET /api/benchmarks`, `/summary`), uma linha por
motor e execução. Máquinas **nunca** são misturadas: cada linha tem o seu `environment_id`.

| `environment_id` | Ambiente                                                                                        |
| ---------------- | ----------------------------------------------------------------------------------------------- |
| `3cf469d24e95`   | Railway `sfo`, contêiner Linux x86_64, limite de 2 vCPU / 4 GB, CPython 3.12.16 (motor A)       |
| `4360ef03cf43`   | Windows 11 x64, 20 threads, Edge 159.0.4402.55 (motor B)                                        |
| `388ce7af834f`   | mesma máquina Windows, Chrome 158.0.8127.108 (motor B), **com a CPU estrangulada** (ver abaixo) |

Versões medidas:

- motor A: `parser-lab:official-clone:f545f1a9808b0a76` (clone byte a byte do parser oficial
  implantado, `4f7466ec`);
- motor B: `browser-official:b251853d7de9edf4` (Pyodide 314.0.8 + demoparser2 0.42.2 WASM);
- builds do laboratório: `70865819`, `860ebd24` e `4641c87b`.

## Corpus

| Faixa pedida     | Demo real disponível                                                 | Bytes       | SHA-256     | Mapa        | Estado                        |
| ---------------- | -------------------------------------------------------------------- | ----------- | ----------- | ----------- | ----------------------------- |
| ~60 MB           | demo pública do demoparser (commit `d3767705`)                       | 60.601.900  | `84a1a419…` | `de_mirage` | **medida**                    |
| ~80 MB           | nenhuma                                                              | —           | —           | —           | **BLOCKED**: não há demo real |
| ~100 MB          | nenhuma                                                              | —           | —           | —           | **BLOCKED**                   |
| ~112 MB          | `2026-11-13__0443__…de_cache….dem` (Downloads do usuário)            | 112.183.291 | `985f5b78…` | `de_cache`  | **medida**                    |
| ~120 MB          | nenhuma                                                              | —           | —           | —           | **BLOCKED**                   |
| perto de 128 MiB | nenhuma (a menor acima de 112 MB tem 148.653.731 B, acima do limite) | —           | —           | —           | **BLOCKED**                   |

Não se criou nenhum dado e nenhuma demo foi truncada para ocupar as faixas. A truncada a 50%
continua só como teste de falha (autoverificação). O laboratório já aceita qualquer demo até 128 MiB:
basta escolher o arquivo e o `environment_id` separa as máquinas.

## Resultados

Motores A e B sempre sobre **os mesmos bytes**: o comparador confere o SHA-256 da demo que cada motor
leu (`sameDemoBytes`). Tempo = `wall_ms` registrado; memória: ver `MEMORY_PROFILE.md`.

### Demo pública, 60.601.900 B

| Motor / ambiente | Execuções concluídas         | Tempo (s) mín / mediana / máx | Pico (MB) mín / mediana / máx | CPU (s) mediana | Veredito com o outro motor |
| ---------------- | ---------------------------- | ----------------------------- | ----------------------------- | --------------- | -------------------------- |
| A, Railway       | 14 (inclui autoverificações) | 37,1 / 39,2 / 43,1            | 1.009 / 1.043 / 1.066 (filho) | 46,8            | 8× EQUIVALENT              |
| B, Edge (padrão) | 5                            | 43,2 / 43,3 / 45,2            | 945 / 953 / 955 (estimado)    | —               | 4× EQUIVALENT              |
| B, Chrome        | 5                            | 57,5 / 198,8 / 383,9          | 945 / 952 / 955 (estimado)    | —               | 4× EQUIVALENT              |

### cache112, 112.183.291 B

| Motor / ambiente | Execuções                                        | Tempo (s)                         | Pico (MB)              | Veredito      |
| ---------------- | ------------------------------------------------ | --------------------------------- | ---------------------- | ------------- |
| A, Railway       | 3 (série do Edge) + 1 (série do Chrome)          | 54,2 / 57,7 / 58,5 e 59,3         | 1.364–1.391 (filho)    | 4× EQUIVALENT |
| A, Railway, só A | `e2901b8d` e `126f7934` (atravessaram reinícios) | 62,1 e 56,0 (reexecução completa) | —                      | —             |
| B, Edge          | 3                                                | 54,8 / 57,8 / 59,2                | 1.043–1.047 (estimado) | 3× EQUIVALENT |
| B, Chrome        | 1 (+1 cancelada)                                 | 334,3                             | 1.043 (estimado)       | 1× EQUIVALENT |

Upload do Edge para o Railway (112 MB): ~50 s nas rodadas só de A, que esperam o upload terminar.
Esse tempo não entra no `wall_ms` do motor A.

## Leitura

- **Equivalência:** 100% EQUIVALENT em todas as comparações concluídas, nas duas demos e nos dois
  navegadores (ver `PARSER_LAB_ACCEPTANCE_REPORT.md`, seção 2.0).
- **Tempo, Edge contra Railway:** com 60 MB, o motor B no Edge leva ~11% a mais que o A (43,3 contra
  39,2 s). Com 112 MB ficam iguais, dentro do ruído (57,8 contra 57,7 s). As máquinas são diferentes e
  isso não é benchmark entre plataformas; é só o que o usuário veria nesta máquina.
- **Memória:** o motor B usa menos memória **estimada** que o A (953 contra 1.043 MB em 60 MB; 1.045
  contra 1.386 MB em 112 MB). A memória total do navegador é maior que a estimativa (~+1,44 GB no grupo
  do Edge durante a demo de 112 MB, pelo Gerenciador de Tarefas). O pico total no Railway é o do
  contêiner (máx. 1,33 GB na métrica de 60 s).
- **Chrome:** os tempos refletem o estrangulamento de CPU da máquina e não o parser. O mesmo laço JS
  leva ~3,1 s no Chrome e ~0,77 s no Edge; os dois navegadores estavam com "modo de eficiência" no
  Gerenciador de Tarefas. A memória do Chrome é idêntica à do Edge.
