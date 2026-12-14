# CS2 PRO — Server Parser Lab 1.1 — Relatório final e prontidão para produção

**Data:** 2026-12-14. **PR #635:** Draft, sem merge.

**Não foram alterados:** `main`, `services/cs2-demo-parser`, Railway de produção, Lovable Cloud, banco, filas e aplicação.

**Estados:** PASS · PARTIAL · FAIL · BLOCKED · NOT TESTED.

## 1. O que foi executado nesta missão (autorização do dono, 2026-12-14 02:18)

| Autorização | Situação | Documento |
| --- | --- | --- |
| Homologação H-2 em 8 vCPU (demo pública + D01, D11, D23, D26, D27) | **executada** (46 execuções do job completo, concorrência, limite de memória, 12 cenários de falha) | `SERVER_PARSER_LAB_1_1_HOMOLOGATION_RESULTS.md` |
| Controle de custo | **≈ US$ 0,13** estimados para o serviço; fatura inalterada (US$ 5,00) | idem §4 |
| Experimento P1 (gravação do RAW) | **executado e adotado na cópia B**, junto com P4; 28/28 bytes idênticos; −33,6% a −41,5% no tempo do RAW | `SERVER_PARSER_LAB_1_1_PARENT_EXPERIMENTS.md` |
| Memória do pai | **P5 testado**: −16,8% a −19,6%, 28/28 HOT/RAW iguais. **Não adotado**, por divergência no caminho de erro | idem |
| Dependências e Dockerfile | **lock completo + base fixada + build reproduzível no laboratório**, comprovado no Railway | `SERVER_PARSER_LAB_1_1_DEPENDENCIES.md` |
| Upload, extensão, filas, recuperação | **worker real contra ponte simulada**: sucesso, demo corrompida, queda com reentrega e cancelamento, A = B. Upload, extensão e PGMQ real: BLOCKED / NOT TESTED, com o motivo | `SERVER_PARSER_LAB_1_1_WORKER_QUEUE.md` |
| Pasta temporária local | **apagada** (6 arquivos + a pasta), depois de reconferir os originais D26 `5aa76d2e…` e D27 `0caa7c97…` | — |
| Revisão técnica independente | **feita** por um agente separado; achados corrigidos e provados de novo | §4 |
| Exclusão do serviço temporário | **demos apagadas do volume**; a exclusão do serviço e do volume teve a aprovação **recusada** no prompt do Railway. Aguarda confirmação do dono | `SERVER_PARSER_LAB_1_1_HOMOLOGATION_RESULTS.md` §5 |

## 2. Comparação final A × B

| Medida | 2 vCPU (laboratório) | 8 vCPU (Railway, configuração da produção) |
| --- | --- | --- |
| Saída do filho | idêntica, 28/28 demos | idêntica, 46/46 execuções em 6 demos |
| HOT, chunks RAW, manifesto, raiz RAW | idênticos, 28/28 (pai de A × pai de B) | idênticos em todas as execuções |
| Tempo do filho (parse) | −48% a −66% | −45% (demo pública, só o filho) |
| Tempo do job completo (filho + pai + RAW) | — | **−39% a −51%** (mediana por demo) |
| Gravação do RAW (pai) | −33,6% a −41,5% (P1+P4) | incluída no job |
| Pico do filho | −18% a −30% | −18,6% a −25,7% |
| Pico do pai | inalterado (P5 daria −17% a −20%) | inalterado |
| Vazão com jobs simultâneos | — | B: 156 → 258 → 437 demos/h com 1/2/4 jobs (demo pública); A: 86 → 171 → 259 |
| Falhas (12 cenários) | mesmo desfecho | mesmo desfecho |

## 3. Critérios de promoção

| Critério | Estado | Evidência / o que falta |
| --- | --- | --- |
| Equivalência funcional | **PASS** | 28/28 (filho) + 28/28 (pai, P1/P4 final) + 46/46 em 8 vCPU + verificação sombra (51,1 milhões de linhas) + 174 frames do lote contra `parse_event` |
| Desempenho | **PASS** | 2 vCPU e 8 vCPU, rodadas alternadas com horário |
| Memória | **PASS** (filho) / **PARTIAL** (pai) | filho −18% a −30%; pai sem redução adotada (P5 pendente) |
| Estabilidade | **PARTIAL** | 12/12 cenários de falha (2 e 8 vCPU); queda, reentrega e cancelamento só com ponte simulada; 8 jobs em 8 GB sem OOM |
| Segurança | **PASS** | nenhuma superfície nova no código do parser; o harness é só de laboratório, com token, IDs restritos e sem credenciais de produção |
| Dependências e reprodutibilidade | **PASS no laboratório** / **BLOCKED para produção** | lock + base com digest + `pip check`, mesmo fingerprint local e no Railway. Produção ainda instala sem lock; mudar isso exige autorização |
| Compatibilidade com o fluxo do CS2 PRO | **PARTIAL** | worker real A = B com ponte simulada; upload e extensão **BLOCKED** (sem staging); `processJob` e métricas **NOT TESTED** diretamente (o HOT é idêntico) |
| Identificação de versões antigas do parser | **BLOCKED** | promover exige nova revisão `git:` (`adapter.ts:55`, variável `PARSER_REVISION`), e todos os jobs já processados passariam a aparecer como "parser antigo" (`parserUpgrade.ts`). Decisão de produto do dono |
| Rollback | **PARTIAL** | procedimento e versão anterior conferidos (`c372485e`, imagem `sha256:10ece680…`); não exercitado |
| 8 vCPU | **PASS** | homologação H-2 |
| Revisão humana do PR #635 | **BLOCKED** | 0 revisões humanas |
| Custo | **PASS** | ≈ US$ 0,13 de homologação; fatura inalterada |

**Decisão: o motor B NÃO está aprovado para produção.** Critérios obrigatórios sem evidência ou bloqueados:
- revisão humana;
- build de produção com lock;
- plano de revisão do parser;
- upload e extensão ponta a ponta;
- rollback exercitado.

## 4. Revisão independente (agente separado) e correções

| Achado | Severidade | Situação |
| --- | --- | --- |
| P4 acelerava registros aninhados; com aninhação muito profunda B gravava bytes onde A dá `RecursionError` | MAJOR | **corrigido**: só registros planos usam o caminho rápido; casos de 10 a 6.000 níveis adicionados ao teste (detectam a versão antiga); P1/P4 refeito em 28/28 |
| P5 diverge no caminho de erro (surrogate isolado) | MAJOR | **P5 não adotado**; documentado |
| `p1_equivalence_run` aceitaria `None == None` | MAJOR | **corrigido**; os dados não tinham esse caso (28 SHAs não nulos) |
| Homologação incompleta / documentos desatualizados no momento da revisão | MAJOR | **resolvido**: homologação concluída e documentos atualizados |
| Produção sem lock | MAJOR | registrado como bloqueio de promoção |
| Comentário do teto do zlib impreciso, unidades GB/MiB, estimativa × medida | MINOR | **corrigido** |
| Harness: `match` → `fullmatch`; simulação: repositório vazio contaria como igual | MINOR | **corrigido** (o serviço já em execução usava a versão anterior do harness) |
| Tempos de P1 e da simulação medidos com outra carga junto | MINOR | P1 refeito sem contenção (números finais) |

**P1 foi confirmado correto pelo revisor**: `gzip.compress(mtime=0)` do CPython 3.12 usa `zlib.compress(level=9, wbits=31)`, e o teto se mantém.

## 5. Recomendação de arquitetura

1. **Manter a arquitetura atual:**
   - worker durável, 1 réplica;
   - parse num processo filho isolado;
   - ponte, PGMQ, RAW em chunks.

   O ganho veio de fazer menos trabalho dentro dela, não de trocá-la.
2. **Adotar o motor B (B1–B6 + P1 + P4) como substituto direto do código do filho e do `raw_artifact.py` do pai**, junto com o **build a partir do lock com hashes e da base fixada**. Sem o lock, o ganho cai para ~13%, e o próprio A fica exposto a versões não comprovadas (pandas 3.1.2 já existe).
3. **Concorrência:** começar com 1 job por réplica, como hoje. Depois da promoção, com B, **2 jobs simultâneos** cabem em 8 GB mesmo nas demos grandes (D23: 6,24 GB somados) e quase dobram a vazão. É uma mudança no laço do worker, para uma missão própria.
4. **Memória do pai:** P5 em missão própria, depois de tratar o caso do surrogate isolado (o parser devolve strings Rust válidas, mas é preciso provar ou reproduzir a falha de A).
5. **Revisão do parser:** antes de promover, decidir como a plataforma trata `4f7466ec` → novo commit. Opções:
   - aceitar o aviso de "parser antigo" (sem reprocessamento em massa);
   - ou declarar os dois commits semanticamente equivalentes no app. Isso é uma mudança de código do app, que exige autorização.

## 6. Pendências reais para promoção (cada uma exige autorização específica)

1. Revisão humana do PR #635.
2. Decisão sobre a revisão do parser e o aviso de "parser antigo".
3. Autorizar a mudança do Dockerfile de produção para o lock com hashes e a base fixada (afeta A e B).
4. Levar os 6 arquivos de B para `services/cs2-demo-parser`, com testes, `PARSER_REVISION`, `DEPLOYED_WORKER_REVISION` e a atestação de runtime atualizados.
5. Rollback exercitado (`SERVER_PARSER_LAB_1_1_ROLLBACK.md`).
6. Validação do upload e da extensão: staging, ou uma janela controlada em produção com uma demo pequena e o dono presente.

## 7. Commits e evidências

| Commit | Conteúdo |
| --- | --- |
| `b7f9a0ed` | revisão técnica, mapa de ingestão, processo pai, plano de homologação, rollback |
| `2a3cb63d` | P1/P4 na cópia B, imagem de homologação com lock, harness (commit usado no Railway) |
| `dcc9fffd` | simulação do worker e da fila, experimento P5, documentos de dependências e do worker |
| (este commit) | correção de P4 pela revisão, resultados da homologação, P1/P5 final, relatório final |

Os resultados brutos ficaram fora do repositório, no ambiente de laboratório: `p1_equivalence.jsonl`, `p5_equivalence.jsonl`, `worker_queue_sim.json`, `h1_public.jsonl`, `h1b_memlimit.jsonl`, `h2_private.jsonl` e `homolog_summary.md`.
