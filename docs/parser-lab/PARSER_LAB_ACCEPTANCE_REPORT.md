# CS2 PRO PARSER LAB — relatório de aceitação (2026-12-13)

Branch `lab/parser-lab-1-0`, PR Draft #631 (base `feat/browser-parser-performance-hardening`).
Railway: projeto `cs2-pro-parser-lab` (`6499df1e-9ae2-4c92-8a8f-27c6bf0431ab`), ambiente `lab`
(`d8d9351b-…`), serviço `parser-lab` (`88c937cd-2ead-4a88-a60d-493751c2a74c`), volume
`parser-lab-data` (`3037ef4a-…`, 2 GB, `/data`), URL `https://parser-lab-lab.up.railway.app`.

Convenção: **comprovado** = há evidência citada; **não comprovado** = falta evidência, com o motivo.

## 1. Resumo por critério de conclusão

| Critério                          | Estado                                     | Evidência                                                                                                                                                                                              |
| --------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Projeto experimental criado       | **PASS**                                   | projeto `cs2-pro-parser-lab`, separado do projeto de produção `CS2 Pro Parser Worker`                                                                                                                  |
| Serviços instalados               | **PASS**                                   | 1 serviço (API + fila + motor A + comparador + frontend), justificativa no README; deployment `6b2e1a76` SUCCESS (commit `9cb38f74`)                                                                   |
| Worker copiado funcionando        | **PASS**                                   | autoteste no Railway em 3 deployments (seção 3)                                                                                                                                                        |
| Browser Parser integrado          | **PASS local / PARCIAL no Railway**        | ponta a ponta pelo app do laboratório em Chrome headless (seção 4); no Railway o bundle está publicado (HTML conferido), mas a execução do motor B pela URL implantada não foi feita por mim (seção 7) |
| Frontend acessível                | **PASS**                                   | `GET /` público devolve a página "CS2 PRO PARSER LAB" com o aviso de experimental; `/api/health` público; o resto da API exige token                                                                   |
| Upload funcionando                | **PASS local / não comprovado no Railway** | upload real de 60 e 112 MB no app local; no Railway o motor A recebeu a demo pelo autoteste (download), não pelo upload do navegador                                                                   |
| Os dois motores executam uma demo | **PASS**                                   | motor A no Railway e motor B no Chrome (e no Node) sobre a mesma demo pública: impressões digitais idênticas (seção 5)                                                                                 |
| Comparador funcionando            | **PASS**                                   | EQUIVALENT (test60, cache112), NOT_COMPARABLE com mesma falha (demo truncada), cancelamento (seção 4)                                                                                                  |
| Relatórios gerados                | **PASS (local)**                           | `report.json` + `report.md` por execução; no Railway os relatórios exigem uma comparação A+B pela URL (seção 7)                                                                                        |
| Testes de isolamento              | **PASS**                                   | autoteste no Railway: variáveis PASS, produção responde **HTTP 401** à credencial do lab, rede privada de produção não resolve; testes estáticos; CI                                                   |
| Documentação completa             | **PASS**                                   | `README.md`, `PHASE0_INVENTORY.md`, este relatório                                                                                                                                                     |
| Custos documentados               | **PASS**                                   | seção 6                                                                                                                                                                                                |
| Produção intacta                  | **PASS**                                   | seção 8                                                                                                                                                                                                |

## 2. CI do laboratório (workflow `parser-lab.yml`, PR #631, commit `9cb38f74`)

| Job                                                               | Resultado                  | Conteúdo                                                                                                                                                                                                                                                                                |
| ----------------------------------------------------------------- | -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lab unit, integration, comparator, isolation and provenance tests | success (job 150940538520) | 46 testes: API e token, limite de 128 MiB, validação de demo, fluxo do motor B, cancelamento, janela de aceitação, classificação do comparador, impressão digital, isolamento estático, clone byte a byte contra `4f7466ec` (18 arquivos), manifesto, motor A real numa demo corrompida |
| Frontend (engine B) and contract-chain build, asset pins          | success (job 150940538493) | build isolado, 13 artefatos conferidos pelos pins SHA-256                                                                                                                                                                                                                               |
| Secret scan of the lab tree                                       | success (job 150940538310) | nenhum padrão de credencial                                                                                                                                                                                                                                                             |
| Docker image build (not pushed)                                   | success (job 150940538476) | imagem completa; `manifest OK 49876ca9…`, `frontend assets OK (13 pinned files)`, `engine A runtime ok 2.5.5 2.2.0 3.1.1`; container sobe, `/api/status` sem token = 401, isolamento PASS                                                                                               |

Antes do verde, o job de imagem pegou um defeito real (identidade de build `None` sem
`RAILWAY_GIT_COMMIT_SHA` derrubava a inicialização). Ele foi corrigido em `2efb37dc` e recebeu teste.

## 3. Motor A no Railway (autoteste de implantação)

Log `PARSER_LAB_SELFTEST` do deployment `6b2e1a76-6a74-41b7-ab40-a043fa267b79`; resultados idênticos
(mesma impressão digital) nos deployments `16ca92d2` e `4ce855c0`:

| Item            | Demo completa                                                                                                                                       | Demo truncada a 50%                     |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| Demo            | `84a1a419…` (60.601.900 bytes, fixture pública do demoparser, commit `d3767705`)                                                                    | `1bc96541…` (30.300.950 bytes)          |
| Resultado       | **done**                                                                                                                                            | **CorruptedDemoError** (classe oficial) |
| Tempo total     | 39,1 s (parse 30,8 s, evidência 3,4 s, HOT 0,06 s)                                                                                                  | 2,1 s                                   |
| CPU             | 46,5 s (filho 38,2 s + processo 8,3 s)                                                                                                              | 1,0 s                                   |
| Pico de memória | 1.042.251.776 B (filho oficial); processo do lab 525.918.208 B                                                                                      | 165.658.624 B                           |
| Cadeia oficial  | gate de produção **PARSER_IDENTITY_MISMATCH** (recusa esperada); gate de contrato ok; 10 rounds, 2.050 eventos canônicos, 10 jogadores com métricas | —                                       |

Métrica do Railway para o serviço (3 h): memória máxima 1,25 GB, limite 4 GB / 2 vCPU, disco 0,07–0,11 GB.

## 4. Ponta a ponta pelo app do laboratório (mesmo código, máquina local, Chrome headless)

Driver `lab/parser-lab/tools/e2e.mjs`: abre a página, entra com o token, escolhe a demo e os
motores, inicia, espera e baixa o relatório. Servidor = `server/app.py` com a imagem Python exata
(CPython 3.12.16 + pacotes de produção).

| Demo                          | Veredito                                | Diferenças                                                  | Cadeia oficial                                                                                                                                         | Motor A (servidor)                                 | Motor B (navegador)                                 | Chrome do operador                |
| ----------------------------- | --------------------------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------- | --------------------------------------------------- | --------------------------------- |
| test60 (60,6 MB)              | **EQUIVALENT**                          | identity 6, environment 13, **gameplay 0**; 214.574 células | EQUAL (CANONICAL, integridade e métricas iguais)                                                                                                       | 71,4 s, 995 MB                                     | 91,4 s, 952 MB (heap Python + maior instância WASM) | renderer 1.386 MB, total 2.145 MB |
| cache112 (112,2 MB)           | **EQUIVALENT**                          | gameplay 0                                                  | EQUAL: os dois falham da mesma forma em `validateCanonicalMatch` (VALIDATION_ERROR), o mesmo resultado da referência; nunca é contado como dado válido | 99,4 s, 1.348 MB, 100,9 s CPU                      | 95,4 s, 1.047 MB                                    | renderer 1.694 MB, total 2.435 MB |
| test60 truncada a 50%         | **NOT_COMPARABLE**, `sameFailure: true` | —                                                           | não roda                                                                                                                                               | CorruptedDemoError, 1,0 s                          | CLIENT_DEMO_CORRUPTED → CorruptedDemoError, 7,6 s   | renderer 432 MB                   |
| test60, cancelamento aos 15 s | execução `cancelled`                    | —                                                           | —                                                                                                                                                      | grupo de processos morto, nenhum processo restante | CLIENT_CANCELLED                                    | renderer 901 MB                   |

Os dois motores rodaram ao mesmo tempo na mesma máquina de 2 núcleos, por isso os tempos locais
não são benchmark. Os números do Railway (seção 3) e os do navegador são de máquinas diferentes e
não são a mesma métrica.

Por domínio, todos iguais em test60 e cache112: jogadores (contagem, lados e hash das identidades),
K/D/HS/dano/flashes por jogador, rounds e vencedores, eventos, armas, granadas, qualidade, avisos
e mapa.

## 5. Comparação entre ambientes: Motor A no Railway × Motor B no navegador

A impressão digital (`comparator.fingerprint`) tem um SHA-256 por seção do HOT (17 seções, sem a
identidade do parser) e um SHA-256 sobre as 1.012 folhas de digest do parse e da evidência RAW
que não são de identidade nem de ambiente.

| Execução                                                | 17 seções do HOT | RAW + parse (`6e60e5d2…`) |
| ------------------------------------------------------- | ---------------- | ------------------------- |
| Motor A, **Railway** (autoteste, 3 deployments)         | referência       | referência                |
| Motor B, **Chrome 158** (run `c9_dig_test60`, rodada 3) | iguais           | igual                     |
| Motor B, Node/Pyodide (`w_test60`)                      | iguais           | igual                     |
| Motor B pelo app do laboratório (2 execuções)           | iguais           | igual                     |
| Motor A local                                           | iguais           | igual                     |

Cadeia oficial, Railway × local (motores A e B): digests idênticos de `canonicalMatch`
`b0c47304…`, `canonicalRounds` `455bfae8…`, `canonicalEvents` `da3123a3…`, `integrity` `7e2f5a00…`
e `metrics` `97a2e38d…`.

**Conclusão comprovada:** na demo pública de teste, o clone do motor oficial rodando no Railway e
o Browser Parser rodando no Chrome produzem os mesmos dados RAW, HOT, CANONICAL, de integridade e
de métricas.

## 6. Custos e recursos

| Item                   | Antes (2026-12-12 23:22) | Depois (2026-12-13 ≈02:00) |
| ---------------------- | ------------------------ | -------------------------- |
| Uso no período (Hobby) | US$ 2,22                 | US$ 2,23                   |
| Projeção do período    | US$ 2,54                 | US$ 2,55                   |
| Fatura do período      | US$ 5,00 (assinatura)    | US$ 5,00                   |

O laboratório custou cerca de US$ 0,01 no período (7 builds, 3 autotestes). O serviço dorme
quando ocioso. Não foi contratado nada; nada foi ativado fora do plano existente. Não há limite de
uso na conta: um limite valeria para o workspace inteiro, produção incluída, e por isso não foi
configurado.

## 7. Não comprovado / bloqueios

1. **Execução do motor B pela URL implantada.** A página precisa do token do laboratório. Digitar
   tokens em campos de navegador é uma ação que não executo. A alternativa, uma janela pública de
   aceitação com prazo e uma chave por execução (implementada e testada, fechada por padrão), exige
   definir `LAB_ACCEPTANCE_UNTIL` no serviço. Essa alteração foi bloqueada pelo controle de
   permissões, por abrir um caminho sem token. Fica como ação do proprietário (seção 9).
2. Upload pelo navegador para o Railway, relatórios gerados no Railway e o tempo de upload de
   128 MiB pelo proxy do Railway: dependem do item 1.
3. Demos reais privadas (cache112 etc.) no Railway: dependem do upload com token. Só foram
   comparadas no app local.
4. Modo serverless: o dormir/acordar não foi observado diretamente nesta sessão.
5. Firefox, Edge, Safari, Windows, macOS e celulares: não testados (rede e máquinas indisponíveis;
   ver PR #630).

## 8. Produção intacta

- Projeto `CS2 Pro Parser Worker`: o deployment ativo continua `c372485e-b6b4-4209-8c6b-c4d16678b52d`
  (commit `4f7466ec`, criado em 2026-11-25). Nenhum deployment, variável ou configuração foi
  alterado; só leituras.
- O único contato do laboratório com a produção é o teste negativo: um `POST /v1/parse` sem corpo
  válido, com a credencial do laboratório, respondido com **401**, sem processamento.
- Nenhum acesso a Supabase, Lovable, PGMQ, Storage ou banco. O bundle da cadeia oficial substitui
  o cliente de banco do app por um stub que lança erro; o build falha se código do Supabase chegar
  ao bundle.
- `main`, #604, #612, #619, #625, #629 e #630 não foram alterados. O PR #631 é Draft, com base em
  #630, e não deve receber merge.

## 9. Como completar a aceitação pela URL implantada (ação do proprietário)

Opção A, com o token: abrir `https://parser-lab-lab.up.railway.app`, colar o token (Railway →
`cs2-pro-parser-lab` → `parser-lab` → Variables → `LAB_ACCESS_TOKEN`), aba "Processar demo",
escolher uma demo ≤ 128 MiB, "Ambos", Iniciar.

Opção B, janela pública de aceitação: definir no serviço `LAB_ACCEPTANCE_UNTIL=<epoch daqui a
poucas horas>`, abrir `/acceptance.html` e executar os dois botões. Depois, remover a variável.
