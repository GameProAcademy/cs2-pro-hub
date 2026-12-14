# CS2 PRO — Server Parser Lab 1.0 — Fase 6: streaming

## Fatos comprovados (código)

| Etapa                         | Comportamento atual                                                                                                                              | Evidência                                                                                                                 |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| Download                      | Já em stream: lê em chunks, calcula SHA-256 incremental e aplica teto de bytes (`MAX_DEMO_BYTES`, padrão 1500 MiB). Grava em arquivo temporário. | `services/cs2-demo-parser/app.py` linhas 313–365 (`_download`: `client.stream`, `aiter_bytes`, `digest.update`)           |
| Leitura da demo pelo parser   | O demoparser2 0.42.2 abre o arquivo com **mmap** (`memmap2::Mmap`) e cada chamada percorre a demo inteira. Não existe API Python de stream.      | `/tmp/dpsrc/src/python/src/lib.rs` linhas 3–4 e 114–119 (tag v0.42.2)                                                     |
| Resultado do child para o pai | Antes: `json.dump` (encoder Python). No motor B: escrita em pedaços com o encoder C (B3), mesmos bytes, sem cópia inteira em memória.            | `lab/server-parser/engine_b/parser_child.py` (`_dump_streaming`); `tools/test_stream_writer.py` (200 casos, 0 diferenças) |
| Hash forense                  | Antes: `json.dumps` da estrutura inteira antes do SHA-256. No motor B: hash em lotes de 4096 itens (B4).                                         | `engine_b/forensic_audit.py`; `tools/test_stream_digest.py` (47 casos, 0 diferenças)                                      |
| RAW                           | Já é enviado em chunks pela ponte (`RawArtifactWriter`).                                                                                         | `raw_artifact.py`                                                                                                         |

## Conclusões

- **Streaming do parsing em si: não aplicável** sem trocar o demoparser2, o que a missão proíbe.
  - O mmap faz o kernel paginar o arquivo sob demanda. Essas páginas contam no RSS do child, mas são cache de arquivo e podem ser recuperadas.
  - Para demos > 400 MB, a parte "arquivo" do pico cresce com o tamanho da demo. O motor B não muda isso.
- **Streaming da serialização: implementado (B3, B4)** e com efeito medido no pico (ver `SERVER_PARSER_LAB_1_MEMORY.md`).
- Download, upload, extensão Chrome e RAW **não foram alterados**: a missão proíbe mexer no upload e no Storage.

## Evidência que falta

- Não foi medida a divisão entre RSS de arquivo (mmap) e RSS anônimo por demo.
  - Medir exigiria ler `/proc/<pid>/smaps_rollup` durante o parse.
  - Não foi feito: não altera nenhuma decisão desta missão.
