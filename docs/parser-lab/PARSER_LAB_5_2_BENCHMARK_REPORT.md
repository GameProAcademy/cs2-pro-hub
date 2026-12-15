# CS2 PRO — Parser Lab 5.2 — Benchmarks

## Ambiente

**Contêiner Linux, 2 vCPU, 8.023 MiB.** Node 22.23, Pyodide 314.0.8 com o Python oficial, rodando pelo mesmo host (`host/node-host51.ts`, `run.lab52.ts`). Execuções em série, alternadas por demo (fila `/tmp/l52/queue.sh`).

| Motor | Definição |
|---|---|
| **B (Lab 4.0)** | `BRIDGE` vazio: demoparser2 0.42.2 WASM pela ponte oficial, transporte binário. É a referência de performance. |
| **E 5.1** | código de `lab/parser-lab-5-1` (inalterado), transporte JSON |
| **E 5.2** | `lab/parser-lab-5-2`, transporte binário (GPF1). "final" = commit `b056900` em diante (com `releaseAfterPass`) |

**Equivalência de cada execução:** `scripts/browser-official/lab/compare.py` contra a referência CPython (demoparser2 0.42.2 + módulos oficiais). Só entram execuções **EQUIVALENT** ou explicitamente marcadas.

**Execuções contaminadas, fora das medianas:**
- `E52J_c112_1`: Chrome headless rodando ao mesmo tempo;
- `E51J_anc`: ferramenta de heap ao mesmo tempo.

## 1. Tempo total até um resultado válido (s)

| Demo | Lab 4.0 (B) | Lab 5.1 (E JSON) | Lab 5.2 (E binário): `b056900`… / **final pós-auditoria `g`** | 5.2 final vs 4.0 |
|---|---|---|---|---|
| test60 (60,6 MB) | 76,2 / 72,2 / 72,8 (mediana **72,8**) | 81,7 / 81,8 (**81,8**) | 69,1 / 70,0 / **68,0** (mediana **69,1**) | **−5,1%** |
| cache112 (112,2 MB) | 94,1 / 82,2 / 77,7 (**82,2**) | 102,1 / 91,7 (**96,9**) | 70,2 / 72,7 / **71,2** (mediana **71,2**) | **−13%** |
| ancient329 (329,1 MB) | 272,2 | **OOM** | 231,1 / **231,0** | **−15%** |
| mirage266 (266,5 MB) | 231,5 | NT | 196,9 (*) / **200,4** | **−13%** |
| demo362 (362,2 MB) | 291,9 | NT | 232,9 (*) / **225,9** | **−23%** |
| mirage391 (390,8 MB) | 352,1 (comparação encerrada por OOM do `compare.py`); 344,9 em modo digest | NT | 297,0 (*); 304,9 / **278,4** em modo digest, EQUIVALENT | −12% a −19% (modo digest) |

(*) Commit anterior ao `b056900`, sem `releaseAfterPass`.

**`g` = código final depois das correções da auditoria independente:** coluna f32 estrita e `-0` preservado na timeline. As 6 demos rodaram de novo nesse código, todas EQUIVALENT.

**Outras variantes do 5.2, todas EQUIVALENT:**

| Variante | test60 | cache112 | ancient329 |
|---|---|---|---|
| JSON | 72,9 / 72,6 | 75,6 | 253,5 |
| Binário antes da liberação | 70,7 / 73,6 | 78,4 / 77,3 | 240,2 |

**Transporte escolhido: binário GPF1.** Com as colunas tipadas, o binário ficou mais rápido que o JSON em todas as chamadas grandes:
- digest test60, ms JSON → binário: ticks 740 → 536, granadas 648 → 231, ticks 491 → 207;
- é byte a byte igual ao GPF1 da resposta JSON (54/54 + pacote).

O 5.1 levava vantagem no JSON porque o binário passava pelo JSON (§ análise de memória). Fica uma implementação só para os frames grandes. O JSON continua disponível para o modo `audit` do shim.

## 2. Tempo por etapa (contêiner, s)

| Etapa | test60 B | test60 E 5.2 final | cache112 B | cache112 E 5.2 final | ancient B | ancient E 5.2 final |
|---|---|---|---|---|---|---|
| Passe do adaptador (cs2parser + coleta), antes do Python | — | 8,1–8,2 | — | 12,4–12,9 | — | 31,4 |
| Chamadas da ponte (soma) | 12,0–12,2 | 1,2–1,3 | 21,1–25,1 | 0,9–1,0 | 73,1 | 4,1 |
| Resto (Pyodide, Python oficial, HOT) | ~60 | ~60 | ~57–69 | ~57–59 | ~199 | ~196 |

**Leitura:**
- O Python oficial gasta o mesmo nos dois motores. A hipótese do 5.1 (Python ~10 s mais lento pela pressão do heap JS) **não se repete** com o store compacto: o heap retido caiu de 394 para ~170 MiB no test60.
- O ganho do 5.2 vem de trocar as releituras do demoparser2 em cada chamada (12–73 s) por um passe único de 8–31 s.

**Evolução do passe do adaptador (test60, sem Python):**

| Etapa da otimização | Passe |
|---|---|
| 5.1 | 12,4 s |
| Chaves de arma memoizadas, chaves de jogador por objeto, conjuntos de presença por identidade | 9,5 s |
| Dirty tracking (42% dos jogadores e 92% dos controladores pulados por coleta) | 7,7 s |

## 3. Memória

Ver a análise de memória:

| Faixa | Resultado |
|---|---|
| Faixa do navegador (≤ 128 MiB) | test60 +2,4% e cache112 +13,1% (médias de todas as rodadas finais) sobre o Lab 4.0 |
| Demos grandes | +11% a +41% |
| ancient329 | o OOM do 5.1 foi resolvido |

## 4. mirage391 em modo digest

O `compare.py` com os dois documentos completos (~1 GB cada) foi encerrado pelo kernel por falta de memória, tanto para B quanto para E. A equivalência foi refeita com `DIGESTS_ONLY=1` (árvores de digest de `parsed`/`prepared_evidence` + `hot` completo), contra uma referência CPython gerada do mesmo jeito. Resultado em §4.1, preenchido após a execução.

### 4.1 Resultado

| Motor | Tempo | `maxrss` | Pico somado | Equivalência |
|---|---|---|---|---|
| B | 344,9 s | 3.118 MiB | 3.299 MiB | EQUIVALENT, 0 diferenças |
| E 5.2 final | 304,9 s | 3.753 MiB | 3.922 MiB | EQUIVALENT, 0 diferenças (1.094 digests + 248.746 folhas do `hot`) |

E fica −12% em tempo e +20% em memória. Na rodada final `g`: 278,4 s e 4.408 MiB (+41%). O Pyodide cresceu até 3.081 MiB, contra 2.974, mostrando que a memória em demos grandes varia centenas de MiB entre rodadas. O modo digest guarda menos (sem a cópia profunda de `parsed`), por isso os picos são menores que os da execução completa.

## 5. Navegador

**CI (headless, runner `ubuntu-latest`; run 49424397625, commit `ccf824a`), test60:**

| Motor | Tempo | Equivalência |
|---|---|---|
| 5.2 | 54,3 s | EQUIVALENT |
| dp2 oficial | 58,7 s | EQUIVALENT |

**Físico (Edge 159 e Chrome 158, Windows, 20 threads; ver a compatibilidade dos navegadores):** 11 execuções EQUIVALENT.
- Os tempos (162–235 s) variaram demais para comparar motores. Exemplo: o passe do adaptador levou de 3,6 s a 37,4 s na mesma máquina.
- **Não** foram usados como prova de superioridade.

## 6. Metas (definidas depois da linha de base, como pedido)

| Meta | Base | Medido | Estado |
|---|---|---|---|
| Tempo total ≤ Lab 4.0 no contêiner, nas 6 demos | o 5.1 era +12% a +21% | −5% a −23% (final `g`) | **atingida** |
| Pico de memória ≤ Lab 4.0 + 10% na faixa do navegador | 5.1: +46% (cache112) | +2,4% / +13,1% (média), +3,3% / +15,2% (mediana) | **não atingida** em cache112 |
| Sem OOM evitável em demos grandes no contêiner de 8 GB | 5.1: OOM em ancient | 4 demos grandes OK; maior `maxrss` 5.663 MiB (mirage391 completo) | **atingida** |
| Pico ≤ Lab 4.0 em demos grandes | — | +11% a +41% | **não atingida** (causa e próximo passo na análise de memória §4–5) |
