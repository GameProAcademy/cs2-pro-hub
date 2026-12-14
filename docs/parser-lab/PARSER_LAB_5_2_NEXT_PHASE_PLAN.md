# CS2 PRO — Parser Lab 5.2 — Plano da próxima fase: HYBRID PARSER INTEGRATION 1.0

Plano de integração, não de descoberta. **Só começa com aprovação do dono.**

## Pré-condições (bloqueantes)

1. O dono aprova o Lab 5.2 (relatório final §J).
2. **Decisão do motor do navegador.** No Lab 5.2 os dois motores são equivalentes. O motor 5.2 (cs2parser + adaptador) tem:
   - tempo igual ou melhor que o caminho oficial em WASM;
   - um pouco mais de memória;
   - dependência de internals do cs2parser, isolada e com testes de contrato.

   A decisão entre eles é do dono (critérios no relatório final §K).
3. Pendências físicas resolvidas ou aceitas (relatório final §L).

## Etapas

| # | Entrega | Base já pronta no laboratório | Critério de aceite |
|---|---|---|---|
| 1 | Módulo de produto `browserParser.capability` | `hybrid/contracts.ts` `decideBrowserCapability` | testes iguais aos do lab + telemetria só com motivos |
| 2 | Supervisor + motor como Workers do app (origem própria, CSP com `worker-src blob:` e `wasm-unsafe-eval`) | `lifecycle/supervisor.ts`, `lifecycle/runStore.ts`, `browser/engine-worker.ts` | os 12 testes de ciclo de vida + sonda física em Chrome e Edge no domínio do app |
| 3 | Tabela de execuções no servidor (`ExecutionRecord`) com a chave de idempotência por motor | `hybrid/contracts.ts` | migração revisada; nenhuma escrita sem chave; RLS por usuário |
| 4 | Roteador: tenta o navegador; recusa, falha ou interrupção → upload oficial (o servidor processa) | `FALLBACK_MATRIX` | cada linha da matriz com teste de integração |
| 5 | Shadow: o servidor calcula o fingerprint e compara com o candidato | `tools/fingerprint.py`, `browser/page.ts` | divergências registradas só com caminhos; autoridade = servidor |
| 6 | Observabilidade: tempos por etapa, motivos de não início e de fallback, heartbeat | registros do lab (`timingsMs`, eventos) | painel sem dados de jogadores |
| 7 | Liberação gradual (flag por usuário de teste), só shadow | — | N demos por origem (FACEIT, GC, Valve, campeonatos) sem divergência |
| 8 | Decisão de política: aceitar o candidato VALIDATED como antecipação para a UI, com o servidor ainda como autoridade | resultados do shadow | decisão escrita do dono |

## Riscos a tratar na integração

- **Tempo físico ~3× o do contêiner** quando a janela não está em primeiro plano (HIPÓTESE do Lab 3.0/4.0, reforçada no 5.2). A UX tem que pedir para manter a aba ativa, ou aceitar o fallback.
- **`engineSilenceMs` 300 s**: um motor travado leva até 5 min para cair no fallback. Avaliar um checkpoint vindo do shim no lado Python (sem tocar no código oficial).
- **Atualização do cs2parser**: só pelo procedimento do contrato do adaptador.
- **Demos acima de 128 MiB** continuam no servidor: o limite do cliente não muda.
