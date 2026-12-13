# CS2 PRO PARSER LAB 2.0 — benchmark contínuo por versão

## O que é gravado

Uma linha por motor e execução, na tabela `benchmarks` do SQLite do laboratório (`server/store.py`,
`UNIQUE(run_id, engine)`), gravada:

- motor A: pelo worker ao fim de cada execução (`server/worker.py`, `_record_a`);
- motor B: pelo `engine-b/finish` (`server/app.py`);
- veredito: atualizado quando o comparador termina (`set_benchmark_verdict`).

| Campo pedido pela missão   | Campo                                                                                                           |
| -------------------------- | --------------------------------------------------------------------------------------------------------------- |
| SHA da demo, tamanho, mapa | `demo_sha256`, `demo_bytes`, `map` (do `hot.header.map` do resultado)                                           |
| motor, versão do motor     | `engine`, `engine_version` (A: `parser-lab:official-clone:<cloneDigest>`; B: `browser-official:<runnerDigest>`) |
| commit                     | `lab_commit` (`RAILWAY_GIT_COMMIT_SHA` do build do laboratório)                                                 |
| hash do WASM               | `wasm_sha256` (do `manifest.browserPins`)                                                                       |
| navegador, SO              | `environment` (UA Client Hints: marca, versão, plataforma, versão do SO, arquitetura, núcleos, `deviceMemory`)  |
| ambiente do servidor       | `environment` (`kind: server`, host, região, limites de cgroup `cpu.max` e `memory.max`, Python)                |
| configuração               | `config` (A: concorrência e timeout; B: `instancePolicy`, `pyGcAfterCall`, transporte, orçamento de memória)    |
| tempo, RAM, CPU            | `wall_ms`, `peak_memory_bytes` (+ `memory` com cada fonte separada), `cpu_seconds`                              |
| resultado da comparação    | `verdict`                                                                                                       |
| erros                      | `state`, `error_type`                                                                                           |

`environment_id` = os 12 primeiros hexadecimais do SHA-256 sobre os campos estáveis do ambiente.
Máquinas diferentes recebem ids diferentes e **nunca** são somadas.

## Agregação e comparação entre versões

- `GET /api/benchmarks/summary`: mínimo, mediana e máximo por **demo × motor × ambiente × versão do
  motor × configuração**. Configurações diferentes também nunca são somadas. Esse defeito foi
  corrigido nesta missão (`c853996a`): antes, as rodadas `gc.collect`, `fresh` e `reuse` do Edge
  entravam no mesmo grupo do padrão.
- `GET /api/benchmarks/compare?base=<versão>&head=<versão>`: pareia grupos com a mesma demo, o mesmo
  motor, o mesmo ambiente e a mesma configuração. Marca como regressão:
  - qualquer veredito DIFFERENT, FAILED ou INCOMPLETE na versão nova;
  - taxa de sucesso menor;
  - mediana de tempo ou de memória mais de 10% acima.
- A aba "Benchmarks" da interface mostra as duas coisas.
- Testes: `tests/test_benchmarks.py`, 5 testes:
  - ambientes não se misturam;
  - mínimo, mediana e máximo;
  - regressões por ambiente;
  - taxa de sucesso;
  - configurações não se misturam.

## Estado real

| Item                                    | Estado                                                                                                                                                                                                                                                                                                                         |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Gravação contínua                       | **PASS**: 3 ambientes (Railway, Edge, Chrome), 2 demos, 6+ grupos, gravados ao longo de todas as execuções de hoje                                                                                                                                                                                                             |
| Comparação entre duas versões **reais** | **NOT TESTED com dados reais**: hoje só há uma versão de cada motor. O motor A é `…f545f1a9808b0a76` nos builds `70865819`, `860ebd24`, `4641c87b` e `c853996a`; o motor B é `browser-official:b251853d7de9edf4`. As linhas da 1.0 (`…49876ca9`) são anteriores à tabela e não estão nela. Os testes unitários cobrem a lógica |
| Próximo uso                             | quando o parser oficial ou o Browser Parser mudar, rodar as mesmas demos nos mesmos ambientes e chamar `compare?base=<atual>&head=<nova>`                                                                                                                                                                                      |
