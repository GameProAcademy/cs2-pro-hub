# CS2 PRO — Parser Lab 5.2 — Compatibilidade de navegadores

**Legenda:**
- **FÍS** — computador físico do usuário;
- **HL** — Chrome headless (contêiner ou CI);
- **NT** — não testado.

## 1. Ambientes

| Ambiente | Tipo | Detalhe |
|---|---|---|
| Edge 159 (`Edg/159.0.0.0`) | **FÍS** | Windows x64, 20 núcleos lógicos, `deviceMemory` = 16; extensão Claude in Chrome ("Browser 1") |
| Chrome 158 (`Chrome/158.0.0.0`) | **FÍS** | mesma máquina; extensão no "Browser 2", usado com autorização do usuário (14/12) |
| Chrome 158.0.8127.107 headless | HL | contêiner Linux, 2 vCPU, 8 GB |
| Chrome do runner `ubuntu-latest` (headless) | HL (CI) | workflow `parser-lab-5-2.yml`, job `browser` |
| Firefox, Safari, móvel | NT | não havia esses navegadores disponíveis |

## 2. Capacidades medidas (sonda física, Edge 159)

Artifact privado "Lab 5.2 sonda de capacidades", `results/` e a seção 3 do relatório de ciclo de vida:

| Recurso | Edge 159 FÍS | Observação |
|---|---|---|
| Module Worker | ok | — |
| Worker aninhado (dentro de Worker) | ok | necessário para supervisor + motor |
| `import()` de blob dentro de Worker | ok | o motor importa o Pyodide dos bytes verificados |
| WebAssembly (página e Worker) | ok | — |
| IndexedDB (página e Worker) | ok | — |
| BroadcastChannel, Web Locks | ok | — |
| `crossOriginIsolated` | false | não exigido: nenhum SharedArrayBuffer |
| `performance.memory` | página: sim; Worker: não | a memória do motor vem do heap do Pyodide (`HEAP8.length`) |
| Página `file://` | bloqueada | a extensão não navega para `file://`; não é caminho de teste |
| Artifact claude.ai (CSP) | Workers, WASM e IndexedDB ok; `fetch` para CDN bloqueado | por isso o teste usou a origem do laboratório |

## 3. Resultados físicos

Detalhe em `results/physical_edge_chrome.json`. Verdito pelo fingerprint contra a referência CPython.

| Navegador | Demo | Motor | Estado | Equivalência | Parede (s) |
|---|---|---|---|---|---|
| Edge 159 | test60 | 5.2 cs2parser | done | **EQUIVALENT** | 223,2 |
| Edge 159 | test60 | oficial dp2 WASM | done | **EQUIVALENT** | 235,0 |
| Edge 159 | test60 | 5.2 (aba oculta no fim) | done | **EQUIVALENT** | 225,2 |
| Edge 159 | test60 | 5.2 (tentativa 2 após reload) | done | **EQUIVALENT** | 230,8 |
| Edge 159 | test60 | 5.2 (tentativa 2 após aba fechada + corrida de reinício) | done | **EQUIVALENT** | 231,5 |
| Edge 159 | test60 | oficial dp2 WASM | done | **EQUIVALENT** | 228,4 |
| Chrome 158 | test60 | 5.2 cs2parser | done | **EQUIVALENT** | 162,3 |
| Chrome 158 | cache112 (privada, escolhida pelo usuário, só local) | oficial dp2 WASM | done | **EQUIVALENT** | 166,6 |
| Chrome 158 | cache112 | 5.2 cs2parser | done | **EQUIVALENT** | 226,4 |
| Chrome 158 | test60 | oficial dp2 WASM | done | **EQUIVALENT** | 223,4 |
| Chrome 158 | cache112 | cancelamento no passe | cancelled em 90 ms | — | — |
| Edge 159 | test60 | cancelamento no passe | cancelled em 107 ms | — | — |
| Edge 159 | sintético de 128 MiB + 1 B | — | não iniciado (`DEMO_TOO_LARGE`) | — | — |

**Os tempos físicos não servem para comparar motores.** Na mesma máquina, o passe do adaptador variou de 3,6 s (test60, Chrome) a 37,4 s (cache112, Chrome), contra 1,6× esperado pelo contêiner. Durante essas execuções o navegador trocou de visibilidade várias vezes, porque a ferramenta alternava entre os dois navegadores e o usuário usava a máquina.

- **HIPÓTESE** (não medida): prioridade de processo reduzida pelo Windows para janela sem foco. O Lab 4.0 já registrava ~4× no Lab 3.0.
- **Comparação controlada de tempo:** o contêiner, com rodadas alternadas, é a do relatório de benchmarks.

## 4. Não verificado

- Firefox e Safari: NT. O motor exige Worker aninhado e FileReaderSync (dp2) — ambos existem no Firefox; no Safari, Workers aninhados só desde a 15.5. Nada medido.
- Janela minimizada, freeze e descarte real, perda de rede: NT fisicamente (freeze só por CDP no headless).
- Máquinas de 4 e 8 GB: NT.
- Demos acima de 128 MiB no navegador: não se aplica (limite do cliente).
