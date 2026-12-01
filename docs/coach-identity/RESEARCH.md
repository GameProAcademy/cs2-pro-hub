# Coach Identity — pesquisa (2026-11-29)

## 1. Catálogo de treinadores (HLTV / Liquipedia)

| id | Nick | Nome verificado | Observação |
|---|---|---|---|
| zonic | zonic | Danny Sørensen | |
| b1ad3 | B1ad3 | Andrii Horodenskyi | também grafado Gorodenskiy |
| xtqzzz | XTQZZZ | Rémy Quoniam | |
| hally | hally | Sergey Shavaev | também Shavayev |
| saw | sAw | Eetu Saha | |
| sycrone | sycrone | Dennis Nielsen | |
| maaraa | maaRaa | Erdenedalai Bayanbat | |
| sidde | sidde | **Sidnei Macedo** | a lista inicial dizia "Sid Macedo" — corrigido |

Vínculos com equipes mudam e **não** são armazenados nem exibidos. Fotografias públicas não têm licença comercial
verificada → **não usadas**; avatares ilustrados originais (brasões abstratos), substituíveis via `avatar` no catálogo.

## 2. Vocabulário de CS2 por idioma (camada D)

Apenas termos documentados; nada inventado.

- **pt-BR**: defusar, bangar, drop/dropar, eco, forçado, clutch, ace — Fragster BR, "Glossário CS:GO" (fragster.com/br/frases-csgo); eco/force/full buy — perfis/guia da comunidade Steam; "rushar", trade, entry, lurk — uso corrente em PT (empréstimos do inglês, ver também community.skin.club/pt-br).
- **en**: trade/refrag, entry, lurk, anchor, rotate, anti-eco, exit frag, whiff, force buy, full buy — BLAST.tv "Key terms for CS2 communication", Refrag "50 key terms", Dot Esports, CSDB.gg glossary, Metabot glossary.
- **es**: clutch, ejecución, retake (termos mantidos em inglês pela comunidade) — Mediavida "[FAQ] Cómo ver Counter-Strike"; "rushear" — Migaku; ronda/partida — skin.club/es.
- **fr**: bait, éco/éco round, trade, hero AK — Red Bull BE-FR "50 termes CS:GO"; force buy, full buy, exit frag — Breakflip lexique.
- **pt-PT**: "estar a" + infinitivo em vez do gerúndio, "equipa" em vez de "time", "malta" (≈ galera), "fixe", "bué" (gíria jovem) — Eurodicas, cidadaniaevisto, Superprof, Dicio; dicionário gamer da DGE (erte.dge.mec.pt). Regra: não usar gírias brasileiras em pt-PT (testado).

## 3. UX / coaching (decisões, sem alegar retenção)

- Estilo democrático/participativo associado a maior coesão em equipes de esports (estudo Staffordshire, 30 jogadores/treinadores) → temperamentos **Parceiro** e **Professor**; **Comandante** é liderança, nunca ofensa.
- Treinadores profissionais de Fortnite enfatizam metas adaptativas, bem-estar e abordagem individualizada (Journal of Electronic Gaming and Esports, 2025, Plymouth) → escolha livre do temperamento; **Motivador** define uma meta mensurável.
- Clima tóxico vs. apoio altera afeto e comportamento em esports cooperativos (Gholami, Klagenfurt) → regra absoluta: nenhum temperamento humilha; critica a decisão, nunca a pessoa (Exigente/Resenha com limites explícitos).
- Pesquisa sobre feedback de treinadores de elite: "feedback dado não é feedback recebido", feedback deve ser ajustado ao atleta (PMC7522355; tese Melbourne) → mesmo diagnóstico, forma diferente; **Veterano** reduz verbosidade.
- Humor: permitido só no **Resenha**, no máximo duas piadas sobre situações de jogo, nunca sobre a pessoa nem substituindo a análise.
- Evitar soar artificial / excesso de texto: sem assinatura em toda resposta (a UI mostra o nome), filtros de "frases de chatbot" mantidos, limite de ~300 palavras mantido.
- **Não** afirmamos aumento de engajamento ou retenção: não há dado experimental. Métrica sugerida para o futuro: distribuição de identidades salvas e mensagens/semana por temperamento (via `context_type`).

## 4. Jab Jabich (Coach Personality 2.0, pesquisado em 2026-11-30)

- Sapo de pelúcia com headset que ocupou a cadeira de treinador da Team Spirit no IEM Cologne Major 2026, quando hally e
  S0tF1k não puderam estar presentes; a HLTV criou um perfil para ele; a equipe chegou à semifinal (dust2.us, skin.club,
  ggscore, vpesports, esports.ru, cybersport.metaratings.ru, lenta.ru).
- Decisão de produto: personagem da comunidade (`kind: "mascot"`, sem nome real), identidade estoica com humor seco e no
  máximo um bordão ("RUSH B" / "DONK GO KILL"). O prompt **proíbe** afirmar fatos sobre times, torneios, jogadores ou a
  "carreira" do sapo — nada disso é guardado no código (teste).
- Nada sobre a saúde de pessoas reais é armazenado ou usado.
