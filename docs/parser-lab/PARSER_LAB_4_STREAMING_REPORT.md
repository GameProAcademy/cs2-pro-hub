# CS2 PRO PARSER LAB 4.0 — fase 4: streaming e parsing incremental

## 1. O que já é streaming hoje (comprovado)

A **entrada** do motor B já é lida em janela desde o Lab 2.0: o bridge chama as exportações
`*Stream` do demoparser2 com uma fonte síncrona (`FileReaderSync` no Worker, `readSync` no
harness Node) que entrega **janelas de 8 MiB**. A demo inteira nunca está na memória do WASM.

Medido agora (estatísticas do leitor gravadas pelo próprio bridge em cada chamada,
`pyo_m4_base_1.json.calls.json`, test60 = 60.601.900 bytes):

| Campo            | Valor por chamada                      |
| ---------------- | -------------------------------------- |
| janela residente | 8.388.608 bytes                        |
| leituras         | 15 (cabeçalho: 1)                      |
| bytes lidos      | 125.815.150 (~2,08× o tamanho da demo) |
| maior frame      | 62.166 bytes                           |

Por que ~2×: o demoparser2 faz **duas passadas** por chamada (código lido em
`/tmp/cs2pro-demoparser-0422/src/parser/src/parse_demo.rs:66–82`): `FirstPassParser` (tabelas de
envio, offsets dos _fullpackets_) e depois a segunda passada. Com 14 chamadas por parse, o motor
B lê ~1,76 GB do `File` no test60. Essas leituras vêm do cache do sistema operacional e não
apareceram como gargalo no perfil (o tempo está no parse e no Python).

## 2. O que NÃO é streaming, e por quê

| Etapa                              | Por que precisa do conjunto inteiro                                                                                                                          | Fonte                                                  |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------ |
| saída de cada chamada (frame GPF1) | o demoparser2 devolve a tabela inteira (ex.: granadas, 517 mil linhas, 33 MB)                                                                                | contrato do demoparser2 0.42.2                         |
| `parse_demo_file` (oficial)        | rounds são deduzidos de transições de estado em toda a partida; eventos são atribuídos a rounds depois; amostragem de ticks usa os ticks de todos os eventos | `parser.py:520–630`, `:209–230`                        |
| `field_coverage`                   | mín./máx./primeira amostra por propriedade: daria para fazer incremental, mas a função recebe a lista pronta                                                 | `raw_evidence.py`                                      |
| HOT / RAW / evidência              | ordenações, _joins_ entre tabelas, digests canônicos sobre listas inteiras                                                                                   | `hot_payload.py`, `raw_evidence.py`, `raw_artifact.py` |

Dividir a demo em blocos e guardar todos os blocos na memória não resolve (a missão proíbe tratar
isso como streaming), e o parser oficial não aceita resultados parciais.

## 3. `File.stream()` / `ReadableStream` / `TransformStream`

O demoparser2 em WASM é **síncrono e puxa** os bytes (a fonte é chamada de dentro do parse).
`File.stream()` é **assíncrono**: o parse síncrono não pode esperar um `await` no meio sem
memória compartilhada + `Atomics.wait` (exige COOP/COEP) ou JSPI. `FileReaderSync` sobre
`file.slice()` é a primitiva síncrona correta num Worker: lê só a janela pedida e o _backpressure_
é natural (o parser só pede a próxima janela quando precisa). Conclusão: **NÃO APLICÁVEL** —
trocar por `ReadableStream` pioraria (cópias e um _buffer_ intermediário) sem ganho.

## 4. Proposta (não implementada: exigiria reescrever o parser oficial)

Um parse incremental real precisaria de:

1. **Rust**: uma exportação que entrega linhas em lotes (iterador de _fullpackets_ da segunda
   passada) em vez da tabela inteira — o demoparser2 já tem os _offsets_ (`fullpacket_offsets`).
2. **Python oficial**: agregadores _online_ para cada saída (contagens, mín./máx., primeira
   amostra, inventário de chaves), e as etapas que dependem do conjunto (rounds, _joins_,
   ordenações) executadas depois sobre estruturas compactas (colunas numpy, não `list[dict]`).
3. **Motor A**: a mesma mudança no parser oficial, com nova validação de equivalência.

Ganho estimado (hipótese, não medido): o pico de memória cairia porque as 517 mil linhas de
granada e os ticks não existiriam como `dict` ao mesmo tempo. Custo: reescrever o parser oficial
e o contrato RAW/HOT — fora do que esta missão permite. **Decisão: proposta registrada; não
implementado.**

## 5. Classificação

| Item                               | Resultado                                                |
| ---------------------------------- | -------------------------------------------------------- |
| entrada em janela (já existente)   | PASS — medido acima                                      |
| `File.stream()` / `ReadableStream` | NÃO APLICÁVEL (parse síncrono)                           |
| parse incremental de ponta a ponta | BLOQUEADO — exige reescrever o parser oficial (proibido) |
