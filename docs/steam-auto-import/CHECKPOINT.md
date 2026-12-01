# Steam Auto-Import 2.0 — checkpoint

| Fase | Estado | Evidência |
|---|---|---|
| 0 Auditoria | PASS | `PHASE0_AUDIT.md` (Railway `/version` NOT_TESTED nesta sessão) |
| 1 History API — código e testes | PASS (local) | `historyApi.test.ts`, `historyProbe.test.ts` |
| 1 History API — prova real | BLOCKED (precisa do proprietário digitar os códigos dele na tela admin) | `PHASE1_HISTORY_API.md` |
| 2 Game Coordinator | BLOCKED (exige conta Steam logada no servidor; decisão do proprietário) | `PHASE2_GC_FEASIBILITY.md` |
| 3–4 Persistência cifrada + descoberta | NOT_STARTED (exige autorização: migration no Lovable Cloud + secret de criptografia) | — |
| 5–7 Aquisição, pipeline, rollout | NOT_STARTED (dependem da Fase 2) | — |

Secrets envolvidos (sem valores): `STEAM_WEB_API_KEY` (existente, perfil), futuro `STEAM_HISTORY_ENC_KEY_V1` (32 bytes) e `STEAM_AUTOIMPORT_ENABLED` (padrão OFF).
Nada foi alterado em banco, secrets, Railway, FACEIT, OpenID ou upload manual.
