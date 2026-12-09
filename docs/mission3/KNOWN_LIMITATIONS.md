# Missão 3 — limitações conhecidas e pendências externas

## Limitações comprovadas

1. **F2 — exclusão física.** Os ledgers imutáveis (`raw_admission_decisions`,
   `h3e_attempt_authorizations`, `canonical_match_quarantine`) recusam DELETE por trigger. Contas
   com evidência nesses ledgers são **anonimizadas** (e-mail `@deleted.invalid`, perfil, IPs e
   consentimentos apagados), não removidas fisicamente. Essa é uma decisão de integridade, não um
   defeito.
2. **F2 — IP.** Vale apenas atrás do Cloudflare (`cf-connecting-ip`). Acessos diretos ao host
   Lovable (`gameprohub.lovable.app`) ficam sem IP registrado, e banimentos por IP não se aplicam
   ali.
3. **F5 — FACEIT.** O fluxo não foi testado com uma conta FACEIT real. Se o link do CDN for de uso
   único ou exigir cookie, o novo download falha com um código e nada é enviado. O jogador ainda
   pode usar o /upload manual.
4. **F6 — onboarding.** Validado em teste e no código publicado. O fluxo completo de uma conta nova
   não foi executado em produção, porque criar uma conta exigiria digitar uma senha (proibido nesta
   sessão).
5. **F4 — Sender.** Está em `not_configured` até o segredo existir. Nenhum contato foi sincronizado
   de verdade.

## Pendências externas (dono)

| Item                                     | Ação                                                               | Onde                                             |
| ---------------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------ |
| `SENDER_API_TOKEN`                       | criar o token no Sender e o segredo no Cloud                       | `SENDER_INTEGRATION.md` §Ativação                |
| Extensão 1.1.0                           | autorizar e submeter na Chrome Web Store                           | `docs/match-importer/CHROME_WEB_STORE.md` §1.1.0 |
| Após a aprovação da loja                 | subir `MATCH_IMPORTER_VERSION` para `1.1.0`                        | `src/components/integrations/MatchImporter.tsx`  |
| Teste FACEIT real                        | baixar uma demo na FACEIT com a extensão 1.1.0 (modo dev) e enviar | Contas Conectadas → FACEIT                       |
| NIF e morada da GamePro Academy Portugal | informar para completar Privacidade e Termos (não inventados)      | `src/lib/legal/legalContent.ts`                  |
| Destinatário dos alertas                 | já é ia@gamepro.academy; trocar no Command Center se desejar       | Admin → Command Center                           |
