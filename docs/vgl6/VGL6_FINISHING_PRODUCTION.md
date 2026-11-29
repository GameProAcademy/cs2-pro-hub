# VGL 6.0 — Acabamento: validação em produção (2026-11-29)

Conta de validação, navegador embutido, `gamepro.network`.

| Item                  | Evidência                                                                                                                       |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| PRs                   | #467 → `7348f1f2`; #468 → `a9b445e1`; #469 → `3a952311`, todos com CI verde (incl. F553 R11.2 e Queue recovery E2E)             |
| Lovable               | `latest_commit_sha=3a952311`; deploys `3c552a28` (#467), `d94d7c42` (#468), `b68b76b6` (#469); bundle final `index-DdHe5uf4.js` |
| Railway / parser / DB | nenhuma alteração, nenhuma migration                                                                                            |

## Pistolas

- Arsenal: Pistola principal **Desert Eagle (11 abates)**, mais utilizada Glock-18 (116 disparos), mais eficiente "Amostra insuficiente (20 acertos e 5 rounds)", mais matou você Desert Eagle (14 mortes).
- Ranking de pistolas com **5** itens (Desert Eagle, USP-S, Glock-18, Tec-9, Five-SeveN) e a nota "5 … de 7". O ranking geral tem **18** armas.
- Dashboard: "PISTOLA PRINCIPAL · DESERT EAGLE · 11 abates · Pistola mais utilizada: Glock-18 · Pistola mais eficiente: amostra insuficiente".
- Perfil público: pistola principal Desert Eagle (mesmo critério).

## AI Coach

Pergunta real: "Analise meu arsenal: quais armas sustentam meus resultados, há diferença entre CT e TR e o que devo treinar com minhas armas?" (29/11 18:42).

A resposta usou:

- AK-47 com 81 abates;
- MAC-10 com 89,8 de dano/round (5 rounds), com ressalva de amostra;
- M4A1-S como a mais eficiente no CT: 89,6 em 36 rounds;
- AK-47 como a mais eficiente no TR: 80,5 em 64 rounds;
- AWP com 26 abates e 94,8 de dano/round;
- a tendência da M4A1-S, de 56,8 para 109,2.

Ela também afirmou queda da AK-47 e da AWP. Conferido em `/arsenal`: AK-47 de 89,3 para 66,5, AWP de 122,3 para 49,1, M4A1-S de 56,8 para 109,2.

## React #418

- Após #467: 17 carregamentos limpos em pt-BR, en e fr, cobrindo `/p/…`, `/training`, `/arsenal`, `/analysis`, `/dashboard`, `/matches/…` e `/login`, com `<html lang>` correto.
- Antes: `/p/` falhava (`args=HTML`), e em en todas as rotas falhavam (`args=text`).
- Após #469: primeira visita sem cookie limpa (`/login`, `/p/…`, `/analysis`, `/arsenal`); o cookie é gravado.

## Meu Raio-X — card CT vs TR

O card é o primeiro da página.

| Item                    | CT                 | TR                               |
| ----------------------- | ------------------ | -------------------------------- |
| Rounds jogados          | 142 rounds         | 122 rounds                       |
| Rating no lado          | 1,03 (12 partidas) | 0,83 (12 partidas)               |
| Rounds vencidos         | 78                 | 50                               |
| Rounds perdidos         | 64                 | 72                               |
| Taxa de rounds vencidos | 54,9%              | 41,0%                            |
| Abates                  | 125                | 86                               |
| Mortes                  | 94                 | 93                               |
| Abates por round        | 0,88               | 0,70                             |
| Dano por round          | 97,2               | 76,9 (+ "Parcial em 2 round(s)") |

Antes do #468, "rounds jogados" mostrava 63 / 53 (truncado em 1.000 linhas) no card antigo e no novo. Agora 142 = 78 + 64 e 122 = 50 + 72.

**Responsividade** (medida no DOM, sem overflow, sem texto cortado, sem sobreposição palco/painéis, 0 linhas cruzando texto):

| Largura | Colunas | Linhas | Painéis | Palco   |
| ------- | ------- | ------ | ------- | ------- |
| 1920    | 3       | 18     | 475/475 | 320×288 |
| 1440    | 3       | 18     | 360/360 | 320×288 |
| 1024    | 2       | 2      | 320/320 | 320×208 |
| 768     | 2       | 2      | 320/320 | 320×208 |
| 430     | 1       | 0      | 372/372 | 320×176 |
| 390     | 1       | 0      | 332/332 | 320×176 |
| 375     | 1       | 0      | 317/317 | 317×176 |

Capturas a 1920 e a 375 confirmam os agentes frente a frente, as linhas até cada indicador e os valores visíveis.

A animação toca uma vez. No painel oculto do navegador `requestAnimationFrame` e `IntersectionObserver` ficam pausados, e o fallback de visibilidade revelou os valores (`phase=done`).

## Regressão

Carregam sem erro:

- Dashboard, Partidas, Raio-X, Player DNA, Performance, Evolução e Mapas;
- Arsenal (8 destaques), Treino e Coach;
- Upload (campo de arquivo presente);
- perfil público com duelo.

## Pendências reais

- Jogador antigo com idioma só no localStorage, diferente do navegador e sem cookie: um único #418 na primeira visita (o cookie é gravado; depois fica limpo).
- Logo Gamers Club: o arquivo não foi enviado neste ambiente, então não foi usado.
- Coach: a seção "Recomendação" ainda pode sugerir metas numéricas genéricas (comportamento anterior do guarda de resposta, fora do escopo do Arsenal).
