# Missão 3 — implementação por frente

## F1 — Coach e Assistente Técnico (#548, #553)

- `src/components/coach/openAtMessage.ts` abre o chat na última resposta do coach. Um ResizeObserver
  mantém a posição enquanto o layout assenta, com no máximo 30 reposicionamentos. A fixação para
  com wheel, touch, pointer ou tecla.
- `CoachDetailCard` abre só pelo avatar da resposta.
- `src/lib/coach/coachDates.ts` formata datas com `Intl` no locale do usuário, inclusive datas ISO
  citadas no texto.
- `/team/coach` virou "Assistente Técnico" (`TeamAssistant.tsx`):
  - reutiliza o kit de chat (`ChatKit.tsx`) e mostra "Pensando...";
  - o servidor tem trava por time e idempotência (migration `20261209080000_team_assistant`);
  - um Enter duplo gera 1 requisição.

## F2 — Ciclo de vida de contas (#555)

- Tabelas e auditoria:
  - `account_lifecycle` guarda status e marcas de aviso;
  - `account_lifecycle_events` audita ações do sistema e do admin.
- IPs: `account_network` guarda o IP de criação e o do último acesso. O IP vem só de
  `cf-connecting-ip`, lido em `clientIp.server.ts`.
- Banimentos (`account_bans`):
  - por e-mail, por IP ou combinado, sempre como hash SHA-256;
  - um banimento só por IP expira em até 30 dias;
  - `checkSignIn` e `signupPrecheck` consultam os banimentos.
- Inatividade:
  - cron `account-lifecycle` (`17 * * * *`): aviso aos 23 dias e desativação aos 30;
  - e-mails em 5 locales (`accountLifecycle.templates.ts`);
  - não se aplica a admins nem a contas com menos de 30 dias.
- Reativação: `/reactivate` pede o envio de uma demo válida pelo fluxo normal.
- Exclusão:
  - permanente, só para contas inativas, via `account_deletion_jobs` → `runAccountDeletionJob`;
  - a conta vai para `deleted_accounts` (id em hash truncado);
  - quando há evidência em ledger imutável, a conta é anonimizada (`@deleted.invalid`).
- Admin:
  - `AccountLifecyclePanel`, lista "Usuários excluídos" e lista de banimentos;
  - tag laranja "Inativo".

## F3 — Command Center (#554)

- `adminCommandCenter.functions.ts` traz métricas de times e pendências. O banner fica em
  `CommandCenterTeams.tsx`.
- `adminAlerts.server.ts` (`sendAdminAlert`):
  - envia e-mail do tipo `admin_alert`;
  - deduplica (migration `20261209100000_admin_alerts`);
  - o destinatário padrão é ia@gamepro.academy, configurável.

## F4 — Sender (#556)

Ver `SENDER_INTEGRATION.md`. Resumo:

- `MarketingProvider` é neutro; a implementação é `sender.server.ts`.
- Sem `SENDER_API_TOKEN`, o status é `not_configured`.
- O consentimento é versionado (`marketing-v1-2026-12-09`), não vem marcado e pode ser revogado.
- O sync usa outbox idempotente com cron de 10 min.
- Há 5 grupos de idioma e um painel admin.

## F5 — FACEIT (#557)

Ver `FACEIT_IMPORTER.md`.

- Extensão 1.1.0: adapter FACEIT e ofertas de download.
- App: suporte a zstd e `FaceitImportPanel` usando `submitDemo`.

## F6 — Onboarding (#552)

Ver `ONBOARDING.md`.

## F7/F8 — Suporte e páginas legais (#549)

- `/support` em grade: `packSections` em `src/lib/academy/supportGrid.ts`.
- `/privacy` e `/terms` em 5 idiomas, com links no AuthLayout e no AppShell.
- O controlador é GamePro Academy Portugal; o foro é Lisboa.
- A idade mínima é 13 anos com consentimento dos pais (18 para pagamentos).
- O e-mail aparece como texto: a regra do projeto proíbe `mailto:`.

## F9–F14 — Times (#550, #551)

Ver `TEAM_EXPERIENCE.md`.
