# CS2 PRO PARSER LAB 4.0 — relatório final

Data: 2026-12-13. Branch `lab/parser-lab-4-0` (PR Draft **#634**, base `lab/parser-lab-3-0`).
Tudo é **experimental e de laboratório**. Convenção: fato comprovado / hipótese / evidência
ausente, sempre separados.

## A. Resumo

O motor B (Browser Parser) ficou **~40 % mais rápido** no tempo total e usa **54 % menos heap
Python**, sem nenhuma diferença de resultado, sem editar o parser oficial:

| Onde                                                                             | Base → Lab 4.0                                                                                              |
| -------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Chrome headless, contêiner 2 vCPU (5 + 5 rodadas)                                | 44,1 s → **26,3 s (−40,5 %)**; pico do navegador −9,6 %                                                     |
| Pyodide/Node (5 + 5)                                                             | parede 41,4 → 25,6 s (−38,2 %); RSS −24,5 %; heap Python 703 → 322 MiB                                      |
| CI, 6 pares base × Lab 4.0 (Linux/Windows/macOS; Chromium/Chrome/Firefox/WebKit) | −23 % a −47 %; pico do navegador (Linux) −10 % a −15 %                                                      |
| Equivalência                                                                     | 0 diferenças: funções, saída inteira (test60, cache112), comparador leaf a leaf, 84/84 _fingerprints_ na CI |

Como: (1) **cópias isoladas** de 6 funções Python oficiais, instaladas em memória só no
laboratório e provadas equivalentes; (2) um **Worker de prefetch** que executa durante o
carregamento as 7 chamadas ao demoparser2 cujos argumentos são constantes; (3) o fim do maior
pico de memória (o digest JSON das 517 mil linhas de granada) com o mesmo SHA-256 calculado em
lotes.

## B. Estado inicial (fase 0, comprovado)

`main` `f5e774a0` intacta; PRs do parser #604/#612/#619/#625/#629–#633 abertos e Draft; produção
`c372485e` intacta; laboratório no Railway servindo o Lab 3.0. Detalhes e correção de um registro
antigo sobre os PRs de UX: `PARSER_LAB_4_AUDIT.md`.

## C. Pesquisa

`PARSER_LAB_4_RESEARCH.md`: Python/pandas (A1–A7), Rust/WASM (wasm-bindgen-rayon exige nightly +
`build-std` + COOP/COEP; Pyodide sem `-pthread`), memória (`measureUserAgentSpecificMemory` exige
isolamento), Chrome (Workers também sofrem _throttling_; congelamento com Economia de energia desde
o Chrome 133), comunidade (Pyodide 3–5× mais lento em Python puro).

## D. Achados principais

1. A maior parte do tempo Python estava em poucas funções oficiais com laços evitáveis
   (`field_coverage` 39 %, estado de rounds 22 %, `to_dict` 9 % no cProfile do Lab 3.0);
   reescrevê-las de forma equivalente cortou 57 % do tempo Python (medido).
2. O pico de memória era um único digest que montava centenas de MB de texto JSON (comprovado com
   `tracemalloc` instrumentado por função).
3. 7 das 14 chamadas WASM não dependem de nada calculado pelo Python (comprovado gravando os
   argumentos exatos).
4. O demoparser2 já tem uma segunda passada paralela (rayon) que o build WASM não usa; no nativo,
   2 threads dão 1,6–1,9× por chamada (medido).
5. O demoparser2 lê a demo ~2× por chamada (duas passadas; medido pelo leitor do bridge).

## E. Python (fase 2) — `PARSER_LAB_4_PYTHON_OPTIMIZATION.md`

| Experimento                                     | Antes → depois                                                                                                                                                | Decisão                   |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| E-PY-1/1b `field_coverage`                      | parte do conjunto abaixo (medidos juntos)                                                                                                                     | APROVADO (lab)            |
| E-PY-2 estado de rounds                         | idem                                                                                                                                                          | APROVADO (lab)            |
| E-PY-3/3b `_records`                            | idem                                                                                                                                                          | APROVADO (lab)            |
| E-PY-4 `mapping_inventory`                      | idem                                                                                                                                                          | APROVADO (lab)            |
| conjunto (v5), Pyodide, 5+5                     | run 34,85 → 20,66 s (−40,7 %); Python 24,64 → 10,56 s (−57,1 %)                                                                                               | APROVADO (lab)            |
| E-PY-5 pré-import                               | só muda o estágio                                                                                                                                             | PARCIAL                   |
| hipótese "redução de passadas 10,5 %" (Lab 3.0) | não testada como mudança: exigiria mudar as chamadas do parser oficial; substituída pelo prefetch, que tira 7 passadas do caminho crítico sem mudar o oficial | NÃO APLICÁVEL nesta forma |

## F. Memória (fase 3) — `PARSER_LAB_4_MEMORY_REPORT.md`

E-MEM-2 (digest em lotes, mesmos bytes): pico de alocações Python 700 → 359 MiB (CPython) e
498 → 175 MiB (Pyodide); heap Python 703 → 322 MiB; RSS do processo −23 %. E-MEM-1 (`_records`
em blocos): efeito pequeno. A versão intermediária v3 piorava a memória — registrada.

## G. Zero-copy

Resultados do prefetch chegam por `ArrayBuffer` transferido; o `File` vai por referência. WASM →
Python continua com uma cópia (instâncias WASM separadas; sem SAB). SAB não usado (sem COOP/COEP).

## H. Streaming (fase 4) — `PARSER_LAB_4_STREAMING_REPORT.md`

A entrada já é lida em janelas de 8 MiB. `File.stream()` é NÃO APLICÁVEL (parse síncrono).
Parse incremental de ponta a ponta: BLOQUEADO (exige reescrever o parser oficial); proposta
registrada.

## I. Paralelismo WASM (fase 5) — `PARSER_LAB_4_WASM_PARALLELISM.md`

| Experimento                     | Resultado                                                                                        | Decisão                |
| ------------------------------- | ------------------------------------------------------------------------------------------------ | ---------------------- |
| E-PAR-1 prefetch em Worker      | WASM no caminho crítico −41 %; parede −4 % a −8 % em 2 vCPU (disputa de CPU), espera 0 no Chrome | APROVADO (lab)         |
| E-PAR-2 vários Workers          | implementado; sem núcleo livre para medir aqui                                                   | NÃO TESTADO como ganho |
| E-PAR-3 threads (rayon) no WASM | teto nativo 1,6–1,9×/chamada em 2 threads; build bloqueado (toolchain sem `rust-src`, COOP/COEP) | BLOQUEADO              |

## J. Arquitetura híbrida (fase 6) — `PARSER_LAB_4_HYBRID_ARCHITECTURE.md`

Mesmo demoparser2 e mesmo Python oficial; nenhum parser concorrente. Mover lógica para Rust foi
rejeitado (duplicaria código que precisaria de prova de equivalência e manutenção junto do motor A).

## K. Chrome / segundo plano (fase 9)

Sem mudança de causa: aba inativa recebe prioridade de segundo plano (Lab 3.0, ~4×), e Workers
também sofrem _throttling_; com Economia de energia, abas com CPU alta podem ser congeladas
(Chrome 133+). Não foi feito nenhum truque para burlar isso. O Lab 4.0 reduz o tempo total, o que
reduz a janela de exposição. Recomendação inalterada: manter a aba ativa, avisar o usuário e
mostrar a estimativa de tempo (o heartbeat distingue suspensão de abandono: 600 s).

## L. Matriz de hardware (fase 7) — `PARSER_LAB_4_ENVIRONMENT_MATRIX.md`

84/84 execuções equivalentes em VMs de CI (Linux 1/2/4 CPU, cgroup 4G; Windows; macOS) e
contêiner. Não testado: máquinas físicas fora o PC do dono (Lab 3.0), Safari real, 8–16 CPUs,
16–32 GiB.

## M. Benchmarks (fase 8) — `PARSER_LAB_4_BENCHMARK_REPORT.md`

Meta de tempo (−15 %, avançada −25 %): **passa a avançada** em todos os ambientes medidos.
Meta de memória: passa no heap Python (−54 %) e no RSS do processo Node (−24 %); no pico do
navegador inteiro, −9,6 % (Chrome headless) e −10 % a −15 % (CI Linux) — **não passa a meta de
−15 % de forma consistente**, porque o runtime do navegador é uma parte grande e fixa.

## N. Equivalência (fase 11) — `PARSER_LAB_4_EQUIVALENCE_REPORT.md`

Nenhuma divergência. Três níveis: funções (CPython e Pyodide), saída inteira, comparador leaf a
leaf (test60 9,7 M folhas; cache112 11,8 M folhas) e 84 _fingerprints_ na CI.

## O. Resiliência (fase 12) — `PARSER_LAB_4_RESILIENCE_REPORT.md`

Demos corrompidas: mesmos erros. Prefetch com argumento errado/método inexistente/espera `none`:
saída igual. Cancelar durante o prefetch e durante o RUN + reprocessar: OK. Orçamento de memória
respeitado também nos acertos do prefetch (corrigido após a revisão). Não retestado: corte de
rede durante o prefetch.

## P. CI (fase 14)

`.github/workflows/parser-lab-4.yml`: a cada push na branch do Lab 4.0 (mesmo desenho do Lab 3.0,
já informado ao dono) — testes de propriedade (CPython), testes do servidor, vitest do prefetch e
do Adaptive Engine, e a matriz base × Lab 4.0 com comparação de _fingerprint_ com o motor A. O
histórico por versão fica nos artefatos de cada run e no agrupamento de benchmarks do laboratório,
que agora separa runs pelas opções e pelo **SHA-256 do código experimental** (revisão I2). O
primeiro run falhou só no passo de vitest (`npm ci` num repositório com `bun.lock`); corrigido.

## Q. Revisão independente (fase 15)

Um revisor separado (só leitura) não achou problema crítico nem caminho para produção. Achados e
o que foi feito:

| Achado                                                                  | Gravidade  | Situação                                                                                        |
| ----------------------------------------------------------------------- | ---------- | ----------------------------------------------------------------------------------------------- |
| I1 acerto do prefetch pulava o orçamento de memória                     | importante | **corrigido** + teste                                                                           |
| I2 benchmarks podiam misturar versões do código experimental            | importante | **corrigido** (SHA-256 das cópias e do plano no agrupamento) + teste                            |
| I3 documentos citavam arquivo inexistente / afirmações acima do testado | importante | **corrigido** (matriz criada, textos ajustados, harness Pyodide no repositório, nota sobre RUN) |
| M1–M4 divergências em entradas não realistas                            | menor      | **corrigidos** + testes                                                                         |
| M5 perfil "Avançado" inalcançável                                       | menor      | **corrigido** (regra usa o teto de 8 GiB do `deviceMemory` e conta o prefetch)                  |
| M6 registros de acerto incompletos                                      | menor      | **corrigido** (nome do evento, memória da instância, heap)                                      |
| M7 gancho de cancelamento não ligado                                    | menor      | documentado (cancelamento é por encerrar o Worker)                                              |
| S1 espera sem limite                                                    | suspeita   | **corrigido** (limite de 60 s)                                                                  |
| S2 vieses do harness Node                                               | suspeita   | documentado (os números do navegador são os de referência)                                      |
| S3 perfil automático na CI usa valores do host                          | suspeita   | documentado na matriz                                                                           |

## R. GitHub

Commits na branch `lab/parser-lab-4-0` (todos experimentais): `971dc5b4` (cópias, testes,
auditoria, pesquisa), `a7bd5b39` (prefetch, memória, perfis), `fcecddfb` (CI), e o commit desta
entrega (correções da revisão + relatórios). PR **#634** Draft. `main` intacta; PRs #604–#633
preservados; nenhum merge.

## S. Railway

Somente o projeto `cs2-pro-parser-lab`: o serviço `parser-lab` passou a seguir a branch
`lab/parser-lab-4-0` (deployment `42f99908`, SUCCESS). As opções do Lab 4.0 aparecem na aba de
upload ("Configuração do Motor B"), desligadas por padrão. Produção `c372485e` intocada. Nenhum
serviço novo.

## T. Custos

Railway: mesmo serviço, mesmo plano (uso do período US$ 2,36 na verificação inicial; cobrança
mínima de US$ 5,00). GitHub Actions: runners gratuitos (repositório público). Nenhuma API,
serviço ou ferramenta paga.

## U. Pendências

- Rodar no PC físico do dono (Chrome/Edge reais, aba ativa) com as caixas do Lab 4.0 e o perfil
  automático, para ter o número em hardware físico.
- E-PAR-2 (vários Workers) e o perfil Avançado em máquina com ≥ 8 núcleos.
- Threads no WASM (E-PAR-3): exige toolchain com `rust-src`/nightly e uma página com COOP/COEP.
- Corte de rede durante o prefetch (não testado).
- Pico do navegador inteiro ainda acima da meta de −15 % em alguns ambientes.

## V. Recomendação de arquitetura (a decisão é do dono)

| Opção                                                                                | Evidência a favor                                                                                             | Evidência contra                                                                                         |
| ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| **Navegador como motor principal**                                                   | com o Lab 4.0, ~26 s (Chrome headless) e 44–66 s (CI) para 60 MiB, equivalência total, custo de servidor zero | ainda 1,7–2,1 GiB de pico no navegador; ~4× mais lento com a aba inativa; depende do hardware do jogador |
| **Railway como motor principal**                                                     | referência oficial; tempo previsível; não depende da aba                                                      | custo cresce com o uso; fila                                                                             |
| **Híbrido** (navegador quando o perfil adaptativo disser que cabe, Railway no resto) | o Adaptive Engine já classifica a máquina; resultados idênticos permitem trocar de motor sem mudar a saída    | dois caminhos para operar; o motor B continua proibido para jogadores até decisão do dono                |

Qualquer otimização de Python aprovada aqui só pode ir para o app **mudando o código oficial** (e
o motor A junto) e repetindo a validação — nunca rodando no navegador um código diferente do
oficial.
