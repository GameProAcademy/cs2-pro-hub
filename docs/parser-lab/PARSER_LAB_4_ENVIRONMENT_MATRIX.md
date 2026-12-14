# CS2 PRO PARSER LAB 4.0 — fase 7: matriz de ambientes e condições

## 1. O que cada ambiente é (sem exagero)

| Ambiente                                  | Tipo                                                       | Como os limites foram aplicados                                                                            |
| ----------------------------------------- | ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| contêiner do agente (2 vCPU, 8 GiB)       | **VM de nuvem / contêiner**, Linux, Chrome headless e Node | nenhum limite extra                                                                                        |
| GitHub Actions Linux (4 vCPU, 15,6 GiB)   | **VM de CI** (Azure)                                       | CPU por `taskset` (afinidade real), memória por cgroup real (`systemd-run` `MemoryMax`, `MemorySwapMax=0`) |
| GitHub Actions Windows (4 vCPU, 16 GiB)   | **VM de CI**                                               | nenhum limite; Chrome e Edge instalados, Firefox e WebKit do Playwright                                    |
| GitHub Actions macOS (3 vCPU, 7 GiB)      | **VM de CI**                                               | nenhum limite                                                                                              |
| computador do dono (Windows, Chrome/Edge) | **máquina física**                                         | testado no Lab 3.0; no Lab 4.0 o laboratório no Railway já tem as opções novas para o dono rodar           |

Não testados (sem recurso gratuito): máquinas físicas de 1/8/16 CPUs e de 4/16/32 GiB, Safari real
(o "WebKit" abaixo é o WebKit do Playwright, **não** o Safari), Linux físico. Um cgroup de 4 GiB
**não** é uma máquina de 4 GiB: o navegador ainda vê a memória da VM inteira.

## 2. Matriz de CI — run `49175743908` (commit `fcecddfb`, cópias v5 + prefetch)

Demo pública test60 (SHA-256 pinado). 1 rodada de aquecimento + 3 medidas (5 nas linhas de 6
rodadas). "lab4" = cópias aceleradas + prefetch (1 Worker); "base" = motor B sem opções. Tempo =
parede da execução na página do laboratório (inclui carregar o runtime, o hash e o envio).
**Todas as 84 execuções: fingerprint igual ao motor A** (job "Fingerprints identical to engine A":
success).

| Ambiente                              | Base (mediana) | Lab 4.0 (mediana) | Ganho       | Heap Python   | Pico RSS navegador (Linux) |
| ------------------------------------- | -------------- | ----------------- | ----------- | ------------- | -------------------------- |
| Linux Chromium 160, 4 CPU             | 82,7 s         | 59,8 s            | **−27,7 %** | 702 → 322 MiB | 2.043 → 1.845 MiB (−9,7 %) |
| Linux Chromium 160, 2 CPU, cgroup 4G  | 85,9 s         | 65,8 s            | **−23,4 %** | 702 → 322     | 2.041 → 1.833 (−10,2 %)    |
| Linux Firefox 162, 4 CPU              | 112,4 s        | 75,4 s            | **−32,9 %** | 702 → 322     | 2.047 → 1.738 (−15,1 %)    |
| Linux WebKit 27.2 (Playwright), 4 CPU | 72,7 s         | 51,9 s            | **−28,6 %** | 702/749 → 322 | 2.233 → 1.937 (−13,3 %)    |
| macOS Chrome 158 (3 vCPU)             | 82,2 s         | 43,7 s            | **−46,8 %** | 702 → 322     | —                          |
| Windows Chrome 158 (4 vCPU)           | 83,0 s         | 60,1 s            | **−27,6 %** | 702 → 322     | —                          |

Só Lab 4.0 (sem base no mesmo job, para caber no tempo): macOS Edge 44,1 s, Firefox 70,8 s,
WebKit 35,7 s; Windows Edge 60,0 s, Firefox 77,9 s, WebKit 54,2 s; Linux Chromium 1 CPU + cgroup 4G
com perfil automático 70,4 s. Todos 4/4 concluídos.

Observações:

- O ganho na CI (−23 % a −47 %) é menor que no Node (−38 % de parede) porque a parede da página
  inclui etapas fixas (carregar Pyodide, SHA-256 da demo, enviar o resultado ao servidor local).
- Dispersão maior em `linux-chromium-4cpu-lab4` (48,8–60,1 s), `macos-chrome-base` e
  `macos-webkit-lab4`: VMs compartilhadas.
- Pico de memória do navegador: −10 % a −15 % no Linux (o único SO onde o driver lê `/proc`).
- Linha "1 CPU, cgroup 4G, perfil automático": o perfil lê `navigator.deviceMemory` e
  `hardwareConcurrency` do **host**, não do cgroup/afinidade (revisão S3); é "perfil escolhido
  com os valores do host", não um teste de comportamento adaptativo sob 4 GiB.

## 3. Cenários (fase 7)

| Cenário                                        | Situação                                                                                                                                           | Onde                |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| primeiro plano                                 | medido (toda a matriz)                                                                                                                             | acima               |
| aba inativa / minimizada / segundo plano       | medido no Lab 3.0 (Chrome real do dono: ~4× mais lento inativo); causa: prioridade de segundo plano + _throttling_ de Workers. Não muda no Lab 4.0 | Resilience §5       |
| várias abas / Worker concorrente               | 2 parses simultâneos (Lab 3.0): vazão ×1,85, memória ×2                                                                                            | WASM parallelism §5 |
| pouca memória                                  | cgroup 4G na CI: OK (4/4)                                                                                                                          | acima               |
| CPU limitada                                   | 1 e 2 CPUs na CI: OK                                                                                                                               | acima               |
| cancelar / reprocessar                         | medido (Chrome headless)                                                                                                                           | Resilience §3       |
| corte de rede, suspensão do SO, execução longa | herdados do Lab 3.0 / não retestados                                                                                                               | Resilience §5       |
