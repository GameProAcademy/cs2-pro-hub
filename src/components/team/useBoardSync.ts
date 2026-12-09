/**
 * CS2 PRO TIMES — Tactical Lab live sync (T11).
 * - Structural ops: sent to `apply_board_ops` (server seq); the server broadcasts each confirmed op on
 *   the PRIVATE channel `team-board:<id>`; this client also applies its own confirmations from the
 *   RPC response, so it never depends on its own echo.
 * - Presence (who is on the board) and cursors (transient, never stored) on the same channel.
 * - Fallback: if the channel is not SUBSCRIBED within 6 s (or errors), poll the op log after the last
 *   seq every 1.5 s, and retry the live channel every 20 s until it subscribes. In realtime mode a slow safety poll (10 s) and seq-gap detection catch misses.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";

import { supabase } from "@/integrations/supabase/client";
import {
  applyConfirmed,
  emptyBoard,
  newId,
  settlePending,
  type BoardOp,
  type BoardShape,
  type BoardState,
  type ConfirmedOp,
} from "@/lib/team/boardModel";
import { applyBoardOps, boardOpsSince, type BoardDetail } from "@/lib/team/teamBoards.functions";

export type SyncMode = "connecting" | "realtime" | "polling";
export interface Peer {
  key: string;
  nick: string;
}
export interface RemoteCursor {
  key: string;
  nick: string;
  x: number;
  y: number;
  at: number;
}

export function useBoardSync(board: BoardDetail) {
  const qc = useQueryClient();
  const [state, setState] = useState<BoardState>(() => ({
    ...emptyBoard(board.lastSeq),
    shapes: Object.fromEntries(board.shapes.map((s) => [s.id, { shape: s.shape, seq: s.seq }])),
    tombstones: board.tombstones,
  }));
  const [mode, setMode] = useState<SyncMode>("connecting");
  // while in the fallback, try the live channel again every 20 s (self-healing)
  const [attempt, setAttempt] = useState(0);
  const [peers, setPeers] = useState<Peer[]>([]);
  const [cursors, setCursors] = useState<Record<string, RemoteCursor>>({});
  const [rejected, setRejected] = useState<string | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const keyRef = useRef(newId("tab"));
  const fetching = useRef(false);

  const catchUp = useCallback(async () => {
    if (fetching.current) return;
    fetching.current = true;
    try {
      const ops = await boardOpsSince({
        data: { boardId: board.id, seq: stateRef.current.lastSeq },
      });
      if (ops.length) setState((s) => applyConfirmed(s, ops).state);
    } catch {
      // next tick retries
    } finally {
      fetching.current = false;
    }
  }, [board.id]);

  const receive = useCallback(
    (ops: ConfirmedOp[]) => {
      let gap = false;
      setState((s) => {
        const r = applyConfirmed(s, ops);
        gap = r.gap;
        return r.state;
      });
      if (gap) void catchUp();
    },
    [catchUp],
  );

  useEffect(() => {
    let alive = true;
    let fallback: ReturnType<typeof setTimeout> | null = null;
    const topic = `team-board:${board.id}`;
    const start = async () => {
      try {
        await supabase.realtime.setAuth();
      } catch {
        // falls back below
      }
      if (!alive) return;
      const ch = supabase.channel(topic, {
        config: { private: true, broadcast: { self: false }, presence: { key: keyRef.current } },
      });
      channelRef.current = ch;
      ch.on("broadcast", { event: "op" }, ({ payload }) => {
        const p = payload as ConfirmedOp;
        if (typeof p?.seq === "number") receive([p]);
      })
        // the board's match link changed (link_team_board): re-read it now
        .on("broadcast", { event: "meta" }, () => {
          void qc.invalidateQueries({ queryKey: ["team", "board-link", board.id] });
        })
        .on("broadcast", { event: "cursor" }, ({ payload }) => {
          const c = payload as RemoteCursor;
          if (!c?.key || c.key === keyRef.current) return;
          setCursors((all) => ({ ...all, [c.key]: { ...c, at: Date.now() } }));
        })
        .on("presence", { event: "sync" }, () => {
          const st = ch.presenceState() as Record<string, Array<{ nick?: string }>>;
          setPeers(
            Object.entries(st).map(([key, metas]) => ({ key, nick: metas[0]?.nick ?? "#?" })),
          );
        })
        .subscribe(async (status) => {
          if (!alive) return;
          if (status === "SUBSCRIBED") {
            if (fallback) clearTimeout(fallback);
            setMode("realtime");
            await ch.track({ nick: board.me.nickname });
            void catchUp();
          } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
            setMode("polling");
          }
        });
      fallback = setTimeout(() => {
        if (alive) setMode((m) => (m === "realtime" ? m : "polling"));
      }, 6000);
    };
    void start();
    return () => {
      alive = false;
      if (fallback) clearTimeout(fallback);
      const ch = channelRef.current;
      channelRef.current = null;
      if (ch) void supabase.removeChannel(ch);
    };
  }, [board.id, board.me.nickname, catchUp, receive, attempt, qc]);

  useEffect(() => {
    if (mode !== "polling") return;
    const id = setTimeout(() => setAttempt((a) => a + 1), 20_000);
    return () => clearTimeout(id);
  }, [mode, attempt]);

  // polling fallback (1.5 s) or safety poll (10 s) in realtime mode
  useEffect(() => {
    const ms = mode === "realtime" ? 10_000 : 1500;
    const id = setInterval(() => void catchUp(), ms);
    return () => clearInterval(id);
  }, [mode, catchUp]);

  // cursor expiry
  useEffect(() => {
    const id = setInterval(() => {
      setCursors((all) =>
        Object.fromEntries(Object.entries(all).filter(([, c]) => Date.now() - c.at < 3000)),
      );
    }, 1000);
    return () => clearInterval(id);
  }, []);

  const lastCursor = useRef(0);
  const sendCursor = useCallback(
    (x: number, y: number) => {
      const now = Date.now();
      if (now - lastCursor.current < 60) return;
      lastCursor.current = now;
      void channelRef.current?.send({
        type: "broadcast",
        event: "cursor",
        payload: {
          key: keyRef.current,
          nick: board.me.nickname,
          x: Math.round(x),
          y: Math.round(y),
        },
      });
    },
    [board.me.nickname],
  );

  const submit = useCallback(
    async (ops: BoardOp[]) => {
      setState((s) => ({ ...s, pending: [...s.pending, ...ops] }));
      const r = await applyBoardOps({ data: { boardId: board.id, ops } }).catch(() => null);
      if (!r || !r.ok) {
        setRejected(r && !r.ok ? r.error : "NETWORK");
        setState((s) => ({
          ...s,
          pending: s.pending.filter((p) => !ops.some((o) => o.client_op_id === p.client_op_id)),
        }));
        return;
      }
      const confirmed: ConfirmedOp[] = r.data
        .filter((x) => (x.status === "ok" || x.status === "dup") && typeof x.seq === "number")
        .map((x) => {
          const o = ops.find((op) => op.client_op_id === x.client_op_id) as BoardOp;
          return { ...o, seq: x.seq as number };
        });
      setState((s) => {
        const settled = settlePending(s, r.data);
        if (settled.rejected.length) setRejected(settled.rejected[0] ?? null);
        return settled.state;
      });
      receive(confirmed);
    },
    [board.id, receive],
  );

  const add = (shape: BoardShape) =>
    submit([{ client_op_id: newId("op"), op: "add", shape_id: newId("sh"), shape }]);
  const update = (id: string, shape: BoardShape) =>
    submit([{ client_op_id: newId("op"), op: "update", shape_id: id, shape }]);
  const remove = (id: string) =>
    submit([{ client_op_id: newId("op"), op: "delete", shape_id: id }]);

  return {
    state,
    mode,
    peers,
    cursors,
    rejected,
    clearRejected: () => setRejected(null),
    sendCursor,
    add,
    update,
    remove,
  };
}
