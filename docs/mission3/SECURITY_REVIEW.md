# Missão 3 — revisão de segurança

## Controles gerais

- Toda função nova é `createServerFn` com `requireSupabaseAuth`. Funções admin checam o papel no
  servidor.
- Toda função SQL nova é SECURITY DEFINER com `search_path=''`, com `REVOKE ... FROM PUBLIC, anon,
authenticated` e GRANT só para `service_role` quando chamada pelo servidor.
- Toda tabela nova tem RLS ligada e nenhuma policy para `anon`/`authenticated`. O acesso é só pelo
  servidor.
- O frontend não usa service role.
- Nenhum SteamID, e-mail, IP, token ou id interno é exposto em resposta pública.

## F2 — IP e banimentos

- O IP vem só de `cf-connecting-ip` (o Cloudflare fica na frente de gamepro.network).
  `X-Forwarded-For` arbitrário é ignorado.
- O IP fica só no servidor, nunca em logs públicos, e é limpo após 180 dias.
- Banimentos guardam apenas hashes SHA-256 com prefixo de domínio (`cs2pro-ban:<kind>:`).
- Não há bloqueio cego de IP: um banimento só por IP expira em até 30 dias, garantido por CHECK.
- A exclusão permanente só vale para contas já inativas e passa por job auditado.
- Risco residual: um hash de IPv4 pode ser revertido por força bruta (2³² valores). Por isso o
  banimento por IP é temporário.

## F3 — Alertas

- São deduplicados por chave e o destinatário fica no servidor.
- O conteúdo não inclui e-mail nem IP de usuários.

## F4 — Sender

- O token fica apenas em segredo do Cloud (`SENDER_API_TOKEN`).
- Sem token, nada é enviado e nada é simulado.
- O sync roda por cron autenticado (bearer de `private.pipeline_scheduler_secret`).
- Uma revogação remove o contato dos grupos no provedor.

## F5 — Extensão FACEIT

- Não usa a FACEIT Downloads API, endpoint privado, cookie, senha, token, login automatizado nem
  CAPTCHA.
- A permissão `downloads` só observa downloads concluídos. A extensão nunca inicia, abre ou apaga
  downloads.
- `storage` é só `chrome.storage.session` (memória), com no máximo 10 ofertas por 15 minutos.
- A página só vê um id opaco. A URL do CDN nunca sai da extensão.
- O re-fetch usa `credentials: "omit"`, sem redirect e só em `https://*.faceit-cdn.net`.
- A descompressão no app tem limite de tamanho, e o cabeçalho CS2 é validado.
- A identidade é decidida pelo pipeline (SteamID verificada), nunca pelo nickname.
- O nome do upload é neutro (`faceit_<timestamp>.dem`).

## F1 — Assistente Técnico

- Trava no servidor e idempotência impedem custo dobrado.
- As respostas usam só dados do time, com escopo checado no servidor.
