# Steam Auto-Import 2.0 — Fase 0 (auditoria do estado real)

Data: 2026-12-01. Somente leitura (repositório, banco Lovable Cloud via SELECT, documentação). Nenhuma alteração de banco, secrets, Railway ou Lovable nesta fase.

## 1. Estado

- `main` HEAD: `b565829032b4c010a68697190f25efac7afdc690` (o SHA do manual, `5007544a…`, é histórico).
- PRs abertos: apenas antigos de documentação/ops (#21–#403); nenhum relacionado a Steam Auto-Import.
- CI obrigatório: `Main required gates`, `Web tests / lint / build`, `CS2 parser tests`, `Contract-sensitive parser tests`, `F553 R11.2 EXECUTION` (~30 min).
- Parser: `requirements.txt` fixa `demoparser2==0.42.2` (o README cita 0.42.0 — divergência documental). O `/version` de produção (`cs2-demo-parser-production.up.railway.app`) **não foi lido nesta sessão**: a busca exigia aprovação e não houve resposta. Fica PENDENTE (sem impacto: Fase 0–1 não tocam o parser).

## 2. Steam hoje (identidade, não histórico)

| Item                  | Real                                                                                                                                                                                               |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| OpenID                | `src/lib/steam/steam.openid*.ts`, callback `src/routes/api/public/integrations/steam/callback.ts`, tentativas `steam_link_attempts`, falhas `steam_link_failures`, eventos `steam_callback_events` |
| Config                | `steam.config.server.ts`: `STEAM_OPENID_REALM/RETURN_URL/ENDPOINT`, `STEAM_WEB_API_KEY` (opcional, perfil público), kill switch `STEAM_INTEGRATION_ENABLED` (padrão OFF)                           |
| Identidade verificada | `player_identities` (`platform='STEAM'`, `is_verified`, `identity_status='verified'`, `verification_method='openid'`) lida por `readVerifiedSteamId64`                                             |
| Conexão               | `player_connections` (`source='steam'`, `last_sync_status`, `auto_sync`)                                                                                                                           |
| Produção              | 1 identidade STEAM verificada por OpenID; 1 conexão steam com `last_sync_status='success'` (indica `STEAM_WEB_API_KEY` configurada — confirmar pelo diagnóstico admin)                             |
| Histórico de partidas | **não existe**: nenhuma tabela, função ou UI de Game Authentication Code / share code                                                                                                              |

## 3. Pipeline canônico (reutilizar, não duplicar)

- Upload: `createDemoUpload` → TUS (`resumableUpload.ts`, `r5ResumableUpload.ts`) → `enqueueDemoJob` (`src/lib/pipeline.functions.ts`).
- Tabelas: `uploads` (enum `source`: `manual, faceit, gamers_club, steam` — **`steam` já existe**), `demo_jobs` (80 colunas, claim/lease), `demo_identity_decisions`, `match_sources` (`source`, `external_match_id`, `fingerprint`, `upload_id`, `rounds_digest`), `matches`, `match_participants`, `match_metrics`, `raw_demo_evidence_reports`, `parser_runtime_provenance`, `canonical_match_quarantine`.
- Worker: Railway `cs2-demo-parser` (HOT + RAW, `/complete`), APP com autoridade final; `pipeline-cron`, `pipeline-worker.$action`.
- Identidade de partida: `src/lib/canonical/canonical.resolver.ts` (Match Identity Resolver conservador: EXACT/POSSIBLE/CONFLICT).
- Produção: 61 `demo_jobs`, 21 `matches`, `match_sources.source` só `demo`.
- Filas de integração existentes: `faceit_sync_jobs`, `gamers_club_sync_jobs` (não reutilizar para Steam).
- Admin: `is_admin_master` (RPC) como portão fail-closed.
- Feature flags: não há sistema; padrão do projeto = variável de ambiente server-side (ex.: `STEAM_INTEGRATION_ENABLED`).

## 4. Divergências em relação ao manual

| Manual                                    | Real                               | Efeito                                                                 |
| ----------------------------------------- | ---------------------------------- | ---------------------------------------------------------------------- |
| HEAD `5007544a`                           | `b5658290`                         | Ler arquivos atuais                                                    |
| `steam.sync.server.ts` sincroniza "Steam" | Sincroniza só perfil público       | Histórico é 100% novo                                                  |
| `demoparser2` 0.42.0 (README)             | 0.42.2 (requirements)              | Confirmar `/version` antes de qualquer deploy de parser (não previsto) |
| Feature flags "existentes"                | Não há sistema; apenas env vars    | Usar env server-side `STEAM_AUTOIMPORT_ENABLED`                        |
| Entidades lógicas                         | `uploads.source='steam'` já existe | Aquisição pode entrar como upload de origem `steam` no fluxo atual     |

## 5. Riscos

1. **Game Coordinator headless** (Fase 2) exige uma conta Steam logada (ver PHASE2) — bloqueio por regra da missão.
2. Persistir o Game Authentication Code exige migration + chave de criptografia em secret — exigem autorização expressa (regra 2 da missão).
3. Regra do `knowncode` ≤ 1 mês: códigos antigos não iniciam a cadeia.
4. `uploads.source='steam'` existe mas nunca foi usado: validar RLS/políticas antes de usar.

## 6. Plano

1. (feito) Fase 1 sem persistência: harness admin `/admin/steam-history-probe` + cliente da API + codec de share code, com testes.
2. Prova real da Fase 1 pelo proprietário (código dele, digitado na própria tela; nunca enviado ao Claude).
3. Fase 2: decisão do proprietário entre as alternativas (PHASE2). Sem decisão, nada de download.
4. Fases 3–4 (persistência cifrada + descoberta incremental) após autorização para migration e secret de criptografia.
