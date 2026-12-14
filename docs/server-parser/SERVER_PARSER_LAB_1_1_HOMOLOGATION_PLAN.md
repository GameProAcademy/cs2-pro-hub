# CS2 PRO — Server Parser Lab 1.1 — Fases 5 e 6: plano de homologação em 8 vCPU e custos

**Nada deste plano foi criado.** Nenhum serviço, variável, volume ou deploy no Railway. Executá-lo exige **autorização explícita do dono**, porque gera custo e porque usa, ou não, as demos privadas.

## 1. Objetivo

Medir A × B na configuração de produção (8 vCPU / 8 GB, a mesma imagem base, o mesmo lock de dependências), com ordem alternada e várias rodadas, e completar a matriz de testes que o laboratório de 2 vCPU não cobre.

## 2. Configuração do serviço temporário

| Item               | Valor                                                                                                                                                                                                                                                                                                                                         |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Projeto / ambiente | `cs2-pro-parser-lab` / `lab` (já existe). **Novo serviço** `parser-homolog`. Não reutilizar `parser-lab`, que hoje serve outra frente: branch `lab/parser-lab-4-0`, deploy de 2026-12-14 00:00                                                                                                                                                |
| CPU / RAM          | `limitOverride`: **8 vCPU, 8.000.000.000 bytes**, igual a `cs2-demo-parser`                                                                                                                                                                                                                                                                   |
| Réplicas / região  | 1 réplica, `sfo` (região da produção)                                                                                                                                                                                                                                                                                                         |
| Volume             | 1 volume temporário de **10 GB** em `/data`, para as demos e os resultados numéricos                                                                                                                                                                                                                                                          |
| Imagem             | Dockerfile de laboratório (`lab/server-parser/homolog/Dockerfile`, a escrever depois da autorização): `FROM python:3.12-slim` com o mesmo digest de base da produção (registrado no PR #619) e `pip install --no-deps --require-hashes -r worker-4f7466ec.requirements.lock.txt` (30 pacotes: demoparser2 0.42.2, pandas 3.1.1, numpy 2.5.5…) |
| Código na imagem   | `lab/server-parser/engine_a`, `engine_b` e `tools/` (`run_engine`, `bench`, `parent_probe`, `concurrency`, `resilience`, `verify_records`). Nada de `services/` nem do app                                                                                                                                                                    |
| Processo           | Um pequeno servidor HTTP só com biblioteca padrão (sem dependência nova) que recebe demos e dispara rodadas                                                                                                                                                                                                                                   |
| Sono               | `sleepApplication: true`, como `parser-lab`                                                                                                                                                                                                                                                                                                   |

### Variáveis (todas novas, só do serviço temporário)

| Variável            | Conteúdo                                                                                                                       |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `HOMOLOG_TOKEN`     | segredo aleatório gerado na criação, guardado só no Railway. Não é pedido ao dono e não vai para o chat nem para o repositório |
| `HOMOLOG_DATA_DIR`  | `/data`                                                                                                                        |
| `HOMOLOG_MAX_HOURS` | `4`: o servidor recusa novas rodadas depois disso                                                                              |
| `PORT`              | porta do servidor                                                                                                              |

**Explicitamente proibidas no serviço:**

- qualquer variável da ponte do worker;
- chaves do Supabase / Lovable Cloud;
- acesso ao Storage de produção;
- `PARSER_REVISION` de produção.

Sem elas, o código não consegue fazer `claim` nem gravar nada na produção.

### Endpoints (todos com `Authorization: Bearer <HOMOLOG_TOKEN>`, comparação em tempo constante)

| Método | Rota          | Função                                                                                                 |
| ------ | ------------- | ------------------------------------------------------------------------------------------------------ |
| GET    | `/health`     | sem token; só `ok`                                                                                     |
| PUT    | `/demos/{id}` | recebe a demo em stream, com cabeçalho `x-sha256`; aborta se o hash não bater; guarda em `/data/demos` |
| POST   | `/runs`       | inicia uma rodada (motores, demos, número de rodadas, ordem alternada)                                 |
| GET    | `/runs/{id}`  | só **números**: tempos, CPU, memória, SHA-256 das saídas, do HOT e dos chunks. Nunca o conteúdo        |
| DELETE | `/demos`      | apaga todas as demos do volume                                                                         |

## 3. Demos: decisão do dono

As 27 demos privadas não podem ir para CI nem para serviços públicos. O Railway é um serviço externo; o serviço seria privado ao dono, com token, num volume que se apaga no fim. **Usar demos privadas nele exige autorização explícita.**

| Opção                      | Demos                                                                                            | O que comprova                                                                        |
| -------------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------- |
| **H-1 (sem demo privada)** | só `public-test60.dem` (pública, do repositório do demoparser)                                   | escala de 2 → 8 vCPU numa demo pequena; resiliência; não cobre demos grandes          |
| **H-2 (recomendada)**      | public-test60 + 5 privadas: D01 (112 MB), D11 (248 MB), D23 (382 MB), D26 (416 MB), D27 (474 MB) | a matriz completa de tamanhos; apagadas no fim (`DELETE /demos` + exclusão do volume) |

As demos saem do ambiente local já conferidas por SHA-256. As duas acima de 400 MB já estão remontadas no ambiente de laboratório, sem nova cópia do computador do dono.

## 4. Matriz de testes

**Situação hoje:** o que já foi medido sem custo no laboratório (2 vCPU).
**Homologação:** o que o serviço de 8 vCPU acrescentaria.

| #   | Teste                    | Situação hoje                                                                           | Na homologação                                                                                                                                                                                                                                                                                                                                                                            |
| --- | ------------------------ | --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Demo pequena (test60)    | PASS (2 vCPU)                                                                           | A × B, aquecimento + 5 rodadas alternadas                                                                                                                                                                                                                                                                                                                                                 |
| 2   | Demo média (D01, D11)    | PASS (2 vCPU)                                                                           | idem                                                                                                                                                                                                                                                                                                                                                                                      |
| 3   | Demo grande (D23)        | PASS (2 vCPU)                                                                           | aquecimento + 3 rodadas                                                                                                                                                                                                                                                                                                                                                                   |
| 4   | Perto de 400 MB (D26)    | PASS (2 vCPU)                                                                           | aquecimento + 3 rodadas                                                                                                                                                                                                                                                                                                                                                                   |
| 5   | 474 MB (D27)             | PASS (2 vCPU)                                                                           | aquecimento + 3 rodadas; confirma se A cabe em 8 GB contando o pai                                                                                                                                                                                                                                                                                                                        |
| 6   | Upload normal            | BLOCKED                                                                                 | **não coberto pela homologação.** O upload termina antes do worker e o motor B não muda nada nele (ver `SERVER_PARSER_LAB_1_1_INGESTION_INTEGRATION.md`). Um teste real ponta a ponta exige o app + Supabase apontando para um worker B, ou seja, um ambiente de staging (não existe) ou a própria produção. Proposta: validar na janela de deploy, com o dono presente, uma demo pequena |
| 7   | Extensão Chrome          | BLOCKED                                                                                 | idem: a extensão delega ao upload da página                                                                                                                                                                                                                                                                                                                                               |
| 8   | Comparação de RAW        | PARTIAL (A = B em 2 demos: chunks, SHA-256 e `root_digest` iguais, com `parent_probe`)  | as 6 demos                                                                                                                                                                                                                                                                                                                                                                                |
| 9   | Comparação de HOT        | PARTIAL (A = B em 2 demos, mesmo SHA-256)                                               | as 6 demos                                                                                                                                                                                                                                                                                                                                                                                |
| 10  | Comparação de métricas   | PARTIAL (inferência: as métricas são calculadas no app a partir do HOT, que é idêntico) | rodar `normalizeParserOutput` + `computeMetrics` do app localmente sobre o HOT de A e de B (Node, sem custo, pode ser feito **antes** da homologação)                                                                                                                                                                                                                                     |
| 11  | Timeout                  | PASS (2 vCPU, mesmo desfecho A/B)                                                       | repetir com `resilience.py`                                                                                                                                                                                                                                                                                                                                                               |
| 12  | Processo filho encerrado | PASS (2 vCPU)                                                                           | idem                                                                                                                                                                                                                                                                                                                                                                                      |
| 13  | Falha de memória         | PASS (2 vCPU, `RLIMIT_AS`)                                                              | idem, e medir o desfecho real com o limite do contêiner (cgroup)                                                                                                                                                                                                                                                                                                                          |
| 14  | Recuperação da fila      | NOT TESTED                                                                              | **não coberto**: exige a ponte e a PGMQ. O protocolo (`pgmq.read` com visibilidade, `set_vt`, `recover_stale_demo_jobs`) não muda com B                                                                                                                                                                                                                                                   |
| 15  | Reprocessamento          | NOT TESTED                                                                              | não coberto. Atenção ao efeito da troca de revisão (pergunta 6 de INGESTION_INTEGRATION)                                                                                                                                                                                                                                                                                                  |

### Medições obrigatórias (todas já suportadas por `parent_probe.py` + `bench.py`)

| Medida                                                                                | Fonte                                                                  |
| ------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| CPU do pai / do filho                                                                 | `getrusage(RUSAGE_SELF)` / `getrusage(RUSAGE_CHILDREN)`                |
| Memória máxima do pai / do filho                                                      | `VmHWM` do pai / `ru_maxrss` dos filhos + amostragem de 50 ms          |
| RSS total do serviço                                                                  | cgroup v2 `memory.peak` (presente no Railway; ausente neste contêiner) |
| Tempo total, de parse, de serialização (`dump_s`) e de desserialização (`json.loads`) | `run_engine` + `parent_probe`                                          |
| Throughput, taxa de sucesso                                                           | `bench_summary.py`                                                     |
| Jobs simultâneos                                                                      | `concurrency.py` (1 e 2)                                               |
| Custo estimado por demo                                                               | CPU-segundos e GB-segundos medidos × preços abaixo                     |

**Ordem:** A e B alternados a cada rodada (`bench.py` já faz isso), com horário em cada execução.

## 5. Custos (preços de tabela do Railway, consultados em 2026-12-14)

**Fonte:** https://docs.railway.com/pricing/plans

| Recurso       | Preço por minuto    |
| ------------- | ------------------- |
| vCPU          | US$ 0,000463        |
| RAM           | US$ 0,000231 / GB   |
| Volume        | US$ 0,15 / GB / mês |
| Saída de rede | US$ 0,05 / GB       |

**Plano atual** (consulta somente leitura, `get-bill`):

- **Hobby** (US$ 5/mês, com US$ 5 de uso incluídos);
- ciclo de 2026-11-16 a 2026-12-16, com **US$ 2,39 usados**, projeção de US$ 2,62 e projeção de fatura de US$ 5,00;
- **sem limite de uso configurado**.

**Teto (pior caso: 8 vCPU e 8 GB ocupados 100% do tempo):**

- 8 × 0,000463 + 8 × 0,000231 = **US$ 0,005552/min = US$ 0,333/hora**.

| Duração      | Teto de computação | Volume 10 GB | Saída de rede (< 1 GB de resultados) | **Teto total** |
| ------------ | ------------------ | ------------ | ------------------------------------ | -------------- |
| 1 hora       | US$ 0,33           | US$ 0,002    | ≤ US$ 0,05                           | **≈ US$ 0,39** |
| 2 horas      | US$ 0,67           | US$ 0,004    | ≤ US$ 0,05                           | **≈ US$ 0,72** |
| 4 horas      | US$ 1,33           | US$ 0,008    | ≤ US$ 0,05                           | **≈ US$ 1,39** |
| 8 horas      | US$ 2,66           | US$ 0,02     | ≤ US$ 0,05                           | **≈ US$ 2,73** |
| 1 dia (24 h) | US$ 7,99           | US$ 0,05     | ≤ US$ 0,05                           | **≈ US$ 8,09** |

**Leitura:**

- **Uso real, hipótese:** o Railway cobra o uso, não o limite. Um job sozinho usa em média ~1,2–1,5 vCPU, e a memória sobe só durante o parse. O custo real deve ficar bem abaixo do teto.
- **Fatura, hipótese:** se o total do ciclo ficar abaixo dos US$ 5 incluídos, a fatura não muda. Hoje sobram ~US$ 2,38 no ciclo atual.
- **Esquecer o serviço ligado** é o maior risco: um dia inteiro com o teto alcançado passaria o incluído.
- **Inatividade:** com `sleepApplication`, o serviço dorme sem tráfego. O volume é cobrado enquanto existir (~US$ 0,05/dia para 10 GB) até ser apagado.
- **Entrada das demos:** o preço publicado é de saída de rede. O envio das demos ao serviço é entrada.

**Proposta de teto autorizado:**

- **4 horas e US$ 1,50 no máximo**, com o serviço e o volume apagados no mesmo dia;
- recomendado: o dono configurar um **limite de uso** no workspace antes (hoje: "none"). É uma configuração da conta, que só o dono faz.

### Alternativas gratuitas comparadas

| Opção                                                 | vCPU           | Custo                                                                                          | Serve?                                                                                                                                     |
| ----------------------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Este contêiner de laboratório                         | 2              | zero                                                                                           | já usado; **não** simula 8 vCPU                                                                                                            |
| GitHub Actions `ubuntu-latest` em repositório público | 4 vCPU / 16 GB | grátis e ilimitado em repositório público                                                      | só com a demo **pública**: demos privadas não podem ir para CI. Dá um ponto intermediário (2 → 4 vCPU) em test60, **não** substitui 8 vCPU |
| GitHub Actions larger runner de 8 núcleos             | 8 vCPU / 32 GB | pago (~US$ 0,022/min ≈ US$ 1,32/h, segundo terceiros), não é grátis nem em repositório público | mais caro que o Railway (~US$ 0,33/h) e é CI: proibido para demos privadas                                                                 |
| Computador do dono (4 núcleos, 3 GB de RAM)           | 4              | zero                                                                                           | RAM insuficiente para demos grandes; não é Linux igual ao da produção                                                                      |

**Conclusão:** não há infraestrutura gratuita já disponível com 8 vCPU. A medição em 8 vCPU exige o serviço temporário pago (ou nenhuma medição em 8 vCPU).

## 6. Limites de uso e encerramento

- **Janela:** no máximo 4 horas desde o primeiro deploy (`HOMOLOG_MAX_HOURS`), numa única sessão acompanhada.
- **Encerrar ao fim da matriz, ou antes se:**
  - uma saída de A ≠ B;
  - erro de infraestrutura repetido;
  - o custo projetado passar de US$ 1,50.
- **Exclusão, no mesmo dia:**
  1. `DELETE /demos`;
  2. apagar o serviço `parser-homolog`;
  3. apagar o volume;
  4. conferir no Railway que o serviço e o volume não existem mais;
  5. conferir em `get-bill` o uso do dia;
  6. registrar tudo no relatório.

## 7. O que a homologação **não** decide

Mesmo com todos os testes passando, a promoção ainda depende de:

- revisão humana do #635;
- da decisão sobre o build com lock (que muda a forma de build também para A);
- da troca de revisão (app + Railway, ver INGESTION_INTEGRATION);
- de um rollback exercitado (`SERVER_PARSER_LAB_1_1_ROLLBACK.md`).
