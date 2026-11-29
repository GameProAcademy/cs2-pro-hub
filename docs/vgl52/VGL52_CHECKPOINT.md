# VGL 5.2 — Checkpoint

Atualizado em: 2026-11-28 (America/Sao_Paulo) · sessão `session_012aG79D5h8yCsYxNjWpDaHG`

Pedido do dono (28/11/2026, 21:23): 17 ajustes visuais pontuais, textos no idioma do usuário,
execução até produção.

## Estado

| Item                                                         | Valor                                                                                                                                                                |
| ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PRs                                                          | #456 (lote A), #457 (lote B), #458 (correções pós-produção + docs)                                                                                                   |
| `main` após #457                                             | `b0e050ce`                                                                                                                                                           |
| Migrations aplicadas (Lovable Cloud, a partir de `b0e050ce`) | `20261129120000_vgl52_goal_notes`, `20261129120100_vgl52_gamersclub_profile_url` — registradas em `schema_migrations` (`direct-main-b0e050ce-*`). **Não reaplicar.** |
| Deploy                                                       | `d882f5ae` de `b0e050ce` → bundle `index-Dc-NRQGq` (validado). Deploy do #458: ver relatório final.                                                                  |
| Parser / worker / Score / Coach / RLS existente              | Não tocados                                                                                                                                                          |
| Prompts ao agente do Lovable                                 | Nenhum                                                                                                                                                               |

## Itens

| #   | Item                                                                                                                                                             | Estado                                                                           |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| 1   | Convite do app em vidro, centralizado na coluna de conteúdo, acima do botão do Coach; celular sob o cabeçalho                                                    | Validado em produção (1440 e 375 px)                                             |
| 2   | Saudação no Início com o nick e período do dia                                                                                                                   | Validado; correção do nick (perfil de jogador) no #458                           |
| 3   | Score no Início com uma dica                                                                                                                                     | Validado                                                                         |
| 4   | Rodadas: painéis HUD "Resultado da equipe" / "Sua contribuição"                                                                                                  | Validado (DOM; 15 blocos)                                                        |
| 5   | DNA: base da leitura após a Assinatura técnica                                                                                                                   | Validado                                                                         |
| 6   | Radar maior + animação de montagem                                                                                                                               | Validado (630 px na coluna; animação concluída)                                  |
| 7   | Performance: Score em 2 colunas, 1 dica, texto sob o selo                                                                                                        | Validado                                                                         |
| 8   | Evolução sem comparação com profissionais                                                                                                                        | Validado                                                                         |
| 9   | Mapas abre com "Seu melhor mapa"                                                                                                                                 | Validado                                                                         |
| 10  | Treino em colunas; versões/planos anteriores recolhidos                                                                                                          | Validado (3/2/2 colunas, dois cards fechados)                                    |
| 11  | Objetivos do perfil editáveis em /goals                                                                                                                          | Validado (editar → recarregar → restaurar padrão)                                |
| 12  | Perfil: atalho do perfil público, apelidos recolhidos, Conta Gamers Club, FACEIT com explicação, identidades sem os 2 textos; compartilhamento no perfil público | Validado (link GC salvo em forma canônica e removido; estado final: sem link)    |
| 13  | Perfil reorganizado                                                                                                                                              | Validado; cards de conta alinhados ao topo no #458 (antes esticavam até 1056 px) |
| 14  | Upload: Fontes de dados em 4 colunas com identidade                                                                                                              | Validado                                                                         |
| 15  | Coach flutuante 40% mais largo                                                                                                                                   | Validado (584 px, ações em 1 linha)                                              |
| 16  | Botão "Ver perfil"                                                                                                                                               | Validado                                                                         |
| 17  | Duelo 1v1 do perfil público                                                                                                                                      | Validado (V3JPF-B8ZPF vs 7NYC7-TAJA9; sem rolagem lateral em 375 px)             |
