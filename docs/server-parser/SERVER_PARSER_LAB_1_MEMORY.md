# CS2 PRO — Server Parser Lab 1.0 — Fase 5: memória

**Meta da missão:** reduzir o pico em ≥ 15%, buscando 25%.

**Medida usada:** pico de RSS do **processo filho do parser** (`ru_maxrss` via `os.wait4`), mediana das rodadas medidas.

- O processo pai (worker) não muda entre A e B e não está incluído.
- O RSS conta as páginas da demo mapeadas pelo demoparser2 (mmap). Essa parte é igual em A e B e não é otimizável sem trocar o parser (`SERVER_PARSER_LAB_1_STREAMING.md`).

## Resultado final (motor B = B1–B6; 2 vCPU; aquecimento + 5 rodadas até 306 MB, aquecimento + 3 rodadas acima)

| Demo          | MB    | A pico (MiB, mediana) | B pico (MiB, mediana) | B vs A     | Meta 15% |
| ------------- | ----- | --------------------- | --------------------- | ---------- | -------- |
| public-test60 | 60,6  | 1.028                 | 721                   | **−29,8%** | cumpre   |
| D01           | 112,2 | 1.391                 | 994                   | **−28,6%** | cumpre   |
| D05           | 191,5 | 1.995                 | 1.635                 | **−18,1%** | cumpre   |
| D11           | 247,8 | 2.549                 | 2.085                 | **−18,2%** | cumpre   |
| D17           | 305,7 | 3.208                 | 2.509                 | **−21,8%** | cumpre   |
| D23           | 382,0 | 4.069                 | 3.079                 | **−24,3%** | cumpre   |
| D26           | 415,8 | 4.492                 | 3.466                 | **−22,8%** | cumpre   |
| D27           | 473,7 | 6.025                 | 4.620                 | **−23,3%** | cumpre   |

- **Meta de 15%:** cumprida nas 8 demos medidas (mínimo −18,1%).
- **Meta de 25%:** só nas duas menores.

A comparação usa as rodadas de A medidas junto com B1–B5 e as rodadas de B final medidas depois. A não mudou, e os desvios entre rodadas são pequenos. A revisão independente apontou que isso não é intercalado. Por isso uma rodada final intercalada, com ordem alternada e horário registrado, foi medida (`SERVER_PARSER_LAB_1_BENCHMARKS.md`, seção 5).

## De onde veio cada redução

| Mudança                                                | Efeito no pico                                                                                                                | Evidência                               |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| B4: hash forense em lotes                              | remove o pico transitório de serializar a lista de granadas inteira numa string antes do SHA-256 (−245 MiB na demo de 112 MB) | medição isolada de B4 na demo de 112 MB |
| B3: escrita do resultado em pedaços                    | a escrita deixa de acrescentar uma cópia do texto; o acréscimo ao pico fica ~0                                                | idem                                    |
| B5: registros coluna a coluna + strings compartilhadas | 651 mil linhas de granada tinham 1,3 milhão de objetos `str` para 21 strings distintas                                        | idem                                    |
| B6: números repetidos compartilhados                   | −3,4% a −6,8% em relação a B1–B5 nas 8 demos, **ao custo de +0,9% a +8,2% de tempo** (+0,15 s a +5,3 s)                       | `bench_pre_b6` × `bench_b_final`        |
| B1: uma passada de eventos                             | efeito pequeno no pico; o ganho é de tempo                                                                                    | —                                       |

Com B1–B5, as demos de 191 MB e 248 MB ficavam em −13,0% e −12,3%, **abaixo da meta**. O perfil de memória mostrou onde estava o pico, e foi isso que levou a B6:

- o pico acontece logo após `_parse_grenades`;
- nesse momento coexistem os registros de ticks e os de granadas;
- na demo de 112 MB, as granadas são 104 MB dos 120 MB do resultado.

## Testado e não adotado

| Técnica                         | Resultado (demo de 112 MB, numa versão intermediária do motor B, antes de B3–B6) | Decisão                                                             |
| ------------------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `MALLOC_ARENA_MAX=2`            | pico 1.264 MiB, ~6% abaixo da mesma versão sem a variável                        | não adotado: exigiria variável nova no Railway, e o ganho é pequeno |
| `MALLOC_ARENA_MAX=1`            | 1.298 MiB e tempo pior                                                           | não adotado                                                         |
| `MALLOC_TRIM_THRESHOLD_=131072` | 1.262 MiB (−6%)                                                                  | não adotado, mesmo motivo                                           |

## Pontos de atenção (fatos, não mudanças)

- **A, na demo de 473,7 MB:** 6,0 GB de pico só no processo filho. Em produção (8 GB, sem `PARSER_CHILD_MEMORY_BYTES`), o filho e o pai somados ficam perto do limite.
  - Em produção o pico de memória em 7 dias foi 4,82 GB (`SERVER_PARSER_LAB_1_AUDIT.md`).
  - B reduz o pico do filho para 4,6 GB nessa demo.
- **O pai faz `json.loads` do resultado inteiro** (734 MB de JSON na demo de 473,7 MB) para montar HOT e RAW.
  - Esse pico é do pai, existe em A e B e não foi alterado: o worker está fora do escopo.
  - Fica como candidato para uma missão futura, que precisaria de outra autorização.
- **Evidência que falta:** medição do pico do processo pai e do contêiner inteiro em 8 vCPU.
