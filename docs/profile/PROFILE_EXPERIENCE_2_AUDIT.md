# Profile Experience 2.0 — Auditoria

Base: `main` `4265058f1` (22/12/2026). Página: `/profile`, `src/routes/_authenticated/profile.tsx` (492 linhas antes).
Evidências do estado inicial: `evidence/antes-desktop.webp` e `evidence/antes-mobile.webp` (dados fictícios).

## Fatos comprovados

| #   | Situação inicial                                                                                                                    | Onde (na base)                     | Tratamento                                                                            |
| --- | ----------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- | ------------------------------------------------------------------------------------- |
| A1  | 13 blocos numa página única, sem navegação: 6.229 px de altura a 390 px de largura                                                  | `profile.tsx` 209–445              | 5 áreas com endereço próprio                                                          |
| A2  | O formulário era a primeira coisa da página; não havia leitura rápida do perfil                                                     | `profile.tsx` 213–417              | Visão geral com resumo; edição em área própria                                        |
| A3  | Funções no time sem função principal; a coluna `player_profiles.role` existe, o perfil público já a lê e as 39 linhas estavam nulas | `CodeMultiSelect`, `publicProfile` | Função principal escolhida pelo jogador, gravada nessa coluna                         |
| A4  | O objetivo principal era "o primeiro marcado": para trocar era preciso desmarcar tudo                                               | `profile.tsx` 380                  | Ação "Tornar principal" em cada objetivo                                              |
| A5  | Sair da página com alterações não salvas perdia tudo sem aviso                                                                      | formulário sem bloqueio de saída   | Rascunho único, aviso visível, descarte e confirmação de saída                        |
| A6  | Dois cliques no mesmo instante enviavam dois salvamentos                                                                            | mutação sem trava                  | Trava síncrona no hook                                                                |
| A7  | Conta não conectada e conta com erro levavam ao mesmo botão genérico                                                                | `IdentitiesCard`                   | Ação por estado (Conectar, Gerenciar, Resolver, Adicionar link), direto à seção certa |
| A8  | A página não dizia o que o perfil público mostra e o que nunca mostra                                                               | `PublicProfileCard`                | Lista "Aparece / Nunca aparece", presa por teste à lista do servidor                  |
| A9  | Sem mapa jogado, o fundo do topo era sempre o mesmo                                                                                 | `ProfileHero`                      | Mapa de fundo estável por jogador, sem dizer que é o melhor mapa                      |
| A10 | Botões do cartão de time cortados em coluna estreita                                                                                | `ProfileTeamCard`                  | Botões quebram linha                                                                  |

## Fluxo dos dados

- Leitura: `getMyProfile` (server function autenticada). Escrita: RPC `save_player_profile` (transacional) e, depois
  dela, `player_profiles.role` com filtro por `id` e `user_id`.
- Banco: políticas `player_profiles_rw` (dono ou equipe) e `account_access_required` já cobrem a coluna. **Nenhuma
  migration foi necessária.**
- A coluna é gravada fora da transação da RPC. Se essa segunda escrita falhar, os outros campos já ficaram salvos, o
  jogador vê o erro e o rascunho continua na tela; salvar de novo é seguro (idempotente).

## Funcionalidades que precisavam continuar

Topo (avatar, nick, nome, etiquetas, partidas, Player DNA, partidas, perfil público), identidade, país, plataforma,
nível, experiência, time, funções, objetivos, objetivo personalizado, foto, painel inicial, especialidades, mapas,
nicknames, verificação, FACEIT/Steam/Gamers Club, passe, perfil público, e-mails de novidades, 2FA, senha. O teste
`src/components/profile/__tests__/profileExperience2.test.tsx` prova em qual área cada uma está.

## Hipóteses (não medidas)

- Que a página longa reduzia o preenchimento do perfil: não há métrica de uso para confirmar.

## Evidência ausente

- Não há teste com usuários reais nem gravação de sessões desta página.
