# Times VGL — perfil público padronizado, banner automático e Próximos eventos (2026-12-10)

PRs:

- #559: implementação; merge `2b116a17`.
- #560: correção da arte de mapa e esta documentação.

Migration: `20261210090000_team_public_profile_vgl`, aplicada em produção e registrada em
`supabase_migrations.schema_migrations`. Harness SQL: `scripts/team/sql-harness/99f_public_profile_vgl.sql`.

## Auditoria (estado antes)

- `/team` (`TeamDashboard.tsx` → `TeamHero`):
  - card sem banner e sem acesso ao perfil público (só o chip "Página pública/privada");
  - "Próximas partidas" filtrava `kinds: new Set(["match"])`.
- `/t/$slug` (`PublicTeamView.tsx` + `PublicTeamShell.tsx`):
  - cabeçalho próprio (faixa de 36–48 px de banner, logo pequeno);
  - barra superior com apenas o link "Entrar";
  - sem seletor de idioma e sem compartilhamento.
- Perfil público de jogador (`PublicProfileView.tsx`):
  - `Hero` sobre `MapArt`, chips `Tag`;
  - barra superior com `LanguageSelector` e "Criar o meu perfil CS2 PRO";
  - `ShareBar` com o endereço `/p/` fixo no código.
- Visibilidade: `teams.is_public boolean NOT NULL DEFAULT false`.
  - Não existe marcador de "nunca escolhido".
  - O leitor público (`loadPublicTeam`) já exige `status = 'active' AND is_public AND NOT publish_blocked`.
  - O Team Finder filtra `is_public = true`.
- Banner: upload pelo dono (`uploadTeamMedia` → bucket privado `team-media` → `set_team_media`).
  Não existia remoção.
- Calendário: `team_events`, com os tipos `practice | match | review | tryout | other`.
  - Remover um evento apaga a linha; não há estado "cancelado".
  - RLS de leitura só para membros do time (ou admin master).

## O que foi implementado

| Item                                                                                                                                                                                                                                                                                                         | Onde                                                                                                 |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| Botão **Ver perfil público** no card de `/team`, só quando o servidor diz que o perfil está público (flag ligada, sem bloqueio, time ativo)                                                                                                                                                                  | `TeamDashboard.tsx` (`publicProfileHref`, `TeamHero`)                                                |
| Times novos nascem públicos; linhas existentes não são tocadas                                                                                                                                                                                                                                               | migration (`ALTER COLUMN is_public SET DEFAULT true`)                                                |
| Cabeçalho do perfil público do time no padrão do jogador: arte de fundo, logo com o mesmo quadro/glow do avatar, bandeira, eyebrow, nome + tag, chips (região, país, idiomas, tipo, titulares) e selo de recrutamento                                                                                        | `PublicTeamView.tsx` (`PublicTeamHero`), `ProfileTag.tsx` (o `Tag` do jogador, extraído sem mudança) |
| Barra superior igual à do jogador: marca, seletor de idioma, **Criar o meu Time no CS2 PRO** (visitante → `/register`; logado → `/team/activate`, que mantém o gate de membro); "Entrar" mantido para visitantes                                                                                             | `PublicTeamShell.tsx`                                                                                |
| **Compartilhar perfil**: o mesmo `ShareBar` do jogador (WhatsApp, Telegram, X, Facebook, Reddit, copiar, compartilhamento nativo), agora com `path` (`/t/<slug>`), texto com o nome do time e cópia com fallback                                                                                             | `ShareBar.tsx` (`copyText`)                                                                          |
| Banner automático: sem banner do dono, arte de um dos 8 mapas já versionados em `public/cs2/maps/art` (Dust2, Mirage, Inferno, Nuke, Ancient, Anubis, Overpass, Vertigo), escolhida de forma estável pelo slug (FNV-1a); a mesma no dashboard e no perfil público; nada é salvo nem enviado                  | `teamBanner.ts`, `TeamBannerArt.tsx`                                                                 |
| Remover banner, só pelo dono: `clear_team_media` (RPC), `removeTeamMedia` (apaga o arquivo do bucket privado) e o botão "Remover banner" nas configurações                                                                                                                                                   | migration, `teamPublic.functions.ts`, `TeamSettings.tsx`                                             |
| **Próximos eventos**: todos os tipos do calendário, só futuros ou ao vivo, em ordem, até 4 + "+N no calendário"; tipo, título, data e hora no fuso do usuário e contagem regressiva; **Abrir calendário**; **Agendar evento** (owner/coach) abre o formulário do próprio calendário (`/team/calendar?new=1`) | `TeamDashboard.tsx` (`UpcomingEvents`), `TeamCalendar.tsx` (`openCreate`), `team.calendar.tsx`       |
| i18n nos 5 idiomas (pt-BR, pt-PT, en, es, fr)                                                                                                                                                                                                                                                                | `m3.tp.*`, `m3.dash.nextEvents*`, `m3.dash.scheduleEvent`, `m3.dash.moreEvents`                      |

### Decisões e limites

- **Tipos de evento.** O calendário suporta treino, partida oficial, revisão, tryout e outro. Scrims,
  campeonatos, reuniões etc. são cadastrados como "outro". Nenhum tipo novo foi criado: a missão pede
  para reutilizar o calendário existente.
- **Eventos cancelados.** O calendário não tem estado "cancelado": remover um evento apaga a linha.
  Por isso um evento removido nunca aparece no card.
- **Times antigos com `is_public = false`.** Ficam como estão, porque não é possível distinguir "nunca
  escolheu" de "escolheu privado". O único time ativo em produção já estava público.
- **Erro na arte de mapa (#560).** A arte de mapa não reage a erro de carregamento, porque um erro
  transitório na hidratação a escondia. Só o banner do dono (URL assinada, que expira) cai para o
  mapa.

## Segurança

- O botão e o selo usam o estado vindo do servidor (`getMyTeam`). O acesso público é decidido só no
  servidor (`loadPublicTeam`), e um perfil desativado devolve `NOT_FOUND`.
- `clear_team_media`:
  - é SECURITY DEFINER com `search_path=''` e passa por `team_require_owner`, que exige dono e time
    ativo;
  - `anon` não tem acesso;
  - só devolve, para apagar, um caminho da pasta do próprio time.
- O compartilhamento envia apenas o endereço público e o nome do time. Nenhum dado de membro.
- Os eventos vêm da mesma função e da mesma RLS do calendário (`team_events_read`: só membros do
  time).
- Nenhuma policy foi alterada.

## Testes

- `src/lib/team/__tests__/teamPublicProfileVgl.test.tsx` cobre:
  - visibilidade: ligada, desligada, bloqueada, padrão de times novos, preferência preservada, leitor
    público;
  - cabeçalho: dados, banner do dono e automático, CTA, seletor de idioma, guarda de layout;
  - compartilhamento: 5 redes, copiar com fallback, nativo, endereço `/t/`;
  - mapas: estabilidade, distribuição, prioridade, remoção, fallback;
  - eventos: os 5 tipos, ordem, passados e ao vivo, vazio, limite, agendar, fuso, atualização,
    isolamento;
  - i18n nos 5 idiomas.
- `m3TimesF10F11F14.test.ts` foi atualizado para "Próximos eventos".
- Harness SQL `99f` cobre:
  - o padrão `true` e um time existente privado que continua privado;
  - remoção pelo dono, idempotente, com tipo inválido rejeitado;
  - outro usuário recebe `TEAM_FORBIDDEN` e `anon` não tem permissão;
  - um time novo nasce público.
- Local em `main` + #559: `tsc` e ESLint limpos, build ok, 4239 testes passam. A única falha,
  `uploadLifecycleConcurrency.integration`, é de ambiente e já é conhecida.

## Publicação

- Commits em `main`:
  - `2b116a17` (#559);
  - `46238241` (#560).
- Gates obrigatórios verdes antes de cada merge: Main required gates, Web tests, CS2 parser tests,
  Contract-sensitive, Queue semantics/recovery e F553 R11.2.
- Lovable sincronizado com o merge do #560 (edit de 22:59:56 UTC).
- Deploys:
  - `3ab6a9eb` → bundle `index-BF6TKP3f` (#559);
  - `dc6c654c` → bundle `index-CDufOJ4n` (#560).
  - O deploy `92530201` saiu antes de o Lovable receber o merge e publicou de novo o bundle anterior;
    foi refeito.

## Validação em produção (2026-12-09, contas teste@ no Chrome e admin no navegador interno)

| Fluxo                                                  | Resultado                                                                                                                                                                                                                                 |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/team`, card principal                                | Arte de Vertigo (sem banner) com overlay; "Ver perfil público" → `/t/zabumba-test-squad`; chip "Página pública"                                                                                                                           |
| Perfil desligado (Configurações → publicar desmarcado) | Sem botão, chip "private"; `/t/zabumba-test-squad` → "Time não encontrado" (`NOT_FOUND`); `is_public=false` no banco. Religado em seguida; botão de volta                                                                                 |
| Banner do dono                                         | PNG de teste enviado pelas Configurações: `custom` no dashboard e no perfil público (1500 px)                                                                                                                                             |
| Remover banner                                         | Botão "Remover banner": `banner_path` nulo, arquivo apagado do bucket (0 objetos), Vertigo de volta nas duas telas                                                                                                                        |
| `/t/zabumba-test-squad`                                | Cabeçalho padronizado (logo, bandeira, eyebrow, nome + [ZTS], América do Sul, Brasil, Português (Brasil), Competitivo, Titulares 3/5, Recrutando)                                                                                         |
| CTA                                                    | "Criar o meu Time no CS2 PRO"; logado → `/team/activate`                                                                                                                                                                                  |
| Compartilhar                                           | WhatsApp, Telegram, X, Facebook e Reddit apontam para `gamepro.network/t/zabumba-test-squad` (o nome do time vai no texto, exceto no Facebook, que só aceita a URL); "Copiar link" → "✓ Link copiado"; "Mais opções" presente no Chrome   |
| Seletor de idioma                                      | Inglês: "Create my Team on CS2 PRO", "Public team profile", "Share profile", "Recruiting"; voltou para pt-BR                                                                                                                              |
| Próximos eventos                                       | "Treino de retakes B" (treino, antes escondido pelo filtro de partidas), qui., 10 de dez., 20:00 (= 23:00 UTC, mesma hora do calendário)                                                                                                  |
| Agendar evento                                         | Abriu `/team/calendar?new=1` com o formulário do calendário focado; evento "Outro" de teste criado → apareceu no card em ordem; removido no calendário → sumiu do card ao voltar pelo menu (sem recarregar); nada de teste ficou no banco |
| Responsividade                                         | `/team` e `/t/...` em iframes de 375, 390, 768 e 1440 px: sem overflow horizontal, sem sobreposição (título×botão, CTA×marca, nome×logo, nome×selo), sem botões de compartilhamento cortados; captura em 375 px conferida                 |
| Perfil de jogador (`/p/QL7LWR`)                        | Sem regressão: "Criar o meu perfil CS2 PRO" → `/register`; os 5 compartilhamentos → `/p/QL7LWR`                                                                                                                                           |

### Observações

- **Primeiro carregamento do #559.** A arte de mapa ficou `none`: a primeira requisição foi
  abortada na hidratação (status 0). Isso foi corrigido no #560 e conferido no bundle
  `index-CDufOJ4n`.
- **Travamentos no Chrome.** Durante a validação, algumas abas da conta teste@ travaram (também
  `/dashboard`, que não tem código desta missão), inclusive depois de reiniciar o Chrome. Recarregar
  na mesma aba funcionou; as telas abriram normalmente depois.
  - Os componentes novos foram testados em renderização de cliente com React Router real
    (happy-dom): uma renderização, sem laço.
  - A causa não foi identificada; fica registrada como observação, não como defeito desta missão.
- **Não executado.** O fluxo de um time novo nascendo público não foi testado em produção: criar um
  time real exigiria uma conta nova. Está coberto pelo harness SQL `99f`.
