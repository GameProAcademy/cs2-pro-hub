# cs2.match-result.v1 — Cobertura histórica e backfill

**Não há job de backfill, de propósito.** O resultado é calculado na leitura, a partir das evidências já persistidas, por uma função pura e determinística:

- partidas antigas recebem resultado automaticamente, sem reprocessar demos;
- idempotente por construção (mesma evidência → mesmo resultado);
- nada a invalidar: se uma evidência mudar (reprocessamento autorizado, nova decisão de integridade), o próximo cálculo já reflete;
- nenhuma evidência, métrica, snapshot do Player DNA ou resultado oficial é modificado;
- custo: 1 RPC por carregamento do overview (62 ms para 21 partidas, limite de 200).

Cobertura atual (auditoria em `MATCH_RESULT_EVIDENCE.md`): 12 partidas recebem resultado reconstruído, 8 legadas ficam `INCOMPLETE` (o contrato de integridade não existia quando foram processadas; liberá-las exigiria reprocessamento, proibido nesta missão), 1 parcial fica `UNKNOWN`.
