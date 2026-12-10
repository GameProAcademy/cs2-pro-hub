# Lembretes de inatividade, desativação e acesso por e-mail (2026-12-10)

Pedido do dono, com as decisões tomadas na conversa: uma chave única, ligada por padrão;
autologin de 7 dias e uso único; lembretes para todos, com link para sair; e-mail de desativação
pelo admin com botão de suporte.

## Chave (Admin → Gestão de usuários → Configurações)

- Uma chave liga ou desliga, juntos, os lembretes e a desativação aos 30 dias. Começa **ligada**.
- Fica em `account_lifecycle_settings.inactivity_enabled`. Só o admin master lê ou altera
  (RPC `admin_get/set_lifecycle_settings`), e cada mudança é auditada (`LIFECYCLE_SETTINGS_UPDATED`).
- Desligada: ninguém recebe lembrete e ninguém é desativado por inatividade. As exclusões
  definitivas pedidas no admin continuam rodando.

## Como a inatividade é contada

- Âncora = o mais recente entre o login (`profiles.last_login_at`), a criação da conta e a última
  renovação de qualquer sessão da conta (`auth.sessions`).
- Quem usa o app com a sessão salva não é tratado como inativo.
- Qualquer atividade nova reinicia o ciclo: os lembretes pendentes são cancelados e a contagem
  volta a zero.

## Sequência

| Dias sem acesso | E-mail                                                                                                                |
| --------------- | --------------------------------------------------------------------------------------------------------------------- |
| 7               | Lembrete 1: progresso esperando, curiosidade                                                                          |
| 14              | Lembrete 2: constância, aversão à perda                                                                               |
| 21              | Lembrete 3: o Coach pronto, reciprocidade                                                                             |
| 28              | Lembrete 4: última chamada, desativação em 2 dias                                                                     |
| 30              | Desativação, só se o e-mail de 28 dias saiu há pelo menos 2 dias; depois, o e-mail "conta desativada por inatividade" |

- Cada etapa é enviada no máximo uma vez por ciclo, e só a mais alta pendente: quem está ausente
  há muito tempo não recebe 4 e-mails de uma vez.
- Nunca há desativação sem o aviso anterior, inclusive na primeira vez que a chave é ligada.
- Administradores nunca entram na sequência.
- "Parar de receber" (link em cada lembrete, com confirmação por clique) suspende as etapas 1–3.
  A etapa 4 é aviso de serviço e continua indo, com texto neutro.
- Todos os textos existem nos 5 idiomas, no idioma da conta: `src/lib/email/accountNotices.templates.ts`.

## E-mails de status

| Evento                     | Botão                                                                                    |
| -------------------------- | ---------------------------------------------------------------------------------------- |
| Desativada por inatividade | Autologin, que leva ao fluxo /reactivate (enviar uma demo)                               |
| Desativada pelo admin      | "Falar com o suporte" (página pública `/account-support`, com `support@gamepro.academy`) |
| Reativada pelo admin       | Autologin                                                                                |
| Reativada por demo nova    | Autologin                                                                                |

Banimentos não geram e-mail.

## Botão de acesso direto (autologin)

- Token aleatório de 256 bits, enviado no **fragmento** da URL (`/auth/link#t=…`): não chega ao
  servidor nem aos logs. Só o SHA-256 é guardado (`account_email_links`).
- Uso único, 7 dias. Deixa de valer se a pessoa entrar de outra forma depois de o link ser emitido.
- A troca é um POST feito pelo script da página, então antivírus de e-mail que só abrem o link
  não consomem o token. O token vira uma sessão pelo mesmo mecanismo do "Continuar com FACEIT"
  (`generateLink` + `verifyOtp`). Depois roda a checagem normal de login (`checkSignIn`):
  - banimento ou desativação pelo admin: bloqueado;
  - inatividade: sessão restrita de reativação.

## Testes

- pgTAP `scripts/security/sql-harness/30_account_reengagement.test.sql` (35):
  - etapas e ciclo;
  - sessão salva conta como atividade;
  - nunca desativa sem aviso;
  - chave desligada;
  - link de uso único, expirado, anulado por login novo e bloqueado para conta desativada pelo admin;
  - opt-out;
  - privilégios.
- vitest `src/lib/account/__tests__/reengagement.test.ts`: textos nos 5 idiomas, renderização,
  escape de nome, URLs com fragmento, fiação do job, do admin e da página.
