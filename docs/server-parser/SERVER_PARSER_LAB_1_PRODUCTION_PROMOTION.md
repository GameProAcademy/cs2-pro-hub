# CS2 PRO — Server Parser Lab 1.0 — Fase 14: promoção controlada

## Decisão: **NÃO PROMOVIDO**

O motor B **não** foi colocado em produção. Nenhum deploy, nenhuma variável e nenhuma configuração foram alterados no serviço `cs2-demo-parser`, e `main` não foi tocada.

A missão manda: "Se algum critério não puder ser atendido, não promover" e "Não flexibilizar critérios para declarar sucesso". Os critérios abaixo marcados como **não comprovado** impedem a promoção.

## Critérios (Fase 13 e Fase 14)

| #     | Critério                                    | Situação                                        | Evidência                                                                                                                                                                                                                                                                                                                                 |
| ----- | ------------------------------------------- | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| G1    | Todas as demos de referência processadas    | **comprovado**                                  | 28/28 (`SERVER_PARSER_LAB_1_EQUIVALENCE.md`)                                                                                                                                                                                                                                                                                              |
| G2    | Hashes idênticos                            | **comprovado**                                  | saída do filho byte a byte igual em 28/28                                                                                                                                                                                                                                                                                                 |
| G3–G6 | RAW, HOT, CANONICAL e métricas equivalentes | **comprovado por consequência**                 | HOT, RAW, CANONICAL e métricas são calculados no pai a partir do arquivo do filho, que é idêntico. O código do pai não mudou. Não foram gerados HOT/RAW de B separadamente                                                                                                                                                                |
| G7    | Contratos preservados                       | **comprovado**                                  | mesmo arquivo de saída; código fora de `engine_b/` inalterado                                                                                                                                                                                                                                                                             |
| G8    | Testes passam                               | **comprovado (lab)**                            | testes de stream, `test_fast_records`, verificação sombra, fallback                                                                                                                                                                                                                                                                       |
| G9    | Recuperação funciona                        | **parcial**                                     | timeout, morte do filho e limite de memória: mesmo desfecho em A e B. Recuperação da fila e da ponte não testada (exigiria produção)                                                                                                                                                                                                      |
| G10   | Concorrência segura                         | **comprovado (lab, 2 vCPU)**                    | 1/2/4 jobs, saídas idênticas, sem falhas (`SERVER_PARSER_LAB_1_CONCURRENCY.md`)                                                                                                                                                                                                                                                           |
| G11   | Sem vazamento relevante                     | **comprovado (lab)**                            | cada parse roda num processo novo que termina; 0 processos órfãos em 24 execuções (12 cenários × 2 motores)                                                                                                                                                                                                                               |
| G12   | Sem regressão relevante                     | **comprovado (lab)**                            | tempo −48% a −66%; pico −18% a −30% nas 8 demos com rodadas                                                                                                                                                                                                                                                                               |
| G13   | Sem job preso                               | **comprovado (lab)**                            | timeout e morte do filho encerram com erro classificado, em A e B                                                                                                                                                                                                                                                                         |
| G14   | CI verde                                    | **comprovado (atualizado no Lab 1.1)**          | Histórico: na conferência do Lab 1.0, a F553 estava em andamento. Atual: no head `6b59c67e`, **5/5 SUCCESS** (Main required gates, CS2 parser tests, Contract-sensitive parser tests, F553 R11.2 EXECUTION, Web tests/lint/build), workflow run `49205248305`. A CI pública não roda as demos do dono: a equivalência está nos documentos |
| G15   | Revisão independente aprovada               | **aprovada com correções; correções aplicadas** | agente revisor separado: APPROVE WITH FIXES (2 MAJOR, 7 MINOR, 3 NOTE). Os 2 MAJOR foram corrigidos e provados; a equivalência foi refeita com o código final (28/28). Detalhes em `SERVER_PARSER_LAB_1_FINAL_REPORT.md` §S                                                                                                               |
| 17.1  | Backup e rollback confiáveis                | **parcial**                                     | Imagem anterior registrada: `sha256:10ece680…`, deployment `c372485e`, commit `4f7466ec`, lock de 30 pacotes (PR #619). A restauração da imagem não foi exercitada nesta missão                                                                                                                                                           |
| 17.2  | PR revisado (por pessoa)                    | **não comprovado**                              | Draft PR aberto, sem revisão humana                                                                                                                                                                                                                                                                                                       |
| 17.2  | Demos grandes aprovadas                     | **comprovado (lab)**                            | 415,8 MB e 473,7 MB equivalentes                                                                                                                                                                                                                                                                                                          |
| 17.2  | Upload normal aprovado                      | **não comprovado**                              | não há ambiente de homologação com upload real rodando B. Testar exigiria deploy                                                                                                                                                                                                                                                          |
| 17.2  | Extensão Chrome aprovada                    | **não comprovado**                              | mesmo motivo                                                                                                                                                                                                                                                                                                                              |
| 17.2  | Custos aceitáveis                           | **comprovado (estimativa)**                     | custo por demo cai ~65% (`SERVER_PARSER_LAB_1_FINAL_REPORT.md`); nenhum custo novo criado                                                                                                                                                                                                                                                 |
| —     | Medição em 8 vCPU (configuração real)       | **não comprovado**                              | só 2 vCPU no laboratório                                                                                                                                                                                                                                                                                                                  |

## O que seria preciso para promover (pedido separado ao dono)

1. **Revisão humana do PR**, focada em `lab/server-parser/engine_b/` e no diff contra `engine_a/`.
2. **Decidir como levar B para `services/cs2-demo-parser`.**
   - Isso muda o código do serviço oficial, então refaz a prova de paridade de código implantado exigida em `AGENTS.md` (ledger H3E91 e allowlist de fontes da imagem).
   - É uma mudança no "main", fora da autorização condicional desta missão.
3. **Homologação ponta a ponta:**
   - deploy de B num serviço de laboratório com 8 vCPU / 8 GB;
   - upload normal e extensão Chrome apontando para ele;
   - uma demo pequena e uma grande;
   - comparar HOT e RAW com os de A.
   - Isso gera custo temporário de Railway e exige autorização explícita.
4. **Plano de rollback exercitado:** reimplantar o deployment `c372485e` e conferir `/version`.
5. **Só então:** deploy gradual em produção, com o monitoramento da seção 17.3 da missão.

## Estado da produção (verificado nesta missão, somente leitura)

- **Serviço:** `cs2-demo-parser`, deployment `c372485e` (commit `4f7466ec`), SUCCESS.
- **Recursos:** 8 vCPU / 8 GB, 1 réplica.
- **Alterações nesta missão:** nenhuma.

## Atualização Lab 1.1 (2026-12-14)

A decisão continua **NÃO PROMOVIDO**. O estado atualizado de cada critério está em `SERVER_PARSER_LAB_1_1_REPORT.md` §9, e o procedimento de rollback em `SERVER_PARSER_LAB_1_1_ROLLBACK.md`.

Critério novo, identificado no Lab 1.1:

- **o build de produção precisa instalar a partir do lock com hashes.**
- Sem isso, um rebuild traz pandas 3.1.2, publicado depois do lock.
- Nesse caso o motor B desliga B1/B5/B6, e o próprio motor A roda com versão não comprovada.
