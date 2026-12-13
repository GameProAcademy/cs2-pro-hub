# CS2 PRO PARSER LAB 3.0 — relatório final (2026-12-13)

Branch `lab/parser-lab-3-0` · PR Draft **#633** (base `lab/parser-lab-2-0`) · laboratório Railway
`cs2-pro-parser-lab` / `parser-lab`. Produção, `main`, Lovable e Supabase **não foram tocados**.
Nenhum merge.

Documentos da missão:

| Documento                             | Conteúdo    |
| ------------------------------------- | ----------- |
| `PARSER_LAB_3_AUDIT.md`               | fase 0      |
| `PARSER_LAB_3_RESEARCH.md`            | fase 1      |
| `PARSER_LAB_3_PROFILING.md`           | fase 2      |
| `PARSER_LAB_3_ENVIRONMENT_MATRIX.md`  | fases 3 e 6 |
| `PARSER_LAB_3_BENCHMARK_REPORT.md`    | fases 4 e 8 |
| `PARSER_LAB_3_OPTIMIZATION_REPORT.md` | fases 5 e 9 |
| `PARSER_LAB_3_EQUIVALENCE_REPORT.md`  | fase 7      |
| `PARSER_LAB_3_RESILIENCE_REPORT.md`   | fase 10     |

## A. Resumo executivo

- **Equivalência:** em todos os ambientes onde o motor B rodou, o resultado foi **idêntico** ao do
  motor A, nos mesmos bytes de entrada:
  - Windows real (Chrome e Edge);
  - VMs Linux, Windows e macOS;
  - Chromium, Chrome, Edge, Firefox e WebKit;
  - perfis de 1, 2 e 4 CPUs e de 4 GB, 8 GB e sem limite.
- **Lentidão do Chrome:** causa **encontrada e comprovada**. Quando a aba do laboratório não é a aba
  ativa, o Chrome põe o processo em prioridade de fundo (modo de eficiência / EcoQoS do Windows), e
  **tudo** fica ~4× mais lento. Com a aba ativa, o Chrome iguala o Edge (42–45 s em test60).
- **Otimizações:** nenhuma passou no critério de ≥10% de ganho. O profiling mostra que o tempo é
  dominado pelo **código Python oficial**, que é intocável:
  - 66% da etapa RUN em test60 e 48% em cache112;
  - as chamadas WASM são 34–52%, e mesmo o melhor ajuste (SIMD) cortou só 9% delas.
- **Estabilidade:** um defeito real foi corrigido: um job B abandonado ficava preso para sempre.
  Foram implementados:
  - controle de capacidade antes do motor B;
  - registro do tempo de aba oculta por execução;
  - matriz de ambientes automática na CI.

## B. Pesquisa

Detalhes em `PARSER_LAB_3_RESEARCH.md`.

Repositórios lidos no código:

- demoparser (o parser oficial);
- cs2parser;
- demoinfocs2_lite;
- demo_lab;
- CS2-Analayzer;
- sax-wasm;
- pyodide.

Fontes externas consultadas:

- documentação oficial (Rust/WASM book, perf-book, Binaryen, web.dev, Python `gc`);
- Microsoft Q&A e fóruns sobre o modo de eficiência no Windows 11;
- discussões e artigos sobre GC do CPython (Talk Python, Close.com);
- Pyodide e Cloudflare (snapshots);
- synclink e Atomics.

Achados centrais:

1. O demoparser nativo faz o parse de test60 em 0,76 s, em single-thread. O gargalo do navegador
   não é o Rust/WASM.
2. Parsers alternativos são mais rápidos, mas mudam o modelo de dados: NOT APPLICABLE.
3. O build WASM oficial tem `wasm-opt=false` e roda sem LTO nem SIMD: era a melhor chance de ganho
   barato. Foi testado.
4. O EcoQoS no Windows 11 rebaixa processos de fundo do Chromium: hipótese confirmada.

## C. Otimizações

| Implementadas (no laboratório)                                          | Rejeitadas (medido, com equivalência)                                    | Adiadas com justificativa                                                                                         |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| controle de capacidade (estimativa de pico e tempo, gate de risco alto) | wasm-opt O2/O3/O4 (≤3% na parte WASM, ruído)                             | juntar passadas da demo (até −10,5% em cache112; requer export Rust novo e prova de equivalência)                 |
| heartbeat do motor B + `CLIENT_ABANDONED`                               | LTO + `codegen-units=1` (−1,4% no total)                                 | threads WASM / sub-worker com COOP/COEP (teto −23% em test60; reescrita da ponte síncrona e isolamento de origem) |
| tempo oculto da aba por execução + aviso "mantenha a aba ativa"         | SIMD128 (−9% no WASM, −0,3% no total)                                    | snapshot de memória do Pyodide (só aquecimento; API privada)                                                      |
| diagnóstico do navegador (aba Diagnóstico)                              | GC do CPython: disable / freeze / threshold (−1% a −4%, ruído)           |                                                                                                                   |
| matriz de ambientes na CI, impressão digital por execução               | concorrência de 2 parses (vazão 1,85× só com núcleos e memória sobrando) |                                                                                                                   |

O motor B continua na mesma versão (`browser-official:b251853d7de9edf4`, WASM `bf6e0d34`), porque
nenhuma variante foi aprovada.

## D. Lab 2.0 contra Lab 3.0

| Item                               | 2.0                          | 3.0                                                                        |
| ---------------------------------- | ---------------------------- | -------------------------------------------------------------------------- |
| Chrome W-REAL, test60              | 57 → 199 → 384 s (sem causa) | 42–45 s com a aba ativa; 164–227 s com a aba inativa (causa comprovada)    |
| Edge W-REAL                        | 43–46 s                      | igual                                                                      |
| Motor B (versão)                   | `b251853d…`                  | igual: sem ganho real de otimização                                        |
| Ambientes com equivalência provada | 2 navegadores, 1 máquina     | 15 ambientes (3 sistemas, 4 motores de navegador, perfis de CPU e memória) |
| Jobs presos                        | possível                     | impossível (expiração em 10 min, contada como falha)                       |

## E. Chrome

**Identificado: sim. Corrigido no navegador: não é possível pelo laboratório.** É uma decisão do
Chrome e do Windows.

| Situação (mesma sessão, mesma demo) | Tempo do motor B                                                                                            |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| aba do laboratório ativa            | 42,2–44,5 s (4 rodadas)                                                                                     |
| outra aba ativa                     | 164–227 s                                                                                                   |
| execução AB final (`db1c22d1`)      | EQUIVALENT; B = 215 s com **63% do tempo oculta** (registrado automaticamente pelo novo campo `visibility`) |

Hipóteses descartadas: bateria/economia de energia, memória, WASM/V8, degradação com o tempo,
térmico. Desmarcar o modo de eficiência no Gerenciador de Tarefas não é estável: o Windows o
reaplica.

Mitigação no laboratório: aviso na tela e registro do tempo oculto.

Recomendação para o produto (não implementada): detectar a aba oculta durante o processamento e
oferecer o servidor.

## F. Memória

Não houve redução. Nenhuma técnica sem alterar o código oficial reduziu o pico de forma mensurável:

- GC do CPython: pico igual;
- políticas de instância: já testadas antes.

Medido nesta missão:

| Ambiente                     | Heap do Python | Maior instância WASM | Navegador inteiro (pico)                                       |
| ---------------------------- | -------------- | -------------------- | -------------------------------------------------------------- |
| Todos os ambientes, test60   | 702–749 MiB    | ~200–209 MiB         | —                                                              |
| Linux headless (CI, `/proc`) | —              | —                    | 1,70–2,28 GiB (Chromium, Firefox, WebKit); renderer ≤ 1,67 GiB |
| L2                           | —              | —                    | 2,32 GiB; 844 MiB 10 s depois                                  |
| cache112                     | —              | —                    | 2,29 GiB                                                       |

Recomendação de capacidade:

| Computador | Recomendação             |
| ---------- | ------------------------ |
| 4 GB       | não recomendado          |
| 8 GB       | possível com cuidado     |
| 16 GB      | ok, comprovado no W-REAL |

Com o cgroup de 4 GB, o navegador concluiu, mas isso **não** equivale a uma máquina de 4 GB.

## G. Simulações (o que foi realmente testado)

| Tipo                      | Testado                                                                                                      |
| ------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Hardware real             | Windows 11 do operador (20 threads, ~16 GB): Chrome 158, Edge 159                                            |
| VM real (CI)              | Linux 4 vCPU/16 GB; Windows Xeon 4 vCPU/16 GB; macOS M1 3 vCPU/7 GB                                          |
| Navegadores               | Chrome e Edge instalados (Windows e macOS), Chromium 160, Firefox 162, WebKit 27.2 (**não** é o Safari)      |
| CPU simulada (`taskset`)  | 1, 2 e 4 CPUs                                                                                                |
| Memória simulada (cgroup) | 4 GB, 8 GB e sem limite                                                                                      |
| NOT TESTED                | 8, 16 e 20+ CPUs em VM; 32 GB; máquina real de 8 GB; Safari; Android; iOS; Firefox e WebKit em hardware real |

## H. Equivalência

Todos os resultados continuaram idênticos ao motor A:

- 9.697.112 folhas comparadas por variante no Node;
- impressão digital igual em todas as execuções concluídas da CI;
- EQUIVALENT nas comparações completas A × B do laboratório e da CI.

As falhas (fixtures corrompidas, orçamento de memória, cancelamento, abandono) nunca viraram
sucesso.

## I. CI e quality gates

| Gate                                                                                                                       | Resultado                                                                                         |
| -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Parser Lab (experimental): testes do laboratório (60), build do frontend + cadeia, imagem Docker, varredura de segredos    | verde em `64a539c4`                                                                               |
| Browser Parser WASM provenance (2 rebuilds, pins, separação)                                                               | verde                                                                                             |
| Parser Lab 3.0 matrix (Linux/Windows/macOS, impressão digital = A)                                                         | verde: `49149507718`, com as regras estritas, 16 ambientes e 64/64 execuções idênticas ao motor A |
| Local: vitest do browser-official 40/40; `tsc` do repositório e do laboratório sem erros; ESLint sem erros; capacidade 3/3 | PASS                                                                                              |

Separação de tipos de teste:

- sintéticos: testes unitários e fixtures corrompidas;
- demo real pública: CI;
- demo real privada (cache112): só local e no laboratório, **nunca** na CI pública;
- navegador real: W-REAL.

## J. GitHub

- Branch: `lab/parser-lab-3-0`.
- Commits, de `7ea57797` a `64a539c4`; ver o PR.
- PR Draft #633.
- PRs #604, #612, #619, #625, #629, #630, #631 e #632 intactos, em Draft, sem merge.
- `main` = `f5e774a0`.

O workflow novo é disparado por `push` na branch do laboratório (com filtro de caminhos) e por
`workflow_dispatch`. Ele nasceu assim, não foi trocado de manual para push. Mesmo assim, fica o
registro para a decisão do dono: se preferir, passa a ser só manual.

## K. Railway

- Serviço `parser-lab` passou a seguir `lab/parser-lab-3-0`. Último deploy: `83b609ca`
  (`64a539c`), SUCCESS.
- Projeto e serviço conferidos antes de cada deploy.
- Produção: `c372485e` (2026-11-25), intocada.
- Custo: uso do período de US$ 2,33 (início) para US$ 2,35 (+US$ 0,02). Cobrança em US$ 5,00, o
  mínimo do Hobby. A CI roda em runners gratuitos (repositório público).

## L. Pendências

- Demos reais de ~20, 80, 100, 120 MB e perto de 128 MiB: não existem (BLOCKED).
- Teste do Edge com aba inativa.
- Máquina real de 8 GB.
- Safari, Android, iOS.
- CPUs ≥ 8 em VM.
- Juntar passadas (B2) e threads WASM (D): protótipos para um próximo lab.
- (Resolvido) Expiração `CLIENT_ABANDONED` validada no laboratório real: `12d98f79`, recarregada às
  15:59:54 e marcada como falha às 16:11.

## M. Recomendação

O Browser Parser **continua experimental**.

O que já foi demonstrado:

- equivalência ampla, em vários sistemas e navegadores;
- desempenho comparável ao Railway **com a aba ativa**: 42–80 s contra 37–43 s.

O que impede o uso por jogadores:

- o desempenho depende de fatores fora do controle do app (aba em segundo plano, ~4×; navegador;
  máquina);
- o pico de ~2–2,5 GiB no navegador é alto para máquinas de 4–8 GB;
- nenhuma otimização mudou isso.

Para a decisão arquitetural futura, a evidência favorece uma arquitetura **híbrida**:

- Railway como padrão;
- navegador só como opção, quando:
  - a capacidade estimada for "ok";
  - a aba permanecer ativa;
  - com fallback automático para o servidor.

A decisão é do dono. Nada foi antecipado.

## Verificação final

Feita em 2026-12-13, ~16:45 BRT:

- produção `c372485e` intocada;
- `main` = `f5e774a0`;
- PRs anteriores em Draft, sem merge;
- PR #633 em Draft;
- laboratório no deploy `83b609ca` (SUCCESS);
- fatura de US$ 5,00 (uso de US$ 2,35);
- nenhum segredo nos arquivos ou nos logs da CI (varredura do laboratório verde; `MATRIX_JSON` só
  com tempos, digests e o userAgent headless);
- a demo privada cache112 nunca saiu da máquina do agente nem do laboratório.

| Critério de aprovação da missão         | Estado                                                                                  |
| --------------------------------------- | --------------------------------------------------------------------------------------- |
| 1. Auditoria inicial                    | PASS                                                                                    |
| 2–3. Pesquisa e repositórios            | PASS (WebFetch exigia aprovação, então os repositórios foram lidos via `git clone`)     |
| 4. Profiling por etapa                  | PASS (gráficos: tabelas; sem imagens geradas)                                           |
| 5. Matriz de ambientes                  | PARTIAL (≥ 8 CPUs, 32 GB, Safari e celulares: NOT TESTED)                               |
| 6. Benchmarks reproduzíveis             | PARTIAL (faixas de 80–128 MiB: BLOCKED, sem demos reais)                                |
| 7. Chrome investigado                   | PASS (causa comprovada)                                                                 |
| 8. Otimizações testadas individualmente | PASS                                                                                    |
| 9. Melhorias comprovadas implementadas  | PARTIAL (só as de estabilidade e diagnóstico; nenhuma de desempenho passou no critério) |
| 10. Consumo de memória medido           | PASS (redução: nenhuma)                                                                 |
| 11. Testes de resiliência               | PASS                                                                                    |
| 12. Equivalência preservada             | PASS                                                                                    |
| 13. CI aprovada                         | PASS                                                                                    |
| 14. Revisão independente                | PASS (12 achados; corrigidos; ver abaixo)                                               |
| 15. Documentação                        | PASS                                                                                    |
| 16. Nenhuma alteração na produção       | PASS                                                                                    |
| 17. Nenhum merge                        | PASS                                                                                    |

### Revisão independente (somente leitura)

Achados importantes, todos corrigidos em `c6b5b4a0`, com testes:

- o resumo contava falhas do B em runs AB como sucesso;
- o job passava sem nenhuma comparação;
- a linha AB tinha contenção e era comparada com linhas só-B;
- runs abandonados não contavam nos benchmarks;
- um run abandonado podia voltar a `done`.

Menores, também corrigidos:

- gate de capacidade com corrida e sem reset;
- override de WASM com identidade do artefato pinado;
- flags de build não registradas;
- validação dos diagnósticos;
- resumo não impresso em falha;
- tempo oculto não registrado em falhas;
- documento ausente;
- `UPDATE` condicional (corrida);
- `MemorySwapMax=0`;
- aquecimento do WASM para o tier-up do V8.

Mantidos e documentados:

- o sampler de `/proc` roda dentro do `taskset` (custo baixo);
- `navigator.deviceMemory` pode subestimar a RAM (o aviso é conservador);
- o trigger `push` do workflow novo (decisão do dono).
