# CS2 PRO PARSER LAB 4.0 — fase 12: resiliência

Foco: o que as novidades do Lab 4.0 (cópias aceleradas, Worker de prefetch, perfis) mudam nos
cenários de falha. O que não mudou foi herdado do Lab 3.0 e está marcado assim.

## 1. Demos corrompidas (Node/Pyodide; base × cópias v5 + prefetch)

| Fixture            | Base                 | Lab 4.0              | Igual?             |
| ------------------ | -------------------- | -------------------- | ------------------ |
| `magic8` (8 bytes) | `CorruptedDemoError` | `CorruptedDemoError` | sim                |
| `header16`         | `CorruptedDemoError` | `CorruptedDemoError` | sim                |
| `trunc50` (50 %)   | `CorruptedDemoError` | `CorruptedDemoError` | sim                |
| `trunc90` (90 %)   | `CorruptedDemoError` | `CorruptedDemoError` | sim                |
| `zero4k_at40`      | `CorruptedDemoError` | `CorruptedDemoError` | sim                |
| `bitflip64`        | ok, HOT `e3d0eee7…`  | ok, HOT `e3d0eee7…`  | sim (mesmo digest) |

O Worker de prefetch também falha nessas demos; falhas nunca são guardadas, então o Python
recebe o mesmo erro ao vivo.

## 2. Falhas do próprio prefetch (Node)

| Cenário                                           | Resultado                                     | Saída                      |
| ------------------------------------------------- | --------------------------------------------- | -------------------------- |
| argumento diferente do pedido pelo Python         | não é servido (`misses`), vai ao vivo         | igual à base (`8beba06b…`) |
| método inexistente no plano                       | erro no Worker, não guardado                  | igual à base               |
| evento inexistente no plano                       | resultado guardado e **não usado** (`unused`) | igual à base               |
| espera `none` com 2 Workers (usa só o que chegou) | 6 acertos, o resto ao vivo                    | igual à base               |

## 3. Cancelamento e reprocessamento (Chrome headless, cópias v5 + prefetch + pré-import)

| Cancelar em                                      | Primeira execução  | Segunda (mesmo arquivo)            |
| ------------------------------------------------ | ------------------ | ---------------------------------- |
| 3 s (prefetch ainda rodando, Pyodide carregando) | `CLIENT_CANCELLED` | concluída; 7/7 acertos do prefetch |
| 25 s (durante o RUN)                             | `CLIENT_CANCELLED` | concluída; 7/7 acertos             |

O serviço encerra o Worker do motor no cancelamento; Workers criados por ele (o prefetch) são
encerrados junto, pela especificação de Workers aninhados. **Evidência ausente**: a contagem de
threads do processo do Chrome não distingue Workers, então isso não foi observado diretamente
— só que a execução seguinte funciona e não herda resultado nenhum (o cache é por execução).

## 4. Memória sob pressão

- O Worker de prefetch soma até ~203 MiB (uma instância demoparser2) **durante o carregamento**,
  quando o heap do Python ainda é pequeno, e é encerrado antes do RUN. Com E-MEM-2 o pico do
  Python caiu 54 %, então o pico total do Lab 4.0 ficou abaixo da base (relatório de memória).
- O perfil **Conservador** do Adaptive Engine desliga o prefetch e usa instâncias `fresh` quando o
  navegador não informa memória/núcleos ou quando o pico estimado passa de 50 % da memória.
- Limite de heap do Pyodide (Lab 2.0): inalterado. Orçamento de memória do bridge: a revisão
  independente achou que um acerto do prefetch o pulava (I1); corrigido — com orçamento, o
  acerto só é servido quando a chamada ao vivo também passaria, senão vai ao vivo e falha igual.
- A espera pelo prefetch é limitada a 60 s; um Worker de prefetch que morra sem avisar não
  segura o RUN (revisão S1).
- Matriz com cgroup de 4 GiB (CI): ver `PARSER_LAB_4_ENVIRONMENT_MATRIX.md`.

## 5. Herdado do Lab 3.0 (código não alterado no Lab 4.0)

| Cenário                                                         | Situação                                                                                                                                                                                                                                                                           |
| --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| heartbeat a cada 30 s e `CLIENT_ABANDONED` após 600 s sem sinal | inalterado; validado ao vivo no Lab 3.0 (run `12d98f79`). O Lab 4.0 não mexeu em `engineB.ts` nessa parte nem no servidor                                                                                                                                                          |
| aba em segundo plano (~4× mais lenta)                           | inalterado; é a política do Chrome (EcoQoS/throttling de Workers). Desde o Chrome 133 abas com CPU alta podem ser **congeladas** com Economia de energia ativa (fonte em Research E2). Suspensão temporária ≠ abandono: o servidor só marca abandono depois de 600 s sem heartbeat |
| fechar/recarregar a aba                                         | o Worker morre com a página; o servidor marca `CLIENT_ABANDONED` pelo heartbeat                                                                                                                                                                                                    |
| corte de rede durante o parse                                   | o parse não usa rede depois dos assets; só o envio do resultado falha (o lab registra o erro). Não retestado no Lab 4.0                                                                                                                                                            |
| falha de rede ao buscar os assets no Worker de prefetch         | caminho de código: `failed: true` e tudo ao vivo. **NÃO TESTADO** ao vivo                                                                                                                                                                                                          |

## 6. Classificação

| Item                                                 | Resultado                                              |
| ---------------------------------------------------- | ------------------------------------------------------ |
| demos corrompidas                                    | PASS                                                   |
| falhas do prefetch                                   | PASS                                                   |
| cancelar + reprocessar                               | PASS                                                   |
| encerramento dos Workers de prefetch no cancelamento | PARCIAL (por especificação; não observado diretamente) |
| heartbeat / abandono                                 | herdado (PASS no Lab 3.0)                              |
| corte de rede durante prefetch                       | NÃO TESTADO                                            |
