# CS2 PRO — Server Parser Lab 1.1 — Fase 3: ingestão e integração

Somente leitura. Nenhum fluxo foi alterado. As referências são ao código de `main` `f5e774a0` (idêntico ao `services/cs2-demo-parser` de `4f7466ec`).

## Fluxo completo (A → K)

| Etapa                        | O que acontece                                                                                                                                                                                                                                                                                          | Código                                                                                                                                  |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| **A. Upload normal**         | O navegador calcula o SHA-256, chama `createDemoUpload`, envia o arquivo por TUS e chama `enqueueDemoJob`                                                                                                                                                                                               | `src/lib/pipeline/client.ts` (`submitDemo`), `src/lib/pipeline.functions.ts` (`createDemoUpload` linha 141, `enqueueDemoJob` linha 259) |
| **B. Extensão Chrome**       | A extensão **não faz upload** e não vê credenciais. Ela pede a uma aba aberta e logada do CS2 PRO que importe as chaves escolhidas; a página usa o mesmo `submitDemo`                                                                                                                                   | `extensions/match-importer/core/direct.js` (cabeçalho), `src/lib/importer/directImport.ts` (linha 10)                                   |
| **C. TUS e Storage**         | Upload retomável em pedaços de 6 MiB, direto no host de Storage do Supabase                                                                                                                                                                                                                             | `src/lib/pipeline/resumableUpload.ts`                                                                                                   |
| **D. Criação do job**        | `enqueueDemoJob` confere o magic da demo e chama a RPC `enqueue_demo_job`, que cria a linha em `demo_jobs`                                                                                                                                                                                              | `pipeline.functions.ts` linhas 300–330                                                                                                  |
| **E. PGMQ**                  | O trigger `demo_jobs_dispatch_to_pgmq` (BEFORE INSERT OR UPDATE) chama `dispatch_demo_parse_message()`, que faz `pgmq.send`                                                                                                                                                                             | `supabase/migrations/20260914085238_…sql` linha 78; versão vigente em `20261011120000_demo_parse_recovery_protocol.sql`                 |
| **F. Worker Railway**        | Laço serial: `claim` → download (HTTPS, SHA-256, teto de bytes) → parse → RAW em chunks → `complete`. A ponte autenticada é `/api/public/pipeline-worker/$action` (`claim`, `heartbeat`, `raw-*`, `complete`, `fail`, `reconcile`), sobre as RPCs `claim_/heartbeat_/finalize_/fail_demo_parse_message` | `services/cs2-demo-parser/worker.py`, `src/routes/api/public/pipeline-worker.$action.ts`, `src/lib/pipeline/durableBridge.server.ts`    |
| **G. Processo filho**        | `parser_isolated` abre `python -m parser_child`, com timeout, limite de memória opcional e morte junto com o pai; o filho escreve `{"ok": true, "result": …}` num arquivo temporário                                                                                                                    | `parser_isolated.py`, `parser_child.py`                                                                                                 |
| **H. Retorno ao pai**        | O pai lê o arquivo com `json.loads` (ver `SERVER_PARSER_LAB_1_1_PARENT_PROCESS.md`)                                                                                                                                                                                                                     | `parser_isolated.py`                                                                                                                    |
| **I. RAW / HOT / CANONICAL** | O pai monta o HOT (até 8 MiB) e grava o RAW em chunks no Storage pela ponte. Em `complete`, o servidor web roda `processJob`: auditoria do RAW, `hotToRawParserOutput`, normalização e bundle CANONICAL                                                                                                 | `hot_payload.py`, `raw_artifact.py`, `src/lib/pipeline/jobs.server.ts` (linhas 590–700)                                                 |
| **J. Metrics Engine**        | `computeMetrics` sobre a partida normalizada, depois `persist_demo_projection`                                                                                                                                                                                                                          | `jobs.server.ts` (linha 36), `src/lib/pipeline/persistence.server.ts`                                                                   |
| **K. Plataforma**            | O usuário vê o job (`getDemoJobStatus` / `listMyDemoJobs`) e a partida projetada. `parserCurrent` compara a revisão do parser do job com a revisão fixada                                                                                                                                               | `pipeline.functions.ts` (linhas 382 e 577)                                                                                              |

**Onde o motor B entra:** **somente em G.** Ele troca o código dentro do processo filho. A saída do filho é idêntica byte a byte, então H, I, J e K recebem os mesmos bytes.

## Respostas às 10 perguntas

**1. O motor B pode substituir o processo filho sem mudar os contratos?**

Sim, nas versões comprovadas de demoparser2, pandas e numpy.

- O contrato entre filho e pai é o arquivo JSON, e ele é idêntico em 28/28 demos.
- `parser_isolated.py`, `app.py`, `worker.py`, `hot_payload.py` e `raw_artifact.py` não mudam.
- O HOT, o RAW e o que o servidor web recebe dependem só desse arquivo.

Ressalva: se o build trouxer outras versões das dependências, B continua correto (a trava fecha), mas perde a maior parte do ganho.

**2. Quais arquivos de produção precisariam ser alterados?**

| Arquivo                                                                                                                 | Mudança                                                                     | Por quê                                                                                     |
| ----------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `services/cs2-demo-parser/parser.py`, `parser_child.py`, `forensic_audit.py`, `raw_evidence.py`                         | trocar pelo conteúdo de `engine_b`                                          | o próprio motor B                                                                           |
| `services/cs2-demo-parser/Dockerfile` + um arquivo de lock com hashes no diretório do serviço                           | instalar com `pip install --no-deps --require-hashes -r <lock>`             | sem lock, um build hoje traz pandas 3.1.2 (achado do Lab 1.1)                               |
| `services/cs2-demo-parser/tests/`                                                                                       | levar os testes de B (escrita em stream, digest, registros, falhas do lote) | regressão na CI                                                                             |
| `src/lib/pipeline/parser/adapter.ts` (`DEPLOYED_WORKER_REVISION`), ou a variável `DEMO_PARSER_EXPECTED_REVISION` no app | nova revisão `git:<commit>`                                                 | o app fixa a revisão do worker                                                              |
| Railway: variável `PARSER_REVISION` do serviço                                                                          | nova revisão                                                                | em produção, o worker só aceita `git:<40 hex>`, e `/version` compara com o commit da imagem |
| `scripts/parser_runtime_attestation.py` (`COMMIT`, `BUILD_COMMIT`)                                                      | novos commits                                                               | a atestação manual de runtime confere esses valores                                         |

**3. Quais alterações são realmente indispensáveis?**

- **Indispensáveis:**
  - os 4 arquivos do motor;
  - o build com lock;
  - a revisão fixada no app;
  - a variável `PARSER_REVISION` no Railway.
- **Fortemente recomendados:**
  - os testes;
  - a atualização da atestação.

**4. O upload normal precisa de mudança?** Não. Ele termina em D e E, antes do worker.

**5. A extensão Chrome precisa de mudança?** Não. Ela delega ao mesmo `submitDemo` da página.

**6. Há riscos de incompatibilidade com jobs antigos?**

Sim, e não vêm do motor B, mas da **troca de revisão** que toda versão nova do worker exige:

- **Jobs já processados por `4f7466ec`:** passam a aparecer com `parserCurrent = false` (`parserUpgradeRequired`), e a plataforma oferece reprocessar.
- **Reprocessar um job antigo no mesmo job** falharia com "RAW manifest mismatch". É o defeito D24, documentado em `src/lib/pipeline/parserUpgrade.ts`. Por isso a plataforma cria **uma nova tentativa**.

Como a saída de B é idêntica, esses reprocessamentos não mudariam nenhum dado, mas gastariam processamento. É uma decisão de produto: aceitar o aviso de "parser antigo" ou tratar `4f7466ec` e o novo commit como equivalentes. A segunda opção mexe em código do app e está fora desta missão.

**7. Como comparar A e B sem misturar resultados?**

- Nunca usar a mesma linha de `demo_jobs` ou a mesma fila.
- Na homologação, os dois motores rodam num serviço isolado, **sem a ponte de produção**, sobre a mesma demo. A comparação é do arquivo do filho, e do HOT e do manifesto RAW gerados localmente pelo pai, com o SHA-256 da demo conferido.
- Cada resultado é rotulado com motor, commit e horário.

**8. Como impedir que o laboratório contamine a produção?**

- O serviço de homologação **não recebe** as variáveis da ponte (`PIPELINE_*`, token do worker), as chaves do Supabase nem o acesso ao Storage de produção. Sem elas, o laço de consumo não consegue fazer `claim`.
- O serviço fica em outro projeto Railway (o projeto de laboratório já existe).
- As demos entram por arquivo, com SHA conferido. Nunca por URL assinada de produção.

**9. Como fazer rollback sem perder jobs?**

- Um job em andamento durante a troca é recuperado pelo próprio protocolo da fila:
  - a mensagem fica invisível só até o visibility timeout;
  - sem `finalize`, volta para a fila;
  - existe `recover_stale_demo_jobs` / `reconcile_demo_parse_queue`.
- O procedimento está em `SERVER_PARSER_LAB_1_1_ROLLBACK.md`.

**10. Como provar que o parser executado é o código esperado?**

Três evidências independentes:

- **(a) `/version`:** `build.commit` gravado **dentro da imagem** no build, e `declared_revision_matches = true` contra `PARSER_REVISION`.
- **(b) Ledger H3E91:** cada execução registra a revisão do parser.
- **(c) Atestação manual:** `parser-runtime-attestation.yml`, a partir de `main`.

Para o motor B, acrescentar um marcador **sem efeito na saída**: o SHA-256 dos 4 arquivos do motor, registrado no relatório de deploy e conferido contra a árvore do commit.

## Correção de um texto antigo

`SERVER_PARSER_LAB_1_INGESTION.md` (Lab 1.0) diz que o upload e a extensão "chegam ao mesmo job". O Lab 1.1 confirmou isso no código, com um detalhe: a extensão nem chega a enviar o arquivo; quem envia é a página do CS2 PRO.
