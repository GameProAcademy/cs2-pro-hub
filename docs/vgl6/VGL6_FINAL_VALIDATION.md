# VGL 6.0 — Validação final em produção (2026-11-29)

Conta: teste@gamepro.academy · Navegador embutido · App `gamepro.network`.

| Item                 | Evidência                                                                                                                                                                                                        | Estado               |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| Merge                | PR #462 → main `0a754773` (CI verde, incluindo F553 R11.2 e Queue recovery)                                                                                                                                      | CONFIRMADO           |
| Migration            | `20261129140000` aplicada a partir da main; `schema_migrations` registrada (`direct-main-0a754773-20261129140000`); 2 funções `prosecdef=false`, anon EXECUTE=false, authenticated=true; índice presente         | CONFIRMADO           |
| Sync/deploy          | Lovable `latest_commit_sha=0a754773`; deploy `320b8875`; bundle servido `index-D7OECHYm.js`                                                                                                                      | CONFIRMADO           |
| `/arsenal`           | 8 destaques com dados reais (AK-47 1.372 disparos/81 abates; MAC-10 89,8 dano/round; pistola eficiente sem amostra mínima → mensagem; AK-47 70 mortes; Desert Eagle 14 mortes; 209 abates; 186 mortes); 5 seções | VALIDADO EM PRODUÇÃO |
| Filtro lado          | Ambos 209 = CT 124 + TR 85                                                                                                                                                                                       | VALIDADO EM PRODUÇÃO |
| Ordenação            | 8 opções; dano/round → MAC-10, M4A1-S, AK-47; mortes sofridas → AK-47, M4A1-S, AWP                                                                                                                               | VALIDADO EM PRODUÇÃO |
| Expansor             | `aria-expanded=true`; link da melhor partida `?tab=weapons`                                                                                                                                                      | VALIDADO EM PRODUÇÃO |
| Mortes               | alternância Todas/Pistolas presente                                                                                                                                                                              | VALIDADO EM PRODUÇÃO |
| Avançado             | hitgroups com cobertura "198 de 209"; distância média 18,3 m, mediana 16,4, máx 50,7; faixas; wallbang 13                                                                                                        | VALIDADO EM PRODUÇÃO |
| Curiosidades         | 7 feitos com mapa, data e round                                                                                                                                                                                  | VALIDADO EM PRODUÇÃO |
| Aba Armas da partida | 8 destaques, escopo de 1 partida (AK-47 152 disparos, 15 abates)                                                                                                                                                 | VALIDADO EM PRODUÇÃO |
| Dashboard            | faixa com 6 tiles e links `/arsenal`, `#arsenal-deaths`, `#arsenal-advanced`                                                                                                                                     | VALIDADO EM PRODUÇÃO |
| Perfil público       | 5 cards whitelist, categoria favorita, base "12 partida(s) · arsenal-v1"; sem oponentes/IDs                                                                                                                      | VALIDADO EM PRODUÇÃO |
| Duelo público        | 5 linhas lado a lado + nota de método; ausência mostrada como —                                                                                                                                                  | VALIDADO EM PRODUÇÃO |
| Mobile 375           | `/arsenal` scrollWidth 375 = viewport, 0 elementos transbordando; duelo sem overflow                                                                                                                             | VALIDADO EM PRODUÇÃO |
| Desktop 1440         | sem overflow; destaques em 4 colunas                                                                                                                                                                             | VALIDADO EM PRODUÇÃO |
| 5 idiomas            | teste `vgl6.test.tsx` cobre todas as chaves `vgl6.*` em 5 locales                                                                                                                                                | VALIDADO EM TESTE    |

## Observações

- **React #418 (hidratação, `args=HTML`)** aparece no console em `/arsenal` e também em `/training`, página que a VGL 6.0 não alterou. O buffer do console não permitiu provar se é anterior ao deploy. Origem NÃO PROVADA; sem efeito visível nas páginas.
- Oponente do duelo sem "arma mais utilizada": as partidas dele não têm `weapon_fire` atribuído à sua chave (26.082 de 64.629 tiros sem ator na base). Exibido como — (NULL ≠ ZERO), correto.
- "Pistola principal" no público usa a pistola com mais abates; o tile do Dashboard sem amostra de eficiência usa a pistola mais utilizada e diz o critério na tela. São critérios diferentes e cada um está rotulado.
