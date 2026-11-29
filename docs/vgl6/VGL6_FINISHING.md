# VGL 6.0 — Acabamento (2026-11-29)

PRs: #467 (merge `7348f1f2`), #468 (`a9b445e1`) e #469 (`3a952311`), as duas últimas com correções e refinamentos achados na validação. Estado final: `VGL6_FINISHING_PRODUCTION.md`.

## 1. Pistolas — decisão definitiva

**Pistola principal = pistola com mais abates** (`ArsenalReport.highlights.pistolMain`), idêntica em Arsenal, Dashboard, perfil público, duelo público e AI Coach.

| Indicador              | Critério                                                   | Sem dados                                      |
| ---------------------- | ---------------------------------------------------------- | ---------------------------------------------- |
| Pistola principal      | mais abates                                                | "Nenhum abate com pistola nesta seleção"       |
| Pistola mais utilizada | mais disparos (`weapon_fire`)                              | "Nenhum disparo de pistola registrado"         |
| Pistola mais eficiente | maior dano por round, arsenal-v1 (≥20 acertos e ≥5 rounds) | "Amostra insuficiente (20 acertos e 5 rounds)" |

A pistola mais utilizada nunca é apresentada como principal (o perfil público antes caía nela quando não havia abates; o Dashboard usava a mais eficiente, ou então a mais utilizada).

O ranking de pistolas em `/arsenal` mostra até **5** pistolas (`PISTOL_RANKING_LIMIT`, `topPistols`), ordenadas por abates (desempate: disparos, nome), com a nota "Mostrando as 5 … de N". O agregador, o ranking geral e as demais estatísticas continuam completos.

Produção (conta de validação): Desert Eagle (11 abates) no Arsenal, no Dashboard e no perfil público; mais utilizada Glock-18 (116 disparos); mais eficiente: amostra insuficiente; ranking com 5 de 7 pistolas; ranking geral com 18 armas.

## 2. Arsenal → AI Coach

```
loadCoachArsenal(db do próprio usuário, userId)            src/lib/coach/coachArsenal.server.ts
  └ loadArsenalPayload (mesmo transporte do /arsenal: arsenal_kill_rows / arsenal_usage_rows, RLS)
  └ buildCoachArsenal → buildArsenal (arsenal-v1)          src/lib/coach/coachArsenal.ts
  └ cache do RESUMO (nunca das linhas) por userId, 5 min, ≤500 entradas
PLAYER_FACTS.arsenal  (coach-arsenal-v1)  +  regra 34 do prompt  +  notAvailable (precisão)
```

**Estrutura** (≈ 5–9 KB):

- `status` MEASURED / PARTIAL / INSUFFICIENT_SAMPLE / NOT_MEASURED;
- `sample` (partidas com demo, rounds, `matchesWithoutDemo`, `capped`) e `efficiencyRule`;
- `identity` (mais utilizada, mais abates, mais eficiente, pistola principal / mais utilizada / mais eficiente, categoria favorita);
- `totals`;
- `weapons` (até 8: abates, HS e HS%, disparos, dano, eventos de dano, rounds, partidas, dano/round, abates/round, RANKED ou INSUFFICIENT_SAMPLE, tendência);
- `killedBy` (armas, por lado);
- `bySide` CT/T (top 3 armas por lado e a mais eficiente);
- `byMap`;
- `style`:
  - distância e faixas;
  - hitgroups e kills especiais com `coveredKills` de `totalKills`;
  - multi-kills e rounds com/sem abate;
- `limits`.

**Regra 34:**

- disparos não são acertos e precisão é NÃO MEDIDA;
- só armas RANKED são comparáveis, e dano/round não é habilidade absoluta;
- poucos abates não provam que a arma é ruim;
- HS% e hitgroups descrevem estilo, com cobertura;
- a pistola principal é `pistolMain`;
- tendência só quando existe, e nunca como causa;
- abaixo de 3 partidas, só observações;
- partidas sem demo nunca são preenchidas;
- `killedBy` traz só armas, nunca adversários;
- correlação não é causa.

**Privacidade:**

- o bloco não contém chaves de participante, IDs de partida nem nomes de adversários (a lista `opponents` do relatório é deixada de fora);
- a leitura usa o cliente do próprio usuário (RLS);
- o cache é indexado pelo userId autenticado.

Falha de leitura → bloco `null`, e o Coach responde normalmente dizendo que o Arsenal não tem dados. Provider, modelo e OpenRouter inalterados.

**Testes** (`src/lib/coach/__tests__/coachArsenal.test.ts`, 15 casos):

1. Arsenal completo;
2. poucas partidas;
3. sem dados;
4. campos parciais;
5. FACEIT sem demo;
6. CT/T;
7. vazamento (bloco sem chaves/IDs/nomes; cache por usuário; cliente do próprio usuário);
8. compactação (16 armas → 8, contexto abaixo do limite);
9. Coach sem Arsenal;
10. recomendações fundamentadas (o guarda de resposta mantém "90 de dano por round" e remove "37,5% de precisão" inventado).

**Produção** — pergunta "Analise meu arsenal…" (conta de validação, 29/11 18:42). A resposta citou:

- AK-47 com 81 abates;
- MAC-10 com 89,8 de dano/round (5 rounds), ressalvando a amostra pequena;
- M4A1-S como a mais eficiente no CT: 89,6 em 36 rounds;
- AK-47 como a mais eficiente no TR: 80,5 em 64 rounds;
- AWP com 26 abates e 94,8 de dano/round;
- a tendência da M4A1-S, de 56,8 para 109,2.

Também afirmou queda da AK-47 e da AWP, conferida em `/arsenal`: AK-47 de 89,3 para 66,5 e AWP de 122,3 para 49,1. Os números batem com a tela.

Observação: a seção Recomendação ainda pode trazer metas numéricas genéricas (por exemplo "> 80% de inimigos cegados"). É comportamento anterior do guarda (metas na seção de recomendação) e não vem do Arsenal.

## 3. React #418 — causas raiz e correção

Diagnóstico em produção com iframe e MutationObserver instalado antes da hidratação, comparando o DOM do servidor com o DOM que o React reinsere. Havia duas causas independentes:

1. **`args=HTML` — perfil público:** `<Link to="/"><Brand/></Link>`, sendo que `Brand` já é um `<Link to="/dashboard">`. O resultado é `<a>` dentro de `<a>`: o parser HTML fecha o primeiro `<a>`, o DOM do servidor diverge da árvore do React e a página inteira é re-renderizada no cliente.
   **Correção:** `Brand` aceita `to`, e o perfil público usa `<Brand to="/" />`.
2. **`args=text` — qualquer rota, com idioma salvo ≠ pt-BR:** o servidor sempre renderizava pt-BR. O `I18nProvider` trocava o idioma no `setTimeout(0)` depois da hidratação do shell, quando as boundaries de rota (Suspense) ainda estavam desidratadas; elas hidratavam já com o texto novo. Reproduzido em teste local controlado: o mesmo erro ocorre com `startTransition`, então adiar a troca não resolve.
   **Correção:**
   - cookie `cs2pro_locale` (gravado na escolha e na primeira visita), lido igual no servidor (`getRequest`) e no cliente (`document.cookie`) via `createIsomorphicFn`;
   - sem cookie, os dois lados usam a lista de idiomas do navegador (`Accept-Language` = `navigator.languages`);
   - `<html lang>` segue o mesmo valor;
   - HTML `no-cache, max-age=0`, então o locale por requisição é seguro.

Os erros vistos antes em `/arsenal` e `/training` vinham do buffer do console, que acumulava navegações anteriores ao perfil público. Carregamentos limpos dessas rotas não tinham `args=HTML`; a pré-renderização do loader em rotas `ssr:false` não gera erro.

**Produção após #467:** 17 carregamentos limpos sem #418, cobrindo:

- `/p/…`, `/training`, `/arsenal`, `/analysis`, `/dashboard`, `/matches/…` e `/login`;
- os idiomas pt-BR, en e fr.

Em todos, `<html lang>` acompanha o idioma escolhido.

O #468 passou a ler `Accept-Language` na primeira visita sem cookie: o servidor renderiza o idioma do navegador, o mesmo que o cliente escolhe. Resta um único caso de troca pós-hidratação: um jogador antigo com idioma salvo só no localStorage, diferente do idioma do navegador, e sem cookie. Ele vê o erro uma única vez; o cookie é gravado na hora e as visitas seguintes ficam limpas.

## 4. Meu Raio-X — card CT vs TR

`src/components/xray/SidesFaceoff.tsx` substitui o card "Lados CT e TR" e ocupa o topo da página, antes do trilho 01 › 02 › 03.

**Estatísticas preservadas, item a item.** Mesmas fontes: `x.sides[side]` e `x.roundContext[side]`, sem recálculo.

| Card antigo                                                   | Novo card                                                            |
| ------------------------------------------------------------- | -------------------------------------------------------------------- |
| rounds por lado                                               | Rounds jogados                                                       |
| rating do lado (status, numerador e denominador, partidas)    | Rating no lado CT/TR (mesmo `ObservationValue`)                      |
| vencidos / perdidos (+ sem vencedor)                          | Rounds vencidos (+ nota "sem vencedor registrado") e Rounds perdidos |
| abates / mortes                                               | Abates e Mortes                                                      |
| taxa de rounds vencidos, abates/round, dano/round (+ parcial) | iguais, só com `rateStatus` DERIVED, mais o aviso de dano parcial    |
| mensagem de amostra insuficiente                              | igual                                                                |
| nota de versão round-context-v2                               | igual                                                                |
| —                                                             | Base: N partidas analisadas                                          |

**Visual:**

- silhuetas originais em vetor (operador de capacete e combatente de gorro/balaclava, em perfil, mirando), desenhadas para o produto, sem arte de terceiros;
- emblemas CT/TR já existentes no projeto (`/cs2/hud/logo_*_default.webp`);
- cores `--side-ct` e `--side-t`, linguagem HUD da VGL.

**Animação, uma vez por visita ao entrar na tela:**

1. o CT entra pela esquerda e o TR pela direita;
2. um brilho de impacto marca o encontro;
3. as linhas são medidas do agente até cada indicador (desktop) ou até o topo de cada painel (telas médias);
4. os valores aparecem.

Com reduced-motion tudo aparece direto, sem animação. Há também um fallback de visibilidade, para os valores nunca ficarem ocultos.

**Responsividade:**

- a partir de 900 px: 3 colunas (CT | palco | TR), linhas por indicador;
- de 560 a 899 px: palco no topo e 2 colunas, linhas até os cabeçalhos;
- abaixo de 560 px: palco compacto e painéis empilhados, sem linhas (não atravessam texto).

**Bug pré-existente corrigido (#468):** `loadSideRounds` lia todas as linhas de `round_players` de todos os participantes. Eram cerca de 2,6 mil linhas, e a API devolve no máximo 1.000, então os "rounds por lado" saíam truncados (63/53 em vez de ~142/122) no card antigo, no novo e no contexto do Coach. Agora lê só as linhas do próprio jogador (mesma fonte, mesmo cálculo).

**Logo Gamers Club:** o arquivo não chegou ao ambiente (nenhum anexo nesta mensagem). Não foi usado nem procurado. O produto continua com o monograma neutro "GC" da VGL 5.2.

## 5. Testes

- `src/lib/__tests__/vgl6Finishing.test.tsx`: pistolas, card CT/TR (paridade item a item, amostra insuficiente, sem roundContext, ordem, movimento, assets, 5 idiomas), #418 (âncora aninhada, cookie, Accept-Language, provider e `<html lang>`), chaves `vgl6f.*` nos 5 idiomas, truncamento e fallback.
- `src/lib/coach/__tests__/coachArsenal.test.ts`: 15 casos.
- Suíte local: 3.578 passando; 1 falha só local conhecida (`uploadLifecycleConcurrency.integration`).
- tsc limpo, eslint com 0 erros (73 avisos, iguais à base), build ok.

## 6. Produção

Ver `VGL6_FINISHING_PRODUCTION.md`.
