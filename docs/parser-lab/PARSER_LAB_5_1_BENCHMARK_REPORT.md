# CS2 PRO — Parser Lab 5.1 — Relatório de benchmark

**Data:** 2026-12-14. **Branch:** `lab/parser-lab-5-1`.

**Métrica principal (a da missão):** tempo total para entregar o **mesmo contrato HOT**. Toda medição abaixo terminou com `compare.py` = **EQUIVALENT** contra o CPython oficial. Um tempo sem equivalência não entra na tabela.

## 1. Ambiente (o que foi e o que não foi medido)

| Item | Valor |
|---|---|
| Máquina | contêiner Linux de laboratório, 2 vCPU, sem GPU (o mesmo das missões 4.0/5.0) |
| Runtime | Node 22 + Pyodide 314.0.8 (pacotes da imagem de laboratório), Python oficial de `services/cs2-demo-parser` (não alterado) |
| Host | `lab/parser-lab-5-1/host/node-host51.ts` (cópia do host do Lab 4.0 + adaptador) |
| B | caminho do Lab 4.0: demoparser2 0.42.2 WASM, transporte binário GPF1, eventos em lote (`TRANSPORT=binary`) |
| E | cs2parser 3.1.1 + adaptador do Lab 5.1, um passe só; transporte JSON (`TRANSPORT=json`) ou binário (`TRANSPORT=binary`, codificador `adapter/gpf1.ts`) |
| Ordem | rodadas alternadas no mesmo contêiner (B, E, B, E…), sem outro trabalho pesado em paralelo |
| Tempo e memória | tempo de parede e pico de RSS do processo (`/tmp/l51/timeit.py`, `RUSAGE_CHILDREN`); divisão interna pelo `calls.json` do host e pelo `adapter.json` |
| **Navegador** | **NOT TESTED para o motor E**: o adaptador roda só no Node (lê a demo com `node:fs`). Não há medição de E no Chrome/Edge nesta missão |
| Física (notebook do usuário) | **NOT TESTED** para E |

Resultados brutos: `lab/parser-lab-5-1/results/e2e_node_benchmark.json`.

## 2. Tempo total e memória, com o mesmo contrato

| Demo | Motor | Tempo total (s) r1 / r2 | Mediana | Pico RSS (MiB) r1 / r2 | Parser no lado JS (s) | Python oficial (s) | Veredito da cadeia |
|---|---|---|---|---|---|---|---|
| test60 | B — Lab 4.0 (demoparser2 WASM, transporte binário) | 85.4 / 80.4 | 82.9 | 1892 / 1778 | 14.2 / 13.5 | 65.5 / 61.7 | EQUIVALENT (9,697,112 folhas) |
| test60 | E — cs2parser + adaptador (JSON) | 96.4 / 98.9 | 97.7 | 2128 / 2097 | 17.6 / 17.7 | 72.9 / 75.2 | EQUIVALENT (9,697,112 folhas) |
| test60 | E — cs2parser + adaptador (binário) | 97.7 / 103.1 | 100.4 | 2781 / 2705 | 18.1 / 18.1 | 73.1 / 78.7 | EQUIVALENT (9,697,112 folhas) |
| cache112 | B — Lab 4.0 (demoparser2 WASM, transporte binário) | 86.5 / 101.6 | 94.1 | 2183 / 1903 | 23.3 / 25.5 | 58.1 / 69.8 | EQUIVALENT (11,846,974 folhas) |
| cache112 | E — cs2parser + adaptador (JSON) | 102.2 / 108.7 | 105.5 | 2855 / 2699 | 23.1 / 21.4 | 72.6 / 80.0 | EQUIVALENT (11,846,974 folhas) |
| cache112 | E — cs2parser + adaptador (binário) | 105.0 / 116.3 | 110.6 | 2922 / 2907 | 23.5 / 24.2 | 74.4 / 84.5 | EQUIVALENT (11,846,974 folhas) |

Legenda:
- **"Parser no lado JS"** — B: soma das chamadas ao demoparser2 WASM. E: passe do adaptador sobre o cs2parser + respostas às chamadas.
- **"Python oficial"** — tempo do código oficial dentro do Pyodide, sem as chamadas ao parser.

### 2.1 Leitura dos números (PROVADO)

| Pergunta | Resposta |
|---|---|
| E entrega o mesmo contrato? | **Sim**, nas 12 execuções medidas (+ auditoria). |
| E é mais rápido no total? | **Não.** test60: mediana 97,7–100,4 s contra 82,9 s (+18% a +21%). cache112: 105,5–110,6 s contra 94,1 s (+12% a +18%). |
| Onde está a diferença? | **No lado JS ela é pequena**: test60 17,6–18,1 s (E) contra 13,5–14,2 s (B); em cache112, E ≈ B (21,4–24,2 contra 23,3–25,5 s). **O Python oficial levou cerca de 10 s a mais com E** (72,6–84,5 contra 58,1–69,8 s). |
| Memória | **E usa mais**: pico de 2,1–2,9 GiB contra 1,8–2,2 GiB. O adaptador guarda a demo inteira na memória (B lê janelas de 8 MiB) e mantém as linhas do tempo de todas as props. |
| Transporte binário ajuda E? | **Não, nesta máquina**: o tempo ficou igual ou maior e a memória maior (o codificador monta o frame JSON e depois o binário). |

**HIPÓTESE (não isolada):** os ~10 s a mais no Python vêm do heap JS maior (o store do adaptador) durante a etapa Python. A coleta de lixo do V8 roda no mesmo processo. Não foi medido separadamente.

### 2.2 O passe do adaptador por etapa (test60, execução de referência)

| Etapa | ms |
|---|---|
| Scan da ordem das mensagens (`demoScan.ts`) | 206–261 |
| Coleta das props dos jogadores (57.970 coletas) | 5.081–5.511 |
| Granadas | 1.022–1.100 |
| Munição de reserva (último elemento escrito) | 1.624–2.423 |
| Jogadores/regras/equipes por fronteira | 1.383–2.432 |
| Snapshots para eventos | 669–780 |
| `list_updated_fields` (nomes) | 1.246–1.436 |
| cs2parser em si (resto do passe) | ≈ 3.000 |

**Evolução durante a missão** (mesma demo, mesmo resultado EQUAL): 160 s → 63 s → 20 s → 14–15 s, com as mudanças do commit `473fa038d`.

**Otimizações possíveis não feitas** (registradas para uma missão futura):
- marcar como "sujas" as chaves escritas no Proxy de escrita, para não reler as props que não mudaram;
- reduzir o store a frames prontos quando o plano de chamadas oficial é conhecido;
- a versão de navegador.

## 3. Demos corrompidas (mesmo desfecho?)

As 6 derivadas de test60 da missão 4.0, comparadas com o resultado do motor de base do Lab 4.0 (`/tmp/l4/pyo_cor_*_base.json`):

| Demo | B (Lab 4.0) | E (adaptador) | Mesmo desfecho |
|---|---|---|---|
| magic8 | CorruptedDemoError | CorruptedDemoError | **sim** |
| header16 | CorruptedDemoError | CorruptedDemoError | **sim** |
| trunc50 | CorruptedDemoError | CorruptedDemoError | **sim** |
| trunc90 | CorruptedDemoError | CorruptedDemoError | **sim** |
| zero4k_at40 | CorruptedDemoError | CorruptedDemoError (depois do fechamento seguro do adaptador) | **sim** |
| bitflip64 | **ok = true** (HOT gerado a partir dos bytes alterados) | **PARSER_FAILURE** (o scan rejeita um protobuf inválido e o adaptador falha fechado) | **não** |

E nunca inventa dados: quando não consegue ler, todas as chamadas respondem com erro. Em `bitflip64`, B aceita bytes adulterados que E rejeita. Num desenho híbrido isso cai no servidor. Mesmo assim é uma diferença no caminho de erro e está registrada como FAIL.

## 4. Política adaptativa de prefetch, Worker aninhado, SAB/COOP/COEP

| Tema | Estado | Motivo |
|---|---|---|
| Prefetch adaptativo | **NOT TESTED** | O prefetch do Lab 4.0 serve chamadas do demoparser2 em paralelo. O motor E faz um passe só e responde às chamadas de memória, então não há o que antecipar. Medição só faria sentido numa versão de navegador de E. |
| Pipeline com e sem Worker aninhado | **NOT TESTED** para E | Exige a versão de navegador. No 5.0 o cs2parser cru ficou em 2,04–2,43 s, com e sem pipeline. |
| SharedArrayBuffer / COOP / COEP | **não adotado** | Nenhum ganho demonstrado (regra da missão). |

## 5. Conclusão de desempenho

- **Gate de desempenho: FAIL para "motor superior".** O motor E entrega o mesmo contrato, mas não é mais rápido no total, e usa mais memória, no único ambiente medido (Node + Pyodide, 2 vCPU).
- O tempo total é dominado pelo Python oficial (60–85 s de 80–116 s), que é o mesmo código nos dois motores.
- O ganho do 5.0 (cs2parser cru em ~2,4 s) não se transfere para o contrato completo. Reproduzir exatamente o demoparser2 custa um passe de 14–21 s, que é o preço da equivalência.
