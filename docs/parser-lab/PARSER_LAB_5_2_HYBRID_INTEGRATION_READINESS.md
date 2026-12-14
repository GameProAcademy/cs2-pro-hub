# CS2 PRO — Parser Lab 5.2 — Prontidão para a integração híbrida (Browser-first + Server-fallback)

**Nada disto foi implementado no produto.** Este documento e `lab/parser-lab-5-2/hybrid/contracts.ts` (tipos e funções puras, com 5 testes em `tests/hybridContracts.test.ts`) são o insumo da próxima missão, "HYBRID PARSER INTEGRATION 1.0".

- Não foram criados roteador, fallback automático, upload paralelo, tabela nem rota.
- Nenhuma alteração no banco ou no Server Parser.

## 1. Fluxo alvo (para a próxima fase)

1. O usuário escolhe a demo. O sistema calcula o SHA-256 no navegador e verifica a capacidade (`decideBrowserCapability`).
2. **Se não pode iniciar**: o motivo vai para `NotStartedReason`, o run fica `NOT_STARTED` e o servidor processa. O upload oficial continua como hoje.
3. **Se pode**: Worker supervisor + Worker motor (desenho do Lab 5.2, provado em navegador físico) → resultado candidato + fingerprint, gravados localmente.
4. O servidor continua sendo a autoridade:
   - recebe a demo pelo fluxo oficial (TUS, PGMQ, RAW, HOT, CANONICAL, inalterados);
   - em modo shadow, compara o fingerprint dele com o do candidato.
5. Se o navegador falha, é interrompido, estoura limites ou diverge, o servidor é o resultado. **Nunca há dois resultados oficiais:** chave de idempotência por motor (§4).

## 2. Contrato de capacidade

Fonte: `decideBrowserCapability(input)`.

**Entrada:**
- `demoBytes`, `deviceMemoryGiB` (dica), `jsHeapLimitBytes`, `hardwareConcurrency`;
- suporte a Worker, module Worker, Worker aninhado, IndexedDB, WebAssembly e FileReaderSync;
- visibilidade, economia de energia, userAgent.

**Saída:** `{ start, reasons[], estimatedPeakBytes, estimatedWallMs }`.

**Regras, todas medidas:**

| Regra | Base |
|---|---|
| `demoBytes > 128 MiB` → `DEMO_TOO_LARGE` | limite do cliente do produto (inalterado); recusa provada fisicamente |
| recursos ausentes → recusa | a sonda física do Edge 159 tem todos; ver a compatibilidade dos navegadores |
| `deviceMemory·2³⁰ < 2 × pico estimado` → `LOW_MEMORY_HINT` | `deviceMemory` só **recusa**, nunca aceita sozinho; é arredondado e limitado pelo navegador |
| pico estimado = 1,6 GiB + 11,5 × bytes | ajuste conservador das execuções Node do motor 5.2 (ver o relatório de benchmarks) |

## 3. Contrato de execução (independente do motor)

`ExecutionRecord`:
- `run_id`, `user_id`, `demo_sha256`;
- `parser_engine` (`server-demoparser2` | `browser-demoparser2-wasm` | `browser-cs2parser-adapter`), `parser_version`, `contract_version` (= `BROWSER_OFFICIAL_CONTRACT_VERSION` = 1);
- `attempt`, `lease`, `execution_status`, `started_at`, `completed_at`, `failure_reason`;
- `resource_metrics`, `result_digest` (fingerprint, nunca dados), `validation_status`.

**Estados e transições** (`canTransition`):
- QUEUED → RUNNING | CANCELLED | NOT_STARTED
- RUNNING → SUCCEEDED | FAILED | CANCELLED | INTERRUPTED
- INTERRUPTED → RUNNING (nova tentativa, novo lease) | CANCELLED | FAILED
- Os estados finais são finais.

O registro local do laboratório (`RunRecord`, IndexedDB) já tem `attempt`, `lease`, `heartbeatAt`, `progressAt`/`progressSeq`, eventos de ciclo de vida, cancelamento e o resultado. A próxima fase mapeia esse registro para o `ExecutionRecord` do servidor.

## 4. Idempotência

**Chave proposta no 5.1:** `(user_id, demo_sha256, contract_version)`. **Insuficiente:**
- mistura o candidato do navegador com o resultado do servidor da mesma demo, e os dois precisam coexistir para a comparação shadow;
- mistura versões de motor, e o rollback exige separá-las.

**Chave recomendada** (`idempotencyKey`): `(user_id, demo_sha256, contract_version, parser_engine, parser_version[, reprocess_nonce])`.

| Situação | Comportamento |
|---|---|
| Retentativa | mesma chave: devolve o run existente, sem processar de novo |
| Reprocessamento intencional | `reprocess_nonce` explícito, nunca aleatório numa retentativa |
| Execuções concorrentes no navegador | um único `claim` (transação) + lease; provado na unidade, no headless e no físico |
| Recuperação | nova tentativa da **mesma** chave (`attempt + 1`) |
| Servidor reprocessa | chave própria (`parser_engine = server`), nunca colide com a do navegador |
| Comparação | pelas duas chaves do mesmo `(user_id, demo_sha256, contract_version)` |

## 5. Resultado candidato e autoridade

`classifyResults(browser, server)`:

| Situação | Tipo | Autoridade |
|---|---|---|
| Só o navegador terminou | `BROWSER_CANDIDATE` | nenhuma: nunca oficial |
| O servidor terminou | `OFFICIAL` | servidor |
| Ambos, fingerprints iguais | `VALIDATED` | servidor |
| Ambos, diferentes | `DIVERGENT` (registrado) | servidor |
| Nenhum terminou | `INCOMPLETE` | — |

**Comparação por digest:** o fingerprint (`tools/fingerprint.py`, idêntico ao de `browser/page.ts`) cobre as árvores de digest de `parsed`, `prepared_evidence` e `hot`, fora os caminhos de ambiente do `compare.py`.

**Aviso:** um cliente adulterado pode declarar o fingerprint correto. Por isso o servidor tem que recalcular, nunca confiar no valor declarado.

## 6. Validação shadow (estratégia; não implementada)

1. O navegador produz o candidato e o fingerprint.
2. O servidor processa como hoje (autoridade) e calcula o próprio fingerprint.
3. O sistema compara e registra `SHADOW_EQUAL` ou `SHADOW_DIFFERENT`, só com digests e caminhos, sem dados.
4. A autoridade continua no servidor.
5. Só depois de evidência suficiente (volume, mapas, origens FACEIT/GC/Valve, versões de navegador) o dono decide qualquer mudança de política.

**Nenhuma demo privada é enviada a serviço público:** a comparação usa o fluxo oficial de upload, que já existe.

## 7. Matriz de fallback

`FALLBACK_MATRIX` (dados, 18 condições) cobre:
- detectável? como?
- recuperável no navegador?
- ação futura;
- retentativa;
- como evitar duplicidade.

**Resumo:**
- **capacidade** (tamanho, memória, recursos) → servidor, sem retentativa;
- **OOM, motor travado ou mudo, demo corrompida, falha de parse, contrato ou integridade** → servidor;
- **crash do motor, página fechada, interrupção** → uma retentativa no navegador (lease novo), depois servidor;
- **divergência de digest** → só registro (o servidor já é a autoridade);
- **cancelamento do usuário** → nada.

## 8. O que já está pronto e provado vs. o que é só documento

| Peça | Estado |
|---|---|
| Motor do navegador equivalente ao oficial | PROVADO no Node (test60, cache112, ancient329, mirage266, demo362, mirage391 — ver a matriz de equivalência) e **fisicamente** (Edge 159: test60) |
| Supervisor, lease, heartbeat, cancelamento, recuperação | PROVADOS (unidade, headless, físico) |
| Recusa por capacidade (limite 128 MiB) | PROVADA (físico) |
| Tipos de contrato, idempotência, matriz de fallback | código puro com testes; sem integração |
| Roteador, upload, tabela, shadow no servidor | NÃO implementados (fora do escopo, por decisão) |
