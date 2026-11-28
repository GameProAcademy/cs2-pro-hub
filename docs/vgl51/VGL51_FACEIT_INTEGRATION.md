# VGL 5.1 — Integração FACEIT (Frente 2)

PR #453. Migration `20261128190000_vgl51_faceit_auto_sync`.

## 1. Estado antes (auditoria, 2026-11-28)

- **Arquitetura existente**, reaproveitada sem duplicar:
  - OAuth2 + PKCE (`faceit.oauth.server`);
  - fila `faceit_sync_jobs` com um job ativo por conexão (índice único parcial);
  - worker `runFaceitSyncWorker`, chamado pelo `pipeline-cron` a cada minuto;
  - motor canônico e Match Identity Resolver (`faceit.canonical.server`);
  - mapper de estatísticas (`mapFaceitMatchStatsToMetrics`);
  - proteção do PR #443: uma observação FACEIT ligada a uma demo nunca escreve sobre a linha da demo.
- **Gatilhos de sync:** só na conexão (`initial`) e no botão manual. **Não havia sync periódico**, então o comportamento efetivo das contas conectadas era "automático desligado".
- **Produção:** 1 conexão FACEIT (`zabumba10`), 0 partidas `data_source='faceit'`, 0 `match_sources` FACEIT, `lifetime = null`. A conta não tem histórico de CS2 na FACEIT.
- **Correção de um registro da VGL 5.0.** `loadPlayerOverview` lê **todas** as `match_metrics` do jogador, de qualquer fonte. Uma partida FACEIT com estatísticas já entraria em Minhas Partidas e nos agregados, sem regra por métrica. O "overview só de demos" da VGL 5.0 estava errado, e o teste de então só conferia strings.

## 2. Preferência de sincronização automática

| Estado (`player_connections.auto_sync`) | Comportamento                                                                                                                                          |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `NULL` (não escolhido)                  | Nada automático. O painel pede uma escolha explícita. Vale para as contas existentes, que preservam o comportamento efetivo, e para as novas conexões. |
| `true`                                  | O agendador enfileira um job `incremental` a cada 6 h.                                                                                                 |
| `false`                                 | Nada automático. "Sincronizar agora" e o envio de demos continuam funcionando, e nada é apagado.                                                       |

- **Escrita:** só pelo servidor (`setFaceitAutoSync`), depois de conferir que a conexão é do usuário e está `connected`. Não há policy de UPDATE para clientes, e a RLS não mudou.
- **Ativar** enfileira um `incremental` imediatamente. Não há duplicação: um job ativo por conexão, janela após o último sync e dedup pelo resolver.
- **Agendador** `enqueueDueFaceitAutoSyncs`: conexões `connected` + `auto_sync = true` com `last_sync_at` anterior a 6 h, no máximo 10 por tick, sempre `incremental`. O orçamento de chamadas, o backoff, a recuperação de jobs travados e a convergência são os do worker existente.
- **Desconexão:** o status deixa de ser `connected`, então a conexão não é mais enfileirada.

## 3. Normalização

- Uma partida nativa vira uma linha `matches` com `data_source='faceit'` (motor canônico existente) e uma linha `match_metrics` do jogador.
- Campos que a FACEIT não informa ficam `NULL`, nunca 0. Estados distintos na UI:
  - "Não informado pela FACEIT": campo ausente;
  - partida sem estatísticas: "A FACEIT ainda não publicou…";
  - falha de sync: estado do job no painel;
  - zero real: aparece como 0.

## 4. Regras por métrica nos agregados (`METRIC_SOURCE_POLICY`)

| Métrica         | Demo | FACEIT          | Regra                                                                                 |
| --------------- | ---- | --------------- | ------------------------------------------------------------------------------------- |
| Partidas        | sim  | sim             | contagem                                                                              |
| Taxa de vitória | sim  | sim             | só partidas com resultado conhecido                                                   |
| K/D             | sim  | sim             | Σabates ÷ Σmortes                                                                     |
| ADR             | sim  | sim             | Σ(ADR × rounds) ÷ Σrounds                                                             |
| HS%             | sim  | sim             | Σ(HS% × abates) ÷ Σabates                                                             |
| KAST            | sim  | só se informado | mesma definição; ausente sai do numerador e do denominador                            |
| Rating          | sim  | **não**         | fórmula do CS2 PRO sobre contagens da demo; o "Rating" de outra fonte é outra fórmula |
| Melhor Mapa     | sim  | **não**         | `map-rank-v1` usa o rating                                                            |
| Player DNA      | sim  | **não**         | sinais por evento (trades, utilitários, clutch…) que a FACEIT não fornece             |
| CS2 PRO Score   | sim  | **não**         | calculado a partir do DNA; a fórmula não muda                                         |

Com 0 partidas FACEIT em produção, nenhum número atual mudou. Quando houver partidas, Partidas, K/D, ADR, HS%, KAST e taxa de vitória terão uma **amostra maior**. Isso é ampliação de amostra, não mudança de fórmula.

## 5. Deduplicação e proteção das demos

- O PR #443 foi preservado: `faceitWritableMatchIds` mais `.eq("data_source","faceit")`.
- O vínculo FACEIT ↔ demo é feito pelo resolver canônico (identidade, não mapa/data parecidos) e fica registrado em `match_sources`. A partida aparece uma vez, com os dados da demo.

## 6. Minhas Partidas e Sala da Partida

- **Lista:** quando há origens misturadas, cada linha mostra a tag "FACEIT · Importado automaticamente" (curta no mobile) ou "Demo".
- **Sala FACEIT:** o cabeçalho comum (mapa, data, resultado), mais:
  - origem: competição, região, data do sync e link https faceit.com validado;
  - times e placar;
  - números do jogador;
  - aviso de que Rounds, Duelos, Mortes, Utilitários, Mapa e Replay dependem da demo, com CTA para enviá-la.
- **Nenhuma aba de demo e nenhum evento simulado.**

## 7. Pendências por dependência externa

Para provar de ponta a ponta com partida real é preciso uma conta FACEIT autorizada **com partidas de CS2**. Passo a passo mínimo:

1. Em Perfil → FACEIT, conectar (ou reconectar) uma conta com histórico de CS2.
2. Escolher "Ativar sincronização automática", ou usar "Sincronizar agora".
3. Esperar 1–2 minutos (worker no `pipeline-cron`) e abrir Minhas Partidas: as partidas aparecem com a tag FACEIT, e a Sala abre a visão FACEIT.

Enquanto isso não acontecer, a integração **não** está declarada validada de ponta a ponta.
