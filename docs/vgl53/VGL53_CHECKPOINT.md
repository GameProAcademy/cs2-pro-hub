# VGL 5.3 — Checkpoint

Atualizado em: 2026-11-29 (America/Sao_Paulo) · sessão `session_012aG79D5h8yCsYxNjWpDaHG`

Pedido do dono (29/11/2026, 02:29): 9 ajustes. PR #459 (merge `607fc6c5`), deploy `ac6979d2`
(bundle `index-BJzcdjU5`), validado em produção; #460: "Forma recente" com rating por partida
(as demos atuais não têm resultado decidido, e a fileira de resultados aparecia só com "–").
Sem migrations. Parser, Score, motor do Coach, RLS e fluxo de envio não tocados.

| #   | Item                                                                         | Validação em produção                                                                 |
| --- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| 1   | Duelo com melhor mapa de cada um; ícones das redes com cor e hover           | DOM: melhor mapa nos dois lados (LOJA: dados insuficientes); 5 ícones + "Copiar link" |
| 2   | Duelo sozinho; "Voltar ao meu perfil" + "Comparar" em 2 colunas              | DOM: sem herói/estatísticas; 2 colunas de 542 px                                      |
| 3   | "Forma recente" ao lado de "Últimas partidas"; comparar por último           | DOM                                                                                   |
| 4   | Seletor de idioma no perfil público                                          | DOM                                                                                   |
| 5   | Contas externas dentro do card Identidade, título novo                       | DOM                                                                                   |
| 6   | Contas uma por linha; mapas + apelidos lado a lado, mesma altura; 5 apelidos | DOM: 550×572 / 550×572                                                                |
| 7   | Convite: centro da tela no celular; base alinhada ao Coach no desktop        | 1440: base 876 = base do Coach; 375: centro 406/812                                   |
| 8   | Título "Treinador CS2 PRO" + dica no topo do Coach; sem título no chat       | DOM                                                                                   |
| 9   | Cadastro: placeholders, senhas diferentes, mínimo, medidor, FACEIT           | DOM: tooShort em vermelho, forte, aviso some quando batem; botão `/faceit/login`      |

Cadastro com FACEIT usa o fluxo existente (PM5): conta nova só com e-mail verificado pela
FACEIT e sem conta no CS2 PRO; FACEIT já conectada e primeira sincronização enfileirada. Não
testado ponta a ponta nesta sessão (exige uma conta FACEIT nova).

## VGL 5.4 (29/11/2026, 04:14)

- Cursos do catálogo: semanas de novo uma por linha; removido o texto de comentário que aparecia na tela (um `//` dentro do JSX do #457).
- Menu lateral: item de submenu selecionado sem fundo verde (barra lateral, negrito e hover mantidos).
- Player DNA: radar primeiro, Palavra do Treinador logo depois; montagem do radar começa 0,6 s depois de entrar na tela e roda ~1,5× mais devagar.
- Performance: CS2 PRO Score primeiro, Palavra do Treinador depois.
- Meu Raio-X: trilho 01 Observado › 02 Inferência › 03 Recomendação primeiro, Palavra do Treinador depois.
