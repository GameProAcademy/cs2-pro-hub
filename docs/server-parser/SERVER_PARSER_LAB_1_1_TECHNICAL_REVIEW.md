# CS2 PRO — Server Parser Lab 1.1 — Revisão técnica do PR #635 (para leitura humana)

Data: 2026-12-14.

- Revisor: Claude (auditoria própria, refeita do zero nesta missão; a revisão do agente do Lab 1.0 **não** substitui esta).
- PR #635, head `6b59c67e`, Draft, não mesclado.
- **Esta revisão não é a aprovação humana exigida pela Fase 14.** Ela prepara essa aprovação.

Legenda: PASS · PARTIAL · FAIL · BLOCKED · NOT TESTED.

## 1. Onde olhar primeiro

O diff entre `lab/server-parser/engine_a/` (cópia exata do oficial, `4f7466ec`) e `engine_b/` tem **4 arquivos e 339 linhas**. Os outros 21 arquivos do motor são idênticos.

| Ordem | Arquivo                      | Funções                                                                               | Por que importa                                                                                                            |
| ----- | ---------------------------- | ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| 1     | `engine_b/parser.py`         | `_prefetch_plain_event_frames` (B1/B1b) e o laço de eventos em `extract_raw_material` | Troca 45+ leituras da demo por uma. É a maior parte do ganho e o ponto que depende do comportamento interno do demoparser2 |
| 2     | `engine_b/parser.py`         | `_fast_records`, `_fast_column_values` (B5/B6), `_dependency_versions_proven`         | Reproduz `DataFrame.to_dict("records")` sem chamá-lo. Depende do pandas                                                    |
| 3     | `engine_b/parser_child.py`   | `_dump_streaming` (B3)                                                                | Escreve o arquivo que atravessa a fronteira de processo (o contrato)                                                       |
| 4     | `engine_b/forensic_audit.py` | `deterministic_digest` (B4)                                                           | Produz digests gravados no contrato forense                                                                                |
| 5     | `engine_b/raw_evidence.py`   | `_range`, `field_coverage` (B2)                                                       | Cobertura de campos do RAW                                                                                                 |

O resto do PR são ferramentas de laboratório (`lab/server-parser/tools/`) e documentos. Nada é importado por `services/`, `src/`, `supabase/` ou pelos workflows (conferido com grep nesta missão).

## 2. Mudança por mudança

### B1/B1b — eventos numa passada (`parser.py`)

**O que muda:**

- Antes do laço de eventos, `parse_events([eventos simples])` lê todos os eventos sem propriedades extras numa única passada.
- No laço, o evento usa o frame do lote. Se não estiver no lote, ou se a conversão falhar, usa o caminho original `_parse_event_with_context`.
- `player_death`, que pede X/Y/Z, nunca entra no lote.

**Por que a saída não muda:**

- No demoparser2 0.42.2, `parse_event` e `parse_events` montam o mesmo parser. Só a lista de eventos desejados difere, e os pontos que dependem dela tratam cada evento separadamente. Isso foi lido em `lib.rs` por mim e pelo revisor anterior.
- Evento com 0 linhas: some do lote e recebe `[]`, que é o que `parse_event` devolve.
- Erro de conversão: derruba o lote inteiro (`?`), e B volta ao caminho de A.

**Erros:**

- Qualquer exceção do lote → `{}` → todos os eventos vão pelo caminho de A.
- `MemoryError`, `KeyboardInterrupt`, `SystemExit`, `GeneratorExit` e `CancelledError` propagam, como em A.
- Um erro ao converter um frame do lote vai para o caminho de A daquele evento, que o registra só para aquele evento (correção MAJOR-1 do Lab 1.0).

**Memória:** os frames de todos os eventos simples coexistem até cada um ser consumido (`pop`). Em A existia um por vez. O pico total ainda é menor em todas as demos medidas.

**Evidências:**

- 28/28 demos idênticas;
- 174 frames do lote iguais a `parse_event` real (4 demos);
- 16 eventos omitidos conferidos;
- falha forçada do lote → saída de A;
- erro injetado na conversão → saída de A.

Situação: **PASS**.

### B5/B6 — registros coluna a coluna (`parser.py`)

**O que muda:**

- Monta os registros com `tolist()` por coluna mais `zip`, em vez de `to_dict`.
- Strings iguais (B5) e números iguais (B6) passam a ser um único objeto.
- Só aceita: `DataFrame` exato, colunas únicas, colunas numpy bool/int/uint/float e o `str` do pandas com NaN.
- Zero e NaN nunca são compartilhados, para preservar `-0.0` e NaN.

**Trava de versões:**

- B1, B5 e B6 só funcionam com demoparser2 0.42.2, pandas 3.1.1 e numpy 2.5.5 instalados.
- Com outras versões, os caminhos de A são usados.

**Evidências:**

- verificação sombra em 27 demos: 51,1 milhões de linhas e 1.457 frames, comparação estrita;
- 300 frames sintéticos;
- teste de mutação: remover a proteção do zero produz 61 diferenças.

Situação: **PASS**.

### B3 — escrita do resultado (`parser_child.py`)

**O que muda:**

- `json.dump` (encoder em Python) vira `_dump_streaming`, que usa o encoder C em pedaços.
- Mesmos separadores (`", "`, `": "`), `ensure_ascii=False`, `allow_nan=True`.
- O arquivo temporário e o `os.replace` atômico **não mudaram**: um processo morto no meio da escrita não deixa resultado parcial.

**Diferenças só em erro:**

- Uma referência circular daria `RecursionError` em vez de `ValueError`. O resultado do parser não tem ciclos.
- As notas de exceção de um `UnicodeEncodeError` mudam.
- Uma saída bem-sucedida nunca muda.

**Ponto de atenção (memória, não correção):** `_nested` olha só o primeiro e o último item de cada lote de 4.096. Uma lista com containers só no meio é codificada de uma vez: o resultado é o mesmo, com pico transitório maior. Não ocorre nos resultados reais medidos.

Situação: **PASS** (200 estruturas aleatórias, 28/28 demos).

### B4 — hash forense em lotes (`forensic_audit.py`)

**O que muda:** listas exatas (`type is list`) com mais de 4.096 itens têm o SHA-256 alimentado em lotes com os mesmos bytes de `json.dumps(sort_keys=True, separators=(",", ":"))`.

**Erros:** dados não serializáveis dão o mesmo tipo de exceção (47 casos testados, incluindo o tipo de erro).

Situação: **PASS**.

### B2 — cobertura de campos numa passada (`raw_evidence.py`)

**O que muda:**

- `_range` usa min/max numa passada, em vez de ordenar.
- `field_coverage` converte o tick de cada linha uma vez.
- Mesmos valores, mesma ordem e mesmos extremos.

**Diferença teórica:** B converte o tick de linhas em que A não o converteria. Só poderia gerar erro com um tick inteiro acima de 1e308, e nesse caso A também falharia, porque `tick` é uma das propriedades cobertas.

Situação: **PASS**.

## 3. Itens transversais

| Item                      | Achado                                                                                                                                                                                                          | Situação         |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| Contratos                 | o arquivo entregue ao pai é idêntico byte a byte; `parser_isolated.py`, `app.py`, `worker.py`, `hot_payload.py` e `raw_artifact.py` não mudam                                                                   | PASS             |
| Encerramento de processos | fronteira de processo inalterada; timeout, SIGKILL e limite de memória têm o mesmo desfecho em A e B; 0 órfãos                                                                                                  | PASS             |
| Integridade de arquivos   | escrita atômica inalterada; SHA da demo conferido antes de cada execução no laboratório                                                                                                                         | PASS             |
| Concorrência              | nenhum estado global novo além de um cache de versão (cálculo idempotente); 1/2/4 jobs com saídas idênticas                                                                                                     | PASS (2 vCPU)    |
| Memória                   | pico do filho −18% a −30%; pico do pai **não medido no Lab 1.0** (ver `SERVER_PARSER_LAB_1_1_PARENT_PROCESS.md`)                                                                                                | PARTIAL          |
| Versões de dependência    | **achado novo desta missão**: o pandas **3.1.2** já está no PyPI, e o Dockerfile de produção instala `requirements.txt` sem lock (só as 4 dependências diretas fixadas). Um novo build hoje traria pandas 3.1.2 | PARTIAL (ver §4) |

## 4. Achado novo: build sem lock (afeta A e B)

**Medido nesta missão** (venv com o lock de produção, trocando só o pandas por 3.1.2; demo public-test60):

- **Motor A com pandas 3.1.2:** os dados parseados são idênticos aos do pandas 3.1.1. Só mudam o caminho do pacote instalado e os digests que dependem dele.
- **Motor B com pandas 3.1.2:**
  - a trava fecha B1/B5/B6 e a saída fica igual à de A;
  - o tempo cai só ~13% (23,0 s × 26,6 s, só B2–B4), contra ~48% com a trava aberta;
  - o pico cai 22% (806 × 1.028 MiB).
- **B5/B6 com a trava forçada aberta (só em teste):** 300/300 iguais a `to_dict` no pandas 3.1.2. Nenhuma demo real foi conferida assim, por isso a trava continua fechada para 3.1.2.

**Consequência:** uma promoção precisa **instalar a partir do lock com hashes** (o lock de 30 pacotes do PR #619). Sem isso:

- o motor B perde a maior parte do ganho em silêncio;
- o próprio motor A passa a rodar com versões não comprovadas. Esse risco já existe hoje, em qualquer rebuild do serviço oficial.

## 5. Perguntas abertas para o revisor humano

1. Aceita depender de comportamento interno do demoparser2 0.42.2 (`parse_events` igual a N × `parse_event`), protegido pela trava de versão?
2. Aceita o pico transitório maior de B1 (todos os frames de eventos simples ao mesmo tempo), dado que o pico total caiu em todas as demos?
3. Para promover: aceita mudar o Dockerfile para instalar do lock com hashes? Isso muda a forma de build do serviço oficial, também para A.
4. A comparação de HOT/RAW/métricas em homologação deve usar um projeto Supabase separado ou só um banco de laboratório sem a ponte? (ver `SERVER_PARSER_LAB_1_1_HOMOLOGATION_PLAN.md`)
5. Quem assina a revisão humana do #635?

## 6. Veredito técnico desta revisão

- **Nenhuma alteração encontrada que mude uma saída bem-sucedida do parser oficial**, nas versões comprovadas.
- **Diferenças só em erro:** tipo de exceção em ciclos e notas de exceção de codificação.
- **Diferença de desfecho sob limite:** B pode terminar onde A estoura timeout ou memória.
- As três estão documentadas.
- **Recomendação:** apto para homologação, **não** para produção. Falta o critério de build com lock e os critérios do §9 do relatório da missão.
