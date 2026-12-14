# CS2 PRO — Server Parser Lab 1.0 — Fase 7: concorrência

## Método

- **Ferramenta:** `tools/concurrency.py`. N jobs simultâneos da mesma demo, cada um no seu processo filho de produção (`run_engine.py` → `parser_child.run`), todos iniciados juntos.
- **Medidas:**
  - makespan (do primeiro início ao último fim);
  - throughput (demos/hora);
  - tempo de cada job;
  - soma dos picos de RSS;
  - pico de memória usada do sistema (`MemTotal − MemAvailable`, amostrado a cada 0,1 s, descontado o valor inicial);
  - se todas as saídas são idênticas.
- **Ambiente:** contêiner de 2 vCPU / 7,8 GiB. Os valores absolutos não valem para os 8 vCPU de produção (ver hipóteses abaixo).

## Resultados medidos

**Demo de 112 MB (de_cache)**

| Motor | Jobs | Makespan (s) | Demos/h | Tempo por job (s) | Soma dos picos (MiB) | Memória do sistema (MiB) | Saídas idênticas |
| ----- | ---- | ------------ | ------- | ----------------- | -------------------- | ------------------------ | ---------------- |
| A     | 1    | 38,6         | 93      | 38,4              | 1.340                | 1.125                    | sim              |
| A     | 2    | 62,5         | 115     | 61,8 / 62,2       | 2.712                | 2.260                    | sim              |
| A     | 4    | 123,8        | 116     | ~123              | 5.387                | 4.289                    | sim              |
| B     | 1    | 13,2         | 273     | 13,0              | 983                  | 880                      | sim              |
| B     | 2    | 19,2         | 376     | 18,9 / 18,5       | 1.950                | 1.407                    | sim              |
| B     | 4    | 39,4         | 365     | ~38,7             | 4.016                | 3.135                    | sim              |

**Demo de 248 MB (D11)**

| Motor | Jobs | Makespan (s) | Demos/h | Tempo por job (s) | Soma dos picos (MiB) | Memória do sistema (MiB) | Saídas idênticas |
| ----- | ---- | ------------ | ------- | ----------------- | -------------------- | ------------------------ | ---------------- |
| A     | 1    | 91,0         | 40      | 90,5              | 2.551                | 2.235                    | sim              |
| A     | 2    | 139,0        | 52      | 137,9 / 138,5     | 5.230                | 4.327                    | sim              |
| B     | 1    | 36,4         | 99      | 35,9              | 2.143                | 1.854                    | sim              |
| B     | 2    | 50,6         | 142     | 50,1 / 49,1       | 4.125                | 3.584                    | sim              |

4 jobs de 248 MB não foram rodados: a soma dos picos passaria dos 7,8 GiB do contêiner.

**Limite do método (apontado na revisão independente):**

- Os N jobs usam **a mesma demo**, então as páginas da demo mapeadas pelo mmap são compartilhadas entre eles.
- A "soma dos picos" conta essas páginas N vezes. Jobs reais com demos diferentes não compartilham essas páginas e usariam mais memória do sistema que a coluna "Memória do sistema".
- Para planejar capacidade, use a soma dos picos como estimativa: ela já conta a demo inteira por job.

## Leitura

- **2 jobs em 2 vCPU:** throughput +24% a +44%. O demoparser2 não ocupa os 2 núcleos o tempo todo (CPU/parede ≈ 1,4).
- **4 jobs:** nenhum ganho adicional (A 116/h e B 365/h, contra 115/h e 376/h com 2 jobs). A CPU satura.
- **A memória cresce linearmente** com o número de jobs (soma dos picos ≈ N × pico de um job). Em produção, isso limita a concorrência antes da CPU.
- **B com 1 job tem mais throughput que A com 4 jobs**, e usa menos de 1/5 da memória:
  - demo de 112 MB: 273/h com 983 MiB, contra 116/h com 5.387 MiB;
  - demo de 248 MB: B com 1 job (99/h) supera A com 2 jobs (52/h).

## Arquiteturas comparadas

| Arquitetura                                     | Situação                                                                                      |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------- |
| 1 job por processo, laço serial (produção)      | medido                                                                                        |
| N processos filhos simultâneos na mesma réplica | medido acima                                                                                  |
| Paralelismo interno (threads)                   | já existe dentro do demoparser2; threads Python não ajudam (GIL) e o parse em Python é serial |
| Várias réplicas                                 | não testado: aumentaria custo contratado, o que a missão proíbe                               |

## Recomendação para 8 vCPU / 8 GB — hipótese, não medida

- **Manter 1 job por réplica.** Não mudar a concorrência nesta missão: mudar o laço do worker é fora do escopo.
  - Com A, 2 jobs de demos grandes (474 MB: ~6 GB cada no filho) estourariam 8 GB.
  - Com B, 2 jobs de até ~250 MB (~2,1 GB cada) caberiam em 8 GB, contando também a memória do pai.
  - Mas isso não foi medido em 8 vCPU, e o volume atual (menos de 1 job por hora) não precisa de concorrência.
- **Evidência que falta:** medir em 8 vCPU com um job de cada vez e com 2 simultâneos.
  - Exigiria rodar no serviço de laboratório do Railway com recursos de produção.
  - A missão proíbe aumentar custo, e proíbe enviar demos do dono a serviços externos.
