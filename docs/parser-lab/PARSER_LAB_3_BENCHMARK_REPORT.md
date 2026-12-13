# CS2 PRO PARSER LAB 3.0 — fases 4 e 8: benchmarks e benchmark contínuo

## Corpus (só demos reais; o limite de 128 MiB não foi alterado)

| Faixa                                   | Demo                                     | Bytes       | SHA-256     | Origem / estado                                                                                                                                               |
| --------------------------------------- | ---------------------------------------- | ----------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| pequena (~20 MB)                        | —                                        | —           | —           | **BLOCKED**: nenhuma demo CS2 real pequena e pública foi encontrada. O `/tmp/small.dem` local tem 20 MB, mas é um recorte, não uma demo real, e não foi usado |
| ~60 MB                                  | test60 (demoparser, `d3767705`)          | 60.601.900  | `84a1a419…` | pública; usada em todos os ambientes                                                                                                                          |
| ~80 / ~100 / ~120 MB / perto de 128 MiB | —                                        | —           | —           | **BLOCKED**: não há demos reais nessas faixas. Nada foi truncado nem sintetizado para preenchê-las                                                            |
| ~112 MB                                 | cache112 (demo do operador)              | 112.183.291 | `985f5b78…` | privada: **nunca** entrou na CI pública; só no laboratório e na máquina do agente                                                                             |
| > 128 MiB                               | faceit266, demo2_362, mirage390, nuke415 | 266–416 MB  | —           | fora do limite oficial: só aparecem em medições antigas do #630 (com limite elevado no build do laboratório), nunca como resultado da faixa oficial           |

Fixtures sintéticas (trunc50, magic8, zero4k_at40, header16) só testam falhas.

## Método

- Rodadas: 1 de aquecimento + pelo menos 3 medidas (CI). Na máquina real foram as rodadas que o
  operador pôde acompanhar.
- Estatísticas: mínimo, mediana, máximo, dispersão (máx − mín) / mediana e taxa de sucesso.
- Separação: cada linha identifica máquina, navegador, configuração (`config_key`) e versão do motor.
- Os motores A e B recebem os mesmos bytes, conferidos pelo SHA-256 da entrada (`sameDemoBytes`).

## Resultados por ambiente (motor B)

### test60

| Ambiente                                   | n medidas                                | mín / mediana / máx                 | Dispersão  | Sucesso      | Fonte                                                             |
| ------------------------------------------ | ---------------------------------------- | ----------------------------------- | ---------- | ------------ | ----------------------------------------------------------------- |
| W-REAL Edge 159, aba ativa                 | 5                                        | 43,2 / 43,3 / 45,2 s                | 5%         | 100%         | laboratório (Lab 2.0, 3.0)                                        |
| W-REAL Chrome 158, aba ativa (reiniciado)  | 4                                        | 42,2 / 43,4 / 44,5 s                | 5%         | 100%         | laboratório 3.0                                                   |
| W-REAL Chrome 158, aba **inativa**         | 4                                        | 164,2 / 214,9 / 226,6 s (+ 167,1 s) | —          | 100%         | laboratório 3.0 (não é desempenho do parser: prioridade de fundo) |
| L2 Chrome 158 headless                     | 2                                        | 47,2 / — / 50,8 s (total do Worker) | —          | 100%         | `chrome-driver.mjs`                                               |
| L2-Node (mesmo runner do Pyodide)          | 3                                        | 43,0 / 44,8 / 46,2 s                | 7%         | 100%         | `node-host.ts`                                                    |
| GH-LINUX, GH-WIN e GH-MAC (15 combinações) | ver `PARSER_LAB_3_ENVIRONMENT_MATRIX.md` | 41,7 – 109,5 s                      | ≤ 37% (VM) | 100% (60/60) | CI                                                                |

### cache112

| Ambiente                    | n   | mín / mediana / máx                  | Sucesso |
| --------------------------- | --- | ------------------------------------ | ------- |
| W-REAL Edge 159 (Lab 2.0)   | 3   | 54,8 / 57,8 / 59,2 s                 | 100%    |
| W-REAL Chrome 158 (Lab 2.0) | 1   | 334,3 s (aba inativa, provavelmente) | 100%    |
| L2 Chrome headless          | 1   | 50,5 s (total do Worker)             | 100%    |

### Motor A (Railway, 2 vCPU / 4 GB), para referência

| Demo     | n   | mín / mediana / máx  | Pico do processo do parse |
| -------- | --- | -------------------- | ------------------------- |
| test60   | 14  | 37,1 / 39,2 / 43,1 s | 1,04 GB                   |
| cache112 | 7   | 54,2 / 58,5 / 62,1 s | 1,39 GB                   |

## Lab 2.0 contra Lab 3.0

O motor B **não mudou de versão** nesta missão (`browser-official:b251853d7de9edf4`, WASM
`bf6e0d34`), porque nenhuma otimização passou no critério de aprovação. As diferenças medidas
vêm das condições de execução, não do parser:

| Métrica                            | Lab 2.0                                    | Lab 3.0                                                          | Por quê                                               |
| ---------------------------------- | ------------------------------------------ | ---------------------------------------------------------------- | ----------------------------------------------------- |
| Chrome W-REAL, test60              | 57,5 → 198,8 → 383,9 s                     | 42,2–44,5 s com a aba ativa                                      | causa identificada: aba inativa / prioridade de fundo |
| Edge W-REAL, test60                | 43,2–46,3 s                                | 42–52 s                                                          | igual (ruído)                                         |
| Ambientes com equivalência provada | 2 navegadores, 1 máquina                   | + 3 sistemas, 4 motores de navegador, perfis de 1–4 CPU e 4–8 GB | matriz da CI                                          |
| Jobs que podiam ficar presos       | sim (B abandonado = `running` para sempre) | não (`CLIENT_ABANDONED` em 10 min)                               | correção de resiliência                               |

## Benchmark contínuo (fase 8)

Cada execução registra:

- commit, versão do parser (motor A/B), hash do artefato WASM, hash e tamanho da demo;
- navegador, sistema, CPUs e memória declarada (`environment`);
- configuração (`config`); tempo total; tempo por etapa (`meta.timings`/`stages`);
- pico de memória com fonte; CPU (motor A); estado, falha e cancelamento; veredito;
- **tempo oculto da aba** (3.0).

| Recurso                      | Onde                                                                                                                                                                                                               |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Histórico                    | tabela `benchmarks` (SQLite do laboratório); diagnósticos em `diagnostics`                                                                                                                                         |
| Comparação entre versões     | `GET /api/benchmarks/compare?base=&head=`, por demo, ambiente e configuração                                                                                                                                       |
| Alertas de regressão         | veredito diferente de EQUIVALENT; NOT_COMPARABLE com os dois motores bem-sucedidos; taxa de sucesso menor; tempo ou memória medianos +10%. **Uma versão mais rápida com resultado diferente é reprovada** (testes) |
| Matriz automática por commit | workflow `parser-lab-3-matrix.yml`: falha se qualquer execução bem-sucedida tiver impressão digital ≠ motor A, se não houver referência ou se um ambiente tiver 0 sucessos                                         |
| Execuções abandonadas        | agora contam como falha no grupo do seu navegador (correção da revisão 3.0)                                                                                                                                        |

Comparações baseline × 2.0 × 3.0 × cada otimização: cada experimento de otimização tem baseline
própria, na mesma sessão (`PARSER_LAB_3_OPTIMIZATION_REPORT.md`). Como nenhuma variante foi
adotada, não existe uma "versão 3.0" do motor B diferente da 2.0 para o `/compare`. Ele fica
pronto para a próxima mudança real de motor.
