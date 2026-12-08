# CS2 PRO TIMES — Checkpoint

Missão: "MISSÃO MESTRA — CS2 PRO TIMES + TEAM FINDER" (2026-12-08). Plano: `TEAM_IMPLEMENTATION_PLAN.md` (v2). Governança: `TEAM_DATA_GOVERNANCE.md`.

## Estado

| Item                          | Valor                                                                                                                                      |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Fase atual                    | T0 — plano e governança                                                                                                                    |
| Base auditada                 | `main` `2ab0132b`; produção `cb886f30` (`index-Cv7z9xw2`); Railway inalterado                                                              |
| Próxima ação                  | T1: migration `team_t1_foundation` + RPCs + admin básico de aprovação                                                                      |
| Migrations de Times aplicadas | `20261208100000` (T1), `20261208120000` (T2), `20261208140000` (T4 + bucket privado `team-media`); todas com RLS, sem anon, harness SQL OK |
| Flags                         | `TEAM_FANOUT_ENABLED` (ainda não existe; nasce desligada no T10)                                                                           |

## Fases

| Fase                         | Estado   | PRs | Migration | Deploy | Validação em produção |
| ---------------------------- | -------- | --- | --------- | ------ | --------------------- |
| T0 plano                     | em PR    | —   | —         | —      | —                     |
| T1 fundação e ativação       | pendente |     |           |        |                       |
| T2 convites                  | pendente |     |           |        |                       |
| T3 interface Times           | pendente |     |           |        |                       |
| T4 perfil público            | pendente |     |           |        |                       |
| T5 Team Finder               | pendente |     |           |        |                       |
| T6 Player Finder             | pendente |     |           |        |                       |
| T7 administração             | pendente |     |           |        |                       |
| T9 upload e partidas do time | pendente |     |           |        |                       |
| T10 G3 distribuição          | pendente |     |           |        |                       |
| T8 analytics e MVP           | pendente |     |           |        |                       |
| T11 Tactical Lab             | pendente |     |           |        |                       |
| T12 revisão e playbook       | pendente |     |           |        |                       |
| T13 Team Coach               | pendente |     |           |        |                       |
| T14 adversários              | pendente |     |           |        |                       |
| T15 calendário               | pendente |     |           |        |                       |
| T16 tutoriais e acabamento   | pendente |     |           |        |                       |
| T17 validação final          | pendente |     |           |        |                       |

## Ações que NÃO devem ser repetidas

- Migrations `20261208100000` e `20261208120000` (aplicadas e registradas).
- Merges #522, #523, #524. Deploys `678b516b`, `f41165de`.
- Time de teste "Zabumba Test Squad" (`/t/zabumba-test-squad`, dono zabumba10, membro gamepro) já existe e está público: não recriar.
- Merges #525–#527; deploys `b8d42b0c`, `d2ed4b59`; migration `20261208140000`.

## Pendências e limitações conhecidas

- O r/RecruitCS não pôde ser consultado (o site bloqueou o acesso desta sessão).
- Realtime: a publicação `supabase_realtime` não tem tabelas. Broadcast e Presence precisam de teste real no início do T11.
- G3 em produção: depende de contas de teste com Steam verificado (a verificar no T10).
- Contas de teste por idioma informadas pelo dono (br/en/es/fr/pt @gamepro.gg). Claude não digita senhas: o login em cada uma precisa do cartão de login (o dono digita) ou de sessões já abertas.
- O navegador embutido não renderiza com a janela do Claude minimizada; o Chrome fica lento em segundo plano.
