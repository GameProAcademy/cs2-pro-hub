# CS2 PRO — Parser Lab 5.2 — Worker, IndexedDB e ciclo de vida

Branch `lab/parser-lab-5-2`. Somente laboratório.

**Tipos de evidência:**
- **FÍS** — computador físico do usuário;
- **HL** — Chrome headless no contêiner;
- **UNIT** — vitest com IndexedDB simulado e relógio falso;
- **DOC** — só desenho.

## 1. Problemas do Lab 5.1 confirmados no código

| # | Problema | Onde estava | Consequência real |
|---|---|---|---|
| 1 | O heartbeat rodava no mesmo Worker do parse | 5.1 `lifecycle/runner.ts` (`setInterval` + `parse` no mesmo event loop) | O Python oficial roda síncrono dentro do Pyodide (um `runPython` que chama a ponte). O event loop fica bloqueado durante todo o parse: sem timer, sem escrita no IndexedDB, sem leitura de cancelamento. **Medido:** no host do laboratório o amostrador de 1 s (`STAGES_OUT`) não registrou nenhuma amostra durante 250 s de execução. |
| 2 | Uma execução legítima era marcada como abandonada | `STALE_MS = 15 s` sem heartbeat | Uma etapa síncrona de Python mais longa que isso (ancient329: até 92 s entre duas chamadas da ponte) fazia uma execução viva virar `interrupted`. |
| 3 | `finish()` ignorava cancelamento | 5.1 `runStore.finish` checava só estado e dono | Um cancelamento pedido depois do último checkpoint era sobrescrito por `done`. |
| 4 | Dono sem fencing | 5.1 só `ownerId` | Um runner antigo com o mesmo `ownerId` podia voltar a escrever. |
| 5 | Criação concorrente | `store.create` = `add` | Duas abas criando o mesmo run davam `ConstraintError`. **Achado no Chrome:** a primeira execução da sonda de duas abas falhou. |

## 2. Desenho do Lab 5.2

`página (watch + recuperação) → Worker supervisor (registro, lease, heartbeat) → Worker motor aninhado (Pyodide + adaptador)`

**Supervisor** (`lifecycle/supervisor.ts`, `lifecycle/browser/supervisor-worker.ts`):
- não faz parse; é o único que escreve no registro;
- o event loop dele nunca bloqueia, então o heartbeat (2 s) é real.

**Motor** (`browser/engine-worker.ts`):
- não toca no IndexedDB;
- manda checkpoints por `postMessage`, que funciona de dentro de uma chamada síncrona:
  - passe do adaptador: a cada 2.048 pacotes;
  - cada chamada da ponte;
  - cada etapa (assets, pyodide, packages, official, digests).

**Liveness em duas partes** (`runStore.ts`):
- `heartbeatAt`: o supervisor está vivo;
- `progressAt` / `progressSeq`: o motor avançou de fato.

**Limites:**
- `STALE_MS = 30 s`: o supervisor sumiu (aba fechada) → `interrupted`.
- `engineSilenceMs`: o motor sem checkpoint → `failed` + `terminate()`. A página usa **300 s**.
  - **Base medida:** maior silêncio entre dois checkpoints, sempre o Python oficial depois da última chamada da ponte (`STAGES_OUT`, contêiner):
    - test60: 24–28 s;
    - cache112: 42–49 s;
    - ancient329, fora do limite de 128 MiB: 92–97 s. O motor B tem os mesmos silêncios.
  - O físico foi ~3,1× mais lento que o contêiner (§4), então cache112 ≈ 150 s. 300 s dá ~2× de folga sobre isso.

**Lease (fencing):**
- `claim` incrementa `lease`;
- `heartbeat`, `progress`, `finish` e `fail` exigem estado `running` + `ownerId` + `lease`;
- um runner antigo nunca escreve.

**Cancelamento:**
- `requestCancel` grava `cancelRequested`;
- o supervisor vê no próximo heartbeat (≤ 2 s) ou na hora, pelo aviso no BroadcastChannel;
- então dá `terminate()` no motor, que funciona mesmo no meio de uma chamada síncrona.

**Ponto de commit (definição):**
- o resultado só é válido quando `finish()` grava resultado + `done` na mesma transação;
- se houver `cancelRequested` nessa transação, o run vira `cancelled` e nada é gravado;
- depois de `done`, cancelar não faz nada e o resultado continua válido.

**Criação:** `ensure()` faz get-or-add numa única transação `readwrite`.

**Recuperação:**
- ao abrir, a página roda `recoverOnStart` → `sweepStale`;
- `interrupted` nunca é retomado sozinho;
- reiniciar é uma nova tentativa (`attempt + 1`, `lease + 1`).

**Sem hacks:** sem áudio silencioso, sem Wake Lock, sem service worker.

## 3. Testes automatizados

| Teste | Tipo | Resultado |
|---|---|---|
| `tests/lifecycle.test.ts` (14) | UNIT | PASS (local e CI): done; claim com erro de armazenamento resolve `failed`; run interrompido continua aberto para a demo; heartbeat mantém vivo um motor bloqueado por 35 s e motor mudo falha; cancelamento durante chamada bloqueada; cancelamento antes do commit vence; cancelamento depois de `done` não faz nada; crash do motor; dois supervisores → um só claim; fencing com o mesmo `ownerId`; aba fechada → interrupted → tentativa 2; watcher; idempotência por demo; criação concorrente |
| `lifecycle/browser/driver.mjs` (9 cenários) | HL Chrome 158 | PASS em 8. O 9º (`hiddenTab`) **não conta**: o headless manteve `visible` com outra aba na frente. O teste real de aba oculta é o físico (§4). A CI verifica 8 cenários. — `results/lifecycle_headless.json`: 1º plano; freeze por CDP; fechar/reabrir (interrupted após 30 s, tentativa 2 = done); reload após done; cancelamento (9 ms via BroadcastChannel); motor bloqueado 12 s sem checkpoint (idade do heartbeat no meio = 1.991 ms); motor mudo além do limite (failed: "engine silent for 5983 ms"); duas abas (`["done","not-claimed"]`); aba oculta (o headless reporta `visible`, limitação conhecida) |

## 4. Teste físico (FÍS)

**Ambiente:**
- máquina do usuário "predador", Windows 10/11 x64, 20 threads lógicos, `navigator.deviceMemory` = 16;
- **Microsoft Edge 159** (`Edg/159.0.0.0`) e **Chrome 158**, controlados pela extensão Claude in Chrome;
- o laboratório roda numa aba da origem do laboratório Railway já existente (`parser-lab-lab.up.railway.app`), **sem nenhuma alteração** no servidor nem no Lab 4.0;
- código carregado de `raw.githubusercontent.com` no commit do laboratório, com SHA-256 fixado (`browser/bootstrap.js`);
- Pyodide e wheels vêm do jsDelivr e o motor confere cada SHA-256 contra os pins do produto;
- demo: test60 pública (60,6 MB), mantida no Cache Storage da origem.

| Cenário | Resultado | Evidência (registro do run) |
|---|---|---|
| 1º plano, motor 5.2 | `done`, **EQUIVALENT** (fingerprint = referência CPython), 223,2 s | `run-1797289708701` |
| 1º plano, motor oficial (dp2 WASM, base Lab 4.0) | `done`, **EQUIVALENT**, 235,0 s | `run-1797290099266` |
| Aba oculta (outra aba na frente por 44 s, inclusive no fim) | `done` **com a aba oculta**; resultado lido depois do IndexedDB; EQUIVALENT; 225,2 s | `run-1797290341330`, eventos `visibility:hidden` 23:22:02 → `done` 23:22:46 |
| Cancelamento durante o passe síncrono do adaptador | `cancelled` em **107 ms** | `run-1797290580819` |
| Reload no meio do passe | interrupted (`no heartbeat for 48178 ms`); reinício = tentativa 2 / lease 2 → `done`, EQUIVALENT, 230,8 s | `run-1797290611328` |
| Aba fechada no meio | `pagehide` + `visibility:hidden` registrados; interrupted após 35 s | `run-1797291208654` |
| Duas tentativas de reinício simultâneas (dois Workers supervisores no mesmo ms) | uma só fica com o run (tentativa 2, lease 2); a outra: `not-claimed`; o vencedor termina EQUIVALENT em 231,5 s | `run-1797291208654` |
| Demo acima de 128 MiB (arquivo sintético de 134.217.729 bytes) | **não iniciado**: `DEMO_TOO_LARGE`, nenhum registro criado | log 23:32:12 |

**Observação sobre o tempo físico (~3× o contêiner):**
- os dois motores ficaram igualmente lentos na mesma máquina e na mesma sessão (E 223–231 s, B 235 s);
- **HIPÓTESE** (não medida): a janela do Edge não estava em primeiro plano no Windows, porque o usuário estava em outro app. O próprio Lab 4.0 avisa que uma aba sem primeiro plano roda ~4× mais devagar no Windows (medido no Lab 3.0).

**Chrome 158 físico** (Browser 2, usado com autorização do usuário):
- test60 no motor 5.2: EQUIVALENT, 162,3 s;
- test60 no dp2: EQUIVALENT, 223,4 s;
- cache112 (escolhida pelo usuário, só local) no dp2: EQUIVALENT, 166,6 s;
- cache112 no 5.2: EQUIVALENT, 226,4 s;
- cancelamento: 90 ms.

Os tempos físicos variam muito (ver a compatibilidade dos navegadores §3). Detalhe em `results/physical_edge_chrome.json`.

**Não testados fisicamente:**
- janela minimizada; freeze real de página; descarte da aba;
- perda de conexão;
- duas **abas** reais disputando o mesmo instante: feito com dois Workers numa aba.

## 5. Riscos que permanecem

- O motor oculto continua processando, porque Workers dedicados não sofrem throttling intensivo. Mas o Windows/Edge pode reduzir a prioridade do processo; no produto, mostrar o aviso de manter em primeiro plano.
- Uma página congelada (freeze) pode pausar o supervisor também. Nesse caso, ao voltar, o heartbeat segue, ou o run vira interrupted e é reiniciado: nunca corrompe, porque o lease impede o commit do antigo.
- `engineSilenceMs` de 300 s deixa um motor travado ocupar até 5 min antes do fallback. Um checkpoint dentro do Python oficial exigiria mexer no código oficial, o que não foi feito.
