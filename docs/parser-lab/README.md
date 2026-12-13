# CS2 PRO PARSER LAB 1.0

Laboratório **independente, experimental e descartável** para executar e comparar duas
implementações do parser de demos CS2. Não substitui, não altera e não alimenta o parser oficial
de produção. A decisão arquitetural (substituir / manter Railway otimizado / híbrido) continua
sendo do proprietário, depois dos testes.

- Código: `lab/parser-lab/` na branch `lab/parser-lab-1-0` (partindo do PR #630, `98e7f6bc`).
- Railway: projeto **`cs2-pro-parser-lab`** (`6499df1e-…`), ambiente `lab`, serviço `parser-lab`
  (`88c937cd-…`), volume `parser-lab-data` (2 GB, `/data`).
- URL: `https://parser-lab-lab.up.railway.app` (API protegida por token; página de aceitação
  pública só quando a janela de aceitação estiver aberta, ver abaixo).
- Inventário da Fase 0: [`PHASE0_INVENTORY.md`](PHASE0_INVENTORY.md).
- Evidências de instalação e validação: [`PARSER_LAB_ACCEPTANCE_REPORT.md`](PARSER_LAB_ACCEPTANCE_REPORT.md).

## Arquitetura

```mermaid
flowchart LR
  subgraph Operador["Navegador do operador (não é o Railway)"]
    UI["Frontend CS2 PRO PARSER LAB<br/>painel · upload · comparação · histórico"]
    B["Motor B — BROWSER ENGINE<br/>Web Worker + Pyodide 314.0.8 + demoparser2 0.42.2 WASM (PR #630)"]
    UI --> B
  end
  subgraph Lab["Railway: projeto cs2-pro-parser-lab (isolado)"]
    API["parser-lab (FastAPI)<br/>API + fila + histórico"]
    Q["Fila do motor A<br/>(SQLite, concorrência 1)"]
    A["Motor A — OFFICIAL ENGINE CLONE<br/>services/cs2-demo-parser @ 4f7466ec<br/>python:3.12-slim@sha256:191083cd… (3.12.16)"]
    C["Comparador<br/>RAW/HOT (árvores de digests + HOT completo)<br/>cadeia oficial: CANONICAL · integridade · métricas"]
    V[("Volume /data<br/>SQLite · demos temporárias · resultados · relatórios")]
    API --> Q --> A --> V
    API --> C --> V
  end
  UI -- "demo (só para o motor A), token" --> API
  B -- "resultado do motor B (gzip)" --> API
  Prod["Produção: cs2-demo-parser, Supabase/Lovable, PGMQ, Storage"]
  Lab -. "nenhuma credencial, nenhuma rota, nenhum acesso" .- Prod
```

Um único serviço Railway executa API, fila, motor A, comparador e frontend. A separação em quatro
serviços (`api`, `worker`, `frontend`, `comparator`) multiplicaria o custo ocioso sem ganho de
isolamento em relação à produção (que fica em outro projeto). Os componentes são módulos
separados dentro do serviço (`server/app.py`, `server/worker.py`, `engine_a/`, `server/comparator.py`,
`comparator/chain.ts`, `frontend/`).

### Motor A — OFFICIAL ENGINE CLONE

- Os 17 módulos de runtime da imagem oficial e o `requirements.txt`, copiados **byte a byte** do
  commit `4f7466ec` (o commit do deployment de produção `c372485e`), em `engine_a/official/`.
  `engine_a/MANIFEST.json` registra o commit de origem, o deployment, o SHA-256 de cada arquivo,
  a versão do Python, os pacotes e a identidade do clone (`cloneDigest`).
- Mesma imagem base e mesmos 30 pacotes resolvidos em produção (`requirements.lock.txt`, instalado
  com `--no-deps`).
- Mesmo caminho de execução: `parse_demo_file_isolated` (processo filho oficial, ida e volta em
  JSON) → payload → `prepare_evidence` → `build_hot_payload` (`engine_a/run_engine_a.py`).
- Identidade própria: `revision = parser-lab:official-clone:<cloneDigest[:16]>`,
  `build_revision = parser-lab:<commit do lab>`. Nunca é uma revisão de produção: o gate de
  produção do app a recusa (`PARSER_IDENTITY_MISMATCH`).

### Motor B — BROWSER ENGINE

- O Browser Parser experimental de #629/#630, no navegador de quem opera o laboratório, com Web
  Worker, WASM, verificação SHA-256 de todos os artefatos, orçamento de memória, teto do heap
  Python, cancelamento e o limite oficial de **128 MiB** (não alterado).
- O bundle do laboratório é o único lugar em que o motor está ligado (modo desenvolvimento, flag
  `lab`); a recusa incondicional em build de produção continua no código.
- O resultado vai apenas para a API do laboratório. Nenhuma admissão, nenhuma persistência em
  produção.

### Comparador

1. Documento completo de cada motor: árvores de digests (profundidade 4) do parse e da evidência
   RAW, e o HOT completo. Comparação exata e sensível a tipo, caminho por caminho.
2. Classificação de **todas** as diferenças: `identity` (campos que nomeiam o motor),
   `environment` (caminho de instalação do demoparser2 e digests calculados sobre ele) e
   `gameplay` (todo o resto). Nenhuma diferença é descartada.
3. Cadeia oficial do app em cada HOT (`comparator/chain.ts` → `runOfficialChain`): gate de
   produção (deve recusar) e gate de contrato; digests do CANONICAL (match, rounds, eventos), da
   integridade e das métricas, e métricas por jogador pseudonimizado.
4. Resumos por domínio: jogadores (contagem, lados, hash das identidades), K/D/HS/dano/flashes por
   jogador, rounds e vencedores, eventos, armas, granadas, qualidade, avisos, mapa.
5. Vereditos: `EQUIVALENT`, `DIFFERENT`, `INCOMPLETE`, `FAILED`, `NOT_COMPARABLE`.
6. Relatórios: JSON e Markdown por execução, com SHA-256 da demo, identidade de cada motor,
   tempos, pico de memória e onde ele foi medido. Jogadores aparecem só como pseudônimos
   (`P-` + SHA-256 com sal da demo).

## Recursos e custos

| Recurso                  | Configuração                                                        | Custo                                                                           |
| ------------------------ | ------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Projeto Railway          | `cs2-pro-parser-lab`, plano Hobby existente                         | sem taxa adicional (a assinatura de US$ 5 já existe)                            |
| Serviço `parser-lab`     | limite 2 vCPU / 4 GB, 1 réplica, **serverless (dorme sem tráfego)** | US$ 20/vCPU-mês e US$ 10/GB-mês **só enquanto acordado** (cobrança por segundo) |
| Volume `parser-lab-data` | 2 GB em `/data`                                                     | cobrado por GB/minuto (preço na página de preços do Railway)                    |
| Banco, fila, Storage     | SQLite e arquivos no volume                                         | US$ 0                                                                           |
| Egress                   | relatórios e páginas                                                | US$ 0,05/GB                                                                     |

Estimativa por execução (demo de 60 MB, motor A ≈ 40 s, ≈ 1 GB, ≈ 1 vCPU): menos de US$ 0,001.
O consumo do laboratório entra nos US$ 5 de uso incluídos no Hobby; com o uso registrado no
período (≈ US$ 2,5 projetados), sobra margem. **Não há limite de uso configurado na conta**:
configurar um limite afetaria também a produção (mesmo workspace), por isso não foi feito.
Custos reais medidos: ver o relatório de aceitação.

## Variáveis (sem valores)

| Variável                       | Uso                                                                                                             |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| `LAB_ACCESS_TOKEN`             | token do laboratório (obrigatório; sem ele o serviço não sobe). Gerado para o lab; não é credencial de produção |
| `RAILWAY_DOCKERFILE_PATH`      | `lab/parser-lab/Dockerfile`                                                                                     |
| `PORT`                         | `8080`                                                                                                          |
| `LAB_DATA_DIR`                 | `/data`                                                                                                         |
| `LAB_ENGINE_A_CONCURRENCY`     | `1` (máx. 2)                                                                                                    |
| `LAB_ENGINE_A_TIMEOUT_SECONDS` | `900`                                                                                                           |
| `LAB_DEMO_RETENTION_HOURS`     | `24` (a demo é apagada logo após o motor A; este é o teto)                                                      |
| `LAB_RESULT_RETENTION_DAYS`    | `7`                                                                                                             |
| `LAB_CHILD_MEMORY_BYTES`       | opcional; produção não define (sem teto no processo filho)                                                      |
| `LAB_ACCEPTANCE_UNTIL`         | opcional, epoch: abre a janela pública de aceitação (desligada por padrão)                                      |
| `LAB_SELFTEST`                 | `0` desliga o autoteste de implantação                                                                          |

Nenhuma variável de produção existe no laboratório (verificado pelo próprio serviço).

## Operação

- **Acessar**: abrir a URL, informar o token (Railway → projeto `cs2-pro-parser-lab` → serviço
  `parser-lab` → Variables → `LAB_ACCESS_TOKEN`).
- **Processar uma demo**: aba "Processar demo" → escolher o arquivo (≤ 128 MiB) → motor A, motor
  B ou ambos → Iniciar. Cancelar mata o grupo de processos do motor A e aborta o Worker do motor B.
- **Comparar**: escolher "Ambos". A comparação roda sozinha quando os dois motores terminam; o
  veredito, as diferenças por classe, os domínios, a cadeia oficial e as métricas lado a lado
  aparecem na execução; relatórios JSON e Markdown para baixar.
- **Interpretar**: `EQUIVALENT` = 0 diferenças de gameplay em RAW/HOT **e** CANONICAL/integridade/
  métricas iguais. Diferenças `identity`/`environment` são esperadas e listadas.
  `INCOMPLETE` = falta o resultado de um motor ou a cadeia oficial não rodou (nunca é equivalência).
  `NOT_COMPARABLE` = os dois falharam (`sameFailure` diz se com a mesma classe de erro).
- **Medidas**: o motor A é medido no servidor (Railway: tempo, CPU, pico de RSS do grupo de
  processos). O motor B é medido no navegador do operador (tempo, heap Python + maior instância
  WASM). São máquinas diferentes: os números não são comparáveis entre si como se fossem a mesma
  métrica.
- **Iniciar/parar**: o serviço dorme sozinho sem tráfego e acorda na próxima requisição. Para
  parar de vez: remover o domínio ou o serviço (abaixo).
- **Autoteste**: a cada commit implantado, o serviço roda uma vez a auditoria de isolamento e o
  motor A na demo pública de teste do demoparser (completa e truncada) e registra o resultado no
  log (`PARSER_LAB_SELFTEST`).

## Reconstruir do zero

1. Criar um projeto Railway (`cs2-pro-parser-lab`), um serviço vazio e um volume em `/data`.
2. Definir `LAB_ACCESS_TOKEN` (novo, aleatório), `RAILWAY_DOCKERFILE_PATH=lab/parser-lab/Dockerfile`,
   `PORT=8080`.
3. Healthcheck `/api/health`, serverless ligado, limites 2 vCPU / 4 GB.
4. Conectar o repositório `GameProAcademy/cs2-pro-hub`, branch `lab/parser-lab-1-0`, e gerar um
   domínio para a porta 8080.
5. O build verifica, e falha se não bater: manifesto do clone (`make_manifest.py --check`),
   SHA-256 de todos os artefatos do navegador (`verify_frontend_assets.py`), versões dos pacotes.

Local (desenvolvimento): `LAB_DATA_DIR=/tmp/lab LAB_ACCESS_TOKEN=… python -m uvicorn app:app
--app-dir lab/parser-lab/server`, com o frontend gerado por `vite build --config
lab/parser-lab/frontend/vite.config.mjs` e a cadeia por `node lab/parser-lab/comparator/build.mjs`.

## Remover com segurança

Excluir o projeto Railway `cs2-pro-parser-lab` (remove serviço, volume, domínio e todos os dados
do laboratório). A produção fica em outro projeto e não depende de nada daqui. No GitHub: fechar
o PR Draft do laboratório e apagar a branch `lab/parser-lab-1-0`.

## Limitações conhecidas

- O motor B só existe no navegador; o servidor não mede o consumo do navegador, recebe o que o
  navegador relata (heap Python + maior instância WASM: um limite inferior).
- O motor A não reproduz download do Storage, fila PGMQ, bridge H3E91 nem gravação de RAW/HOT/
  CANONICAL: são recursos de produção, fora do laboratório por isolamento.
- No modo serverless o serviço dorme após cerca de 10 min sem tráfego de saída; uma execução muito
  longa do motor A sem nenhuma requisição de saída poderia, em tese, ser interrompida (não
  observado; as demos ≤ 128 MiB levam poucos minutos).
- Upload direto da demo pelo navegador para o Railway: limites de tempo do proxy do Railway não
  foram medidos com 128 MiB em conexões lentas.
- Navegadores: comprovado no Chrome 158 (Linux, laboratório) e no Chromium 156 embutido no app
  Claude desktop em Windows (aceitação pela URL publicada). Firefox, Edge, Safari, macOS e
  celulares: não testados.

## Relação com os PRs

| PR                | Relação                                                                                                |
| ----------------- | ------------------------------------------------------------------------------------------------------ |
| #604, #612        | base do motor B (artefato WASM 0.42.2, admissão, Worker), incluída via #629/#630                       |
| #629, #630        | o motor B do laboratório é exatamente o código de #630 (`98e7f6bc`)                                    |
| #619, #625        | sem relação (backup/recuperação de produção); não tocados                                              |
| PR do laboratório | Draft, escopo só `lab/parser-lab/`, `docs/parser-lab/` e o workflow `parser-lab.yml`; não é para merge |
