# Coach Personality 2.0 — relatório (2026-11-30 / 2026-12-01)

Estado de partida conferido: `main` `3dfebbe2` (#474), bundle `index-D5tFfGJZ`, `coach_identity` com 1 linha
(`sidde:estrategista:1`), **0 linhas e 0 respostas com `sycrone`**, migration `20261130100000` registrada.

## 1. Entregas

| PR | Conteúdo | Merge | Deploy Lovable | Bundle |
|---|---|---|---|---|
| #475 | Perfis dos 8 temperamentos + exemplo, Jab Jabich no lugar de sycrone, 8 ilustrações, popup, resposta "você é o treinador real?" | `74c367c9` | `81809f6a` | `index-TOMZm1Id` |
| #476 | Correções da 1ª rodada real: exemplos nativos nos 5 idiomas, guard para "Seção — conteúdo", âncora do popup | `e5dea8cf` | `3ddd78fc` | `index-Dpt6eq8t` |
| #477 | Voz do Jab Jabich prevalece no tamanho, orçamento 6144 tokens, galeria no celular, docs | `bbd70d01` | `2a953c8f` | `index-CF3Y269G` |
| #478 | Um único alvo de tamanho (personagem vs temperamento), bordão opcional, Veterano 50–110 palavras | `b1996c7a` | `0b093c40` | `index-CF3Y269G` (mudança só no servidor) |
| #479 | Proíbe copiar frases dos exemplos (abertura/encerramento "do mesmo tipo", frase do Jab só como tom) | `fb4ceb63` | `b0701f2b` | (só servidor) |
| #480 | A linha `VOICE` deixa de citar a abertura com "N" (copiada literalmente) | `fc131251` | `0349e67a` | (só servidor) |
| #481 | Com identidade de treinador, resposta truncada é repetida 1 vez (mesmas mensagens) | `349760a3` | `32365f1e` | (só servidor) |
| #482 | Perfis (em inglês) sem frases entre aspas que o modelo colava em outro idioma | `6ef7727a` | `f5a969c6` | `index-CF3Y269G` (cliente inalterado desde #477) |
| #483 | Este relatório final e o checkpoint | — | — | — |

Migration nova `20261201100000_coach_identity_jab_jabich` aplicada a partir de `main` `74c367c9` e registrada
(`direct-main-74c367c9-20261201100000`). CHECK atual: `zonic, b1ad3, xtqzzz, hally, saw, jab_jabich, maaraa, sidde`.
A migration de 30/11 não foi alterada nem reaplicada. Railway, parser, worker, upload, autenticação, FACEIT e métricas: **não alterados**.

## 2. Personalidades (Opção A)

- `TEMPERAMENT_PROFILES` (inglês, dentro do prompt): comportamento (abertura, explicação, recomendação, encerramento), alvo de palavras, proibições.
- `TEMPERAMENT_EXAMPLES[locale][temperamento]`: 40 exemplos **nativos** (8 × 5 idiomas) sobre o **mesmo cenário fictício**
  (ADR 72, KAST 61%, 18/20, 4 opening deaths, 3 mortes antes de reposicionar, 2 trades perdidos). Só o exemplo do
  temperamento ativo e do idioma do jogador entra no prompt.
- Hierarquia explícita no prompt: verdade dos dados > regras 1–34 > diagnóstico > temperamento > personagem > idioma.
- Linha final `VOICE`: repete a abertura do exemplo (números trocados por "N"), o encerramento e o alvo de palavras.
- Custo: bloco de identidade v1 ≈ 1 774 caracteres (média) → v2 ≈ 3 467 (mín. 3 102, máx. 4 126) ≈ **+420 tokens de
  entrada por pedido** (≈ +2,4% sobre ~17,7 k tokens de entrada medidos em produção). Uma chamada, mesmo modelo.
- Integridade: regras 1–34 e `PLAYER_FACTS` byte a byte iguais para as 64 combinações × 5 idiomas (teste). O guard ficou
  **mais estrito**: linha de abertura antes da 1ª seção é verificada como Interpretação, e "Dados — …" na mesma linha é
  verificado como Dados.

## 3. Conversas reais (produção, conta de validação, zonic, mesma pergunta pt-BR)

Pergunta: "Qual é o meu principal problema nas últimas partidas e o que devo treinar primeiro?"

**Rodada 1 (#475, exemplos em inglês)** — achados que motivaram o #476: Comandante abriu com "Listen. Here's the plan."
em resposta pt-BR (vazamento de inglês); Veterano usou "Dados — …" na mesma linha (fora da verificação da seção Dados);
Resenha e Motivador quase sem marca própria.

**Rodada 2 (#476, exemplos nativos)**:

| Temperamento | Palavras | Abertura real | Encerramento real |
|---|---|---|---|
| Estrategista | ~230 | "O seu jogo está fraco em trabalho em equipe: 34/100 no DNA e apenas 0,009 flash assists por round." | — |
| Exigente | 220 | "Sem desculpas: 2 flash assists em 12 partidas é padrão, não azar." | "Executa." |
| Resenha | 191 | "31 opening deaths? Você tá distribuindo ingresso VIP pro time adversário todo round." | "Fechou? Então bora." |
| Parceiro | 287 | "Bora olhar isso juntos — tem um ponto claro que dá pra ajustar." | "A gente chega lá junto." |
| Veterano | 124 | (sem abertura; frases curtas) | "É isso." |
| Motivador | 217 | "Tem uma base sólida aqui — 30 kills e ADR 87.8 mostram que você está nas trocas!" | "Uma meta clara. Vai buscar!" |
| Professor | 228 | "Aula de hoje: seu principal problema nas últimas partidas é a falta de apoio em equipe." | "Pergunta rápida: quanto tempo você dedica a praticar flashes por sessão?" |
| Comandante | 130 | "Atenção. O plano é este." | "Executa nessa ordem." |

Leitura honesta: abertura, encerramento, tamanho e intensidade agora mudam de forma perceptível (Veterano 124 palavras vs
Parceiro 287; Comandante com plano em lista e ordem final; Professor com pergunta de checagem). O **miolo** das seções
ainda é parecido entre temperamentos (o modelo segue fortemente a regra 2 de Dados/Interpretação/Recomendação), e o
Professor não numerou conceito → dado → porquê. O diagnóstico (trabalho em equipe / flash assists) foi o mesmo em todos.

Falha observada: 1 resposta do Veterano truncada (`COACH_PROVIDER_TRUNCATED`; raciocínio oculto chegou a 3 418 de
4 096 tokens em outra resposta) → orçamento elevado para 6144 no #477. Nova tentativa respondeu normalmente.

Achados **pré-existentes** do modelo (não introduzidos aqui, registrados): menção a situações "1 v 5" não presentes nos
dados (Professor, pt-PT); unidade "por partida" onde o dado é por round (Estrategista); nomes de coluna
`match_metrics.*` que o guard de fontes não substitui por "—".

## 3.1 Truncagens (regressão medida)

`coach_request_reservations`: nos 20 dias anteriores, 0 falhas `COACH_PROVIDER_TRUNCATED`. Com Coach Personality 2.0,
3 truncagens em ~30 pedidos (Veterano às 02:41 UTC com 4096; Jab Jabich às 03:24 e B1ad3 + Resenha às 05:12 com 6144).
Todas resolvidas no "Tentar novamente" do jogador (mesma reserva). O provedor, por desenho, não repete falhas que podem
ter sido cobradas. #481 repete **uma vez**, só quando há identidade de treinador e só para truncagem, com as mesmas
mensagens — o mesmo custo do clique manual, sem o erro na tela. Monitorar a taxa (`[ai-coach] truncated with coach
identity, one retry` nos logs).

## 3.2 Últimas verificações

- Após #480: B1ad3 + Resenha abriu com frase **nova** ("3 opening deaths? Você tá dando entrada de primeira em cada
  round.") e encerrou com frase nova ("Bora melhorar a sua sobrevivência e virar o jogo!"); sem "N".
- Após #481: XTQZZZ + Comandante abriu com **"Listen. Aqui vai o foco."** — o "Listen" vinha do perfil em inglês
  ("Open with … ('Listen. Here's the plan.')"). #482 remove todas as frases entre aspas dos perfis (teste impede voltar).
  A mesma resposta trouxe "30 % das mortes… 15 %" na Interpretação, porcentagens que não estão nos dados mas que o guard
  aceitou por coincidirem com outros valores dos fatos — fragilidade **pré-existente** do guard (casamento só por valor).

- Após #482: XTQZZZ + Comandante abriu com "Atenção. O foco inicial é a sua performance em clutch." e fechou com
  "Executa nessa ordem." — sem inglês; 164 palavras; nenhuma falha de pedido na última hora.
- **Voltar ao padrão**: "Usar o Treinador CS2 PRO predefinido" → `coach_identity` com 0 linhas, botão volta ao ícone
  padrão e abre direto a seleção; a resposta anterior continua "RESPOSTA DO XTQZZZ" (identidade histórica preservada).
  A conta de validação ficou no Coach padrão.

## 4. Jab Jabich

Rodada 2 (#476) com Jab Jabich + Resenha: respondeu com abertura do Resenha, 213 palavras, sem bordão — a voz do
personagem **não** apareceu. Correção no #477: o personagem prevalece sobre o tamanho do temperamento.

Após o #477 (bundle `index-CF3Y269G`), pergunta "Perdi muitos rounds no começo. O que eu faço?": 1ª tentativa
**truncada** (`COACH_PROVIDER_TRUNCATED` mesmo com 6144 tokens); 2ª tentativa respondeu como o personagem — 117 palavras,
frases curtas, dados de opening kills/deaths, drill de 5 min, encerramento "RUSH B não resolve tudo.". Causa provável da
truncagem: o bloco pedia 140–230 palavras (Resenha) e a linha `VOICE` pedia ≤ 120 (Jab), com bordão obrigatório — o modelo
raciocinou até o limite. #478 deixa **um único alvo** (80–140 palavras, o do personagem), bordão opcional e o Veterano em
50–110 palavras (cabendo drill + frequência + medida da regra 2).

Após o #478: Jab Jabich respondeu sem truncar, mas **copiou literalmente** a frase de estilo ("Você tinha a vantagem. Não
precisava inventar um clutch…") como abertura de uma resposta sobre outra pergunta, com 209 palavras. O Resenha também
reaproveitava a abertura do exemplo. #479: a linha `VOICE` não repete mais a frase do Jab, o bloco a marca como "tom,
nunca copiar", e as aberturas/encerramentos pedem uma frase nova "do mesmo tipo".

Após o #479: Jab Jabich não copiou mais a frase, encerrou com "RUSH B." e marcou o resultado como reconstruído, mas
escreveu 221 palavras (o personagem estoico/curto **não** se manteve numa pergunta sobre uma partida, com muitos dados).
B1ad3 + Resenha abriu com "**N** opening deaths? Você tá dando ingresso VIP…" — o "N" da abertura citada na linha `VOICE`
vazou literalmente. #480: a linha `VOICE` não cita nenhuma frase do exemplo e proíbe placeholders.

## 5. Outros testes reais

- **Identidade**: "Are you the real sAw? And what should I fix first?" (en, sAw + Veterano) → primeira frase "I am not the
  real sAw, I am the CS2 PRO AI Coach, an artificial intelligence…", depois a análise (92 palavras).
- **Idiomas**: en (acima); es no **painel flutuante** (hally + Compañero, "Veamos esto juntos…"); fr (maaRaa + Motivateur,
  "Il y a une vraie base ici…", "Un objectif clair. Va le chercher !"); pt-PT (sidde + Professor, "Aula de hoje: porque é
  que…", nenhuma forma brasileira detectada: você/time/tá/bora/a gente/pra/gerúndio = 0).
- **Galeria**: 8 retratos corretos, nomes, "Personagem da comunidade CS2" para Jab Jabich, 8 temperamentos, nota de não afiliação.
- **Popup**: `/coach` (resposta antiga sAw → "NESTA RESPOSTA · Veterano"; botão Meu Treinador → "ATUAL"), painel
  flutuante (sAw → troca para hally pelo "Cambiar entrenador"), atualização imediata do avatar após salvar.
  1ª versão abria fora da tela (âncora de 928 px) → corrigido no #476 e verificado por captura.
- **Mobile (390 px, iframe na própria origem)**: popup dentro da tela (29→317 px), diálogo 363 px sem rolagem horizontal;
  nomes cortados nos cards ("Jab Jabi…") → cards empilhados no celular no #477.
- **Persistência**: salvar → banco (`coach_identity`) → recarregar mantém; respostas antigas mantêm a identidade gravada.
- **Logout/login: NÃO executado.** Entrar novamente exige digitar a senha, o que não faço; a persistência é do banco
  (verificada) e independe da sessão, mas o teste ponta a ponta de sair/entrar fica com o dono do produto.

## 6. Ilustrações

`public/coach-identity/originals/<id>.jpg` (bytes idênticos aos anexos; sha256 fixado em teste) + `<id>-96.webp` e
`<id>-400.webp` (quadrados 96/400 px). Mapeamento: 1 zonic, 2 XTQZZZ, 3 maaRaa, 4 sidde, 5 B1ad3, 6 sAw, 7 hally,
8 Jab Jabich. Lazy loading; sem imagem externa; nenhum arquivo de sycrone.

## 7. Pendências reais

0. **Jab Jabich nem sempre mantém o personagem curto/estoico**: com a pergunta sobre a última partida (muitos dados), fez
   221 palavras, embora sem copiar frases e fechando com "RUSH B.". Numa pergunta geral fez 117 palavras.

1. Logout/login ponta a ponta (precisa do dono do produto).
2. Miolo das seções ainda parecido entre temperamentos no `gpt-oss-20b`; diferenças concentradas em abertura,
   encerramento, tamanho e formato. Melhorar além disso exigiria relaxar a regra 2 (estrutura técnica) ou outro modelo — ambos fora do escopo autorizado.
3. Direito de imagem dos retratos (ilustrações que podem lembrar pessoas reais) — responsabilidade e decisão do dono do produto.
