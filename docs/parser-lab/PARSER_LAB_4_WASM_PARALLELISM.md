# CS2 PRO PARSER LAB 4.0 — fase 5: paralelismo de WASM

## 1. Mapa de dependências (antes de qualquer experimento)

Chamadas reais do código oficial no test60, com os argumentos exatos (gravados com
`LAB_CALLPLAN`, `/tmp/l4/callplan_test60.json`):

| #     | Chamada                            | Argumentos                              | Depende de Python?                    | Pode adiantar?                |
| ----- | ---------------------------------- | --------------------------------------- | ------------------------------------- | ----------------------------- |
| 0     | `parseHeader`                      | `{}`                                    | não                                   | **sim**                       |
| 1     | `listUpdatedFieldsNormal`          | `{}`                                    | não                                   | **sim**                       |
| 2     | `listGameEventsNormal`             | `{}`                                    | não                                   | **sim**                       |
| 3     | `parseEventFrames` (45 eventos)    | lista = inventário da demo ∩ candidatos | sim (resultado de #2 + regra oficial) | não sem reimplementar a regra |
| 4     | `parseEventFrame player_death`     | constantes do código oficial            | não                                   | **sim**                       |
| 5     | `parseEventFrame round_end`        | constantes                              | não                                   | **sim**                       |
| 6     | `parsePlayerInfoFrame`             | `{}`                                    | não                                   | **sim**                       |
| 7     | `parseTicksFrame` (grande)         | ticks de todos os eventos               | sim                                   | não                           |
| 8     | `parseGrenadesFrame`               | constantes                              | não                                   | **sim**                       |
| 9     | `parseTicksFrame` estado de rounds | jogadores escolhidos de #6              | sim                                   | não                           |
| 10–13 | `parseTicksFrame` pequenos         | ticks de rounds/eventos                 | sim                                   | não                           |

O parse em Python é **síncrono**: ele chama o bridge e espera. Sem `SharedArrayBuffer` +
`Atomics.wait` (exige COOP/COEP) ou JSPI, um resultado que chega por mensagem só é entregue
quando o Python devolve o controle — ou seja, só **antes** do RUN.

## 2. E-PAR-1 — Worker(s) de prefetch (implementado)

As 7 chamadas sem dependência rodam num Worker separado, com a sua própria instância do mesmo
WASM pinado e o seu próprio leitor do mesmo `File`, **enquanto** o Worker do motor carrega o
Pyodide e os pacotes. O bridge responde a uma chamada do Python com o resultado adiantado só se
`(tipo, método, argsJson)` forem **exatamente** iguais; qualquer outra chamada vai ao vivo.
Resultados com erro nunca são guardados. Cada resultado é usado uma vez. O Worker é encerrado
antes do RUN (libera a instância de ~203 MiB antes do pico do Python).

Opções: número de Workers (`splitPlan`, divisão por custo estimado) e espera `all` (espera todos)
ou `none` (usa só o que já chegou).

### Resultados

| Ambiente                          | Medida               | Sem prefetch | Com prefetch                                                                            | Variação                                         |
| --------------------------------- | -------------------- | ------------ | --------------------------------------------------------------------------------------- | ------------------------------------------------ |
| Node, base (`pyo_ab4`, 5 rodadas) | WASM no RUN          | 10,77 s      | 6,33 s                                                                                  | −41 %                                            |
| Node, base                        | wall total           | 43,7 s       | 42,0 s                                                                                  | −3,9 %                                           |
| Node, cópias v3                   | wall total           | 29,8 s       | 27,5 s                                                                                  | −7,7 %                                           |
| Node, cópias v5 (`pyo_ab6`)       | run                  | 20,66 s      | 16,44 s                                                                                 | −20,4 %                                          |
| Node, cópias v5                   | wall total           | 27,4 s       | 25,6 s                                                                                  | −6,6 %                                           |
| Node, cache112, cópias v3         | WASM no RUN          | 20,5 s       | 8,5 s                                                                                   | −59 % (espera de 8,0 s pelo Worker)              |
| Chrome headless (contêiner)       | espera pelo prefetch | —            | série `chab` (v3): 0 ms em 4/5 rodadas (35 ms na outra); série `chv5` (v5): 0 ms em 5/5 | o Worker termina durante ASSETS/PYODIDE/PACKAGES |

Leitura honesta: o prefetch tira ~4–5 s de WASM do caminho crítico no test60, mas numa máquina
de **2 vCPU** o Worker de prefetch disputa CPU com o carregamento do Pyodide, então o ganho no
tempo total é menor (−4 % a −8 % no Node). No Chrome o carregamento é mais longo e o prefetch
fica escondido nele (espera 0). Com mais núcleos (CI de 4 vCPU, máquina do dono), a expectativa
é ganho maior — **hipótese**, medida na matriz (`PARSER_LAB_4_ENVIRONMENT_MATRIX.md`).

Equivalência: saída inteira igual à base (test60 e cache112, Node; digests no Chrome). Plano com
argumento trocado, método inexistente e evento inexistente: nada disso é servido; saída igual à
base (`res_badplan`). Espera `none` com 2 Workers: saída igual (`res_nowait`).

Revisão independente (I1, corrigido): um acerto do prefetch pulava as checagens de orçamento de
memória do bridge. Agora, com orçamento definido, o acerto só é servido se a chamada ao vivo
também passaria (heap antes da chamada e heap + memória da instância depois); senão vai ao vivo e
produz o mesmo erro. Teste: `browserOfficial.prefetch.test.ts` ("under a memory budget…"). A
espera "all" passou a ter limite (`LAB_PREFETCH_MAX_WAIT_MS` = 60 s; revisão S1).

Matriz de CI (4 vCPU): ver `PARSER_LAB_4_ENVIRONMENT_MATRIX.md` (ganhos de −23 % a −47 % com
cópias + prefetch juntos).

Decisão: **APROVADO (laboratório)** — ganho real no caminho crítico, sem SAB, sem mudar
resultados; o efeito no total depende de núcleos livres.

## 3. E-PAR-2 — vários Workers de prefetch

Implementado (`labPrefetchWorkers`, `LAB_PREFETCH_WORKERS`). Num contêiner de 2 vCPU não há
núcleo livre para medir ganho: **NÃO TESTADO como ganho** aqui; a matriz de CI e o perfil
Avançado do Adaptive Engine usam essa opção.

## 4. E-PAR-3 — o teto do paralelismo dentro do próprio demoparser2

Achado no código (`/tmp/cs2pro-demoparser-0422/src/parser/src/parse_demo.rs:66–112`): o
demoparser2 já tem uma **segunda passada paralela** (`rayon` `par_iter` sobre
`fullpacket_offsets` — blocos independentes da demo). No build WASM atual não há threads, então
isso roda em sequência.

Medição do teto com o mesmo código nativo (wheel 0.42.2, CPython), melhor de 3, test60:

| Chamada                            | 1 thread | 2 threads | Aceleração |
| ---------------------------------- | -------- | --------- | ---------- |
| `list_updated_fields`              | 2,907 s  | 1,546 s   | 1,88×      |
| `parse_grenades`                   | 0,713 s  | 0,455 s   | 1,57×      |
| `parse_event(player_death, X/Y/Z)` | 0,388 s  | 0,239 s   | 1,62×      |
| `parse_ticks` (estado de rounds)   | 0,555 s  | 0,349 s   | 1,59×      |

Ou seja, com 2 núcleos o próprio parser ganha 1,6–1,9× por chamada. Aplicado às chamadas que
continuam no caminho crítico depois do prefetch (~5,7 s de WASM no test60), o ganho esperado em
2 núcleos seria ~2–2,5 s de um RUN de ~16 s (~15 %) — **hipótese** (medida nativa, não em WASM).

### Por que não foi construído em WASM nesta missão (BLOQUEADO, com evidência)

| Requisito                                                           | Situação verificada                                                                                                                                                                                   |
| ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rust com `+atomics,+bulk-memory` e `-Z build-std` (std com atomics) | o toolchain local (rustc 1.91.1 estável, conda) **não tem `rust-src`** (`lib/rustlib` sem `src`), necessário ao `build-std`; `wasm-bindgen-rayon` documenta _nightly_ + `build-std`                   |
| `SharedArrayBuffer`                                                 | exige COOP+COEP na página; o laboratório não tem esses cabeçalhos e a regra da missão proíbe SAB sem isolamento correto                                                                               |
| modelo de instância                                                 | o motor B cria instâncias isoladas por chamada (`instancePolicy`); um _pool_ de threads exige memória compartilhada persistente e inicialização assíncrona (`initThreadPool`) antes do primeiro parse |
| Pyodide                                                             | o Pyodide 314.0.8 é construído sem `-pthread`; o demoparser2 é uma instância WASM separada (não um módulo do Pyodide), então só ele precisaria de threads — viável em tese                            |

Próximo passo recomendado (se o dono quiser): página de laboratório com COOP/COEP, build
separado do demoparser2 com atomics, e o mesmo comparador de equivalência. Custo zero de
infraestrutura; alto custo de engenharia.

## 5. Outras formas de paralelismo

| Forma                                   | Resultado                                                                                                                                                         |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2 parses simultâneos (Lab 3.0)          | vazão ×1,85, memória ×2                                                                                                                                           |
| blocos independentes em Workers sem SAB | exigiria exportações Rust novas (primeira passada serializada → segunda passada por intervalo → combinar). Não feito: equivale a reescrever partes do demoparser2 |
| pós-processamento Python em paralelo    | o Pyodide não tem threads; um segundo Pyodide custaria ~300+ MiB e exigiria dividir o código oficial. NÃO APLICÁVEL                                               |

## 6. Navegadores

O prefetch usa só Workers aninhados, `FileReaderSync`, `postMessage` com transferência e
`WebAssembly.compile` — APIs presentes em Chrome, Edge, Firefox e WebKit. Resultado por
navegador: matriz de CI.
