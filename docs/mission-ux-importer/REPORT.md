# Prompt Mestre — UX de Times + Perfil + Sender + Match Importer 2.0 (+ Adendo Missão E)

Período: 2026-12-09 → 2026-12-10 (America/Sao_Paulo). Commit citado no prompt como inicial: `890fa893`.
O início real desta missão foi `29ee2083` (main depois do #561).

| Missão                                  | PR                | Estado                                                                                   |
| --------------------------------------- | ----------------- | ---------------------------------------------------------------------------------------- |
| A — filtros compactos em /teams         | #562 (`22cca26b`) | Publicado. Interação em produção PENDENTE (exige conta sem time)                         |
| B — card "Meu time" em /profile         | #562              | VALIDADO EM PRODUÇÃO (estado "com time"); "sem time" validado em teste                   |
| C — Sender                              | #565 (`513681e5`) | VALIDADO EM PRODUÇÃO (token verificado ao vivo, 5 grupos, sync sem falhas)               |
| D — Match Importer 2.0 (extensão 1.2.0) | #564 (`b38a6a9e`) | /upload VALIDADO EM PRODUÇÃO; E2E do pacote 24/24 (3×); NÃO submetido à Chrome Web Store |
| E — cadastro, Termos, documentos legais | #563 (`b68f3ff7`) | VALIDADO EM PRODUÇÃO; migration `20261210100000` aplicada                                |

Detalhes por missão:

- A e B: `docs/team/TEAMS_FILTERS_PROFILE_CARD.md`.
- C: `docs/mission3/SENDER_INTEGRATION.md`, nas seções "Verificação do token" e "Ativação em
  produção".
- D: `docs/match-importer/README.md` (1.2.0) e `docs/match-importer/CHROME_WEB_STORE.md`. As
  evidências ficam em `docs/match-importer/store/1.2.0/e2e/`.
- E: `docs/legal/REGISTER_TERMS_LEGAL.md`.

## Publicações e banco

- Deploy `73b240e5`: republish do main `29ee2083`, sem mudança de código, para o segredo
  `SENDER_API_TOKEN` chegar ao servidor.
- Deploys `2153ac93` (#562), `580470f5` (#563, `index-B8dUjOto`), `da639585` (#564, `index-CHXvidYb`)
  e `8b6ef3dc` (#565, `index-CHspx6-6`, o atual).
- Migration `20261210100000_terms_acceptance`: aplicada e registrada em
  `supabase_migrations.schema_migrations`.
- Sender, com autorização do dono: criados os 5 grupos e feita uma sincronização. 3 itens `done`, 0
  falhas, 1 contato com consentimento (pt-BR). Nenhuma campanha nem automação.
- Railway, parser, pipeline de upload, Score, DNA, Arsenal, VGL 7.0.1, Coach e autenticação: inalterados.

## Validação de /upload em produção (#564)

- A área "Importar partidas" substitui o "Como funciona": no desktop (1440 px) fica em coluna ao lado
  do envio (320 px); em telas estreitas aparece abaixo dele.
- `?import=faceit&offer=<uuid>` destaca o card FACEIT e mostra "Você veio da extensão. Confira e
  confirme o envio abaixo.". Nada é enviado sem clique.
- Sem a extensão no navegador, o estado aparece como "Não instalada", com link para a loja.
- `/downloads/cs2pro-match-importer-1.2.0.zip` é servido (200).

## Defeitos encontrados e corrigidos durante a missão

1. Os testes novos de #562 e #563 usavam happy-dom, que não existe na CI: o job falhava mesmo com todos
   os testes passando. Foram reescritos com `react-dom/server`, o padrão do repositório.
2. Extensão: um evento de aba antigo (página em branco, "complete") podia terminar depois do evento da
   URL real e apagar o ✓. Agora vale a última chamada por aba.
3. Extensão: nas abas do CS2 PRO o Chrome não informa a URL ao service worker, e um evento sem URL
   apagava o título. Agora a aba é anunciada pelo content script e preservada até a próxima navegação.
4. Extensão: abas já abertas na instalação ou na atualização ficavam sem ✓. Agora há uma varredura na
   inicialização.
5. Popup: o nome do arquivo, numa linha sem quebra, alargava a coluna e cortava o botão. A coluna
   agora é limitada.
6. Sender: o estado do adaptador era sempre `"ok"`, então um token recusado aparecia como "Sender
   configurado". Agora `health()` faz uma leitura real. E uma falha momentânea ao listar os grupos
   podia duplicar os 5 grupos; agora nada é criado nesse caso (#565).

## Pendências externas

- Validar /teams com uma conta sem time, no desktop e no celular.
- Submeter a extensão 1.2.0 à Chrome Web Store: depende de autorização e do login do dono (kit
  pronto). Depois da aprovação, subir `MATCH_IMPORTER_VERSION` para `"1.2.0"`.
- FACEIT: testar com conta e partida reais. O E2E usou páginas e CDN locais com uma demo real de
  305 MB.
- Fazer um cadastro real pelo formulário para observar a primeira linha de `terms_acceptances`.
- O NIF e a morada da GamePro Academy Portugal não aparecem mais nos documentos (removidos a pedido do
  Adendo).
- O texto jurídico não foi revisado por advogado.
