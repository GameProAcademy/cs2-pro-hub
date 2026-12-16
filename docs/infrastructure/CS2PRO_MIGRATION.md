# Migração CS2 PRO: Lovable Cloud → Supabase `cs2pro` (estado em 16/12/2026, 01:30 UTC)

> **Status: ENSAIO COMPLETO NO DESTINO REAL. O corte não foi feito**: o app em gamepro.network continua no
> Lovable Cloud. O banco `cs2pro` tem os dados do export de 15/12 14:29 UTC e será recarregado com um export novo,
> pelo mesmo runner, no momento do corte.

## Peças

| Peça                     | Onde                                                                           | Evidência                                                                                                                                      |
| ------------------------ | ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Rota de cópia e hand-off | `src/routes/api/public/storage-transfer-r2.ts`, `src/lib/r2Transfer.server.ts` | PR #651 (`0c734d8f`); migration `20261215230000` aplicada em produção com registro (md5 `8fd35047…`); 10 testes; publicação Lovable `4afcedbc` |
| Runner                   | `ops/cs2pro-migration/` (Railway "GamePro Ops" → `cs2pro-migration`)           | PR #652 (`1bf27f62`); deploy `1afc8438`                                                                                                        |
| Pós-restauração          | `ops/cs2pro-migration/post-restore.sql` (papel `postgres`)                     | executado com aprovação do dono em 16/12 ~00:55 UTC                                                                                            |
| Gateway R2               | Worker `gamepro-r2-gateway`                                                    | tokens de escrita por prefixo (`SCOPED_TOKENS`), gerados dentro do banco do Lovable (só o SHA-256 saiu); etag `0fdd2a47…`                      |

## Resultados

| #   | Verificação                                                              | Resultado                                                                                                                                                                                                                                                                              |
| --- | ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M1  | Export baixado do Storage do Lovable pela URL assinada                   | 24.241.587 bytes, SHA-256 `bd6336c3…3176` (igual ao arquivo enviado pelo dono) — PASS                                                                                                                                                                                                  |
| M2  | Cópia cifrada (age) do export no R2                                      | `migration/lovable-export/20261215T224723Z/` — PASS                                                                                                                                                                                                                                    |
| M3  | Restore no `cs2pro` (`gp_migrator`)                                      | 148 tabelas, 130.987 linhas idênticas tabela a tabela; 318 funções, 83 triggers, 236 policies, 415 índices, 146 tabelas com RLS, 178 FKs — `count_diff: []`, `object_diff: []` — PASS                                                                                                  |
| M4  | Pós-restauração                                                          | 10/10 usuários e identidades; 10 perfis (sem duplicata); 65 FKs para `auth.users` validadas; trigger `on_auth_user_created`; 2 buckets + 5 policies; fila `demo_parse`; 0 objetos do `gp_migrator`, papel sem login nem associações; 0 funções `public` fora do dono `postgres` — PASS |
| M5  | Isolamento entre duas contas de teste (JWT simulado, transação desfeita) | sem sessão: 0 linhas visíveis — mesmo comportamento da produção Lovable; com sessão válida: `full`, cada conta vê exatamente o seu (A: 1 perfil/4 uploads/4 jobs; B: 1/42/40) e 0 da outra; `authenticated` sem acesso a `auth.users` — PASS                                           |
| M6  | Evidências RAW → R2 `cs2pro-raw-evidence`                                | 4.866/4.866 objetos, 628.352.474 bytes = origem; 0 erros; conferido também pela API do R2 (todas com SHA-256, nenhuma `.dem`, nenhuma fora do prefixo) — PASS                                                                                                                          |

## Decisões e limites registrados

- Sessões e refresh tokens do Auth **não** são migrados (o JWT e a chave de sessão do cliente mudam com o projeto):
  todos os usuários entram de novo depois do corte.
- `sandbox_exec` (papel interno do Lovable, 175 GRANTs) não existe no Supabase próprio; os GRANTs são removidos
  no banco descartável antes do restore.
- `DEFAULT PRIVILEGES FOR ROLE postgres` do export não são aplicados (o Supabase já os define; só o próprio
  `postgres` pode alterá-los).
- Demos passadas ficam no Lovable (decisão do dono, 15/12/2026). Avatars e team-media estavam vazios.
- Cron jobs **não** foram criados no `cs2pro`: até o corte, gamepro.network ainda é o app do Lovable, e o cron
  dispararia o pipeline de produção em duplicidade. Eles serão recriados no corte.

## Falta para o corte

1. Demos novas no R2: transporte do upload (sem mudar a interface do `/upload`), download do worker, gravação das
   evidências RAW pelo worker, exclusão pelo protocolo de 6 h; e leitura das evidências RAW pelo app no R2.
2. App no Cloudflare Workers (o build já usa o preset cloudflare do nitro), com os segredos fornecidos pelo dono.
3. Corte: export novo → mesmo runner → pós-restauração → cron → DNS na Hostinger; Lovable intacto para rollback;
   14 dias de monitoramento.
