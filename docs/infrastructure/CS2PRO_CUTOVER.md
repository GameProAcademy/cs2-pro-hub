# CS2 PRO — checklist de corte (W7) e plano de rollback

> **O corte está bloqueado** até a aprovação da W6 e da W7 e a autorização final do dono.
> Este documento é o roteiro; nenhum passo aqui foi executado em produção.

## 0. Pré-condições (todas com evidência, nenhuma por suposição)

| #   | Condição                                                       | Evidência exigida                                                                                                                         | Dono                         |
| --- | -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| P1  | W3 aprovada (exclusão real do `.dem` após 6 h, RAW preservado) | verificação das 10:45 UTC de 17/12                                                                                                        | Claude                       |
| P2  | W6 aprovada                                                    | `CS2PRO_W6_W7_AUDIT.md` sem achado alto aberto                                                                                            | Dono                         |
| P3  | Supabase de produção em plano pago                             | **o `cs2pro` está no Free**: sem backup próprio, pausa por inatividade, 500 MB                                                            | **Dono (custo ~US$ 25/mês)** |
| P4  | Proteção contra senhas vazadas ligada                          | verificador do Supabase sem o aviso                                                                                                       | Claude, após P3              |
| P5  | Chaves externas separadas por ambiente                         | confirmar que `SENDER_API_TOKEN`, `FACEIT_DATA_API_KEY`, `STEAM_WEB_API_KEY` e `OPENROUTER_API_KEY` do staging **não** são as de produção | **Dono**                     |
| P6  | Cliente FACEIT OAuth de produção                               | `FACEIT_CLIENT_ID/SECRET` próprios da produção                                                                                            | **Dono**                     |
| P7  | Backup diário do `cs2pro` com restauração provada              | `db-backup` com `restore_test_ok` nos últimos 2 dias                                                                                      | Claude                       |
| P8  | Paridade de esquema Lovable × `cs2pro`                         | funções/colunas/RLS/gatilhos/índices conferidos no dia (ver W6 F6)                                                                        | Claude                       |
| P9  | Janela combinada e aviso aos usuários (se houver)              | —                                                                                                                                         | **Dono**                     |

## 1. Preparação (sem impacto no Lovable)

1. **Worker de produção** separado do staging (`cs2pro-web-production`), com segredos próprios:
   - Supabase `cs2pro` (URL, `anon`, `service_role`);
   - gateway R2 `SIGNING_KEY_PRD`;
   - `DEMO_PIPELINE_BRIDGE_SECRET_SHA256` de produção;
   - FACEIT de produção (P6);
   - Turnstile de produção;
   - SMTP.

   Proibidos no Worker de produção: `STAGING_GATE`, `STAGING_ACCESS_*` e as variáveis de trava do staging.

2. **Buckets R2 de produção:**
   - `cs2pro-demos` (regras `abort-incomplete-multipart-1d` e `orphan-demo-backstop-5d`);
   - `cs2pro-media`;
   - evidências em `cs2pro-raw-evidence`, que já existe, com 4.866 objetos conferidos em 17/12.

   Nenhum binding do Worker de staging aponta para eles.

3. **Bucket lock** no `cs2pro-raw-evidence` (proposta da F5: impede a exclusão de evidência RAW). Decisão do dono.
4. **Parser de produção:**
   - serviço Railway separado do `cs2-demo-parser-staging`, com identidade própria;
   - `PARSER_ATTESTATION_*` e `PARSER_REVISION`/`PARSER_BUILD_REVISION` fixados;
   - `DEMO_PARSER_EXPECTED_*` iguais no Worker.

   O parser de staging **não** é aceito como produção.

5. **Auth do `cs2pro`:**
   - Site URL `https://gamepro.network`;
   - Redirect URLs `https://gamepro.network/**` e `https://www.gamepro.network/**`;
   - SMTP e modelos de e-mail.

   Antes de mudar, conferir com o dono os modelos de e-mail.

6. **Limpeza dos dados de teste do staging no `cs2pro`** (usuário descartável `09e984b7…`, jobs/partidas de 16–17/12), sempre com backup verificado antes. Alternativa preferível: a sincronização final (passo 2.3) substitui os dados.

## 2. Corte (janela)

1. **Congelar o Lovable:** desativar os 11 jobs do pg_cron do Lovable (anotar o estado de cada um) e pôr o app em manutenção para uploads e escritas.
2. **Último backup do Lovable** (dump lógico cifrado em `gamepro-backups`) com restauração de teste.
3. **Sincronização final** Lovable → `cs2pro`, só de dados (`public` e `auth`), com o esquema do `cs2pro` preservado (inclui #678, retenção v2, #681). Contagens por tabela idênticas, conferidas tabela a tabela.
4. **Agendador do staging:**
   - remover `cs2-demo-pipeline-staging` e `private.staging_gate_scheduler`;
   - aplicar `ops/cs2pro-cron/production.sql`, que recusa rodar se algo do staging ainda existir;
   - rotacionar `private.pipeline_scheduler_secret`.
5. **Remover as políticas de escrita** dos buckets `avatars`/`team-media` do Supabase Storage (achado S9).
6. **DNS (Hostinger):** apontar `gamepro.network` e `www` para o Worker de produção. Anotar os registros atuais para o rollback.
7. **Smoke test em produção**, com conta do dono, sem enviar mensagens a usuários reais:
   - login com e-mail e com FACEIT;
   - upload de uma demo nova (R2 de produção);
   - processamento, métricas e coach;
   - cabeçalhos de segurança (HSTS, CSP, XFO, etc.) medidos no host novo.

## Anexo A — DNS de `gamepro.network` (levantado em 17/12/2026, ~11:10 UTC, só leitura)

**Comprovado:**

- A zona está na **Hostinger**.
- Na Cloudflare, a conta tem só as zonas `gamepro.academy` e `gamepro.gg`, e **nenhum** domínio personalizado de Workers (`/workers/domains` vazio).

Registros atuais da Hostinger (são a base do rollback):

| Nome                     | Tipo  | Conteúdo                                              | TTL   |
| ------------------------ | ----- | ----------------------------------------------------- | ----- |
| `@`                      | A     | `185.158.133.1` (Lovable)                             | 300   |
| `www`                    | A     | `185.158.133.1` (Lovable)                             | 300   |
| `@`                      | TXT   | `google-site-verification=…`                          | 14400 |
| `_lovable`               | TXT   | `lovable_verify=…`                                    | 300   |
| `_lovable.www`           | TXT   | `lovable_verify=…`                                    | 300   |
| `parser`                 | CNAME | `oya1wvv0.up.railway.app.` (parser de produção atual) | 14400 |
| `_railway-verify.parser` | TXT   | `railway-verify=…`                                    | 14400 |
| `*`                      | CNAME | `gamepro.network.`                                    | 14400 |

Não há MX, ou seja, nenhum e-mail usa este domínio. O domínio de e-mail é `gamepro.academy`.

**Consequência:** para servir `gamepro.network` pelo Worker de produção, a zona precisa estar na Cloudflare. Um Worker com domínio próprio exige zona ativa na conta, e o apex na Hostinger aceita só registro A.

### Plano proposto: corte em duas etapas, com rollback em minutos

| Passo | Ação                                                                                                                                                                                  | Efeito para os jogadores     | Rollback                                                                                               |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- | ------------------------------------------------------------------------------------------------------ |
| A1    | Criar a zona `gamepro.network` na Cloudflare (plano Free, US$ 0) com **os 8 registros idênticos** acima, todos _DNS only_ (nuvem cinza), para o Lovable continuar emitindo o SSL dele | nenhum                       | apagar a zona                                                                                          |
| A2    | **Dono:** trocar os nameservers na Hostinger para os da Cloudflare                                                                                                                    | nenhum (registros idênticos) | voltar os nameservers da Hostinger                                                                     |
| A3    | Esperar a propagação (até 48 h; com TTL de 300 s no apex, na prática horas) e conferir com `dig` em resolvedores públicos                                                             | nenhum                       | —                                                                                                      |
| A4    | **No corte:** ligar o domínio personalizado `gamepro.network`/`www` ao Worker de produção, o que troca o A do Lovable                                                                 | o app passa a vir do Worker  | remover o domínio personalizado e recriar os A `185.158.133.1`: **minutos**, sem depender da Hostinger |

O passo A2 é uma mudança em produção: **só com aprovação do dono** e fora de horário de pico. O `parser.gamepro.network`, que aponta para o parser de produção atual no Railway, tem de ser preservado idêntico.

## 3. Rollback

| Gatilho                                                  | Ação                                                                                                                      | Tempo-alvo                                            |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Falha no smoke test ou erro sistêmico nas primeiras 24 h | reverter o DNS para o Lovable (registros anotados em 2.6); religar os 11 jobs do Lovable; tirar o Lovable da manutenção   | < 30 min                                              |
| Dados novos gravados no `cs2pro` durante a janela        | exportar as linhas criadas após o congelamento (por `created_at`) antes de voltar; reimportar no Lovable só com aprovação | horas                                                 |
| Corrupção no `cs2pro`                                    | restaurar o último dump verificado em banco isolado, conferir e só então promover                                         | < 2 h (RTO medido: 12 s de restauração + conferência) |

O Lovable **não é desligado** na janela: fica congelado e intacto até o fim do monitoramento (seção 4).

## 4. Pós-corte (14 dias)

- Diariamente:
  - backup com restauração OK;
  - zero jobs presos;
  - eventos de segurança revisados;
  - `pipeline-cron` e os demais jobs sem falha;
  - estado do parser no admin (#684);
  - custo das contas.
- Em D+14, com aprovação do dono: desligar o Lovable e arquivar o último dump.
