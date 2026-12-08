# Tactical Lab — colaboração em tempo real (T11)

## Escolha final

**Supabase Realtime em canal privado** `team-board:<board_id>` (Broadcast + Presence), com **fallback automático por polling** do log de operações.

- Disponibilidade verificada no banco do Lovable Cloud (2026-12-08): `realtime.messages`, `realtime.topic()`, `realtime.send()` presentes. A publicação `supabase_realtime` não é usada (nada de `postgres_changes`).
- Autorização do canal: políticas em `realtime.messages` (`team_board_realtime_read` / `_write`) chamam `team_board_topic_allowed(realtime.topic())` → só membros do time da prancheta entram, enviam cursor e aparecem na presença. Forasteiros e anon não entram.

## Operações estruturais (desenhos)

1. O cliente cria a operação (`client_op_id`), mostra na hora (pendente, semitransparente) e chama `apply_board_ops`.
2. O RPC confere membro + permissão `edit_board`, grava em `team_board_ops` com `seq` monotônico por prancheta, atualiza `team_board_shapes` e **só então** transmite pelo servidor (`realtime.send`, canal privado).
3. Os outros aplicam em ordem de `seq`; quem enviou aplica pela resposta do RPC (não depende do próprio eco).

Conflitos: último escritor vence por forma (pelo `seq` do servidor); excluir é lápide; editar ou recriar uma forma excluída volta `DELETED` e o cliente avisa; reenvio com o mesmo `client_op_id` volta `dup` (idempotente).

## Cursores e presença

Transitórios, nunca vão para o banco. Cursores a cada ≥ 60 ms; somem após 3 s sem atualização.

## Recuperação

- Lacuna de `seq` detectada → busca as operações depois do último `seq` conhecido.
- Canal não fica `SUBSCRIBED` em 6 s, ou erro/fechamento → modo "Sincronizando (modo reserva)": polling de 1,5 s no log.
- Em modo ao vivo, polling de segurança a cada 10 s.

## Versões e passos

`save_team_board_version` grava snapshot (sem lápides) e passos; até 12 passos (quem, ação, utilitária, tempo, observação/plano B).

## Retenção

As pranchetas do time saem no expurgo de 30 dias após a dissolução (`team_retention_run`).
