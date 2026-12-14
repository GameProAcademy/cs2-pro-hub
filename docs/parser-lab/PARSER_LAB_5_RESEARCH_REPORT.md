# CS2 PRO — Browser Parser Lab 5.0 — Pesquisa tecnológica (cs2parser, WASM, Workers, memória, ciclo de vida)

Data: 14/12/2026. Branch isolada: `lab/parser-lab-5-0`, criada a partir de `c6ab210a` (head do PR #634).

Não foram alterados:
- PR #634, PR #635, `main`, Railway (produção e lab), Lovable e a extensão;
- o parser oficial e o motor do Lab 4.0.

Nada aqui foi para produção. Esta fase é **pesquisa e medição**. Nenhuma otimização de motor foi implementada, porque nenhuma ficou comprovada contra o contrato oficial (seção 10).

## Legenda de ambientes

- **FÍSICO:** PC do usuário. Windows, 20 threads, ≥16 GB, Chrome 158 / Edge 159. Dados do relatório físico de 14/12, 02:26–04:40.
- **CONTAINER:** Linux com 2 vCPU e 7,8 GB.
  - Navegador: Chromium 158 headless (Playwright).
  - A instância foi reiniciada às 14:19. Todas as comparações de velocidade em contêiner usam a mesma instância (a "instância 2"). Os números da instância 1 estão nos arquivos, mas não são comparados com os da instância 2.
- **NODE:** Node 22.23 no mesmo contêiner.
- **CGROUP:** Chromium do contêiner dentro de um cgroup v1 de memória (`memory.limit_in_bytes`).
  - É isolamento de memória, **não** uma máquina física com 4/8 GB.
  - A máquina tem 7,8 GB, então o limite de "8 GB" não é distinguível de "sem limite".

## 1. Estado real do Lab 4.0 — PASS

| Item | Valor verificado |
|---|---|
| PR #634 | aberto, **Draft**, não mergeado; head `c6ab210a718b8668ec6a09993c521f6d15d8b2bd`, base `lab/parser-lab-3-0` |
| Branch | `lab/parser-lab-4-0` = `c6ab210a` |
| Código testado | `16d55fa7`. `16d55fa..c6ab210` altera **só** `docs/parser-lab/PARSER_LAB_4_VALIDATION_REPORT.md` (+418 linhas) |
| Cópias aceleradas | `lab/parser-lab/accel/cs2pro_lab_accel.py`, SHA-256 `b5829cf5b4d2f6a006d5c9872969d056b3f5410d0480c49dfb30d7abffb9a26b` (= `accelSha b5829cf5b4d2f6a0` registrado nas 55 execuções físicas) |
| Railway lab `parser-lab` | ativa: `596aef53` @ `16d55fa` (SLEEPING); `c6ab210` foi SKIPPED (só docs) |
| Workflows em `16d55fa`/`c6ab210` | "Parser Lab 4.0", "Parser Lab", "WASM provenance": todos `success` |
| PR #635 (Server Parser) | aberto, Draft, `cd4cc8bb`; serviço `parser-homolog` no mesmo projeto lab. **Não tocado** |

Arquitetura auditada (`src/lib/browser-official/*`):
- O pipeline oficial em Python (Pyodide 314.0.8) roda num Worker de módulo.
- O Python chama o demoparser2 0.42.2 (WASM) por uma ponte síncrona.
  - Instância "bounded".
  - Demo lida do `File` por `FileReaderSync` em janelas de 8 MiB, sem copiar a demo inteira.
- Plano de chamadas do test60 = **14 chamadas**: `parseHeader`, 2 listagens, `parseEventFrames` com 45 eventos, `player_death`, `round_end`, `playerInfo`, `parseTicks` com **90 props × 4.949 ticks**, granadas e 5 `parseTicks` pequenos.
- O prefetch (Lab 4.0) adianta 7 dessas chamadas num segundo Worker com outra instância WASM. Os buffers são transferidos (ownership).

As conclusões do relatório físico **continuam válidas**: o código servido e testado é `16d55fa` e não mudou.

## 2. Pesquisa cs2parser 3.1.1 — PASS (leitura de código, docs, changelog, PR #43)

Fonte: <https://github.com/osztenkurden/cs2parser>, clonada em `f0b1934` (release 3.1.1, 08/12/2026). Licença MPL-2.0.

As issues não puderam ser lidas: o GitHub bloqueia a busca de issues para o agente (robots), e a API REST negou acesso a este repositório. **NOT TESTED**.

### Funcionamento, segundo código e docs

- **`DemoReader` com tipo dependente do modo** (3.0, 30/11/2026). Os modos de `EntityMode` são:
  - `NONE`: só eventos e userinfo;
  - `GAME_RULES`;
  - `GAMEPLAY`: jogadores, pawns, times, regras, C4, armas, granadas, projéteis;
  - `gameplayWith([...])`;
  - `ALL`.
- **Entrada:** `File`/`Blob` lido sob demanda, `ReadableStream`, `Uint8Array` (o docs avisa: memória alta), caminho de arquivo (Node).
  - No browser: `parseDemo(file.stream())`.
  - `cancel()` e o resultado `{complete | incomplete | cancelled}` são explícitos.
- **Snappy:** decoder em WASM escrito em C (`wasm/snappy.c`), embutido no bundle.
  - Reutiliza armazenamento.
  - `release()` em conclusão, falha e cancelamento.
  - Não exige cross-origin isolation.
- **Entidades:**
  - Caminho rápido em WASM (`wasm/entities.c`) por lote de pacotes, com fallback JS para snapshots e esquemas não suportados.
  - Estado e callbacks em JS.
- **Pipeline com Worker** (`pipeline: true`, 3.0), confirmado em `src/parser/entities/entityPipeline.ts`:
  - `BATCH_JOBS = 256`, `BATCH_BYTES = 2 MiB`, `MAX_IN_FLIGHT = 4`;
  - pacotes e registros vão por `postMessage` com **transfer** e voltam como buffers "spare" reutilizados (ping-pong sem realocar);
  - `worker.terminate()` no fechamento;
  - sem `SharedArrayBuffer`;
  - o thread principal aplica os registros em ordem.
  - Documentação: ganho de "about 5-10%" numa partida completa (1,85 s contra 2,0 s em 259 MB). A thread principal continua sendo o gargalo.
- **PR #43 (histórico de performance)**, benchmark do bot de CI, EPYC 9V74, demo de 314 MB:

  | Modo | Vazão | Tempo | RSS |
  |---|---|---|---|
  | `NONE` | 239,6 MB/s | 1,3 s | 91 MB |
  | `ALL` | 53,8 MB/s | 5,8 s | 106 MB |

  - Buffer inteiro: RSS de 501 MB, contra 104 MB por caminho.
  - Upstream: 30 casos de browser verificados (Playwright chromium/firefox/webkit). É alegação do projeto, não teste nosso.

### Fato medido aqui: possível limitação upstream

No test60 em `GAMEPLAY`, `round_end`/`round_start` = **0** (§4). Motivo, pelo código (`gameEventEmitter.ts`):
- no modo com entidades, os eventos de round crus são suprimidos;
- os sintéticos dependem de `m_nRoundEndCount`, que **não existe** nas propriedades de game rules desta demo (94 props, nenhuma `RoundEndCount`).

No modo `NONE`, os 10 `round_end` crus aparecem com os mesmos ticks do oficial. No cache112 ocorre o contrário: o oficial não tem `round_end` e o cs2parser emite 11 sintéticos.

## 3. Benchmark (velocidade e memória)

> O **escopo é diferente**, e isso é decisivo:
> - Lab 4.0 / base = parse **+ construção completa do contrato HOT oficial** (forensic v2, gates, trajetórias, 4.096 amostras etc.).
> - cs2parser = parse + coleta dos **ingredientes** (eventos, posições e economia em 4.096 ticks).
>
> Os tempos não são do mesmo trabalho. São a ordem de grandeza do custo de obter os dados brutos.

### Velocidade — test60 (60,6 MB), 5 execuções por cenário

| Cenário | Ambiente | Tempo médio | Status |
|---|---|---|---|
| A. Base (oficial em Pyodide) | FÍSICO Chrome/Edge, 1º plano | 41,4 / 41,2 s | PASS (relatório físico) |
| A. Lab 4.0 | FÍSICO Chrome/Edge, 1º plano | 33,4 / 33,1 s | PASS |
| A. Base | CONTAINER inst. 2 | **76,3 s** (72,8–84,6; n=4, rodada 1 descartada por contaminação) | PASS |
| A. Lab 4.0 | CONTAINER inst. 2 | **42,9 s** (41,4–45,0; n=4) | PASS |
| A. Lab 4.0 sem prefetch | CONTAINER inst. 2 | **48,8 s** (43,7–53,7; n=4) | PASS |
| C. cs2parser em Worker dedicado | CONTAINER inst. 2 | **2,43 s** (2,31–2,54) | PASS |
| C. cs2parser no thread principal | CONTAINER inst. 2 | 2,33 s (2,07–2,67) | PASS |
| D. cs2parser + `pipeline` (no thread principal) | CONTAINER inst. 2 | 2,04 s (1,88–2,16) | PASS |
| D. cs2parser em Worker + `pipeline` (Worker aninhado) | CONTAINER inst. 2 | 2,13 s (1,93–2,30) | PASS |
| cs2parser `NONE` / `GAMEPLAY` | NODE | 0,40 s / 1,93 s; RSS 127 / 160 MiB | PASS |
| cache112 (112 MB) `NONE` / `GAMEPLAY` | NODE | 0,63 s / 3,11 s; RSS 114 / 127 MiB | PASS |
| cache112, Worker / Worker + pipeline | CONTAINER inst. 1 | 3,74 / 3,29 s | PASS (instância diferente) |
| Firefox, Safari | — | — | **NOT TESTED** (sem binários; Playwright WebKit ≠ Safari) |
| Chrome/Edge físicos com cs2parser | — | — | **NOT TESTED** (exigiria publicar uma página nova; não há serviço lab livre sem alterar o Lab 4.0) |

Throughput do cs2parser no browser (contêiner): ~25 MB/s em Worker com `GAMEPLAY` e amostragem de posições.

### Memória — CONTAINER inst. 2, soma de VmRSS de todos os processos do Chrome, amostras de 50–100 ms

| Cenário | Pico total | Δ sobre o ocioso | Após conclusão |
|---|---|---|---|
| Base | 2.030 MiB | **+1.214 MiB** | 858 MiB em 10 s |
| Lab 4.0 | 1.775 MiB | **+964 MiB** | 865 MiB em 10 s |
| Lab 4.0 sem prefetch | 1.865 MiB | +1.061 MiB | 866 MiB em 10 s |
| cs2parser em Worker | 937 MiB | **+103 MiB** | 888 MiB em 3 s |
| cs2parser em Worker + pipeline | 972 MiB | +139 MiB | — |

No cgroup, a carga real única do Chrome inteiro, sem contar páginas compartilhadas duas vezes, foi:
- Lab 4.0: 1.111–1.496 MiB;
- base: 1.426–1.436 MiB;
- **cs2parser: 328–346 MiB.**

**CPU:** o cs2parser usou 2,5 s de CPU (Worker) e 3,6 s com pipeline. O pipeline troca ~1 s de CPU extra e +36 MiB por −12 % de tempo.

**Cancelamento:**
- cs2parser (NODE): `cancel()` aos 300 ms → `cancelled` em 426 ms. Aos 1.000 ms → `cancelled` em 1.020 ms. Um reader novo depois do cancelamento parseia normalmente (73 kills).
- Lab 4.0: cancelamento por `terminate` já validado no Lab 4.0 (`CLIENT_CANCELLED` em 7,9 s, físico).

## 4. Equivalência de dados (cs2parser × parser oficial)

Comparação no nível de tick: `(tick, atacante, vítima, arma, headshot)` etc., sem adaptar silenciosamente.
- Referência test60: saída oficial em CPython (`cpy_base_1`, demoparser2 0.42.2).
- Referência cache112: motor B do Lab 4.0, que já provou ser equivalente ao oficial.

| Dado | test60 | cache112 | Status |
|---|---|---|---|
| Kills (atacante, vítima, arma, headshot, tick) | 62/62 idênticos; +11 do cs2parser fora das janelas de round que o oficial descarta (pós-round_end e pós-partida) | 83/83 contidos; +11 extras | PASS (dado bruto) |
| Dano (`player_hurt`) | 258/258 | 258/258 | PASS |
| Tiros (`weapon_fire`) | 1.482/1.482 (o cs2parser usa o prefixo `weapon_`, normalizado) | 1.634/1.634 | PASS |
| Bomba (beginplant/planted/begindefuse/defused/exploded) | 18/18 | 11/11 | PASS |
| Granadas/utilitários (detonações, blind, inferno) | 281/281 | 143/144; o faltante (`decoy_detonate`) não foi assinado no nosso harness | PASS |
| Posições (4.096 amostras oficiais) | **4.096/4.096 bit a bit** | 4.096/4.096 | PASS |
| Economia (saldo, gasto total, gasto no round) | 4.096/4.096 | 4.096/4.096 | PASS |
| Jogadores (steamids) | iguais | oficial = 0 jogadores; cs2parser = 10 | PARTIAL (regras do oficial diferem) |
| `round_end` | **0 em `GAMEPLAY`** (10 em `NONE`, ticks idênticos) | oficial = 0; cs2parser = 11 sintéticos | **FAIL** como substituto direto |
| Ângulos de mira (pitch/yaw) | 1.261/4.096 bit a bit; diferença máxima 1,5×10⁻⁵° (2⁻¹⁶) | — | **FAIL** para equivalência bit a bit |
| Posição da vítima no kill | diferença de até 2,45 u (lido no fim do tick, não no estado do evento) | — | PARTIAL |

Mapeamento das 82 props de `parse_ticks` usadas pelo contrato (demoparser2 nativo × campos do cs2parser, 14.844 linhas):
- **67/82 têm campo direto com valores idênticos.** Exemplos: X/Y/Z, saldo, vida, armadura, `team_num`, todas as flags de game rules, estatísticas de partida.
- **15 exigem derivação**, não são idênticas ou não estão no mesmo campo:
  - `pitch`/`yaw`: quantização diferente;
  - `velocity*`: o demoparser2 deriva das posições;
  - `is_airborne`;
  - `game_time`: 383,05 contra tick/64 = 313,3;
  - `active_weapon_name`: "MAC-10" contra "mac10";
  - `active_weapon_ammo`, `total_ammo_left`;
  - `damage_total`, `utility_damage_total`, `enemies_flashed_total`, `objective_total`: o helper devolve 0 onde o demoparser2 devolve 239.
- Atenção: em algumas props (ex.: `ace_rounds_total`) o "match" é inconclusivo, porque o valor foi constante no trecho.

Arquivos: `lab/parser-lab-5/research/results/`.

**Resposta:**
- O cs2parser **não pode substituir** o motor atual sem mudar a saída oficial. O contrato HOT é produzido pelo código Python oficial a partir de frames do demoparser2, e a regra é equivalência exata.
- Os **dados brutos** necessários ao CS2 PRO estão presentes e são, em grande parte, idênticos.

## 5. Tecnologias modernas — avaliação (benefício × custo)

| Tecnologia | Benefício esperado para o Browser Parser | Custo/limite | Decisão |
|---|---|---|---|
| WASM em C/Rust num passe único (cs2parser já faz: Snappy + entidades) | **alto**: o passe de dados cai de dezenas de segundos para ~2 s | adaptar o contrato (§9) | investigar (Lab 5.1) |
| Web Worker dedicado | o parse e o reporte saem do thread principal (§6) | baixo | adotar (o Lab 4.0 já parseia em Worker; falta o reporte) |
| Transferable ArrayBuffer + pool de buffers (padrão do cs2parser) | evita cópias entre threads | baixo | já usado (prefetch) |
| ReadableStream / BYOB | ler sem copiar a demo inteira | o Lab 4.0 já lê em janelas de 8 MiB por `FileReaderSync` | sem ganho adicional demonstrado |
| `pipeline` do cs2parser (256 pacotes, 4 em trânsito) | −12 % de tempo | +36 MiB, +1 s de CPU, Worker aninhado | opcional; ganho pequeno |
| SharedArrayBuffer / WASM threads / Atomics | paralelismo real dentro do WASM | exige COOP+COEP (cross-origin isolation) na página e em todos os subrecursos | **rejeitado agora**: o ganho já vem do passe único; o custo de isolar o app é alto |
| WASM SIMD | acelera decodificação de bits | sem perfil que mostre gargalo vetorizável | NOT TESTED |
| Worker pool / paralelismo por intervalos de FullPacket | o cs2parser tem experimento Bun-only (`benchmark-workers.mjs`) | não altera `parseDemo`; duplica a gravação por worker | NOT TESTED; baixo valor com o passe de ~2 s |
| WebGPU, OffscreenCanvas | nenhum benefício concreto para parse binário sequencial | — | rejeitado |
| Pyodide | executa o código oficial (equivalência) | runtime de ~300–430 MiB fixo e ~4–11 s de carga | manter enquanto o contrato for Python |
| Zstd/Snappy | o cs2parser já usa Snappy em WASM | — | sem ação |
| IndexedDB / BroadcastChannel / Page Lifecycle | persistência e recuperação (§6) | médio | adotar para o reporte |
| Wake Lock | só mantém a **tela** ligada; documento oculto não obtém o lock | — | só auxiliar; **não** resolve aba oculta |

## 6. Aba oculta e Edge — limitação estrutural

**Fatos medidos (físico):**
- Primeiro plano: 33–34 s.
- Troca de aba por 120 s: 131–132 s.
- Janela coberta: 153–154 s.
- Edge: reporte final atrasado ~9 min com a página oculta havia ~25 min. O cálculo terminou em 155 s; o heartbeat do thread principal parou em ~147 s.

**Fatos documentados (fontes primárias):**
- O Chrome estende o throttling de background aos **dedicated workers**.
- O Firefox coloca processos de abas em segundo plano em EcoQoS no Windows 11.
- **Congelar** uma página pausa timers, handlers e promises. A especificação do Page Lifecycle também pausa **dedicated workers** de documentos congelados.
- Chrome 133+ congela abas em segundo plano com uso intenso de CPU quando o Energy Saver está ativo.
- Sleeping Tabs do Edge = tecnologia de freezing do Chromium (padrão: 2 h de inatividade, configurável).
- Wake Lock: documento oculto não adquire o lock.

**Conclusão:** nenhuma arquitetura web garante execução contínua com a página oculta. Um Worker independente **não** escapa do throttling nem do congelamento.

O que é possível, sem hacks (sem áudio silencioso etc.):
1. **Reporte pelo próprio Worker.** O Worker grava o resultado em IndexedDB e o envia, sem depender de timers do thread principal. No caso do Edge, o Worker já tinha terminado: o atraso estava no thread principal.
2. **Checkpoint e retomada.** Persistir o estado mínimo (hash da demo, fase concluída, resultado parcial). No `resume`/`visibilitychange`, retomar ou reenviar. Em `document.wasDiscarded`, recomeçar a partir do resultado persistido.
3. **Encurtar a janela de exposição.** Com um passe de ~2–3 s (§9), o risco de throttling ou congelamento durante a execução cai drasticamente. Hoje a execução fica de 33 a 223 s exposta.
4. **UX:** avisar "mantenha a aba visível", mostrar progresso e tratar `freeze`/`resume`.

Safari e Firefox: **NOT TESTED** aqui; aplicar a mesma arquitetura sem prometer continuidade.

Status: **B — NOT TESTED** (desenho; implementação exige teste físico de longa duração).

## 7. Memória — mapa

Por que o Worker cai 42 % e o total do navegador cai pouco (CONTAINER inst. 2):

| Componente | Base | Lab 4.0 | Evidência |
|---|---|---|---|
| Chrome ocioso (browser, GPU, rede, renderer vazio) | ~810 MiB | ~810 MiB | `idleTotalBytes` |
| Python heap (linear memory do Pyodide, só cresce) | 702 MiB | 322 MiB | runs |
| Instância demoparser2 (WASM) | ~200–218 MiB | ~212 MiB | runs |
| **Soma reportada pelo Worker** | **~905 MiB** | **~525–534 MiB** | `peak_memory_bytes` |
| Δ total medido sobre o ocioso | +1.214 MiB | +964 MiB | tabela §3 |
| **Overhead não reportado** (Δ − Worker) | **~310 MiB** | **~430 MiB** | runtime Pyodide e código compilado, pacotes numpy/pandas, isolates V8 dos Workers (parser, hash, **prefetch**: 2ª instância WASM e frames), cópias de resultado no thread principal |

- A redução de 380 MiB no Worker vira ~250 MiB no total.
- Contra o total com o navegador ocioso, isso é −12,5 % no contêiner. No PC físico, com mais abas e app, foi −4 a −8 %.
- O overhead fixo do Pyodide **não cai** enquanto o contrato for executado em Python.
- O cs2parser inteiro custa +103 MiB, ou 328–346 MiB de carga do Chrome no cgroup.

**cgroup (container):**
- 4096 e 2048 MiB: tudo PASS.
- 1536 MiB: Lab 4.0 PASS (carga máx. 1.111 MiB).
- **1024 MiB:** Lab 4.0 e base **sem resultado em 100 s** (timeout; carga presa em 1.024 MiB). cs2parser PASS (328 MiB).
- 8 GB: não distinguível nesta máquina → **BLOCKED**.
- Físico 4/8 GB e VM descartável: **BLOCKED** (sem hypervisor; não alterei o Windows do usuário).

## 8. Prefetch — A/B

| Ambiente | Lab 4.0 | Sem prefetch | Ganho líquido |
|---|---|---|---|
| FÍSICO, 1º plano (20 threads) | 33,4 s | 33,8 s (só cópias aceleradas) | ≈ 0 (espera 3,2 s = economia 3,2 s) |
| FÍSICO, página oculta/coberta | 153–154 s | — | ~10 s (espera 0, economia 14–15 s) |
| CONTAINER, 2 vCPU | 42,9 s | 48,8 s | **~6 s (−12 %)** |

- **Memória:** o custo do prefetch não ficou demonstrado (dispersão maior que a diferença).
- **Decisão:** **não eliminar**. O benefício aparece onde o carregamento é lento (máquina com poucos núcleos, página oculta), justamente o perfil de máquina modesta. Em primeiro plano numa máquina rápida, o ganho é nulo.
- **Recomendação:** tornar o prefetch **condicional** (poucos núcleos ou página oculta). Iniciar mais cedo ainda não foi testado. Hipótese: ganho limitado, porque o Worker de prefetch compete com o carregamento do Pyodide pelos mesmos núcleos.
- Status: **PARTIAL**. Falta A/B físico em máquina de 4 núcleos.

## 9. Arquiteturas comparadas

| | A. Lab 4.0 | B. A + Worker independente e lifecycle | C. cs2parser no browser | D. C + pipeline | E. Híbrida: cs2parser alimenta o Python oficial |
|---|---|---|---|---|---|
| Velocidade (test60) | físico 33 s; container 43 s | = A | **~2,4 s** (só ingredientes) | ~2,1 s | projeção: carga Pyodide + Python 10–25 s + ~3 s (NOT TESTED) |
| Memória (Δ) | +964 MiB | = A | **+103 MiB** | +139 MiB | ~A − instância demoparser2 − prefetch (NOT TESTED) |
| Equivalência com o contrato oficial | **EQUAL** (provado no Lab 4.0) | = A | **não**: falta todo o contrato; round_end; ângulos | idem C | exige adaptador com frames idênticos aos do demoparser2: 67/82 props diretas; ângulos divergem |
| Aba oculta | 4–5× mais lenta | resultado preservado e reportado | exposição de ~2 s | idem | menor que A |
| Compatibilidade | Chrome/Edge testados | idem | upstream alega chromium/firefox/webkit; **nós só Chromium** | Worker aninhado | idem A |
| Segurança | resultado UNTRUSTED; o servidor decide | idem | idem + nova dependência MPL-2.0 | idem | idem |
| Complexidade e manutenção | conhecida | baixa adicional | **alta**: reescrever o contrato HOT em TS = 2ª implementação | idem | alta: adaptador com semântica do demoparser2 |
| Experiência do jogador | 33–43 s | igual, mais confiável | segundos | segundos | melhor que A |
| Status | PASS | NOT TESTED | PARTIAL (dado bruto PASS; contrato FAIL) | PARTIAL | NOT TESTED |

## 10. Otimizações

- **Implementadas no motor:** **nenhuma.** Nenhuma melhoria ficou comprovada mantendo o contrato oficial idêntico, que é a regra da missão.
- **Implementado na branch:** harness de pesquisa reproduzível em `lab/parser-lab-5/research/`:
  - benchmark Node/Chromium do cs2parser;
  - comparadores de equivalência por tick;
  - mapeamento automático das 90 props;
  - testes de cancelamento e de cgroup.

**Rejeitadas:**
- SAB/WASM threads (custo de COOP/COEP sem necessidade);
- WebGPU/OffscreenCanvas (sem aplicação);
- Wake Lock como solução (não funciona oculto);
- áudio silencioso e afins (proibido e não exime);
- substituir o motor pelo cs2parser diretamente (quebra o contrato);
- remover o prefetch incondicionalmente (perde ~6 s em máquina lenta).

## 11. Recomendação

1. **O Lab 4.0 continua sendo o baseline correto.** É a única arquitetura com equivalência provada. Mas não é "excelente": 33 s no melhor caso físico, 130–223 s oculto, ~1 GiB de memória.
2. **A evolução realmente superior é tecnológica e existe:** um passe único em WASM/TS (cs2parser) obtém os dados brutos em ~2 s com ~0,1–0,35 GiB, e a maior parte é idêntica ao oficial. O obstáculo não é desempenho, é o **contrato**.
3. **Próximo passo — Lab 5.1, arquitetura E com gate de equivalência:**
   - adaptador "demoparser2-compatível" sobre o cs2parser para as 14 chamadas;
   - a cadeia oficial de equivalência (contract chain EQUAL) como critério de aceite;
   - começar pelas 67 props diretas e pelos eventos;
   - resolver as 15 derivações;
   - decidir se a quantização dos ângulos é aceitável. Se não for, ela exige decoder compatível ou contribuição upstream.
4. **Em paralelo, independente do motor — arquitetura B:**
   - reporte pelo Worker, com persistência em IndexedDB e retomada em `resume`/`wasDiscarded`;
   - teste físico longo no Edge.
5. **Longo prazo (opção F):** portar o construtor HOT para TS/WASM só se o **servidor** também adotar a mesma implementação. Duas implementações divergentes do contrato são risco permanente.
6. Reportar upstream (cs2parser), em issues a abrir pelo mantenedor do CS2 PRO:
   - ausência de `round_end` em `GAMEPLAY` quando o game rules não tem `m_nRoundEndCount`;
   - diferença de quantização de `m_angEyeAngles`.

## 12. Classificação geral

| Item | Status |
|---|---|
| Auditoria do Lab 4.0 | PASS |
| Pesquisa cs2parser (código, docs, changelog, PR #43) | PASS |
| Issues do cs2parser | NOT TESTED (acesso bloqueado) |
| Benchmark A/C/D em Chromium do contêiner | PASS |
| Benchmark E | NOT TESTED (projeção) |
| Chrome/Edge físicos com cs2parser | NOT TESTED |
| Firefox / Safari | NOT TESTED |
| Equivalência de dados brutos | PASS (kills, dano, tiros, bomba, utilitários, posições, economia) |
| Equivalência do contrato oficial via cs2parser | FAIL (não produz o contrato; round_end; ângulos) |
| Memória (mapa) | PARTIAL (atribuição do overhead por componente não instrumentada) |
| Prefetch A/B | PARTIAL |
| 1/1,5/2/4 GB (cgroup do contêiner) | PASS em 1,5–4 GB; **FAIL do Lab 4.0 em 1 GB** (timeout); cs2parser PASS em 1 GB |
| 4/8 GB físicos ou VM | BLOCKED |
| Aba oculta: arquitetura B | NOT TESTED (desenho fundamentado) |
| Lab 5.0 motor | não implementado (sem melhoria comprovada no contrato) |
