# HYBRID PARSER INTEGRATION 1.0 — Relatório final

Data: 2026-12-14 (America/Sao_Paulo). Branch `feat/hybrid-parser-integration-1-0` a partir de `main` `fc00f5a3b5e48d1e244ef8477d40338985b572d1`.

## Resumo

| Classificação                                    | Escopo                                                                                                                                                                                 |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **ENTREGUE**                                     | Universal Demo Normalizer 1.0 nos três adaptadores; homologação SIMULADA dos três contêineres; Capability Router e contrato de resultado (shadow, servidor autoritativo); documentação |
| **BLOQUEADO por segurança → decidido pelo dono** | Browser-primary: substituído por **shadow permanente** (ver HYBRID_PARSER_ARCHITECTURE.md)                                                                                             |
| **NÃO FEITO**                                    | Promoção do motor do navegador ao app de produção (Fases 3, 5, 11), mudanças da extensão (Fase 8), testes físicos novos (Fase 9)                                                       |

## SHAs iniciais (Fase 0)

| Ref                                  | SHA                                                                                   |
| ------------------------------------ | ------------------------------------------------------------------------------------- |
| `main`                               | `fc00f5a3b5e48d1e244ef8477d40338985b572d1` (= `latest_commit_sha` do projeto Lovable) |
| `lab/parser-lab-5-2` (#641 draft)    | `1deb3e41177f…`                                                                       |
| `lab/parser-lab-5-1`                 | `db3ea85de87f…`                                                                       |
| `lab/server-parser-optimization-1-0` | `cd4cc8bb0e87…`                                                                       |
| `lab/parser-lab-4-0` (#634 draft)    | `c6ab210a718b…`                                                                       |
| Railway `cs2-demo-parser` ativo      | deploy `5808f41e` SUCCESS, commit `d8d7688` (#636)                                    |

#634, #638 e #641 continuam intactos; #635 continua fechado. Nada foi portado do #635 (decisão do dono).

## Achados da Fase 0

1. **Motor B já está em produção** (#636, deploy `5808f41e`), ao contrário da premissa da missão. Confirmado com o dono: o Server Parser 2.0 atual é o fallback oficial.
2. **Browser-primary é inseguro** perante `docs/client-parser/canonical-admission.md`. A missão parou e o dono escolheu shadow permanente.
3. **AGENTS.md** exige manter o POC do navegador inalcançável das rotas de produção. Promover o motor exigiria o dono alterar essa regra; esta missão não a alterou.
4. O normalizador já existia em parte (`demoFile.ts`), mas o Steam não passava por ele, não havia teto de razão, nem checagem de truncamento, HTML, RAR ou 7z.

## Fases

| Fase                        | Estado                             | Evidência                                                                                                                                                       |
| --------------------------- | ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0 Auditoria                 | FEITA                              | acima                                                                                                                                                           |
| 1 Normalizador              | FEITA                              | `normalizeDemo.ts`, 33 testes                                                                                                                                   |
| 2 Homologação simulada      | FEITA (SIMULADA)                   | mesma demo sintética em 6 variações de contêiner → mesmo SHA                                                                                                    |
| 3 Browser 5.2 final         | NÃO FEITA                          | motor fica no lab; pendências abaixo                                                                                                                            |
| 4 Capability Router         | FEITA (pura)                       | `contract.ts`, 24 testes                                                                                                                                        |
| 5 Workers/IndexedDB         | NÃO REEXECUTADA                    | evidência do Lab 5.2 (14 testes de ciclo de vida, físico Edge/Chrome)                                                                                           |
| 6 Integração com o servidor | FEITA no contrato                  | servidor sempre roda; classes candidate/validated/official/divergent; chave de idempotência                                                                     |
| 7 Banco/RLS                 | NADA A MIGRAR                      | shadow não grava; nenhuma tabela, RPC ou política nova. A telemetria de divergência em produção exigiria uma tabela nova (decisão futura, migration versionada) |
| 8 Extensão 1.3.0            | INALTERADA                         | já em `main`; sem mudança necessária para o normalizador (ele roda no app)                                                                                      |
| 9 Testes físicos            | NÃO REEXECUTADOS                   | ver TEST_MATRIX                                                                                                                                                 |
| 10 Segurança                | FEITA para o entregue              | HYBRID_PARSER_SECURITY.md                                                                                                                                       |
| 11 Shadow/liberação gradual | contrato + kill switch; não ligado | —                                                                                                                                                               |
| 12 Merge/deploy             | PR aberto; merge só com CI verde   | Railway: nenhum deploy necessário                                                                                                                               |

## Gates

| Gate           | Estado                          | Motivo                                            |
| -------------- | ------------------------------- | ------------------------------------------------- |
| A Normalização | PASS                            | testes + razões medidas em demo pública           |
| B Plataformas  | PARCIAL                         | só SIMULADO; nenhuma demo real de FACEIT/GC/Steam |
| C Extensão     | NÃO APLICÁVEL nesta entrega     | sem mudança                                       |
| D Browser      | NÃO PROMOVIDO                   | AGENTS.md + Fase 3 pendente                       |
| E Server       | PASS                            | inalterado, deploy verificado                     |
| F Equivalência | PASS no lab, não em produção    | Lab 5.2                                           |
| G Memória      | lab                             | Lab 5.2                                           |
| H Workers      | lab                             | Lab 5.2                                           |
| I Persistência | NÃO APLICÁVEL                   | shadow não persiste                               |
| J Banco        | PASS                            | nenhuma migration                                 |
| K Segurança    | PASS para o entregue            | —                                                 |
| L CI           | ver PR                          | —                                                 |
| M Shadow       | contrato pronto, não ligado     | —                                                 |
| N Produção     | só o normalizador, após o merge | —                                                 |
| O UX           | sem mudança visual              | —                                                 |
| P Rollback     | PASS                            | git revert; sem estado                            |
| Q Documentação | PASS                            | 8 documentos                                      |

## Pendências para promover o shadow do navegador

1. O dono revisar a regra do AGENTS.md sobre o POC do navegador fora de produção.
2. Hospedar os assets fixados (Pyodide e wheels, dezenas de MB) na origem oficial, com hash. Hoje o lab usa jsDelivr. A investigação do `fetchPyodideCdn: Failed to fetch` depende disso.
3. Contrato de internals do cs2parser com checagem no startup; pass em Worker próprio só se os testes de memória confirmarem.
4. `bitflip64`: o cs2parser aborta onde o demoparser2 degrada. Pela matriz, isso vira `ENGINE_CRASH` → `SERVER_CONTINUES`, sem efeito no resultado oficial.
5. Se a divergência precisar ser medida em produção: tabela de telemetria só-inserção (digests, nunca dados), com RLS, via migration versionada.
6. Verificar XXH64 dos frames zstd com checksum.

## Ações que dependem do usuário

- Decidir os itens 1, 2 e 5 acima.
- Testar uma demo real de FACEIT, GC e Steam pela extensão quando houver demo disponível.
- Pendências antigas do checkpoint central (por exemplo, `parser-homolog`) seguem inalteradas. Esta missão não excluiu nada.
