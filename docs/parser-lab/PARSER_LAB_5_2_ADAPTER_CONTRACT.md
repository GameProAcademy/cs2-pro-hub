# CS2 PRO — Parser Lab 5.2 — Contrato do adaptador cs2parser

Branch `lab/parser-lab-5-2`. Somente laboratório.

**Legenda:**
- **PROVADO** — teste ou execução citada;
- **HIPÓTESE**;
- **NÃO TESTADO**.

## 1. O que o adaptador promete

Para cada chamada que o código oficial faz ao `demoparser2==0.42.2` pelo shim, o adaptador devolve o mesmo frame que o demoparser2 devolveria. O shim é `src/lib/browser-official/python/demoparser2/__init__.py`.

- **Comparação:** célula a célula, sensível a tipo.
- **Transporte:** JSON ou GPF1 binário, com os mesmos bytes.
- **Quando não consegue reproduzir:** a chamada falha com erro explícito. Nunca devolve valor inventado.

| Chamada do shim | Método do adaptador | Forma |
|---|---|---|
| `parse_header` | `parseHeader` | dict |
| `list_game_events` | `listGameEventsNormal` | lista — o código oficial a consome como conjunto (§4) |
| `list_updated_fields` | `listUpdatedFieldsNormal` | lista ordenada |
| `parse_player_info` | `parsePlayerInfoFrame` | frame |
| `parse_event` / `parse_events` | `parseEventFrame` / `parseEventFrames` (GPB1) | frame / pacote |
| `parse_ticks` | `parseTicksFrame` | frame colunar tipado (§3) |
| `parse_grenades` | `parseGrenadesFrame` | frame colunar tipado |

## 2. Dependência do cs2parser: isolamento e detecção

O único módulo que conhece internals do cs2parser é `lab/parser-lab-5-2/adapter/cs2parserCompat.ts`.

| Dependência | Lab 5.1 | Lab 5.2 |
|---|---|---|
| Snappy | chunk interno `replayKeys-Bg_Q5SFA.mjs`, export `l` | export **público** `SnappyDecoder` de `cs2parser/browser` |
| `CSVCMsg_FlattenedSerializer` | chunk interno `entityParser-CRY9Z89M.mjs`, export `p` | **decodificador próprio** (`decodeFlattenedSerializer`, campos do `netmessages.proto`) |
| Cabeçalho | `DemoReader.parseHeader(path)` (Node) | `DemoReader.parseHeaderAsync(bytes)` (Node e navegador) |
| Início de pacote | `reader._listenerEpoch` (privado) | idem, mas instalado por `installReaderHooks` com verificação de forma |
| Slots de entidade | `reader.entities` (privado) | idem, com verificação de forma |
| Tabelas de props | `reader.propIdToName/Info/Decoder` | idem (`readerPropTables` valida a forma) |

**O que impede uma atualização silenciosa (PROVADO por `tests/cs2parserCompat.test.ts`, 6 testes, na CI):**

1. Versão instalada = `CS2PARSER_VERSION` (`3.1.1`).
2. SHA-256 de `browser.mjs` e `replayKeys-Bg_Q5SFA.mjs` = fixados no teste.
3. Exports públicos usados existem.
4. Os membros privados têm a forma esperada e os ganchos disparam.
5. Um leitor incompatível é recusado com `Cs2parserIncompatible` (falha fechada).
6. O decodificador próprio do serializer dá o **mesmo resultado** que o gerado pelo cs2parser na demo pública (mais de 1.000 campos).

**Proteção em tempo de execução:** os contadores de integridade comparam pacotes e mensagens vistos pelos ganchos com o scan da demo. Se divergem, todas as chamadas falham (`hook-integrity-mismatch`). No Lab 5.2 os contadores passaram a cobrir também `GE_PlayerBulletHitId` e `UM_SayText(2)`.

## 3. Mudanças de comportamento do Lab 5.2

Todas com equivalência reprovada (ver a matriz de equivalência):

1. **`player_bullet_hit` reproduzido** (`create_custom_event_player_bullet_hit`, game_events.rs 0.42.2).
   - Campos: `tick`, `round`, `attacker_slot`, `victim_slot`, `victim_pos_x/y/z` (f32), `hit_group`, `damage`, `penetration_count`, `is_kill`.
   - Sem props de jogador nem `game_phase`.
   - **Causa achada:** no 5.1 o evento gerava erro. O código oficial pede **todo** evento listado por `list_game_events` (parser.py `_available_events`), e ancient329 tem esse evento. Resultado no 5.1: `parsed`/`prepared_evidence` com 192.889 diferenças (HOT igual).
2. **Frames grandes tipados** (`adapter/columnar.ts`):
   - `parse_ticks` e `parse_grenades` são montados em colunas tipadas;
   - o binário é escrito direto em GPF1;
   - o JSON é derivado das mesmas colunas.
   - Uma célula que a coluna não representa exatamente (i32 não inteiro, u64 não decimal) **falha a chamada**.
3. **Armazenamento compacto** (`adapter/columns.ts`): timelines, colunas e granadas em typed arrays. Os valores lidos de volta são idênticos (Float64 preserva -0 e NaN; booleanos e `null`/`undefined` como marcas).
4. **Dirty tracking** (`Store.collectPlayer`, `refreshMap`):
   - Um jogador só é relido se mudou: pawn, controller, arma ativa, versão de cada entidade, ou índice da munição de reserva.
   - Os campos são escritos no lugar. Por isso a versão sobe em **todo acesso** do cs2parser pelo Proxy (get e set).
   - **Base no código do cs2parser:** `writeToContainer`/`resizeContainer` sempre buscam o container pelo `get`; o fast-path reaproveita o container obtido assim na mesma atualização.
   - As leituras do próprio adaptador usam o objeto cru, então não sobem a versão.
5. **Liberação após o passe** (`Store.releaseAfterPass`): o índice de chaves com os decoders do cs2parser, o mapa de nomes, o leitor e os slots são descartados.

## 4. `EQUAL_AS_SET` de `list_game_events`: prova

| Fato | Evidência |
|---|---|
| O demoparser2 devolve `game_events_counter.into_iter().collect_vec()` de um `AHashSet<String>` | `python/src/lib.rs:210`, `parser_settings.rs:79/256` (`AHashSet::default()`, semente aleatória por processo) |
| A ordem muda entre execuções do **próprio** demoparser2 0.42.2 | `results/list_game_events_order.txt`: 3 processos, 3 ordens diferentes, mesmo conjunto (46 nomes distintos de 46) |
| O código oficial consome como conjunto | `services/cs2-demo-parser/parser.py:198-205` `{str(name) for name in method()}`; uso em `sorted(inventory)` e `sorted(inventory \| set(EVENT_CANDIDATES))` (l.1180, 1188); `python_reference.py:417` `canonical_string_inventory` = `sorted` |
| Sem duplicatas | conjunto de origem; o diff exige igualdade de multiconjunto (listas ordenadas iguais) |

**Conclusão (PROVADO):**
- a ordem não é uma propriedade estável da referência;
- `EQUAL_AS_SET` é a igualdade correta para esta chamada, e só para ela;
- as outras 57 (test60) e 53 (cache112) chamadas exigem igualdade exata de sequência.

## 5. Procedimento para atualizar o cs2parser

1. Instalar a nova versão só em `lab/parser-lab-5-2/package.json`.
2. `tests/cs2parserCompat.test.ts` falha (versão e hashes). Investigar o diff dos arquivos fixados. Ajustar apenas `cs2parserCompat.ts`.
3. Rodar a matriz completa:
   - digest test60 (58 chamadas, binário e JSON);
   - replay cache112 (54 frames);
   - E2E compare.py em todas as demos da matriz (incluindo ancient329 e as três grandes).
4. Só então atualizar `CS2PARSER_VERSION` e os hashes fixados, em commit próprio com o relatório.
