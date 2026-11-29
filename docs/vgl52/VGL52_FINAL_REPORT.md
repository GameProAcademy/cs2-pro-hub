# VGL 5.2 — Relatório final

**Estados:** Implementado · Testado localmente · CI verde · Integrado na `main` · Publicado · Validado em produção · Pendente por dependência externa.

## Entrega

17 ajustes pedidos pelo dono em 28/11/2026. Todos: Implementado · Testado localmente · CI verde ·
Integrado · Publicado · Validado em produção (conta `teste@gamepro.academy`, 1440 px e 375 px).
Textos novos nos 5 idiomas (`vgl52.*`, 60+ chaves; teste `src/lib/__tests__/vgl52.test.tsx`).

## Banco

| Migration                                     | Conteúdo                                                                   | Segurança                                                                                                                                                    |
| --------------------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `20261129120000_vgl52_goal_notes`             | `player_goal_notes (player_id, goal_code, title, note)`                    | RLS: dono via `owns_player`; staff só lê; `anon` sem privilégio (verificado)                                                                                 |
| `20261129120100_vgl52_gamersclub_profile_url` | `player_profiles.gamersclub_profile_url` + data; CHECK no formato canônico | RLS existente (`player_profiles_rw`). Não é identidade: não toca `gamersclub_player_id`, `player_identities` nem vínculo de partidas; fora do perfil público |

Ambas com dry-run (`X_DRY_RUN_OK`) antes; aplicadas a partir de `b0e050ce` e registradas.

## Decisões

- **Logo Gamers Club:** o arquivo oficial não está no projeto e o ambiente não baixa imagens externas; usado um monograma "GC" neutro. Trocar pelo oficial é uma linha em `BrandIcons.tsx`.
- **Score:** a dica "Como o Score é calculado" saiu (pedido); o texto "Score × rating" foi para dentro da única dica restante na Performance, para não perder a explicação.
- **Evolução:** só o card saiu da página; componente e testes do benchmark ficam no código.
- **Upload:** o fluxo de envio (congelado) não foi tocado; só o quadro "Fontes de dados".
- **Duelo:** mesma regra de veredito da tabela anterior (`comparePublicProfiles`); o placar conta métricas à frente, sem declarar vencedor geral. HS% segue "só contexto".
- **Referências Dribbble/Behance:** não consultadas nesta sessão; o redesenho segue a linguagem visual já existente (painéis HUD, colchete lima, medidores segmentados).

## Pendências

Nenhuma de implementação. Visual em iOS/Safari reais não testado nesta etapa.
