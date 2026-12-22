# Profile Experience 2.0 — Relatório final

Data: 22/12/2026. Página: https://gamepro.network/profile

## 1. Resumo executivo

`/profile` deixou de ser uma página única e longa e passou a ter 5 áreas: Visão geral, Perfil competitivo, Contas
conectadas, Privacidade, Conta e segurança. Está publicado e validado em produção, no computador e em largura de celular.

## 2. Situação inicial

13 blocos seguidos, sem navegação; 6.229 px de altura no celular. Detalhes: `PROFILE_EXPERIENCE_2_AUDIT.md`.

## 3. Pesquisa

`PROFILE_EXPERIENCE_2_RESEARCH.md` (fontes, decisões e limites).

## 4. Arquitetura

- Área no endereço (`?tab=`), com voltar do navegador e link direto; valor desconhecido cai na Visão geral.
- Um único rascunho na página (`useProfileDraft`), que sobrevive à troca de área.
- Regras puras em `src/lib/profile/` (`profileTabs`, `profileDraft`, `profileIcons`).

## 5. Melhorias

- Visão geral com resumo de cada área; objetivo principal em destaque.
- Função principal e objetivo principal escolhidos pelo jogador.
- Aviso de alterações não salvas, descartar e confirmação ao sair.
- Ação de cada conta conforme o estado real.
- Lista do que o perfil público mostra e do que nunca mostra.
- Visão geral no celular: 4.064 px.

## 6. Componentes

Novos: `ProfileNavigation`, `PlayerSummary`, `CodeTileSelect`, `CompetitiveIdentityForm`, `ProfilePrivacy`,
`AccountLinks`. Alterados: `ProfileHero`, `IdentitiesCard`, `GameProBilling` (versão compacta), `MarketingConsentCard`,
`NicknameHistoryCard`, `PasswordCard`, `ProfileTeamCard`. Removido: `CodeMultiSelect` (substituído).

## 7. Funcionalidades preservadas

Todas as listadas na auditoria. Um teste automático confere em qual área cada uma está.

## 8. Correções adicionais

- Clique duplo em "Salvar" enviava duas vezes.
- Botões do cartão de time cortados em coluna estreita.
- Barra de salvar coberta em produção pela barra "Configuração em andamento" (conta nova) e, no celular, pelo botão do
  Coach e pelo convite de instalação: encontrada na validação e corrigida no #745.
- Teste de consentimento de e-mail lia a chave pelo texto do código; agora usa a constante.

## 9. Backend

Sem migration. `primaryRoleCode` (opcional, validado por lista) grava em `player_profiles.role`, coluna existente,
depois da RPC `save_player_profile` e só na linha do próprio usuário. Essa segunda escrita fica fora da transação: se
falhar, o jogador vê o erro e pode salvar de novo sem efeito colateral.

## 10. Testes

| Teste                                                           | Resultado                                                                      |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Vitest completo (local)                                         | 4.990 passaram; 1 falha local por falta do PostgreSQL (`initdb`); no CI, verde |
| Fluxos no navegador (dados fictícios)                           | 16/16                                                                          |
| 10 larguras × 5 áreas × 5 idiomas × 2 cenários                  | 500 combinações, 0 corte, 0 rolagem lateral                                    |
| axe WCAG 2.2 AA (pt-BR e fr, 390 e 1440 px, 5 áreas)            | 0 violações                                                                    |
| Isolamento no banco (`supabase/tests/profile_experience_2.sql`) | 10/10; transação desfeita, nenhum dado gravado                                 |

3 testes antigos foram alterados: dois fixavam o layout anterior e um, o nome interno de uma constante.

## 11. Resultado por idioma

| Idioma | Local (matriz) | Produção (5 áreas) |
| ------ | -------------- | ------------------ |
| pt-BR  | OK             | OK                 |
| pt-PT  | OK             | OK                 |
| en     | OK             | OK                 |
| es     | OK             | OK                 |
| fr     | OK             | OK                 |

## 12. Resultado por viewport

320, 360, 375, 390, 430, 768, 1024, 1366, 1440 e 1920 px: OK no ambiente local, com o mesmo código. Em produção foram
conferidas 1536 px e 394 px (janela pequena do Chrome, não um aparelho físico).

## 13. Segurança

- Jogador A não lê perfil, funções nem objetivos do jogador B; não altera; não transfere o próprio perfil. Anônimo não lê nada.
- RLS, SSO, 2FA e senha sem alteração. Sem login, `/profile` leva ao GamePro ID (conferido em produção).
- Página pública conferida em produção: sem e-mail.

## 14. PRs e merges

- #741, merge `2d0a48a2c975698f184d7f8e2c2cda10017883eb` (implementação).
- #742, merge `dd117eb5034a105ca5e2f59224480f88a9b828e7` (relatório).
- #745, merge `e14dcb9dfd56b5b777dbe141ccea2a4a331ad2f5` (barra de salvar).
- Fechamento deste relatório: PR só de documentação.

## 15. Commits

`c9caac2b0` (implementação, testes, auditoria, pesquisa e evidências), `68f3a0c02` (relatório), `403a4703e` (barra de
salvar).

## 16. CI

PRs #741, #742 e #745: todos os checks verdes, incluindo o obrigatório `Main required gates`. No merge em `main`: `Main required
gates` verde. `H.3-E activation gate` vermelho, como já estava nos commits anteriores (`ffb7afd46`, `a3a00ae94`,
`4265058f1`). Ele avalia a ativação do parser (Railway e evidências pré-DEM), não esta página, e não é obrigatório.

## 17. Deploy

Workers Builds `cs2pro-web` com sucesso em 22/12/2026 04:07 UTC, a partir do merge `2d0a48a2`;
correção `e14dcb9d` publicada às 05:52 UTC.

## 18. Smoke tests em produção

Leitura na sessão já aberta do dono, sem salvar nada; gravação somente na conta de teste:

| Verificação                                                                                               | Resultado |
| --------------------------------------------------------------------------------------------------------- | --------- |
| 5 áreas abrem, endereço acompanha, sem rolagem lateral                                                    | OK        |
| 5 idiomas pelo seletor, sem texto faltando; idioma original restaurado                                    | OK        |
| Alterar uma função mostra o aviso; "Descartar" volta ao salvo                                             | OK        |
| "Gerenciar" da FACEIT abre a seção certa                                                                  | OK        |
| Página pública abre e não mostra e-mail                                                                   | OK        |
| Console sem erros                                                                                         | OK        |
| Salvar (conta de teste): nickname, plataforma, funções, função e objetivo principais, conferidos no banco | OK        |
| Dois cliques seguidos em Salvar; estado final correto e valores mantidos após recarregar                  | OK        |
| Rascunho mantido ao passar pelas 5 áreas                                                                  | OK        |
| 394 px: 5 áreas sem corte nem rolagem lateral; Salvar e Descartar alcançáveis; salvar funciona            | OK        |

## 19. Evidências visuais

Em `evidence/` (dados fictícios): `antes-desktop`, `antes-mobile` e `depois-*`. As imagens "antes" foram feitas sem as
fontes do projeto carregadas; a diferença de fonte entre elas não faz parte do redesenho.

## 20. Pendências reais

1. **Aparelho físico**: a conferência no celular foi em janela de 394 px; não houve teste em iPhone ou Android reais.
2. **Conta de teste**: a plataforma principal ficou como FACEIT (o formulário não permite voltar a vazio). Os outros
   campos foram limpos.
3. **Endereço digitado à mão** com `#faceit-section` não rola até a seção; pelo botão do perfil funciona.
4. Progresso por objetivo não existe no banco; nenhum número foi inventado.
