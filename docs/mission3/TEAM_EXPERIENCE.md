# Missão 3 — experiência do time (F9–F14)

## F9 — Toggle do card LFT (#550)

`PublicProfileToggle.tsx` liga ou desliga a visibilidade do card "procurando time". O estado é salvo
no servidor e respeitado pelo Team Finder.

## F10 — Calendário (#551)

- `src/lib/team/teamCalendar.ts` monta as grades de mês e de semana, com navegação, "Hoje",
  filtros por categoria, lista de próximos eventos e "+N mais".
- `TeamCalendar.tsx` foi redesenhado. As datas seguem o locale do usuário.

## F11 — Notificações de mudanças (#551)

- Migration `20261209090000_team_change_outbox`:
  - triggers em `team_members`, `teams`, `team_events` e `team_boards` gravam na outbox;
  - o catálogo fixo tem 9 eventos;
  - a deduplicação é por chave; mudanças de perfil são agrupadas em uma por time a cada 10 min.
- O cron `team-change-dispatch` roda a cada minuto e gera, via `notification_ingest`, um aviso no
  app para cada membro ativo, exceto o autor. A categoria é `operational` e a idempotência é por
  `teamchg:<id>:<user>`.
- Os textos estão em `team.notify.*`, nos 5 idiomas.

## F12 — País e idiomas (#550)

`teamRegions.ts` e `CountrySelect.tsx` trocam o texto livre por listas fechadas, traduzidas pelo
`Intl.DisplayNames`.

## F13 — Restrições de membros (#550)

- `teamNav`: um membro não vê `/teams` (Finder) nem `/team/activate`.
- `listFinderTeams` devolve uma lista vazia para membros.
- Acesso direto leva a `/team?notice=already-member`.
- `PlayerOnlyGate` protege as áreas de jogador.

## F14 — Dashboard e G3 (#551)

- `TeamDashboard.tsx` traz TeamHero, UpcomingMatches, TeamPhoto e animações `Reveal`
  (`useReveal`), que respeitam `prefers-reduced-motion`.
- Logo e avatares vêm assinados em `getMyTeam`.
- `TeamG3Explainer` explica o G3, que leva as demos de equipe às análises de todos os membros, e
  quando ele se aplica.
