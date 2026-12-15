# HYBRID PARSER INTEGRATION 1.0 — Arquitetura

Estado: **IMPLEMENTADO (normalizador + contrato), NÃO PROMOVIDO (motor do navegador)**. Branch `feat/hybrid-parser-integration-1-0`, base `main` `fc00f5a3b5e4`.

## Decisão do dono (2026-12-14, registrada nesta missão)

A auditoria da Fase 0 encontrou um conflito entre o modo "Browser-primary" da missão e a fronteira de segurança já documentada em `docs/client-parser/canonical-admission.md`:

- "Browser output is untrusted and cannot authorize Canonical persistence."
- "Canonical persistence separately requires server-derived physical RAW evidence."

Sem reprocessar no servidor, nenhuma validação prova que um resultado enviado pelo navegador veio da demo enviada. Um usuário poderia forjar estatísticas (perfil público, times, Score/DNA). Isso se enquadra na exceção da missão ("incompatibilidade que torne a implantação insegura"). A missão parou nesse ponto e perguntou ao dono.

**Resposta do dono:** "Shadow permanente". O Server Parser é a única autoridade de publicação. O Server Parser 2.0 atual (motor B, #636, deploy Railway `5808f41e`) é o fallback oficial. Nada do #635 foi portado.

## Fluxo

```
arquivo/plataforma ─► Universal Demo Normalizer (navegador) ─► .dem validado + SHA-256
                                                         │
                     ┌───────────────────────────────────┴──────────────────────────────┐
                     ▼                                                                  ▼
   fluxo de upload EXISTENTE (TUS → Storage privado → job → PGMQ →          shadow do navegador (opcional,
   worker Railway → RAW → HOT → CANONICAL → Metrics Engine) — SEMPRE        kill switch, só Chrome/Edge):
   executado, ÚNICO que publica                                             prévia provisória + digest, nunca grava
```

| Peça                                             | Onde                                | Estado                                                                               |
| ------------------------------------------------ | ----------------------------------- | ------------------------------------------------------------------------------------ |
| Normalizador                                     | `src/lib/importer/normalizeDemo.ts` | implementado; usado por FACEIT, GC e Steam (`prepareDemoBytes`, `acquireSteamDemos`) |
| Router + classes de resultado                    | `src/lib/hybrid-parser/contract.ts` | implementado, puro, **não ligado a nenhuma rota**                                    |
| Motor do navegador (cs2parser 3.1.1 + adaptador) | `lab/parser-lab-5-2` (#641, draft)  | **não promovido** — ver HYBRID_PARSER_FINAL_REPORT §Pendências                       |
| Server Parser                                    | `services/cs2-demo-parser`          | inalterado; produção `5808f41e`                                                      |

## Invariantes

1. `routeDemo(...).server` é `{ run: true, authoritative: true }` para qualquer entrada (testado com entradas extremas).
2. `classify(...)` nunca devolve `publisher: "browser"`.
3. Nenhum módulo `*.server.ts` importa o contrato (teste estático em `contract.test.ts`).
4. Chave de idempotência: `hp1|user|sha256_normalizado|contrato|motor|versão_motor|tentativa_lógica`. Navegador e servidor têm chaves diferentes e coexistem.
