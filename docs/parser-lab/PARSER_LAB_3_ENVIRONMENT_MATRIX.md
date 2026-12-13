# CS2 PRO PARSER LAB 3.0 — fases 3 e 6: matriz de ambientes e investigação do Chrome

## Tipos de ambiente (nunca confundidos)

| Código                  | O que é                                                                                                                                                      | Classificação                                                                                                      |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| **W-REAL**              | notebook Windows 11 do operador ("predador"), x64, 20 threads, ~16 GB, Chrome 158 e Edge 159 instalados, **navegador com interface** (não headless)          | **hardware real**                                                                                                  |
| **GH-LINUX**            | runner do GitHub Actions `ubuntu-latest`: VM Azure com 4 vCPU e 15,6 GiB; Chromium 160, Firefox 162 e WebKit 27.2 (Playwright), **headless**                 | **máquina virtual real**                                                                                           |
| GH-LINUX + `taskset -c` | o mesmo runner, com o processo do navegador e os seus filhos fixados em 1 ou 2 CPUs (afinidade real do kernel)                                               | **simulação de CPU** (limite real; a CPU de base é a da VM)                                                        |
| GH-LINUX + cgroup       | o mesmo runner, com o navegador num scope systemd `MemoryMax=4G/8G` (`MemorySwapMax=0` a partir de `c6b5b4a0`)                                               | **simulação de memória** (cgroup real, que **não** é uma máquina de 4/8 GB: o SO e o resto continuam com 15,6 GiB) |
| **GH-WIN**              | runner `windows-latest`: VM com Xeon Platinum 8370C, 4 vCPU e 16 GiB; Chrome 158 e Edge 158 instalados; Firefox 162 e WebKit 27.2 (Playwright); **headless** | **máquina virtual real**                                                                                           |
| **GH-MAC**              | runner `macos-latest`: VM Apple M1 (virtual), 3 vCPU e 7 GiB; Chrome 158 e Edge 158 instalados; Firefox 162 e WebKit 27.2 (Playwright); **headless**         | **máquina virtual real**                                                                                           |
| L2                      | contêiner do agente: 2 vCPU e 7,8 GiB, Chrome for Testing 158 headless, Node 22                                                                              | contêiner limitado                                                                                                 |

WebKit do Playwright **não é o Safari**: é o mesmo motor (JavaScriptCore), com outro app. O Safari
real fica **NOT TESTED**. Android e iOS: **NOT TESTED** (sem dispositivos nem runners gratuitos).
Máquinas com 8, 16 ou 20+ vCPU e com 32 GB na CI: **NOT TESTED** (exigem runners pagos). Os 20
threads e os 16 GB só existem no W-REAL.

Todas as linhas da CI usam a demo **pública** test60 (SHA-256 `84a1a419…`, fixada no workflow).
Cada ambiente tem o seu servidor do laboratório descartável, sem relação com o Railway nem com a
produção. Rodadas: 1 de aquecimento + 3 medidas. Workflow:
`.github/workflows/parser-lab-3-matrix.yml`; driver `lab/parser-lab/tools/matrix.mjs`; resumo
`tools/matrix_summary.py`.

## Matriz (motor B, test60) — resultados da CI

Tempo = `wall_ms` do motor B (Worker), sem o upload. "= A" = impressão digital do resultado
(seções do HOT + 1.012 folhas RAW/parse, sem identidade e ambiente) idêntica à do motor A.
A referência é o motor A rodando no contêiner do laboratório no próprio runner Linux, que
também deu EQUIVALENT na comparação completa A × B (3 de 3 rodadas).

| Ambiente                                                  | Navegador    | Sucesso             | Aquecimento | Medidas mín / mediana / máx | heap Python | = A     |
| --------------------------------------------------------- | ------------ | ------------------- | ----------- | --------------------------- | ----------- | ------- |
| GH-LINUX, 4 vCPU, **A+B** (A no contêiner ao mesmo tempo) | Chromium 160 | 4/4 (4× EQUIVALENT) | 84,1 s      | 57,9 / 67,6 / 79,4 s        | 702 MiB     | **SIM** |
| GH-LINUX, `taskset` 2 CPU                                 | Chromium 160 | 4/4                 | 60,6 s      | 65,8 / 76,2 / 76,2 s        | 702 MiB     | **SIM** |
| GH-LINUX, 4 CPU, cgroup 8 GB                              | Chromium 160 | 4/4                 | 73,6 s      | 72,7 / 73,4 / 73,7 s        | 702 MiB     | **SIM** |
| GH-LINUX, 2 CPU, cgroup 4 GB                              | Chromium 160 | 4/4                 | 75,9 s      | 76,5 / 77,1 / 78,8 s        | 702 MiB     | **SIM** |
| GH-LINUX, **1 CPU**, cgroup 4 GB                          | Chromium 160 | 4/4                 | 85,1 s      | 65,4 / 67,2 / 71,2 s        | 702 MiB     | **SIM** |
| GH-LINUX, 4 vCPU                                          | Firefox 162  | 4/4                 | 79,1 s      | 86,1 / 87,2 / 87,6 s        | 702 MiB     | **SIM** |
| GH-LINUX, 4 vCPU                                          | WebKit 27.2  | 4/4                 | 57,4 s      | 49,3 / 52,4 / 57,5 s        | 702 MiB     | **SIM** |
| GH-WIN                                                    | Chrome 158   | 4/4                 | 78,4 s      | 76,5 / 77,4 / 77,5 s        | 702 MiB     | **SIM** |
| GH-WIN                                                    | Edge 158     | 4/4                 | 79,7 s      | 79,0 / 80,3 / 86,2 s        | 702 MiB     | **SIM** |
| GH-WIN                                                    | Firefox 162  | 4/4                 | 109,6 s     | 107,0 / 108,0 / 109,5 s     | 702–748 MiB | **SIM** |
| GH-WIN                                                    | WebKit 27.2  | 4/4                 | 71,0 s      | 70,8 / 70,8 / 71,3 s        | 702 MiB     | **SIM** |
| GH-MAC                                                    | Chrome 158   | 4/4                 | 67,0 s      | 71,5 / 78,8 / 85,6 s        | 702–748 MiB | **SIM** |
| GH-MAC                                                    | Edge 158     | 4/4                 | 83,6 s      | 60,8 / 61,0 / 73,1 s        | 702 MiB     | **SIM** |
| GH-MAC                                                    | Firefox 162  | 4/4                 | 104,6 s     | 94,2 / 98,4 / 99,2 s        | 702–748 MiB | **SIM** |
| GH-MAC                                                    | WebKit 27.2  | 4/4                 | 44,8 s      | 41,7 / 48,2 / 55,6 s        | 702 MiB     | **SIM** |

Observações sobre os dados:

- **Origem das linhas:** todas são da execução `49145206928` (commit `06d1740b`), com o driver já
  corrigido (uma linha por run real). Memória do navegador inteiro, somando a árvore de processos em
  `/proc`, só no Linux:
  - Chromium: total de 1,70–2,06 GiB, renderer até 1,67 GiB;
  - Firefox: total de 1,92–2,09 GiB;
  - WebKit: total de 1,85–2,28 GiB.
- **Variação entre VMs:** a execução anterior (`49141456241`, outra VM do mesmo tipo) mediu
  60,8–65,8 s nos mesmos perfis Chromium, contra 67–77 s nesta. Tempos da CI só se comparam dentro
  da mesma execução. Mesmo dentro dela, a ordem 1 CPU < 2 CPU desta execução é ruído: o motor B não
  usa mais de um núcleo.
- **Impressão digital:** em **todas** as execuções concluídas da matriz (60 runs na execução `49145206928`, nos 15 ambientes, mais 33 runs distintos da execução anterior em Linux e macOS), sem nenhuma falha, a impressão digital
  do motor B foi idêntica à do motor A. Nenhuma falha em nenhuma execução.
- **Memória do Pyodide:** é a mesma em todos os navegadores e sistemas (702 MiB, às vezes 748–749
  MiB por crescimento geométrico do heap). Ela depende do código oficial, não do navegador.
- **Tempo:** varia ~2× entre navegadores na mesma VM. Ordem: WebKit < Chromium (Chrome/Edge) <
  Firefox. Não houve erro de memória mesmo com cgroup de 4 GB.
- **CPU:** limitar a 1–2 CPUs não piora o tempo de forma mensurável, porque o motor B é
  single-threaded (1 CPU: 67,2 s; 2 CPUs: 76,2 s; 4 CPUs/8 GB: 73,4 s, na mesma execução).

### Confirmação com as regras estritas (execução `49149507718`, commit `64a539c4`)

Regras: o sucesso conta só se o motor B terminou; o job falha sem referência do motor A, se algum
ambiente tiver 0 sucessos ou se algum resultado diferir. Memória com `MemorySwapMax=0`. Há uma linha
só-B de 4 vCPU, separada da linha A+B com contenção. Resultado: **16 ambientes, 64/64 execuções
concluídas, todas com impressão digital = A**; job de resumo verde.

| Ambiente (mediana das 3 medidas) | Chromium/Chrome | Edge   | Firefox | WebKit | RSS do navegador (Linux) |
| -------------------------------- | --------------- | ------ | ------- | ------ | ------------------------ |
| GH-LINUX 4 vCPU (só B)           | 81,6 s          | —      | 110,3 s | 72,0 s | 2,03–2,24 GiB            |
| GH-LINUX 4 vCPU + cgroup 8 GB    | 80,6 s          | —      | —       | —      | 2,04 GiB                 |
| GH-LINUX 2 CPU / 2 CPU + 4 GB    | 84,4 / 84,3 s   | —      | —       | —      | 2,07 / 2,05 GiB          |
| GH-LINUX 1 CPU + 4 GB            | 86,7 s          | —      | —       | —      | 1,71 GiB                 |
| GH-LINUX A+B (contenção)         | 90,7 s          | —      | —       | —      | 2,05 GiB                 |
| GH-WIN                           | 84,3 s          | 84,5 s | 116,5 s | 76,1 s | não medido               |
| GH-MAC                           | 81,9 s          | 62,8 s | 107,9 s | 51,8 s | não medido               |

Nesta VM Linux (mais lenta que a das execuções anteriores), 1, 2 e 4 CPUs ficam em 80–87 s. Isso
confirma que o número de núcleos quase não importa para o motor B.

## Cenários de estresse

| Cenário                                                               | Onde                           | Resultado                                                                                                      |
| --------------------------------------------------------------------- | ------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| Pouca memória (cgroup 4 GB)                                           | GH-LINUX                       | conclui; mesmo resultado; o total do navegador (até 2,05 GiB) cabe no limite                                   |
| CPU limitada (1 CPU)                                                  | GH-LINUX                       | conclui; sem perda mensurável                                                                                  |
| Alta utilização de CPU                                                | GH-LINUX AB (A ao mesmo tempo) | motor B 57,9–79,4 s (maior dispersão, ±32%) contra ±1–4% nas linhas só-B; resultado idêntico (4× EQUIVALENT)   |
| Várias abas / aba em segundo plano                                    | W-REAL Chrome                  | **~4× mais lento** (ver Chrome abaixo)                                                                         |
| Worker concorrente / duas demos                                       | L2-Node                        | as duas concluem; vazão 1,85× com 2 vCPU; memória 2×                                                           |
| Cancelamento, falha de memória, recuperação, repetição, longa duração | L2-Chrome, lab                 | `PARSER_LAB_3_RESILIENCE_REPORT.md`; 5 rodadas seguidas no W-REAL sem degradação com a aba ativa (43,5–44,5 s) |

## Fase 6 — o Chrome no Windows (W-REAL): causa encontrada

### Ferramenta

Aba **Diagnóstico** do laboratório (`frontend/diagnostics.ts`). Cargas fixas, sem demo:

- laço JS (thread principal e Worker);
- o mesmo laço em WASM;
- alocação de 10 milhões de objetos;
- crescimento de `WebAssembly.Memory` até 512 MiB;
- cópia de 10 × 64 MiB;
- latência de `setTimeout(0)`;
- 1, 2 e 4 Workers simultâneos.

Os resultados vão automaticamente para o laboratório (`/api/diagnostics`), com o navegador e o
estado de visibilidade. Durante as execuções do motor B, a página também registra **quanto tempo
ficou oculta** (`memory.visibility`, a partir de `c6b5b4a0`).

### Medições (medianas de 3 rodadas, ms; menor é melhor)

| Estado                                                      | JS (Worker) | WASM | alocação | cópia 64 MiB | `setTimeout(0)` | 4 Workers |
| ----------------------------------------------------------- | ----------- | ---- | -------- | ------------ | --------------- | --------- |
| Chrome, sessão antiga (13:48)                               | 3.260       | 819  | 2.034    | 287          | **14,3**        | 1.487     |
| Edge, mesma hora                                            | 762         | 166  | 314      | 54           | 4,6             | 405       |
| Chrome **reiniciado**, aba ativa, janela maximizada (15:01) | 817         | 171  | 267      | 51           | 4,8             | 409       |

Motor B no Chrome (W-REAL, test60), na mesma sessão e com a mesma demo:

| Hora        | Situação relatada pelo operador                                                     | Tempo do motor B            |
| ----------- | ----------------------------------------------------------------------------------- | --------------------------- |
| 15:05–15:14 | aba do laboratório **não ativa** (operador no Gerenciador de Tarefas/Configurações) | 214,9 / 226,6 / 164,2 s     |
| 15:15–15:19 | aba do laboratório **ativa** (confirmado com captura)                               | 43,5 / 44,5 / 42,2 / 43,2 s |
| 15:21–15:23 | operador em **outra aba** da mesma janela (confirmado com captura)                  | **167,1 s**                 |

Edge no mesmo computador, Lab 2.0 e 3.0, aba sempre ativa: 43–46 s.

### Conclusão (comprovado por manipulação controlada)

- Quando a aba do laboratório não é a aba ativa, o Chrome passa o processo dela para prioridade de
  fundo. No Windows 11, isso aparece como a folha verde do **modo de eficiência / EcoQoS** no
  Gerenciador de Tarefas.
- Resultado: tudo fica **~4× mais lento**. JS, WASM, alocação e cópias são atingidos por igual.
  Timers perdem a alta resolução (14 ms em vez de 4–5 ms).
- Isso **não** é um problema do V8, do WASM, do parser nem de memória. A memória foi igual nos dois
  estados.

Hipóteses descartadas, com a prova:

| Hipótese                                | Como foi descartada                                                                              |
| --------------------------------------- | ------------------------------------------------------------------------------------------------ |
| bateria / Economia de energia do Chrome | notebook na tomada; Economia de energia só ativa com ≤20% de bateria (captura do operador)       |
| vazamento ou pressão de memória         | heap do Python, instância WASM e heap JS iguais nas rodadas rápidas e lentas                     |
| WASM ou JIT do V8                       | as cargas de JS puro e de WASM ficam igualmente lentas; o mesmo V8 (Edge) é rápido               |
| degradação com o tempo                  | 5 rodadas seguidas com a aba ativa, sem degradação; lentidão logo na 1ª rodada com a aba inativa |
| térmico                                 | o Edge, rodando na mesma hora, manteve 43–46 s; a velocidade volta assim que a aba é ativada     |

Desmarcar o modo de eficiência no Gerenciador de Tarefas **não resolve de forma estável**. O Windows
ou o Chrome volta a ligá-lo (o operador viu a folha verde reaparecer), como relatam outros usuários
(Microsoft Q&A).

Por que o Edge não mostrou o problema: nos testes, a aba do laboratório no Edge ficou sempre ativa
numa janela própria. Não se testou o Edge com a aba inativa. Pela mesma lógica de fundo do Chromium,
é provável que ele se comporte igual, mas isso é **hipótese, não testada**.

### O que o laboratório faz agora

- Aviso fixo na tela de processamento: "Mantenha esta aba ativa durante o motor B…".
- Registro do tempo oculto em cada execução, para separar "máquina lenta" de "aba em segundo plano"
  nos benchmarks.
- Recomendação para o produto, não implementada: detectar `visibilitychange`, avisar e oferecer o
  processamento no servidor quando a aba ficar oculta por muito tempo.

### Limitação da coleta automática

A extensão de automação usada para rodar os testes faz a página relatar `visible` e `focus=true`
mesmo com a aba inativa. Por isso:

- o estado de primeiro ou segundo plano veio das capturas e das confirmações do operador;
- a medição de memória por processo veio do Gerenciador de Tarefas (capturas), porque ele roda
  elevado e não pode ser lido por automação.

Não há API web que meça a memória total do navegador sem isolamento de origem
(`measureUserAgentSpecificMemory` exige `crossOriginIsolated`). O heap JS **não** foi tratado como
RSS em nenhum lugar.
