# Missão 3 — auditoria inicial (estado antes de cada frente)

Fatos verificados no código de `main` antes de cada PR. Hipóteses ficam marcadas.

## F1 Coach

- `src/components/coach/*`: o chat abria no topo do histórico. O card de detalhe do treinador abria em
  vários alvos da resposta. As datas eram formatadas em pt-BR fixo.
- `/team/coach` era uma tela própria (`TeamCoach.tsx`), sem histórico persistido. Não havia trava
  contra duplo envio (Enter duplo gerava duas chamadas).

## F2 Contas

- Não havia estado "inativo" nem auto-desativação.
- A exclusão de usuário pelo admin não existia como fluxo auditado.
- Não havia banimento.
- O IP não era registrado em lugar nenhum. `admin_audit_logs.admin_user_id` é NOT NULL, então ações
  do sistema não cabem ali.
- Ledgers imutáveis (`raw_admission_decisions`, `h3e_attempt_authorizations`,
  `canonical_match_quarantine`) recusam DELETE por trigger. Isso limita a exclusão física (ver
  `KNOWN_LIMITATIONS.md`).

## F3 Command Center

- O painel admin não tinha métricas de times nem aviso de pendências.
- Não havia e-mail para o admin.

## F4 Marketing

- Não havia consentimento de marketing armazenado. O cadastro não tinha opção de marketing.
- Não havia provedor de e-mail marketing.

## F5 FACEIT

- A extensão 1.0.0 cobria Steam e Gamers Club.
- FACEIT só tinha a conexão OAuth (perfil), sem importação de demos.
- O pipeline aceitava `.dem`, bzip2 e gzip, mas não zstd.

## F6 Onboarding

- `ProcessingOverlay` redirecionava sozinho ao terminar.
- Havia "Deixar para depois" também para usuários novos.
- `DemoPlayerIdentity.tsx` é protegido por `uploadProtectedFlows.test.tsx` e não pode ser editado.

## F7–F14

- `/support`: era uma lista longa.
- Não havia páginas de Privacidade e Termos no app.
- Times:
  - o card LFT não tinha toggle de visibilidade;
  - o calendário era uma lista simples;
  - não havia notificações de mudanças no time;
  - país e idiomas eram texto livre;
  - membros viam o Team Finder e a ativação de time;
  - o dashboard não explicava o G3.
