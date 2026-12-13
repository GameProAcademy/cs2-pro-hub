# CS2 PRO PARSER LAB 2.0 — experimentos de otimização do motor B (2026-12-13)

Regra da missão: medir antes e depois, reverter o que não ajuda e nunca sacrificar a equivalência.
Todas as opções abaixo existem **só no laboratório**: são campos `lab*` ou `instancePolicy` na
requisição do Worker. O padrão continua `bounded`, sem `gc.collect`.

## Ambiente das medições

- Navegador: Edge 159, Windows 11 x64, 20 threads, `environment_id` `4360ef03cf43`.
- Demo pública: 60.601.900 B, SHA-256 `84a1a419…`, motor B sozinho.
- O Edge foi o escolhido porque ficou estável. O Chrome desta máquina estava com a CPU estrangulada
  (ver `CROSS_BROWSER_TEST_MATRIX.md`).
- Uma execução por vez. Nada mais do laboratório rodava ao mesmo tempo.

"Pico estimado" = heap do Python (Pyodide) + maior instância WASM do demoparser2, que é o mesmo
indicador da 1.0. **Não** é a memória total do navegador; ver `MEMORY_PROFILE.md`.

## Resultados (3 rodadas por configuração, salvo indicação)

| Configuração                                 | Execuções                                                  | Tempo (s) mín / mediana / máx | Heap Python (MB)              | Maior instância WASM (MB) | Pico estimado (MB) mediana | Equivalência              |
| -------------------------------------------- | ---------------------------------------------------------- | ----------------------------- | ----------------------------- | ------------------------- | -------------------------- | ------------------------- |
| `bounded` (padrão, referência)               | `4d6d179e`, `b7c0216c`, `36aaec34`, `fb473696`, `d26de681` | 43,2 / 43,3 / 45,2*           | 736,5–736,6                   | 208,7–218,6               | 953,4                      | EQUIVALENT em todas com A |
| `bounded` + `gc.collect()` após cada chamada | `7d7ad03f`, `0beacbc6`, `1fe22d44`                         | 44,1 / 44,7 / 46,3            | 736,4 / **702,5** / **702,5** | 212,7–218,5               | 918,0                      | — (só B)                  |
| `fresh` (instância nova a cada chamada)      | `ee00e182`, `212c6b05`, `22645c7f`                         | 43,3 / 43,5 / 44,1            | 736,5–736,6                   | 212,7–219,3               | 949,3                      | — (só B)                  |
| `reuse` (mantém a instância entre chamadas)  | `06b6fdd0`, `29918aed`, `0afff2b5`                         | 46,6 / 49,0 / **71,9**        | 701,2 / **785,1** / 736,5     | 212,7–217,0               | 951,6                      | — (só B)                  |

\* `d26de681` (43,3 s) e as três rodadas AB rodaram A e B ao mesmo tempo; `4d6d179e` foi só B. O "Tempo" é o `wall_ms` de B registrado pelo laboratório.

## Decisões

| Experimento                      | Efeito medido                                                                                         | Decisão                                                                                                  |
| -------------------------------- | ----------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `gc.collect()` após cada chamada | tempo +3,1% na mediana (44,7 contra 43,3 s); pico estimado −3,7% na mediana, mas só em 2 de 3 rodadas | **não adotado**: o ganho está abaixo do limiar de 10% e não é estável. Fica só como opção do laboratório |
| `fresh`                          | igual ao padrão dentro do ruído (+0,4% no tempo, −0,4% na memória)                                    | **não adotado**: não muda nada mensurável                                                                |
| `reuse`                          | mais lento (+13% na mediana, +66% no pior caso), heap do Python até 785 MB                            | **rejeitado**: pior em tempo e em memória                                                                |

Conclusão comprovada: o heap do Python fica em ~736 MB em todas as políticas. Por isso o pico do
motor B é dominado pelo crescimento do heap do WebAssembly do Pyodide, que nunca devolve memória,
e não pelas instâncias do demoparser2. Hipótese: só uma mudança no próprio parse (menos colunas
de uma vez ou DataFrames menores) reduziria esse pico. Isso mexeria no código oficial, fora do escopo.

## Análise de sub-worker, COOP/COEP e SharedArrayBuffer (sem protótipo)

Fatos do código:

- Um Worker por execução, criado em `browserOfficial.service.ts:179` e encerrado com `terminate()` no
  `finally` (`:279`). O encerramento libera toda a memória do Worker, inclusive o heap WASM.
- A demo é lida sob demanda (`FileReaderSync` sobre `File.slice`, entrada `stream`) e não é copiada
  inteira para o heap do Python.
- `crossOriginIsolated = false` no Chrome e no Edge. O laboratório não envia COOP/COEP
  (`server/app.py:107-110`), então `SharedArrayBuffer` não está disponível.

Avaliação:

| Ideia                                                        | Ganho possível                                                                                                                            | Custo e risco                                                                                                                                                                                  | Decisão                                                                                             |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Sub-worker para o demoparser2 (WASM fora do heap do Pyodide) | separa ~210 MB de instância do processo do Pyodide; o pico **total** não diminui, porque os dois Workers ficam no mesmo processo renderer | cada chamada da ponte passaria a copiar os resultados (DataFrames) entre Workers via `postMessage`, de forma assíncrona. Hoje a ponte é síncrona, e o código oficial chama de dentro do Python | **não prototipado**: sem ganho mensurável no total, e o risco de mudar a ponte oficial é alto       |
| COOP/COEP + `SharedArrayBuffer`                              | permitiria memória compartilhada entre Workers e `measureUserAgentSpecificMemory` (medida real de memória)                                | quebra recursos de outra origem sem CORP (a missão proíbe habilitar headers que quebrem algo sem antes testar em ambiente isolado); o ganho de desempenho para um parse de uma thread é nulo   | **não habilitado**. Possível experimento futuro em outro serviço isolado, só para **medir** memória |
| Transferir buffers (transferables) em vez de copiar          | o arquivo já vai ao Worker como `File` (referência), sem cópia                                                                            | —                                                                                                                                                                                              | já otimizado                                                                                        |
| Backpressure e streaming de saída                            | o resultado sai como um único JSON no fim; o heap JS da página fica em ~63 MB de pico                                                     | baixo                                                                                                                                                                                          | desnecessário: não é o gargalo                                                                      |
| Cancelamento                                                 | `terminate()` imediato; comprovado no Chrome (`4991c428`) e no Edge (`44f3fc46`)                                                          | —                                                                                                                                                                                              | já adequado                                                                                         |
