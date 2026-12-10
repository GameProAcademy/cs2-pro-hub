# /teams — filtros compactos · /profile — card "Meu time" (Missões A e B)

PR #562 (`22cca26b`), publicado em 2026-12-09, deploy `2153ac93`. O chunk publicado
`teams.index-B5XPxpML.js` contém a nova barra.

## /teams (Missão A)

- Barra compacta:
  - busca por nome ou tag, no cliente, sem acento e sem diferenciar maiúsculas;
  - botão **Filtros** com o número de filtros ativos;
  - **Limpar filtros** e chips de resumo removíveis.
- Diálogo com 4 grupos: Perfil do time, Composição, Disponibilidade, Preferências competitivas.
  - Os cliques editam só o **rascunho**. Fechar o diálogo (Esc, X ou fora) mantém o rascunho.
  - **Aplicar filtros** aplica e fecha. **Limpar**, dentro do diálogo, zera só o rascunho.
- A contagem ignora os valores padrão do schema do servidor. Trocar a região limpa o país.
- Celular: o diálogo cabe na tela (`max-h-[92dvh] w-[calc(100vw-1rem)]`), rola por dentro e as ações
  ficam sempre visíveis.
- Backend inalterado (`matchesFilters`).
- Código: `src/lib/team/finderFilterState.ts`, `src/components/team/FinderFilterPanel.tsx`,
  `TeamFinder.tsx`.

## /profile (Missão B)

- **Sem time**: card compacto com "Você ainda não tem um time.", o texto de apoio, **Encontrar um
  time** (`/teams`) e **Criar um time** (`/team/activate`).
- O editor LFT saiu do card e virou um card próprio (`ProfileLftCard`), mostrado só sem time.
- **Com time**: como antes. Há estados de carregamento e de erro ("Tentar de novo").
- A associação vem de `getMyTeam` (`team_members`).

## Testes

- `src/lib/team/__tests__/teamsFiltersProfileCard.test.tsx` (17) usa `react-dom/server`. A primeira
  versão usava happy-dom, que não existe na CI, e falhou lá. Agora cobre o estado puro, o HTML de cada
  estado, a ligação dos handlers e os 5 idiomas.

## Validação em produção

- /profile com time: **VALIDADO EM PRODUÇÃO**. Card `team`, links `/team` e `/team/settings`, sem o
  card LFT.
- /teams: o código publicado foi confirmado no chunk, mas a interação **não foi exercida em
  produção**. A única conta disponível tem time, e `/teams` é só para jogadores sem time
  (`PlayerOnlyGate`, Missão 3 F9). **PENDENTE**: validar com uma conta sem time, no desktop e no
  celular.
