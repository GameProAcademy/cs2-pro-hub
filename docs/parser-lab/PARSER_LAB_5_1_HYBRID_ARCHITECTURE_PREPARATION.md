# CS2 PRO — Parser Lab 5.1 — Preparação da arquitetura híbrida Browser + Server

**Somente documentação.** Nada aqui foi implementado:
- nenhum roteamento, nenhum fallback ativado;
- nenhuma mudança no upload, na extensão Chrome, no Worker de produção ou no banco.

O estudo do Server Parser foi feito em leitura, a partir de `origin/lab/server-parser-optimization-1-0` @ `cd4cc8bb0e87` (PR #635, Draft). Nenhum arquivo dessa missão foi alterado.

**Estados usados:** PROVADO (evidência no repositório ou nesta missão) · PROPOSTO (desenho, sem implementação) · HIPÓTESE.

## 1. Documento de arquitetura

### 1.1 O que existe hoje (PROVADO, leitura)

| Camada | Hoje | Referência |
|---|---|---|
| Upload | O navegador calcula o SHA-256 → `createDemoUpload` → TUS (6 MiB) → `enqueueDemoJob` | `src/lib/pipeline/client.ts`, `src/lib/pipeline.functions.ts` (linhas 141, 259) |
| Extensão | Não faz upload; pede a uma aba logada do CS2 PRO que chame `submitDemo` | `extensions/match-importer/core/direct.js`, `src/lib/importer/directImport.ts` |
| Fila | `demo_jobs` → trigger → `pgmq.send` | `supabase/migrations/…demo_parse_recovery_protocol.sql` |
| Server Parser | Worker Railway: claim → download → processo filho (`parser_child`) → HOT + RAW em chunks → `complete` → `processJob` → CANONICAL → Metrics Engine | `services/cs2-demo-parser/*`, `src/lib/pipeline/jobs.server.ts` |
| Browser Parser | Laboratório: Pyodide + código Python oficial + demoparser2 WASM (Lab 4.0) | PR #634, não acessível pela produção |
| Lab 5.1 | Adaptador cs2parser → frames do demoparser2, com o mesmo Python oficial | `lab/parser-lab-5-1/` |

**Ponto de entrada comum:** o contrato que o servidor já recebe do processo filho. O pai monta o HOT e o RAW a partir do JSON do filho, e `processJob` audita esse RAW. Os dois motores de navegador produzem o mesmo resultado do Python oficial; o Lab 5.1 provou EQUIVALENT (0 diferenças) em 2 demos.

### 1.2 Princípios do desenho (PROPOSTO)

1. **O servidor é a autoridade.** O resultado do navegador é um *candidato*: só vira dado da plataforma depois da validação no servidor (§9). Um navegador comprometido não pode gravar métricas.
2. **Um contrato só.** Navegador e servidor entregam o mesmo `ParserContractVersion`. Qualquer diferença de versão manda o job ao servidor.
3. **O servidor sempre pode refazer.** O upload da demo continua acontecendo. O navegador só adianta o resultado. O fallback nunca depende do navegador ter terminado.
4. **Idempotência por demo.** A chave é `(user, demo_sha256, contract_version)`. Um segundo resultado para a mesma chave é descartado ou comparado, nunca somado.
5. **Sem caminho novo de execução sem atestação.** Segue a regra do repositório (AGENTS.md): diagnóstico não vira caminho de execução.

## 2. Fluxo (diagrama)

```mermaid
flowchart TD
  U[Usuário escolhe a demo] --> H[SHA-256 no navegador]
  H --> CAP{BrowserParserCapability}
  CAP -- incapaz / versão diferente --> UP[Upload TUS + enqueueDemoJob]
  CAP -- capaz --> PAR[Upload TUS em paralelo]
  CAP -- capaz --> BW[Worker do navegador: cs2parser + adaptador + Python oficial]
  BW -- sucesso --> SUB[Envia BrowserParserResult + atestação]
  BW -- falha recuperável --> RETRY[Nova tentativa local, 1x]
  BW -- falha definitiva / cancelamento --> UP
  PAR --> Q[demo_jobs + PGMQ]
  SUB --> V{Validação no servidor}
  V -- aceito --> C[processJob: HOT → CANONICAL → Metrics]
  V -- rejeitado --> Q
  Q --> SP[Server Parser]
  SP --> C
  C --> P[Plataforma]
```

## 3. Diagrama de estados (por job)

```mermaid
stateDiagram-v2
  [*] --> created
  created --> browser_running: capacidade OK
  created --> server_queued: sem capacidade
  browser_running --> browser_submitted: resultado + atestação
  browser_running --> browser_interrupted: aba fechada / descartada / sem heartbeat
  browser_interrupted --> browser_running: usuário reinicia (nova tentativa)
  browser_interrupted --> server_queued: tentativas esgotadas
  browser_running --> server_queued: falha definitiva
  browser_running --> cancelled: usuário cancela
  browser_submitted --> validating
  validating --> accepted
  validating --> server_queued: rejeitado
  server_queued --> server_running
  server_running --> accepted
  server_running --> failed
  accepted --> [*]
  failed --> [*]
  cancelled --> [*]
```

As transições do lado do navegador já existem no módulo de laboratório `lab/parser-lab-5-1/lifecycle/` (queued, running, done, failed, cancelled, interrupted), persistidas em IndexedDB pelo próprio Worker.

## 4. Matriz de seleção (PROPOSTO)

| Condição medida no navegador | Motor |
|---|---|
| Navegador sem Worker de módulo, sem WebAssembly ou sem IndexedDB | Servidor |
| `navigator.deviceMemory` < 4 GiB (quando exposto) ou demo maior que o teto do cliente (hoje 128 MiB, que não muda) | Servidor |
| Versão do contrato do pacote do navegador ≠ versão do servidor | Servidor |
| Bandeira de experimento do usuário desligada | Servidor |
| Tudo acima ok | Navegador, com upload em paralelo |

O pico de memória medido do motor E no Node foi de 2,1–2,9 GiB de RSS do processo (inclui Pyodide). O teto real no navegador **não foi medido** nesta missão (§ benchmark). Por isso o limite acima é provisório.

## 5. Matriz de fallback

| Situação | Tipo | Ação |
|---|---|---|
| Erro de rede ao enviar o resultado | recuperável | reenviar (idempotente) |
| Aba oculta, timers atrasados | não é falha | continuar; o heartbeat tolera 15 s |
| Aba descartada / fechada / navegador fechado | recuperável | o run fica `interrupted`; ao reabrir, o usuário escolhe reiniciar; o servidor já tem o upload |
| OOM / Worker encerrado | definitiva para esse aparelho | servidor; marcar o aparelho como incapaz por um período |
| Erro de integridade do adaptador (`hook-integrity-mismatch`) | definitiva | servidor |
| Chamada do contrato não reproduzida pelo adaptador (erro explícito) | definitiva | servidor |
| Demo corrompida / truncada | definitiva | servidor (que dará a falha oficial) |
| Usuário cancela | cancelamento | não enviar nada; o job do servidor segue só se o upload já tiver sido pedido |
| Validação no servidor rejeita | definitiva | servidor |

## 6. Contratos conceituais (PROPOSTO, sem código de produção)

```ts
type ParserContractVersion = string; // ex.: "hot-v<schema>+canonical-v<schema>+parser-<git sha>"

interface BrowserParserCapability {
  contractVersion: ParserContractVersion;
  engine: "lab4-demoparser2-wasm" | "lab5-cs2parser-adapter";
  engineRevision: string;            // sha do pacote do navegador
  moduleWorker: boolean; wasm: boolean; indexedDb: boolean; webLocks: boolean;
  deviceMemoryGiB: number | null;
  maxDemoBytes: number;              // 128 MiB hoje
}
interface BrowserParserRequest { runId: string; demoSha256: string; demoBytes: number; contractVersion: ParserContractVersion }
interface BrowserParserResult {
  runId: string; demoSha256: string; contractVersion: ParserContractVersion;
  hot: unknown;                      // o mesmo objeto que o pai monta no servidor
  hotSha256: string;
  attestation: ParserResultAttestation;
  timings: Record<string, number>;
}
interface ParserResultAttestation {
  engine: string; engineRevision: string; adapterIntegrity: Record<string, unknown>;
  pythonSourcesSha256: string;       // código oficial empacotado
  // Não prova nada sozinho: o navegador controla tudo o que envia (§9).
}
interface ServerParserRequest { jobId: string; demoSha256: string; contractVersion: ParserContractVersion }
interface ServerParserResult { jobId: string; hotSha256: string; rawManifestSha256: string; parserRevision: string }
type ParserExecutionStatus = "created" | "browser_running" | "browser_interrupted" | "browser_submitted" | "validating" | "accepted" | "server_queued" | "server_running" | "failed" | "cancelled";
type ParserFallbackReason = "capability" | "contract_version" | "oom" | "integrity" | "not_reproduced" | "corrupt_demo" | "validation_rejected" | "interrupted_exhausted" | "user_cancel";
```

## 7. Idempotência e deduplicação

- Chave: `(user_id, demo_sha256, contract_version)`.
- O navegador consulta o run aberto da mesma demo antes de começar (`RunStore.findOpenByDemo`, já testado no laboratório).
- O servidor aceita no máximo um resultado aceito por chave.
- Se os dois motores terminarem, o resultado aceito primeiro vale. O segundo é **comparado** (hash do HOT), e a diferença vira alerta de equivalência, nunca uma segunda partida.

## 8. Recuperação

- **Navegador:** o Worker grava claim, heartbeat, progresso, resultado e erro no IndexedDB. A página relê o registro e não depende de uma mensagem única.
  - Run sem heartbeat por mais de 15 s → `interrupted`.
  - Nunca é retomado em silêncio: uma nova tentativa recomeça do zero, com `attempt + 1`.
- **Servidor:** inalterado (protocolo de recuperação do PGMQ já existente).

## 9. Política de validação (a parte de segurança)

O resultado do navegador **não é confiável**: o usuário controla o código que roda na própria máquina. A atestação não muda isso. Opções, em ordem de força:

| Opção | O que garante | Custo |
|---|---|---|
| V1. Reprocessar no servidor e comparar o hash do HOT | equivalência total; detecta adulteração | o servidor continua fazendo todo o trabalho (o ganho é só de latência para o usuário) |
| V2. Reprocessar por amostragem (ex.: 1 em N) + verificações baratas em todos | detecta adulteração em massa, não um caso isolado | aceita risco residual |
| V3. Verificações estruturais (schema, limites, coerência entre seções do HOT, SHA-256 da demo enviada = do upload) | barra lixo e erros, não fraude bem feita | barato |

**Recomendação (PROPOSTO):** começar com V1 em sombra, isto é, servidor sempre e navegador só comparado, até acumular evidência de equivalência em produção. Só depois discutir V2. Sem V1 ou V2, o navegador não deve alimentar métricas competitivas.

## 10. Plano de migração (fases, todas com autorização própria)

1. **Sombra local:** o motor do navegador roda e só registra o hash do HOT no laboratório.
2. **Sombra com envio:** o navegador envia o hash e o servidor compara com o seu. Sem efeito para o usuário.
3. **Prévia para o usuário:** mostrar o resultado do navegador como "prévia", substituído pelo do servidor.
4. **Aceite com validação V1/V2.**

Cada fase exige autorização do dono e um gate próprio. Nenhuma foi iniciada.

## 11. Plano de rollback

- **Fases 1–3:** desligar a bandeira do experimento; o servidor segue como sempre (ele nunca deixou de processar).
- **Fase 4:** desligar o aceite; os jobs pendentes caem em `server_queued`. Nenhuma migração de dados é necessária, porque o resultado aceito tem a mesma forma do resultado do servidor.

## 12. Dependências

- `cs2parser` 3.1.1 (MPL-2.0).
  - O adaptador depende de detalhes internos dessa versão: o nome do chunk `replayKeys-Bg_Q5SFA.mjs`, a leitura de `_listenerEpoch` no início de `parsePacket` e a escrita direta em `reader.entities`.
  - Qualquer atualização exige repetir a cadeia de equivalência.
- Pyodide 314.0.8, pandas/numpy da imagem de laboratório.
- Fonte do demoparser2 0.42.2 (fork P11) como especificação das regras portadas.
- Server Parser: nenhuma dependência nova. A ponte de validação seria nova (§9).

## 13. Sequência de implementação sugerida (para uma missão futura)

1. Versão de navegador do adaptador (hoje ele roda só no Node: lê o arquivo com `node:fs`).
   - Bundle de laboratório.
   - Medição física em Chrome e Edge.
2. Contrato `ParserContractVersion` comum e cálculo do hash do HOT nos dois lados.
3. Endpoint de sombra (fase 2) atrás de bandeira, com testes.
4. Seleção de motor (§4) e fallback (§5) no cliente, atrás de bandeira.
5. Validação V1 no servidor.
6. Gate de equivalência em produção (sombra) antes de qualquer aceite.
