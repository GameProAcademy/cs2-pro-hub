# cs2pro-migration — CS2 PRO: Lovable Cloud → Supabase `cs2pro`

Runner de execução única (serviço `cs2pro-migration` no projeto Railway **GamePro Ops**, disparado
manualmente; o cron anual existe só porque o Railway exige um agendamento para "Run now").

## Fluxo

1. **App (Lovable)** — `POST /api/public/storage-transfer-r2 {"action":"handoff-export",...}` com o
   segredo do agendador (disparado por `net.http_post` no próprio banco): grava em R2 `gamepro-backups`
   `migration/handoff/<ts>.json` com uma URL assinada de 15 min do export do banco.
2. **`migrate.sh`** (este serviço):
   - baixa o export, confere tamanho e SHA-256 e arquiva uma cópia **cifrada** (age) em
     `migration/lovable-export/<ts>/` com manifesto;
   - restaura num PostgreSQL 17 descartável os schemas `public`, `private`, `auth` e
     `supabase_migrations`;
   - remove os GRANTs ao papel interno do Lovable (`sandbox_exec`);
   - copia `auth.users`/`auth.identities` para `private.mig_auth_*`;
   - restaura no alvo, como `gp_migrator`, `public`/`private`/`supabase_migrations`, sem as FKs
     para `auth`, sem `DEFAULT ACL` do papel `postgres` (o Supabase já os define) e sem o schema
     `public`;
   - confere linha a linha a contagem de cada tabela e as contagens de funções, triggers, policies,
     índices, tabelas com RLS e FKs. Lê com `gp_backup_ro`, que ignora RLS: há 3 tabelas com
     `FORCE ROW LEVEL SECURITY`.
3. **`post-restore.sql`** (papel `postgres`, via conector, numa transação):
   - transfere a posse para `postgres` e copia os usuários do Auth (interseção de colunas);
   - cria as 65 FKs para `auth.users` e o trigger `on_auth_user_created`, **depois** dos usuários
     (os perfis já vieram no restore);
   - cria os buckets `avatars`/`team-media` com 5 policies e a fila `demo_parse`;
   - apaga as tabelas de passagem e deixa o `gp_migrator` sem login nem privilégios.

## Travas

- O alvo precisa ser `db.<CONFIRM_TARGET_REF>.supabase.co` e não pode ter tabelas em
  `public`/`private`/`supabase_migrations`.
- A URL assinada nunca vai para logs nem para a linha de comando (arquivo de config do curl, 0600).
- Demos não fazem parte do fluxo; as passadas ficam no Lovable, por decisão do dono.

## Variáveis (Railway)

`R2GW_URL`, `R2GW_TOKEN` (bucket de backups), `AGE_RECIPIENT`, `TARGET_URL` (`gp_migrator`),
`COUNT_URL` (`gp_backup_ro`), `CONFIRM_TARGET_REF`.

## Ensaio local (15/12/2026, export de produção das 14:29 UTC, PG 18.7)

| Etapa                    | Resultado                                                                                                                                 |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| download + tamanho + SHA | 24.241.587 bytes, `bd6336c3…3176`                                                                                                         |
| scratch                  | 10 usuários, 10 identidades, 0 GRANTs a `sandbox_exec` restantes                                                                          |
| alvo (`gp_migrator`)     | 148 tabelas, 130.987 linhas idênticas; 318 funções, 83 triggers, 236 policies, 415 índices                                                |
| FKs                      | 178 restauradas, 65 adiadas para `post-restore.sql`                                                                                       |
| `post-restore.sql`       | 10/10 usuários, 65 FKs validadas, trigger, 5 policies, 2 buckets, 10 perfis (sem duplicata), 0 objetos do `gp_migrator`, login desativado |
| travas                   | alvo não vazio, divergência no filtro de FKs e schema ausente pararam a execução com saída ≠ 0                                            |
