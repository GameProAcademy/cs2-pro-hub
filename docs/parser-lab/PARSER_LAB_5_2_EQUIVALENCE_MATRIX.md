# CS2 PRO — Parser Lab 5.2 — Matriz de equivalência

**Referência:** `demoparser2==0.42.2` + módulos oficiais (`services/cs2-demo-parser`), executados em CPython (`scripts/browser-official/lab/cpython_reference.py`, ambiente `prodexact`).

**Classificação:**
- **PASS** — equivalência provada;
- **FAIL** — diferença real;
- **NOT VERIFIED** — evidência insuficiente;
- **BLOCKED** — impedimento externo.

## 1. Cadeia completa (E2E): o HOT e todo o caminho oficial

Comparador: `scripts/browser-official/lab/compare.py`.
- exato e sensível a tipo (int ≠ float ≠ bool, NaN = NaN);
- cobre `parsed` (saída de `parse_demo_file`), `prepared_evidence` e `hot`;
- exclui `timings_ms`;
- separa os caminhos de ambiente: digests do `forensic_contract_v2` e o módulo instalado.

| Demo | Mapa / origem | Tamanho | SHA-256 (prefixo) | Folhas comparadas | Diferenças semânticas | Estado |
|---|---|---|---|---|---|---|
| test60 | pública (repositório demoparser) | 60.601.900 | `84a1a419` | 9.697.112 | 0 (todas as execuções 5.2: JSON ×3, binário ×4) | **PASS** |
| cache112 | de_cache, privada | 112.183.291 | `985f5b78` | 11.846.974 | 0 (JSON ×2, binário ×4) | **PASS** |
| ancient329 | de_ancient, pública | 329.136.562 | `143eb784` | 37.696.449 | 0 (JSON ×3 após o fix, binário ×2) | **PASS** |
| mirage266 | de_mirage, FACEIT, privada | 266.523.128 | `a52b3f2c` | 31.821.681 | 0 | **PASS** |
| demo362 | de_mirage, FACEIT, privada | 362.213.168 | `8425f49c` | 34.451.125 | 0 | **PASS** |
| mirage391 | de_mirage, servidor privado (GC), privada | 390.819.015 | `1ef9baeb` | 1.094 digests (`parsed`, `prepared_evidence`) + 248.746 folhas do `hot` | 0 | **PASS** (modo digest, §1.1) |

**ancient329 antes do fix:** 192.889 diferenças, todas em `parsed`/`prepared_evidence` (`event_coverage` e `field_mappings` de `player_bullet_hit`); HOT igual. **Causa:** o 5.1 falhava de propósito nesse evento (§3). **Corrigido e reprovado:** 0 diferenças.

### 1.1 mirage391

O `compare.py` com os documentos completos (~1 GB cada) foi encerrado por OOM no contêiner, para B e para E.

**Refeito com `DIGESTS_ONLY=1`:**
- referência CPython gerada do mesmo jeito (`cpy_m391d`, 274 s, 4,8 GiB);
- comparação: 1.094 folhas de digest (cada uma é o SHA-256 do JSON canônico de uma subárvore, ou seja, igualdade de valores **e** tipos) + o `hot` completo, 248.746 folhas;
- E 5.2: **EQUIVALENT, 0 diferenças**; B: EQUIVALENT, 0 diferenças.

**Limite deste modo:** uma diferença seria localizada só até a subárvore (profundidade 4), mas não deixaria de ser detectada.

## 2. Nível de chamada (cada resposta da ponte)

| Prova | Demo | Resultado | Onde |
|---|---|---|---|
| Digest de cada resposta JSON = golden do demoparser2 | test60 | **58/58** (57 iguais + `list_game_events` como conjunto, §4) | `tools/digest.lab52.ts`; CI |
| Binário GPF1 = GPF1 da resposta JSON, byte a byte | test60 | **54/54** frames + pacote GPB1 de eventos igual | idem |
| Replay de frames vs golden completo, célula a célula | cache112 (golden local, privado) | **53 EQUAL + 1 EQUAL_AS_SET, 0 DIFF** | `tools/replay.lab52.ts` + `tools/frame_diff.py` |
| Decodificador próprio do serializer = o do cs2parser | test60 | campos, símbolos e serializadores idênticos (>1.000 campos) | `tests/cs2parserCompat.test.ts`; CI |

**Propriedades:** as 90 props pedidas pelo código oficial (82 com coluna em test60, 84 em cache112) estão nas chamadas `parse_ticks`, e todas deram EQUAL célula a célula (frames acima). Isso prova as props, inclusive:
- ausência como `None`, nunca zero;
- coluna toda `None` omitida, como no demoparser2.

A tabela prop a prop do 5.1 (`PARSER_LAB_5_1_EQUIVALENCE_MATRIX.md` §3) continua válida: o 5.2 só mudou o armazenamento e a montagem dos frames, e os frames são iguais.

**Coberto pelas chamadas comparadas:**
- eventos, ordem por tick e por posição no pacote;
- `round_start`, `round_end` (com a linha de criação), `round_officially_ended`, `cs_win_panel_match`;
- kills (`player_death` com X/Y/Z), dano (`player_hurt`, `hitgroup` em texto), armas (`weapon_fire`, `item_equip`, `active_weapon_*`);
- granadas, posições, times, SteamIDs, `game_time`.

## 3. Eventos raros

| Evento | Situação | Estado |
|---|---|---|
| `player_bullet_hit` (GE 453) | reproduzido no 5.2; presente em ancient329, que passou a EQUIVALENT | PASS |
| `chat_message`, `server_message` | reproduzidos; contadores de integridade agora conferem scan = emitidos | PASS nas demos onde ocorrem (integridade em `adapter.json`) |
| `rank_update`, `server_cvar` | reproduzidos | PASS |
| `player_first_connect` | removido pelo demoparser2 (`REMOVED_EVENTS`) | PASS |

## 4. `EQUAL_AS_SET`: só `list_game_events`, com prova

- O demoparser2 devolve a iteração de um `AHashSet` com semente aleatória por processo. **Medido:** 3 processos, 3 ordens diferentes do mesmo conjunto (`results/list_game_events_order.txt`).
- O código oficial transforma em conjunto (`parser.py:198-205`) e ordena antes de usar (l.1180, 1188).
- A comparação exige multiconjunto igual (sem itens a mais nem a menos).

Detalhe no contrato do adaptador §4. **Nenhuma outra chamada aceita igualdade como conjunto.**

## 5. Corrupção e truncamento (caminho de erro)

Comparação com o desfecho do motor oficial no navegador (`/tmp/l4/pyo_cor_*_base.json`, Lab 4.0):

| Arquivo | Oficial (B) | 5.2 | Estado |
|---|---|---|---|
| `header16` | `CorruptedDemoError` | `CorruptedDemoError` | PASS |
| `magic8` | `CorruptedDemoError` | `CorruptedDemoError` | PASS |
| `trunc50` | `CorruptedDemoError` | `CorruptedDemoError` | PASS |
| `trunc90` | `CorruptedDemoError` | `CorruptedDemoError` | PASS |
| `zero4k_at40` | `CorruptedDemoError` | `CorruptedDemoError` | PASS |
| `bitflip64` (64 bytes trocados no test60) | `ok=true`, porém todos os eventos `*_unavailable` (HOT sem eventos) | `ok=false` (`Exception`: a ponte falha fechada) | **FAIL** (caminho de erro) |

**Causa do `bitflip64`** (PROVADA no código, investigada nesta missão):
- Um byte trocado deixa uma mensagem `GE_Source1LegacyGameEvent` estruturalmente inválida (tipo de fio 7).
- **O cs2parser** decodifica toda mensagem de evento durante o parse (`ParseSession.parsePacket`, `replayKeys-Bg_Q5SFA.mjs:16143`) e aborta o parse inteiro (`cant skip wire type 7`). O adaptador então falha fechado em todas as chamadas.
- **O demoparser2** só decodifica eventos nas chamadas que pedem evento (`parse_event`, game_events.rs:142-147, com fallback `GameEventRawStrings` para strings inválidas). Assim, `parse_ticks`, granadas e cabeçalho funcionam, e cada `parse_event` falha com `MalformedMessage`. O código oficial registra cada evento como indisponível e conclui com um HOT degradado.

**Impacto:**
- nenhum dado inventado ou trocado: o adaptador falha, não diverge em silêncio;
- na arquitetura híbrida, `PARSE_FAILED` vai para o servidor (`FALLBACK_MATRIX`), que produz exatamente o resultado do demoparser2;
- reproduzir a degradação exigiria interceptar a decodificação interna de eventos do cs2parser. Não foi feito: aumentaria o acoplamento que esta missão reduziu.

## 6. Gate de equivalência

| Item | Estado |
|---|---|
| Demos válidas (6: pequena, média e grandes; mapas cache, ancient e mirage; origens pública, FACEIT e GC) | **PASS**: 0 diferenças semânticas em todas |
| Chamadas oficiais cobertas | **PASS**: todas as chamadas que o código oficial faz (58 em test60, 54 em cache112 e as de cada demo grande) |
| `EQUAL_AS_SET` | só em `list_game_events`, com prova (§4) |
| Caminho de erro | 5/6 iguais; **`bitflip64` FAIL** (§5): falha fechada → fallback |
| Navegador | **PASS** em Chrome headless (contêiner e CI) e **físico** (Edge 159 e Chrome 158: test60 e cache112) por fingerprint |

**Veredito do gate:**
- **PASS** para demos válidas;
- **FAIL documentado** no caminho de erro de uma demo corrompida, sem dado inválido (falha fechada).
