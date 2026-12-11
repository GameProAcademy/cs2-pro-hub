# PX 2.0 — CS2 PRO Platform Experience 2.0

> **Estado final:** ver `docs/px2/FECHAMENTO.md` (PRs #606–#611, bundle `index-A5ef1lMu`). As seções abaixo são o registro da primeira entrega.

Data: 2026-12-11 (America/Sao_Paulo) · sessão `session_012i4uaf82YyjhPZuSt2ZHhn`

## PRs e publicação

| PR   | Conteúdo                                                                   | Merge      |
| ---- | -------------------------------------------------------------------------- | ---------- |
| #601 | A — Turnstile: estados explícitos, espera da verificação invisível         | `8574a8f5` |
| #603 | C — Área do time na sidebar + "Painel inicial"                             | `efe6d536` |
| #602 | B — saudação com 4 períodos e emoji, nick no rodapé, PLAYER, INSIGHTS, 2FA | `14d288b7` |

- Main required gates: success em `14d288b7`.
- Lovable sincronizado (`latest_commit_sha` = `14d288b7`). `deploy_project` gerou a deployment `acf8cec0`, com bundle `index-B2m5jSnf` em https://gamepro.network.
- Não houve migration, nem alteração de Railway, parser, pipeline, secrets ou dados de produção. Não foi enviado nenhum prompt ao Lovable.

## 1. Turnstile — causa raiz e correção

**Causa raiz**

- O widget roda em `appearance: "interaction-only"` (Managed). Ele fica invisível enquanto a Cloudflare verifica o navegador, e o token é zerado depois de cada envio.
- Um envio feito antes do callback caía em `!token && !failed` e mostrava "Confirme a verificação anti-robô e tente de novo" sem nenhum desafio na tela.

**Correção** (`src/components/security/Turnstile.tsx`)

- Estados explícitos `idle/loading/pending/success/interaction_required/expired/error`, ligados a todos os callbacks da Cloudflare.
- `obtain()` espera a verificação em andamento por até 15 s; o botão mostra "Verificando segurança...".
- A instrução de interação só aparece quando há desafio real.
- Expirado e timeout têm mensagens próprias.
- O login ignora duplo clique (`useRef`).

**Servidor inalterado**

- O token só é validado pelo servidor de auth ou pelo siteverify.
- Ausência de token nunca vale como aprovação.

## 2–4, 7, 8. Identidade e marca

- **Saudação:** usa o relógio local, com os períodos 🌅 05–11:59, ☀️ 12–17:59, 🌙 18–23:59 e 🌌 00–04:59 "Boa madrugada". Um único timeout, rearmado na virada de período, mantém a página aberta atualizada.
- **Regra única de nick:** `src/lib/playerNick.ts`, com nick do perfil de jogador e, na falta dele, nick da conta. Vale para a saudação e para o rodapé da sidebar.
  - O rodapé não mostra mais ID nem e-mail.
  - Tem truncamento, tooltip e fallback "Jogador".
- **Categoria:** PLAYER nos 5 idiomas.
- **Marca:** AI COACH → INSIGHTS (8 caracteres monoespaçados, então o lockup tem o mesmo tamanho). Vale para a sidebar, títulos, auth, nome do PWA no manifest e templates de e-mail exportados. O recurso "AI Coach" (chat) mantém o nome.
- **2FA:** "É opcional, para mais segurança." nos 5 idiomas.

## 5–6. Times

**Modelo**

- Um time ativo por usuário, garantido por `team_members_one_active_team_idx`.
- O estado vem de `getMyTeamState` (server fn e RLS).
- `active` e `suspended` contam como membro.
- Removido, saiu, solicitação pendente ou sem time contam como jogador.

**Área do time na sidebar**

- Aparece só para membro, só em páginas de Times e só com a sidebar expandida.
- Tem: Voltar (para `/dashboard`), mini-card (logo oficial assinada no servidor, fallback de iniciais, nome, ativo ou suspenso, tag) que abre `/team`, e os grupos 01–05 com os destinos autorizados pelo servidor.
- A animação usa só transform e opacity e é desligada em reduced motion.

**Painel inicial**

- Fica em `/profile`, Preferências, abaixo da foto, e aparece só para membros.
- A escolha fica no metadata do usuário de auth: sem tabela e sem migration.
- Após o login, um marcador de uso único (TTL de 10 min) faz a primeira visita ao dashboard abrir `/team`, e só se o servidor confirmar que o usuário é membro.
- Se a escolha "team" ficou obsoleta, ela volta para "pessoal".

## Validação em produção (Chrome, conta de teste "Teste Cron", 1920 px)

| Item                                                                                      | Resultado                            |
| ----------------------------------------------------------------------------------------- | ------------------------------------ |
| Bundle novo, título "Dashboard — CS2 PRO INSIGHTS"                                        | PASS                                 |
| Saudação às 04h locais: "🌌 Olá, zabumba10! Boa madrugada."                               | PASS                                 |
| Rodapé: `zabumba10` com `title`, sem ID público                                           | PASS                                 |
| Categoria PLAYER em uma linha, 12 px (mesma tipografia)                                   | PASS                                 |
| Lockup "CS2 PRO / INSIGHTS"                                                               | PASS                                 |
| `/team`: área do time, mini-card ZTS (fallback de iniciais), grupos 01–05                 | PASS                                 |
| Voltar → `/dashboard`, menu normal                                                        | PASS                                 |
| `/profile`: Painel inicial visível, salvar team e personal                                | PASS                                 |
| Marcador de login + preferência team → `/team`; 2ª visita fica em `/dashboard` (sem loop) | PASS                                 |
| Preferência da conta de teste restaurada para "personal"                                  | PASS                                 |
| 2FA: "É opcional, para mais segurança."                                                   | PASS                                 |
| `/account-support`: verificação invisível → `success`, sem mensagem de desafio            | PASS                                 |
| Grupo "ELENCO E RECRUTAMENTO" cortado na área do time                                     | Corrigido neste PR (quebra de linha) |

## Não validado aqui

- Login real com senha em produção (a sessão não tem a senha da conta de teste).
- Cenários de desafio interativo, expiração e falha de rede do Turnstile em produção. Estão cobertos por testes unitários.
- Larguras 1440, 1366, tablet, 390 e 375: a janela do navegador desta sessão não redimensionou o viewport e a página bloqueia iframes. Só 1920 px tem evidência.
- Navegadores além do Chrome desktop.
- Outros idiomas em produção: as chaves dos 5 idiomas estão cobertas por testes.
- Estados "removido" e "saiu" com contas reais. Estão cobertos pela regra pura e pelo índice único do banco.
