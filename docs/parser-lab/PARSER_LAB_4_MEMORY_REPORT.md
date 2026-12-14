# CS2 PRO PARSER LAB 4.0 — fase 3: engenharia de memória

Máquina: contêiner Linux do agente, 2 vCPU / 8 GiB (VM de nuvem). Demo: test60 (pública).
Fatos medidos; hipóteses marcadas.

## 1. Como cada camada foi medida

| Camada                              | Método                                                                                                            | Limitação                                                  |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| Heap do Python (Pyodide)            | `HEAP8.length` (memória linear do WASM do Pyodide; marca d'água, nunca diminui) em cada sonda e chamada do bridge | é a memória reservada, não a usada; cresce em degraus      |
| Alocações Python                    | `tracemalloc` (opção `PROFILE=1` do runner + `/tmp/l4/mem_locate.py`)                                             | desacelera ~3×; não conta a memória do WASM do demoparser2 |
| Instância demoparser2               | `wasmMemoryBytes` de cada chamada (bridge)                                                                        | por instância                                              |
| Processo inteiro (Node)             | `process.memoryUsage().rss` máximo (harness)                                                                      | inclui o V8 e os Workers                                   |
| Navegador inteiro (Chrome headless) | soma do VmRSS de todos os processos do perfil, amostrado a cada 100 ms (`chrome-driver.mjs`)                      | só Linux                                                   |
| Heap JS do Worker                   | CDP `Runtime.getHeapUsage`                                                                                        | exclui ArrayBuffer/WASM                                    |

`performance.measureUserAgentSpecificMemory()` exige isolamento de origem cruzada (COOP+COEP),
que nem o laboratório nem o app têm — por isso não foi usado (ver Research D1).

## 2. Ciclo de vida da memória (test60, base)

1. Pyodide + numpy + pandas carregados: heap ~50 MiB.
2. Cada chamada ao demoparser2 cria/reusa uma instância WASM (até ~203 MiB em
   `parseGrenadesFrame`); o resultado (GPF1) vai para o heap do Python.
3. `_records` transforma os frames em `list[dict]`. Os dados brutos retidos até o fim do parse
   são ~340 MiB de alocações Python (granadas: 271,5 MiB, eventos 42 MiB, ticks 12,7 MiB —
   `mem_locate.py`, CPython).
4. **Pico** (comprovado com `mem_locate.py`): dentro de `build_raw_evidence` →
   `build_forensic_contract_v2`, +357 MiB **temporários** por cima dos 340 MiB retidos
   (parse inteiro: 700 MiB). A causa é `forensic_audit.deterministic_digest(grenade_samples)`,
   que monta o texto JSON inteiro das 517 mil linhas de granada (string + bytes + fragmentos do
   codificador) só para calcular um SHA-256.
5. Depois: evidência, HOT e o JSON de saída (menores).

No Pyodide (tracemalloc por janela entre chamadas do bridge): pico de **498,4 MiB** de
alocações, na janela que contém esse digest.

## 3. Experimentos

| ID      | Hipótese                                                                                   | Implementação (cópia isolada)                                                                                                                                        | Equivalência                                                                                                                                                                 |
| ------- | ------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| E-MEM-1 | as listas de coluna inteiras de `_records` somam ~8 B × linhas × colunas ao lado dos dicts | linhas montadas em blocos de 65.536                                                                                                                                  | testes de propriedade com blocos de 1, 3, 7 e 65.536 linhas; saída inteira igual                                                                                             |
| E-MEM-2 | o texto JSON inteiro do digest é o pico                                                    | o JSON de uma lista é `"[" + ",".join(itens) + "]"`; o mesmo codificador (mesmos parâmetros) é aplicado em lotes de 4.096 itens e os bytes vão direto para o SHA-256 | testes de propriedade (lotes de 1, 2, 5, 4.096; NaN, ±inf, -0.0, `bool`, `int` gigante, unicode, aninhamento, referência circular → mesmo `ValueError`); saída inteira igual |

Diferença registrada (E-MEM-2): com uma string inválida em UTF-8 (surrogate isolado), as duas
versões levantam `UnicodeEncodeError`, mas a **posição** citada na mensagem é outra (o lote
codificado é menor). O tipo da exceção é igual e o runner só reporta o tipo — sem efeito na
saída.

## 4. Resultados

### Alocações Python (tracemalloc)

| Medida                                                   | Base      | Cópias v5 | Variação    |
| -------------------------------------------------------- | --------- | --------- | ----------- |
| CPython, pico dentro de `parse_demo_file`                | 700,0 MiB | 359,0 MiB | **−48,7 %** |
| CPython, `build_forensic_contract_v2` (acima da entrada) | 357,1 MiB | 13,3 MiB  | −96 %       |
| Pyodide, maior pico entre chamadas                       | 498,4 MiB | 175,0 MiB | **−64,9 %** |

### 5 rodadas alternadas, Pyodide (harness Node), `pyo_ab6.log`

| Modo                 | Heap Python (marca d'água) | RSS do processo (mediana) | run (mediana) |
| -------------------- | -------------------------- | ------------------------- | ------------- |
| base                 | 703,4 MiB (5/5 iguais)     | 1.281 MiB (DP 13,6)       | 34,85 s       |
| cópias v5            | **322,4 MiB** (5/5 iguais) | **982 MiB** (DP 12,9)     | 20,66 s       |
| cópias v5 + prefetch | 322,4 MiB                  | 968 MiB (DP 27,3)         | 16,44 s       |

- Heap do Python: **−54,2 %**. RSS total do processo: **−23,3 %** (−24,5 % com prefetch).
- Meta da missão (−15 %; avançada −25 %): o heap do Python passa da meta avançada; o RSS total do
  processo passa da meta básica e fica perto da avançada.

Histórico registrado: as cópias **v3** (antes de E-MEM-1/2) deixavam o heap do Python **pior** e
instável (669–772 MiB entre rodadas, contra 703 MiB fixos da base) porque o pico continuava
sendo o digest e a ordem das alocações mudava onde o heap crescia. Só a remoção do pico real
(E-MEM-2) deixou o resultado estável e menor. E-MEM-1 sozinho (v4) não mudou o pico.

### Navegador inteiro (Chrome headless, contêiner)

Medido antes de E-MEM-2 (série `chab_*`, cópias v3 + prefetch): pico total 2.032 → 1.979 MiB
(−2,6 %). A série com v5 no Chrome está em `PARSER_LAB_4_BENCHMARK_REPORT.md`.

## 5. Zero-copy

| Ponto                                | Situação                                                                                                                                               |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Worker de prefetch → Worker do motor | resultados binários vão como `ArrayBuffer` **transferido** (`postMessage(..., {transfer})`): sem cópia entre Workers                                   |
| `File` para o Worker de prefetch     | o `File` é passado por _structured clone_ (referência ao mesmo blob, sem copiar os bytes)                                                              |
| WASM → Python                        | o shim copia o frame GPF1 para o heap do Python (o Pyodide não pode ler a memória de outra instância WASM sem cópia). Sem SAB não há como compartilhar |
| `SharedArrayBuffer`                  | **não usado**: exige COOP+COEP (regra da missão)                                                                                                       |

## 6. Decisões

| ID                          | Decisão                                                                                        |
| --------------------------- | ---------------------------------------------------------------------------------------------- |
| E-MEM-1                     | APROVADO (laboratório); efeito pequeno sozinho, mantido por reduzir o temporário de `_records` |
| E-MEM-2                     | **APROVADO** (laboratório): é a otimização de memória com maior efeito medido                  |
| SAB / memória compartilhada | NÃO TESTADO (exige COOP/COEP; ver fase 5)                                                      |
