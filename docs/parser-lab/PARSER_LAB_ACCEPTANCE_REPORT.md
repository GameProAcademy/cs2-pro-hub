# CS2 PRO PARSER LAB — relatório de aceitação (2026-12-13)

Branch `lab/parser-lab-1-0`, PR Draft #631 (base `feat/browser-parser-performance-hardening`).
Railway: projeto `cs2-pro-parser-lab` (`6499df1e-9ae2-4c92-8a8f-27c6bf0431ab`), ambiente `lab`
(`d8d9351b-…`), serviço `parser-lab` (`88c937cd-2ead-4a88-a60d-493751c2a74c`), volume
`parser-lab-data` (`3037ef4a-…`, 2 GB, `/data`), URL `https://parser-lab-lab.up.railway.app`.

Convenção: **comprovado** = há evidência citada; **não comprovado** = falta evidência, com o motivo.

## 1. Resumo por critério de conclusão

| Critério                          | Estado   | Evidência                                                                                                                                                                                           |
| --------------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Projeto experimental criado       | **PASS** | projeto `cs2-pro-parser-lab`, separado do projeto de produção `CS2 Pro Parser Worker`                                                                                                               |
| Serviços instalados               | **PASS** | 1 serviço (API + fila + motor A + comparador + frontend), justificativa no README; deployment `1c9895f1` SUCCESS (commit `356006f9`)                                                                |
| Worker copiado funcionando        | **PASS** | autoteste no Railway em 5 deployments (seção 3) e execução pela URL publicada (seção 10)                                                                                                            |
| Browser Parser integrado          | **PASS** | pela URL publicada, no navegador embutido do app Claude desktop (Chromium 156, Windows x64): EQUIVALENT na demo completa, NOT_COMPARABLE com a mesma falha na truncada (seção 10)                   |
| Frontend acessível                | **PASS** | `GET /` público devolve a página "CS2 PRO PARSER LAB" com o aviso de experimental; `/api/health` público; o resto da API exige token                                                                |
| Upload funcionando                | **PASS** | upload real pelo navegador para o Railway (`PUT /api/runs/<id>/demo`): 60.601.900 B em 3,7 s e 30.300.950 B em 1,9 s, SHA-256 conferido no servidor; arquivo não fixado recusado com 422 (seção 10) |
| Os dois motores executam uma demo | **PASS** | motor A no Railway e motor B no Chrome (e no Node) sobre a mesma demo pública: impressões digitais idênticas (seção 5)                                                                              |
| Comparador funcionando            | **PASS** | EQUIVALENT (test60, cache112), NOT_COMPARABLE com mesma falha (demo truncada), cancelamento (seção 4)                                                                                               |
| Relatórios gerados                | **PASS** | no Railway: `report.md` e `report.json` HTTP 200 para as duas execuções (seção 10); local: seção 4                                                                                                  |
| Testes de isolamento              | **PASS** | autoteste no Railway: variáveis PASS, produção responde **HTTP 401** à credencial do lab, rede privada de produção não resolve; testes estáticos; CI                                                |
| Documentação completa             | **PASS** | `README.md`, `PHASE0_INVENTORY.md`, este relatório                                                                                                                                                  |
| Custos documentados               | **PASS** | seção 6                                                                                                                                                                                             |
| Produção intacta                  | **PASS** | seção 8                                                                                                                                                                                             |
| Limite de 128 MiB                 | **PASS** | navegador: `CLIENT_DEMO_TOO_LARGE` para 128 MiB + 1; servidor: `413 DEMO_SIZE_OUT_OF_RANGE`; `maxDemoBytes = 134217728` (seção 10)                                                                  |
| Suspensão e retomada              | **PASS** | dorme ~10 min após a última requisição, acorda na requisição seguinte em ~2 s, dados do volume preservados (seção 11)                                                                               |

## 2. CI do laboratório (workflow `parser-lab.yml`, PR #631)

Último commit de código `356006f9`: os 4 jobs **success** (testes 151049250737, build 151049250930, imagem 151049250965, segredos 151049250994), 47 testes. Tabela abaixo: commit `9cb38f74`.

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

## 7. Não comprovado / bloqueios (situação em 2026-12-13 02:00; ver seção 12 para o estado atual)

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

## 9. Como repetir a aceitação pela URL implantada

Opção A, com o token: abrir `https://parser-lab-lab.up.railway.app`, colar o token (Railway →
`cs2-pro-parser-lab` → `parser-lab` → Variables → `LAB_ACCESS_TOKEN`), aba "Processar demo",
escolher uma demo ≤ 128 MiB, "Ambos", Iniciar.

Opção B, janela pública de aceitação: definir no serviço `LAB_ACCEPTANCE_UNTIL=<epoch daqui a
poucas horas>`, abrir `/acceptance.html` e executar os dois botões. Depois, remover a variável.

## 10. Aceitação pela URL publicada (2026-12-13, autorizada pelo proprietário)

Janela pública temporária: `LAB_ACCESS_TOKEN` não foi usado nem exibido. `LAB_ACCEPTANCE_UNTIL =
1797182769` (2026-12-13 17:26 UTC, 6 h menos 2 min a partir da definição), `LAB_ACCEPTANCE_MAX_RUNS = 6`.
Execução no navegador embutido do app Claude desktop (Electron): **Chromium 156.0.8078.129, Windows NT 10.0
x64, 20 núcleos lógicos, 16 GB** (dados informados pelo próprio navegador). Página:
`/acceptance.html`. Deployment `85932c8e` (commit `356006f9`).

Garantias do servidor (código em `server/acceptance.py` e `server/app.py`, testadas em
`tests/test_api.py`):

- a janela é conferida **no servidor** a cada requisição (`acceptance.window_open()`, relógio do
  servidor contra `LAB_ACCEPTANCE_UNTIL`), e a chave de cada execução deixa de valer quando a
  janela fecha;
- só a demo pública fixada entra: o upload de uma execução de aceitação só é mantido se o SHA-256
  e o tamanho forem os fixados; qualquer outro arquivo é apagado e recusado (`422
ACCEPTANCE_DEMO_MISMATCH`). Um arquivo maior é cortado antes de ser gravado (`413`);
- a chave de uma execução abre apenas o upload, as rotas do motor B e a leitura dessa execução e
  dos relatórios dela.

### Resultados

| Teste                                                                            | Resultado                                                                                                                                     | Evidência                                                                                                                                                                                                                                               |
| -------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Demo completa (60.601.900 B), motores A + B                                      | **EQUIVALENT**                                                                                                                                | execução `2f4a4207…`: gameplay 0, identity 6, environment 13, 214.574 células; os 9 domínios iguais; cadeia oficial **EQUAL** (canonicalMatch `b0c47304…`, canonicalRounds, canonicalEvents, integrity, metrics `97a2e38d…` iguais nos dois motores)    |
| — download da demo pública pelo navegador                                        | 3.877 ms, SHA-256 conferido no navegador                                                                                                      | log da página                                                                                                                                                                                                                                           |
| — upload navegador → Railway                                                     | HTTP 200, 3.720 ms no cliente (3.402 ms no servidor), SHA-256 do servidor `84a1a419…`                                                         | log da página + log do Railway `PUT /api/runs/2f4a…/demo 200`                                                                                                                                                                                           |
| — motor A (Railway)                                                              | done, 43,4 s, 51,7 s CPU, pico 1.003.065.344 B                                                                                                | escopo "servidor do laboratório (Railway)"                                                                                                                                                                                                              |
| — motor B (navegador)                                                            | done, 48,2 s; heap Python 736.493.568 B, maior instância WASM 219.283.456 B, estimativa 955.777.024 B; 14 chamadas; estágios até RUN em 7,1 s | escopo "navegador do operador (não é o Railway)"                                                                                                                                                                                                        |
| — resultado do motor B → Railway                                                 | `PUT …/engine-b/result 200`, 429.795 B gzip                                                                                                   | log do Railway                                                                                                                                                                                                                                          |
| — comparação e relatórios                                                        | comparação em 735 ms; `report.md` 200 (2.697 B), `report.json` 200                                                                            | página + log do Railway                                                                                                                                                                                                                                 |
| — total                                                                          | 57,2 s do clique ao veredito                                                                                                                  | página                                                                                                                                                                                                                                                  |
| Demo truncada a 50% (30.300.950 B)                                               | **NOT_COMPARABLE**, `sameFailure: true`                                                                                                       | execução `109a5f71…`: A `CorruptedDemoError` (2,0 s), B `CLIENT_DEMO_CORRUPTED` → `CorruptedDemoError` (4,8 s); upload 200 em 1,9 s, SHA `1bc96541…`; relatórios 200                                                                                    |
| Teste negativo: arquivo que não é a demo fixada (mesmo tamanho, 1 byte alterado) | **recusado**                                                                                                                                  | execução `02f3d1ca…`: `PUT …/demo` **422 ACCEPTANCE_DEMO_MISMATCH**; arquivo apagado                                                                                                                                                                    |
| Limite de 128 MiB                                                                | **mantido**                                                                                                                                   | navegador: arquivo de 134.217.729 B → `CLIENT_DEMO_TOO_LARGE`; servidor: `413 DEMO_SIZE_OUT_OF_RANGE`; `maxDemoBytes = officialLimitBytes = 134217728`                                                                                                  |
| Rotas protegidas durante a janela, sem token                                     | **401 em todas**                                                                                                                              | `GET /api/status`, `/api/runs`, `/api/version`, `/api/isolation`, `/api/events`, `POST /api/runs`, `GET/DELETE /api/runs/<run>`, `GET …/report.json`, `POST …/cancel`, `PUT …/demo`; chave errada → 401; `/api/health` e `/api/acceptance/status` → 200 |
| Token exposto?                                                                   | **não**                                                                                                                                       | nenhuma cadeia com formato de token (43 caracteres URL-safe) na resposta de `/api/acceptance/status` (22.952 B), na página ou no bundle; a resposta cita só o NOME `LAB_ACCESS_TOKEN` na lista de variáveis do teste de isolamento                      |

A mesma demo, em execuções separadas, dá a mesma impressão digital no Railway (autoteste) e no
navegador (seção 5). Nas execuções pela URL, os digests da cadeia oficial dos dois motores são os
mesmos da seção 5.

### Encerramento da janela

- `LAB_ACCEPTANCE_UNTIL` e `LAB_ACCEPTANCE_MAX_RUNS` foram **removidas** do serviço. As variáveis
  que restam são `LAB_ACCESS_TOKEN`, `LAB_DATA_DIR`, `LAB_DEMO_RETENTION_HOURS`,
  `LAB_ENGINE_A_CONCURRENCY`, `LAB_ENGINE_A_TIMEOUT_SECONDS`, `LAB_RESULT_RETENTION_DAYS`, `PORT` e
  `RAILWAY_DOCKERFILE_PATH` (Railway `describe-service`).
- Novo deployment `1c9895f1` SUCCESS (11:39:44 UTC). Às 11:43:07 UTC: `GET /api/acceptance/status`
  → **404**, `POST /api/acceptance/start` → **404**, `GET /api/runs/2f4a…` → **401**,
  `/api/health` → 200 (página e log do Railway).
- As chaves das execuções ficavam só na memória do processo; o processo foi substituído e a janela
  está fechada.

## 11. Suspensão e retomada (serverless)

| Observação   | Evidência (logs e métricas do Railway)                                                                                                    |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| 1ª suspensão | última requisição 05:06:38 UTC → `Stopping Container` 05:12:27; sem amostras de memória de 05:15 a 11:15                                  |
| 1ª retomada  | `GET /` às 11:19:45 → `Starting Container` → servidor pronto às 11:19:53, requisição respondida 200                                       |
| 2ª suspensão | última requisição 11:43:07 → `Stopping Container` 11:53:23 (10 min 16 s)                                                                  |
| 2ª retomada  | `GET /api/health?wake=1` às 12:00:24 (navegador): **TTFB 2.029 ms** a frio, 200; requisição seguinte em **219 ms**                        |
| Persistência | o autoteste não rodou de novo depois das retomadas: o marcador por commit em `/data/selftest/` sobreviveu à suspensão (volume preservado) |
| Memória      | ociosa acordada ≈ 47–55 MB; dormindo: sem consumo (sem amostras)                                                                          |

Nenhuma configuração foi alterada para esses testes; só leituras de logs e métricas e requisições
ao serviço do laboratório.

## 12. Estado atual (2026-12-13 12:01 UTC)

**Passou:** todos os critérios da seção 1, incluindo a aceitação completa pela URL publicada, com
upload, processamento no navegador, comunicação com o Railway, motor A, comparação e relatórios,
além do limite de 128 MiB, do isolamento, da suspensão/retomada e do encerramento da janela pública.

**Falhou:** nada nos testes finais. Defeitos encontrados e corrigidos durante a instalação:
identidade de build `None` (`2efb37dc`), falha do motor B sem documento sendo comparada como
ausente (`875ae8b8`), botões da página de aceitação ausentes (`356006f9`).

**Ainda não testado:**

1. Upload pelo navegador de demos reais **privadas** para o Railway: exige o token, e a janela
   pública aceita só a demo pública, por design.
2. Demos de 100–128 MiB no Railway: o maior upload medido foi 60,6 MB. O motor A com 112 MB só foi
   medido localmente.
3. Execução muito longa do motor A durante a suspensão automática: a suspensão ocorre só após
   ~10 min sem tráfego; o teste não foi feito.
4. Firefox, Edge, Safari, macOS, Linux desktop real e celulares. O motor B pela URL publicada foi
   comprovado no Chromium 156 embutido no app Claude desktop, em **Windows** (primeira execução em
   Windows registrada no projeto). Chrome e Edge instalados como aplicativo não foram testados.

**Custo:** uso do período US$ 2,28 (antes da missão US$ 2,22); fatura US$ 5,00, sem alteração.

**Conclusão:** o laboratório está **funcional de ponta a ponta** no Railway para o fluxo
especificado, com as limitações acima documentadas.

## 13. Laboratório 2.0 (2026-12-13, branch `lab/parser-lab-2-0`, PR Draft #632)

Missão: validação entre navegadores, benchmarks, memória, suspensão, otimizações e benchmark contínuo.
Detalhes nos documentos próprios:

- [`CROSS_BROWSER_TEST_MATRIX.md`](CROSS_BROWSER_TEST_MATRIX.md)
- [`PERFORMANCE_BENCHMARKS.md`](PERFORMANCE_BENCHMARKS.md)
- [`MEMORY_PROFILE.md`](MEMORY_PROFILE.md)
- [`SUSPENSION_AND_RECOVERY.md`](SUSPENSION_AND_RECOVERY.md)
- [`OPTIMIZATION_EXPERIMENTS.md`](OPTIMIZATION_EXPERIMENTS.md)
- [`CONTINUOUS_BENCHMARKS.md`](CONTINUOUS_BENCHMARKS.md)

### Resumo executivo

| Estado         | Itens                                                                                                                                                                                                                                                                                                                                                                       |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **PASS**       | Edge 159: os 13 testes (60 MB) e 3/3 EQUIVALENT em cache112. Chrome 158: equivalência (5/5 EQUIVALENT: 4 em 60 MB, 1 em 112 MB), cancelamento, recuperação, relatórios. Limite de 128 MiB no servidor (128 MiB → 200; +1 → 413) e no navegador. Recuperação de job após troca real de contêiner (2×). Benchmark contínuo por ambiente e configuração. CI do laboratório 4/4 |
| **PARTIAL**    | Chrome: o desempenho do motor B não é medível nesta máquina (57–384 s; CPU ~4× mais lenta que o Edge no mesmo laço JS). Memória total do navegador: só por capturas do Gerenciador de Tarefas feitas pelo usuário (instantâneas, não picos)                                                                                                                                 |
| **FAIL**       | nenhum teste funcional. Defeitos encontrados durante a missão e corrigidos: contador de recuperação perdido (`4641c87b`), interface mostrando A "rodando" depois do cancelamento (`860ebd24`), configurações misturadas nos benchmarks (`c853996a`)                                                                                                                         |
| **BLOCKED**    | demos de ~80, ~100, ~120 MB e perto de 128 MiB (não existem demos reais nesses tamanhos); Firefox (não instalado); leitura automática do Gerenciador de Tarefas (roda elevado)                                                                                                                                                                                              |
| **NOT TESTED** | máquina de 8 GB; Safari, macOS, Android, iOS; comparação entre duas versões reais de motor (só existe uma versão de cada)                                                                                                                                                                                                                                                   |
| Melhorou       | robustez da recuperação; benchmarks separados por configuração; a interface não mostra mais estado desatualizado                                                                                                                                                                                                                                                            |
| Piorou         | nada medido                                                                                                                                                                                                                                                                                                                                                                 |
| Otimizações    | `gc.collect`, `fresh` e `reuse` medidos; nenhuma adotada (ganho < 10% ou pior). Sub-worker e COOP/COEP analisados e não prototipados                                                                                                                                                                                                                                        |

Equivalência de resultados **não** significa prontidão para produção. O Browser Parser continua
desligado para jogadores. Nada do laboratório foi publicado na plataforma oficial.

### Produção intacta (verificado às 14:20 UTC)

- deployment de produção `c372485e` (commit `4f7466e`, 2026-11-25) continua SUCCESS e é o mais
  recente do projeto `CS2 Pro Parser Worker`;
- main em `f5e774a0`;
- PRs #604, #612, #619, #625, #629, #630 e #631 abertos, em Draft e sem merge;
- nenhuma variável de produção foi lida nem alterada;
- a janela pública de aceitação **não** foi reaberta.

### Custo

Fatura do workspace no dia 13: uso de US$ 2,28 no início da missão e US$ 2,31 às 14:05 UTC
(+US$ 0,03). A cobrança continua em US$ 5,00 (o mínimo do plano Hobby), com projeção de US$ 5,00.
Nenhuma mudança de plano.

### Revisão independente (somente leitura) e correções

Um revisor separado, que não escreveu o código, leu `git diff ff4e5593..HEAD` e rodou os testes
(55 passaram). Achados e destino:

| Achado                                                                                                                 | Severidade | Destino                                                                                                                                |
| ---------------------------------------------------------------------------------------------------------------------- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| B1: execuções B com falha ficavam sem versão e, no caso só B, sem SHA da demo; a taxa de sucesso por versão nunca caía | importante | corrigido (`74e6c274`): versão inferida do mesmo build (marcada `engineVersionSource`); SHA calculado na página depois da falha; teste |
| M1: NOT_COMPARABLE com os dois motores bem-sucedidos não contava como regressão                                        | menor      | corrigido; teste                                                                                                                       |
| M2: dois hashes ausentes contavam como "mesmos bytes"                                                                  | menor      | corrigido: os dois precisam ser hexadecimais de 64 caracteres e iguais; teste                                                          |
| M3: jobs só enfileirados gastavam a recuperação numa reinicialização                                                   | menor      | corrigido: só `running` volta à fila; teste                                                                                            |
| M4: o JSON do resultado de A era carregado no processo da API só para ler o mapa                                       | menor      | corrigido: o mapa vem da comparação                                                                                                    |
| M5: o Cancelar podia atingir a rodada errada                                                                           | menor      | corrigido: o espaço da execução é criado antes do `POST`                                                                               |
| M6: a espera final podia ficar presa se a API parasse de responder                                                     | menor      | corrigido: para depois de 30 falhas seguidas                                                                                           |
| N1: `environment_id` muda com cada versão do navegador; `compare` lê as 5.000 linhas mais recentes                     | nit        | mantido de propósito: navegadores diferentes são ambientes diferentes. Documentado                                                     |
| N2: a demo pública podia falhar sem aviso; `wasm_sha256` de B é o pin, não um hash medido                              | nit        | aviso de falha corrigido; a origem do pin está documentada                                                                             |
| N3: o texto do evento citado nos documentos é o de um build antigo                                                     | nit        | anotado em `SUSPENSION_AND_RECOVERY.md`                                                                                                |

Verificado limpo pelo revisor:

- as rotas novas passam pelo guarda de token;
- nenhum token aparece em linhas de benchmark, logs ou relatórios;
- os valores interpolados na interface passam por `esc()`;
- sem `labPyGcAfterCall`, o comportamento do browser-official é o mesmo de antes.

Depois das correções:

- 57 testes Python;
- vitest do browser-official 40/40;
- `tsc` e ESLint sem erros;
- CI do laboratório verde em `d3868885`;
- no Edge, pela URL publicada, `66da3560` foi cancelada com a interface final correta, e `f556094c`
  deu EQUIVALENT (A 39,1 s, B 52,0 s).
