# CS2 PRO PARSER LAB 3.0 — fases 5 e 9: experimentos de otimização

Cada experimento foi isolado, teve baseline medida na mesma sessão e no mesmo ambiente e passou pela
verificação de equivalência completa, folha a folha (`scripts/browser-official/lab/compare.py`),
contra a **referência CPython exata** (3.12.16 + demoparser2 nativo, os mesmos pacotes da produção):
`parsed` + `prepared_evidence` + `hot` = **9.697.112 folhas** em test60.

Critério de aprovação, definido antes de medir:

- ganho ≥ 10% em tempo ou em memória;
- nenhuma piora acima do ruído (±5%) no outro eixo;
- equivalência total.

Ambiente: **L2-Node**. É o contêiner Linux do agente (2 vCPU, 7,8 GiB), rodando o runner oficial no
Pyodide 314.0.8 sob o Node 22 (`node-host.ts`), com o mesmo bridge, o mesmo shim e o mesmo
código oficial do navegador. O Node elimina o ruído do navegador: o V8 é o mesmo.

Reproduzir:

```
DEMO=/tmp/l3/test60.dem OUT=<out>.json INCLUDE_PARSED=1 PYODIDE_DIR=… WHEELS_DIR=… IDENTITY_FILE=… \
  [WASM_OVERRIDE=<wasm>] [PYGC=disable|freeze|threshold:100000] \
  npx vitest run --config scripts/browser-official/lab/vitest.lab.config.ts run-node
python3 scripts/browser-official/lab/compare.py <referência CPython> <out>.json <relatório>.json
```

## Resumo

| Experimento                                          | Resultado medido                                                                                                                                                          | Equivalência                   | Decisão                                                                                                                  |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| **E1** `wasm-opt -O2/-O3/-O4` (Binaryen 132)         | chamadas WASM (mediana de 3): base 11,1 s; O2 11,7 s; O3 11,6 s; O4 10,8 s. Tamanho: 3,45 → 3,03 MB (−12%)                                                                | 3×3 EQUIVALENT (9,7 M folhas)  | **rejeitado**: ganho de tempo dentro do ruído; só o tamanho cai                                                          |
| **E2** LTO fat + `codegen-units=1`                   | chamadas WASM: base 10,4 s → 10,4 s (mediana); total 59,2 → 58,4 s (−1,4%)                                                                                                | 3/3 EQUIVALENT                 | **rejeitado**: < 10%                                                                                                     |
| **E3** LTO + `+simd128`                              | chamadas WASM: 10,4 → **9,5 s (−9% da parcela WASM)**; total 59,2 → 59,0 s (−0,3%)                                                                                        | 3/3 EQUIVALENT                 | **rejeitado**: o ganho no total é desprezível, e um artefato novo exigiria novo pin e nova proveniência                  |
| **F1** GC do CPython: `disable` durante o parse      | total (3 rodadas): base 44,8 s; disable 43,8 s (−2%); pico do heap Python igual (703 MiB)                                                                                 | HOT 3/3 igual (212.894 folhas) | **rejeitado**: dentro do ruído                                                                                           |
| **F2** GC: `freeze()` depois dos imports             | 43,0 s (−4%); heap 703–749 MiB                                                                                                                                            | HOT igual                      | **rejeitado**                                                                                                            |
| **F3** GC: `set_threshold(100000, 50, 50)`           | 44,3 s (−1%)                                                                                                                                                              | HOT igual                      | **rejeitado**                                                                                                            |
| **G** concorrência (2 parses ao mesmo tempo, 2 vCPU) | sequencial 2× = 89 s; concorrente = **48 s** (vazão 1,85×); latência de cada um +7% (40,6 → 43,4 s); memória: 2 × 1,24–1,30 GiB                                           | —                              | **documentado**: só compensa com núcleos e memória sobrando. No navegador, as duas cabem no mesmo renderer (~2× 1,7 GiB) |
| **H** controle adaptativo                            | implementado no frontend do laboratório: estimativa de pico e de tempo antes do motor B; confirmação explícita quando o risco é alto                                      | —                              | **implementado (só no laboratório)**                                                                                     |
| **D/E4** threads WASM, sub-worker, COOP/COEP         | não prototipado: o teto teórico (fase 2) é a parcela WASM; o maior ganho possível (~3× nela) daria −23% em test60, com isolamento de origem e reescrita da ponte síncrona | —                              | **adiado com justificativa** (custo e risco altos, ganho limitado)                                                       |
| **B2** juntar passadas (eventos e ticks)             | não prototipado. Teto medido: chamadas 5 e 6 de cache112 = 4,7 s de 44,5 s (**~10,5%**); test60 ~2,1 s (~5%)                                                              | —                              | **candidato principal para um próximo lab** (precisa de export Rust de múltiplas consultas e prova de equivalência)      |
| **I** outro runtime em vez do Pyodide                | não há runtime maduro com pandas e o CPython no navegador                                                                                                                 | —                              | **NOT APPLICABLE**                                                                                                       |

Baselines diferentes (44,8 s × 59,2 s × 63,8 s) vêm de sessões com saídas diferentes:

- HOT apenas (F);
- `INCLUDE_PARSED=1`, que serializa a saída completa (E2/E3);
- `INCLUDE_PARSED=1` com o contêiner em outra carga (E1).

Cada experimento é comparado só com a sua própria baseline.

### Por que o ganho de compilação é tão pequeno

- O `rustc` já gera o WASM com `opt-level=3` e ThinLTO local. O V8 recompila tudo no TurboFan.
  Sobra pouco para o Binaryen e para o LTO.
- O parser não usa intrínsecos SIMD, e a autovetorização ajuda pouco num decodificador de bits
  (`bitter`).
- A parcela WASM é 34% (test60) a 52% (cache112) da etapa RUN. Mesmo −9% nela dá ≤ 5% no total.

### Provas de integridade dos builds

- O build pinado foi reconstruído no mesmo diretório e com o mesmo toolchain: **byte-idêntico**
  (`bf6e0d34…`, glue `b3e99c93…`). Isso prova que os builds variantes partiram das mesmas fontes.
- Variantes:
  - LTO: `ed956d23…` (3.364.061 B);
  - LTO + SIMD: `e90c6b9e…` (3.320.284 B);
  - wasm-opt O2 `43488f51…`, O3 `3594b2f0…`, O4 `91c16f31…`.
- Nenhum artefato variante foi colocado no repositório. As variantes foram usadas só por
  `WASM_OVERRIDE`, no Node.

## H — controle adaptativo (frontend do laboratório)

Arquivo: `lab/parser-lab/frontend/capacity.ts`; testes em `frontend/__tests__/capacity.test.ts`.

- Pico estimado do navegador inteiro: 2,45 GiB até 112 MB, mais 11,5 MiB por MB acima disso. A
  estimativa cobre, com folga, todos os picos medidos: test60 2,32 GiB, cache112 2,29, faceit266
  4,05, nuke415 5,28. O teste falha se algum pico medido ficar acima da estimativa.
- Risco pela memória declarada pelo navegador (`navigator.deviceMemory`, arredondada para baixo):
  - até 25% da RAM: ok;
  - de 25% a 50%: cuidado, com aviso para fechar abas;
  - acima de 50%: risco alto. Recomenda o motor A (servidor) e só processa no navegador com
    confirmação explícita na página. Não usa `alert`/`confirm`.
- Tempo estimado:
  - usa a mediana medida no histórico de Benchmarks do mesmo navegador e versão;
  - sem histórico, usa 0,75 s/MB;
  - multiplica por ×1,6 com menos de 4 núcleos.
- Na prática: 16 GB = ok; 8 GB = cuidado; 4 GB = risco alto (testado).

## Fase 9 — recomendações de capacidade (sem implementar no app oficial)

| Computador   | Demo ≤ 128 MiB no navegador                                                                                                                                                                                                                                  |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 4 GB         | **não recomendado**: o pico do navegador (~2,3–2,5 GiB) passa de 50% da RAM                                                                                                                                                                                  |
| 8 GB         | **possível com cuidado**: fechar abas pesadas; esperar ~1,3–2,5 GiB a mais no navegador. A CI rodou com 4 GB de **limite de cgroup** no navegador (Linux, VM de 16 GB; pico total medido de 2,05 GiB) e concluiu. Isso **não** é uma máquina real de 8 GB    |
| 16 GB        | **ok**: a máquina Windows real (~16 GB) concluiu tudo no Edge                                                                                                                                                                                                |
| 32 GB        | ok (não testado: sem hardware)                                                                                                                                                                                                                               |
| 1–2 núcleos  | o motor B é single-threaded: na CI (mesma execução e VM, só motor B, `taskset`), 1 CPU levou 67,2 s, 2 CPUs 76,2 s e 4 CPUs/8 GB 73,4 s (variação de VM, sem tendência). Mais núcleos não aceleram o parse; ajudam a manter o resto do computador responsivo |
| 8–16 núcleos | sem ganho no parse, pela mesma razão. Edge com 20 threads: ~43–46 s em test60                                                                                                                                                                                |

Recomendações de UX (frontend do laboratório):

- estimativa antes de começar (implementada);
- progresso por etapa (existente);
- cancelamento seguro (existente, testado);
- heartbeat a cada 30 s, para nunca deixar um job preso (implementado);
- liberação de recursos: o Worker é encerrado ao fim e, 10 s depois, o Chrome volta a ~844 MiB
  com a página aberta.
