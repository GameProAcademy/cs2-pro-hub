# CS2 PRO PARSER LAB 4.0 — fase 6: arquitetura híbrida (Python / Rust / WASM / JS / Workers)

Regra: nenhum segundo parser concorrente sem justificativa. Tudo abaixo executa o **mesmo**
demoparser2 0.42.2 e o **mesmo** código Python oficial; o que muda é onde e quando cada parte roda.

## 1. Arquitetura que o laboratório já roda (Lab 4.0)

```
página ──► Worker do motor B ──────────────────────────────────────────────► resultado
              │  ASSETS → PYODIDE → PACKAGES (+ cópias aceleradas em memória) → WASM → MOUNT → RUN
              │                                                                  ▲
              └─► Worker(s) de prefetch (só WASM, sem Python) ── resultados ──────┘
                   7 chamadas com argumentos constantes, durante o carregamento
```

| Camada             | Linguagem         | Papel                            | Mudou no Lab 4.0?                                          |
| ------------------ | ----------------- | -------------------------------- | ---------------------------------------------------------- |
| demoparser2        | Rust → WASM       | parse da demo                    | não (mesmo binário pinado)                                 |
| bridge GPF1        | TypeScript        | chamadas síncronas Python → WASM | não; ganhou um _wrapper_ de prefetch                       |
| Worker de prefetch | TypeScript + WASM | adianta chamadas independentes   | **novo** (laboratório)                                     |
| código oficial     | Python (Pyodide)  | RAW / evidência / HOT            | não; 6 funções trocadas em memória por cópias equivalentes |

## 2. Opções avaliadas

| Opção                                                              | Ganho medido / esperado                                      | Custo / risco                                                                                                   | Decisão                                             |
| ------------------------------------------------------------------ | ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| cópias Python equivalentes (fase 2)                                | run −40 %, heap Python −54 % (medido)                        | baixo; equivalência provada                                                                                     | aprovado no laboratório                             |
| prefetch em Worker (fase 5)                                        | WASM no caminho crítico −41 % (medido)                       | +1 instância WASM durante o carregamento                                                                        | aprovado no laboratório                             |
| threads no WASM (rayon)                                            | 1,6–1,9× por chamada em 2 núcleos (medido nativo)            | toolchain nightly + COOP/COEP                                                                                   | bloqueado nesta missão                              |
| mover `field_coverage`/`_records` para Rust                        | parte já resolvida em Python puro; ganho extra seria pequeno | um segundo lugar com a mesma lógica (Rust e Python) teria de ser provado equivalente e mantido junto do motor A | rejeitado (complexidade sem ganho que a justifique) |
| exportação Rust "multi-consulta" (uma passada para várias tabelas) | reduziria ~14 passadas a poucas (hipótese)                   | muda a forma das chamadas que o código oficial faz → exigiria mudar o parser oficial                            | proposta, não implementada                          |
| colunas numpy/pyarrow no lugar de `list[dict]`                     | memória e tempo (hipótese)                                   | muda o contrato oficial e o motor A                                                                             | não aplicável sem mudar o oficial                   |

## 3. Componentes Rust comparáveis ao motor A

Nenhum componente Rust novo foi criado. A única diferença de Rust/WASM em relação ao motor A é a
de sempre: o motor A usa o wheel nativo 0.42.2 (com threads rayon), o motor B o build WASM do
mesmo código (sem threads). A equivalência entre os dois está nos relatórios de equivalência.

## 4. O que levaria isso ao app oficial (decisão do dono, não tomada aqui)

1. As cópias Python só valem no app se o **código oficial** for mudado da mesma forma (para o
   motor A também) — senão o motor B estaria rodando código diferente do oficial.
2. O prefetch não muda código oficial; dependeria só de liberar o motor B (hoje proibido).
