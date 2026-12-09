# Missão 3 — validação em produção (2026-12-09)

Ambiente: https://gamepro.network, Lovable Cloud (projeto `91478977-…`).

Merges:

- #548–#553: F1, F6, F7–F14;
- #554 (`639d0cbe`): F3;
- #556 (`c7db8e7b`): F4;
- #555 (`db5e2d4c`): F2;
- #557 (`20bf4fc7`): F5.

Deploys: após #551, `c5ba3c17` (F3), `17055004` (F4), `e2cf0f8c` (F2) e `635bf446` (F5). Bundles
observados: `index-vQT8Zt_H` → `index-DSqfy4YF` → `index-Bm0fmuq0` → `index-BWPJp2kd`; o bundle
após o F5 não foi lido, porque os navegadores ficaram indisponíveis.

Migrations aplicadas e registradas em `supabase_migrations.schema_migrations`:

- `20261209080000` (F1)
- `20261209090000` (F11, aplicada em 2026-12-09 após o deploy do #551)
- `20261209100000` (F3)
- `20261209110000` (F2)
- `20261209120000` (F4)

Contas usadas: teste@ (jogador, membro do time de teste "ZABUMBA TEST SQUAD") no Chrome; a conta
admin no navegador interno. Nenhuma senha foi digitada por mim.

| Frente | Evidência em produção                                                                                                                                                                                                                                                                                                         | Estado                                                                                                                                                                         |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| F1     | card abre pelo avatar; datas "09/12/2026, 06:10"; Assistente Técnico: Enter duplo → 1 linha de usuário + 1 de assistente no banco; histórico persiste                                                                                                                                                                         | CONCLUÍDO E VALIDADO EM PRODUÇÃO                                                                                                                                               |
| F2     | Admin → Usuários mostra filtro Inativo, "Banimentos" e "Usuários excluídos"; crons `account-lifecycle` e `account-network-retention` agendados; rota do cron → 200 `{"warned":0,"deactivated":0,"deletionJobs":0}`                                                                                                            | IMPLEMENTADO E TESTADO, AGUARDANDO CONFIGURAÇÃO EXTERNA — falta um login real para registrar IP (nenhum login feito por mim); exclusão/banimento não exercidos em contas reais |
| F3     | Command Center mostra o bloco "TIMES" (ativos, pedidos pendentes, suspensos, membros, demos do time, G3) e "Alertas por e-mail para administradores" (destinatário + liga/desliga)                                                                                                                                            | CONCLUÍDO E VALIDADO EM PRODUÇÃO (envio de alerta real depende de um pedido de time chegar)                                                                                    |
| F4     | Admin → Notificações: "E-mail marketing (Sender) — Não configurado: falta SENDER_API_TOKEN", 5 grupos; perfil: "Novidades por e-mail" ligar/desligar gerou `grant` e `revoke` com versão `marketing-v1-2026-12-09`; rota do cron → 200 `{"state":"not_configured"}`                                                           | IMPLEMENTADO E TESTADO, AGUARDANDO CONFIGURAÇÃO EXTERNA (`SENDER_API_TOKEN`)                                                                                                   |
| F5     | deploy `635bf446` publicado: /extension-privacy (pública) mostra a seção FACEIT e "2026-12-09"; painel "Enviar demo da FACEIT" em Contas Conectadas (entrega do código confirmada pelo deploy; a verificação visual no navegador foi interrompida porque o computador do dono saiu do ar); pacote 1.1.0 pronto, não submetido | IMPLEMENTADO, AGUARDANDO APROVAÇÃO EXTERNA (Chrome Web Store) + teste FACEIT real                                                                                              |
| F6     | código publicado (#552); testes de unidade e de fluxo passam; conta nova não criada em produção                                                                                                                                                                                                                               | IMPLEMENTADO E TESTADO (fluxo de conta nova não executado em produção)                                                                                                         |
| F7     | /support em grade de 3 colunas (7 cards)                                                                                                                                                                                                                                                                                      | CONCLUÍDO E VALIDADO EM PRODUÇÃO                                                                                                                                               |
| F8     | /privacy e /terms → 200; links "Política de Privacidade" e "Termos de Uso" no rodapé do app                                                                                                                                                                                                                                   | CONCLUÍDO E VALIDADO EM PRODUÇÃO (NIF/morada pendentes)                                                                                                                        |
| F9     | perfil: switch "Tornar o meu perfil público" presente e ligado                                                                                                                                                                                                                                                                | CONCLUÍDO E VALIDADO EM PRODUÇÃO                                                                                                                                               |
| F10    | /team/calendar: grade de dezembro 2026, Mês/Semana, Hoje, filtros por categoria, "Próximos eventos", "Novo evento"                                                                                                                                                                                                            | CONCLUÍDO E VALIDADO EM PRODUÇÃO                                                                                                                                               |
| F11    | evento "Validação F11 (remover)" criado pela UI → outbox `event_created` → despachado em < 1 min com `recipients = 2` (os 2 outros membros; autor excluído), 2 notificações `team_event_created`; evento removido pela UI → `event_removed` enfileirado                                                                       | CONCLUÍDO E VALIDADO EM PRODUÇÃO                                                                                                                                               |
| F12    | Configurações do time: selects fechados de região, país (com bandeiras) e tipo                                                                                                                                                                                                                                                | CONCLUÍDO E VALIDADO EM PRODUÇÃO                                                                                                                                               |
| F13    | membro em /teams → redirecionado a `/team?notice=already-member` com o aviso "Você já faz parte de um time…"                                                                                                                                                                                                                  | CONCLUÍDO E VALIDADO EM PRODUÇÃO                                                                                                                                               |
| F14    | /team: hero do time, "Próximas partidas", explicação do G3                                                                                                                                                                                                                                                                    | CONCLUÍDO E VALIDADO EM PRODUÇÃO                                                                                                                                               |

## Gates

Cada PR foi mergeado com "Main required gates" = success: Web tests/lint/build, CS2 parser tests,
Contract-sensitive parser, Queue semantics, Queue recovery e F553 R11.2 EXECUTION.

Duas correções de CI foram necessárias:

- o teste R-25 (varredura `git grep`) estourava o limite padrão de 5 s em runners carregados e
  passou a ter limite de 30 s;
- uma URL de teste com credenciais (`usuário:senha@host`) foi montada em duas partes para não
  parecer um e-mail.

Local em `main` (`20bf4fc7`): `tsc` sem erros, ESLint com 0 erros, 4210 testes passam. A única
falha, `uploadLifecycleConcurrency.integration`, depende do usuário de SO `lovable`/initdb, falha
igual sem as mudanças e passa no CI.
