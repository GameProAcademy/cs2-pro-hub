# CS2 PRO PARSER LAB 2.0 — suspensão e recuperação (2026-12-13)

Serviço `parser-lab` (projeto `cs2-pro-parser-lab`, ambiente `lab`), `sleepApplication: true`,
volume `parser-lab-data` em `/data` com o SQLite (modo WAL). Nenhuma suspensão foi provocada
artificialmente e nenhum arquivo SQLite foi tocado à mão.

## Como o Railway suspende

O Railway suspende ("serverless") depois de ~10 min **sem tráfego de saída**. O contêiner para; a
próxima requisição o acorda (~2 s, medido na 1.0) e o volume continua lá. Consequência: um job de
motor A **não** sofre suspensão no meio. A execução mais longa medida no Railway foi de 62 s, bem
abaixo dos 10 min sem tráfego que a suspensão exige. O que de fato interrompe um job é a **troca de
contêiner num deploy** ou uma queda do processo. A recuperação da 2.0 foi feita para esse caso e foi
testada com deploys reais.

## Cenários

| Cenário                                        | Resultado         | Evidência                                                                                                                                                                                                                                                                                                                                         |
| ---------------------------------------------- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A — sem job: dormir e acordar                  | **PASS** (1.0)    | 1.0, `PARSER_LAB_ACCEPTANCE_REPORT.md` seção 11: dorme ~10 min depois da última requisição e acorda em ~2 s, com os dados preservados. Na 2.0, o deployment `b7e5c31b` estava `SLEEPING` entre as sessões de teste e os dados anteriores continuavam no histórico                                                                                 |
| B — job ativo quando o contêiner é substituído | **PASS**          | execução `e2901b8d` (demo de 112 MB, só motor A): criada às 14:10:20Z; o deploy `10cbfcd5` subiu às 14:11:16Z. Eventos: `engine A was running at a lab restart: requeued (recovery 1)` → `recovered engine-A job queued again after restart` → `engine A started` → `engine A finished ok=True`, 62,1 s, já com o build `parser-lab:860ebd24e283` |
| B' — de novo, com o deploy da correção         | **PASS**          | execução `126f7934` (112 MB, só A): reenfileirada quando o deploy `4adeb7ea` (commit `4641c87`) subiu, depois `done` em 56,0 s no novo build. A autoverificação truncada `69e65d45`, que estava na fila, também foi reenfileirada uma vez e terminou com a falha esperada (`CorruptedDemoError`)                                                  |
| C — job perto do fim                           | **coberto por B** | o reenfileiramento repete o job inteiro, então o ponto em que ele foi interrompido não muda nada. Um job concluído antes da troca fica `done`: só `running` e `queued` são reenfileirados                                                                                                                                                         |
| D — cancelamento                               | **PASS**          | Chrome `4991c428` (60 MB) e `0ba64f86` (112 MB); Edge `44f3fc46`. A fica `cancelled` (o grupo de processos é morto) e B fica `CLIENT_CANCELLED`; a execução seguinte conclui (`afbe307f`, `d26de681`)                                                                                                                                             |
| Job interrompido duas vezes                    | **PASS** (teste)  | `tests/test_api.py::test_interrupted_engine_a_job_is_requeued_once`: na segunda reinicialização o job vira `LabRestarted` e não volta à fila                                                                                                                                                                                                      |
| Motor B durante a troca do servidor            | **parcial**       | o motor B roda no navegador e não é afetado. Se a troca cair na hora do envio do resultado, o envio falha e a execução fica em erro do lado B. Esse caso não foi provocado                                                                                                                                                                        |

## Defeito encontrado e corrigido

**Comprovado.** Na primeira recuperação real (`e2901b8d`), o `meta` do motor A terminou **sem** o
campo `recoveries`. O worker reescreve `meta` a cada amostra de memória (`server/worker.py`, laço de
amostragem) e com isso apagava o contador. Se o próprio job derrubasse o contêiner (por exemplo, por
falta de memória), ele seria reenfileirado a cada reinício, criando um laço de quedas.

Correção `4641c87b`: as recuperações passam a ser contadas no log de eventos, que só recebe
inserções (`events`, marcador `engine A requeued after a lab restart`), e não no `meta`. O teste passou
a reescrever o `meta` entre as duas reinicializações. Ele **falha** com o código antigo e passa com o
novo.

## Ajustes depois da revisão independente

- Só jobs `running` são reenfileirados. Um job que estava apenas `queued` nunca foi interrompido:
  continua na fila sem gastar a recuperação (revisão M3, teste em `test_api.py`). O caso da
  autoverificação `69e65d45` acima aconteceu com o código anterior a essa correção.
- O texto dos eventos citados acima é o do build em que cada caso aconteceu. O código atual registra
  `engine A requeued after a lab restart (engine A was running; recovery 1)`.

## Dados

- O SQLite fica em WAL no volume. Todas as escritas passam por um único `RLock` no processo.
- Retenção: o arquivo da demo é apagado assim que o motor A termina; o resultado fica no volume.
- Depois das duas trocas de contêiner, o histórico (execuções, benchmarks, relatórios) continuou
  completo pela API.
