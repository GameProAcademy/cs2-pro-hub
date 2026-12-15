# Matriz de testes

## Executados nesta missão (local, 2026-12-14)

| Suite                                          | Resultado                 | Natureza                                                                                                                                                             |
| ---------------------------------------------- | ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `normalizeDemo.test.ts`                        | 33/33                     | SIMULATED: mesma demo sintética em dem/bz2/zst/gz (+ multistream/multiframe) → mesmo SHA `FX.sha256`; 18 negativos; limites; timeout; cancelamento; lacuna zstd      |
| `contract.test.ts`                             | 24/24                     | router, idempotência, classes, matriz, isolamento estático                                                                                                           |
| importer + steam + integrations (antes/depois) | 329/329                   | adaptadores FACEIT/GC/Steam agora passam pelo normalizador                                                                                                           |
| Suite completa `vitest run`                    | 4641 passaram, 2 falharam | as 2 falhas também acontecem sem a mudança local: `r25NoPersonalEmails` (timeout de 30 s neste ambiente) e `uploadLifecycleConcurrency` (`initdb` ausente, exit 127) |
| `tsc --noEmit`, `eslint`                       | limpos                    | 0 erros (125 avisos preexistentes)                                                                                                                                   |

Fixtures: `src/test-fixtures/simulated-containers.json`, gerado por `scripts/hybrid-parser/make_simulated_containers.py` (determinístico; o SHA do JSON regenerado foi igual nas duas execuções). O gerador TS e o Python produzem a mesma demo byte a byte (teste).

## Equivalência entre contêineres

| Contêiner            | Origem simulada | SHA-256 normalizado |
| -------------------- | --------------- | ------------------- |
| `.dem`               | Gamers Club     | = referência        |
| `.dem.bz2` (-9)      | Steam           | = referência        |
| `.dem.bz2` 2 streams | Steam           | = referência        |
| `.dem.zst` (-3)      | FACEIT          | = referência        |
| `.dem.zst` 2 frames  | FACEIT          | = referência        |
| `.dem.gz`            | —               | = referência        |

## Herdado do Lab 5.2 (NÃO reexecutado nesta missão)

Motor cs2parser 3.1.1 + adaptador, branch `lab/parser-lab-5-2` `1deb3e41`, CI run 49437457887: 6 demos (test60, cache112, ancient329, mirage266, demo362, mirage391) EQUIVALENTES ao demoparser2 0.42.2; Edge 159 (6 execuções) e Chrome 158 (4 + cancelamento) EQUIVALENTES em test60/cache112; medianas no container: 69,1 / 71,2 / 231,0 / 200,4 / 225,9 / 278,4 s. Detalhes: `docs/parser-lab/PARSER_LAB_5_2_*` na branch do lab.

## NÃO TESTADO

- Demos reais de FACEIT, Gamers Club e Steam pela extensão (sem demo disponível nas contas; já registrado no checkpoint central).
- Firefox e Safari: tratados como `UNSUPPORTED_BROWSER` → só servidor.
- 8 GB / 4 GB físicos: só simulação pelo modelo de memória.
- Motor do navegador dentro do app de produção (não promovido).
