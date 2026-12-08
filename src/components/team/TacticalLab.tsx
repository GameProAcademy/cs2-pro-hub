/**
 * CS2 PRO TIMES — Tactical Lab (T11): team boards on the official radar, edited together in real
 * time. Tools: VGL 7.0 drawing tools + CT/T players, smoke, flash, molotov, HE, bomb, marker.
 * Erase = click a shape; move = drag a token. Steps (≤ 12) and versions. No generic map.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowUpRight,
  Bomb,
  Circle,
  Eraser,
  MapPin,
  Minus,
  PenLine,
  RectangleHorizontal,
  Save,
  Type,
  Users,
} from "lucide-react";
import { useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

import { ShapeView } from "@/components/real/TacticalDrawing";
import { useBoardSync, type SyncMode } from "@/components/team/useBoardSync";
import { useI18n, useT, type TranslationKey } from "@/i18n";
import { simplifyStroke, type Shape } from "@/lib/annotations/shapes";
import { activeDutyMaps } from "@/lib/cs2/maps";
import { TOKEN_TOOLS, visibleShapes, type BoardShape, type BoardTool } from "@/lib/team/boardModel";
import type { TeamErrorCode } from "@/lib/team/teamCore";
import {
  BOARD_KINDS,
  BOARD_SIDES,
  createBoard,
  getBoard,
  listBoards,
  saveBoardVersion,
  updateBoard,
  type BoardDetail,
  type BoardStep,
} from "@/lib/team/teamBoards.functions";
import { cn } from "@/lib/utils";

const field =
  "h-10 w-full rounded-md border border-border bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50";
const btn =
  "inline-flex min-h-10 items-center justify-center gap-2 rounded-md border px-3 text-sm font-semibold disabled:opacity-50";

const TOKEN_STYLE: Record<string, { fill: string; label: string }> = {
  ct: { fill: "var(--side-ct)", label: "CT" },
  t: { fill: "var(--side-t)", label: "T" },
  smoke: { fill: "#d6d3d1", label: "S" },
  flash: { fill: "#fde047", label: "F" },
  molotov: { fill: "#f97316", label: "M" },
  he: { fill: "#ef4444", label: "HE" },
  bomb: { fill: "#dc2626", label: "C4" },
  marker: { fill: "var(--primary)", label: "★" },
};

function TokenView({
  s,
  onDown,
}: {
  s: BoardShape;
  onDown?: ((e: ReactPointerEvent) => void) | undefined;
}) {
  const st = TOKEN_STYLE[s.t] ?? { fill: "#fff", label: "?" };
  const [x, y] = s.p as [number, number];
  const r = s.t === "smoke" ? 34 : 20;
  return (
    <g onPointerDown={onDown} className={onDown ? "cursor-grab" : undefined} data-shape={s.t}>
      <circle
        cx={x}
        cy={y}
        r={r}
        fill={st.fill}
        fillOpacity={s.t === "smoke" ? 0.55 : 0.95}
        stroke="#000"
        strokeWidth={3}
      />
      <text x={x} y={y + 7} textAnchor="middle" fontSize={20} fontWeight={800} fill="#0b0b0b">
        {s.text ? s.text.slice(0, 3) : st.label}
      </text>
    </g>
  );
}

function radarSrc(map: string, level: string) {
  return `/radars/cs2/${map}-${level}.png`;
}

export function BoardList() {
  const t = useT();
  const { intlTag } = useI18n();
  const navigate = useNavigate();
  const q = useQuery({ queryKey: ["team", "boards"], queryFn: () => listBoards() });
  const maps = activeDutyMaps();
  const [title, setTitle] = useState("");
  const [map, setMap] = useState<string>(`de_${maps[0] ?? "mirage"}`);
  const [side, setSide] = useState<(typeof BOARD_SIDES)[number]>("t");
  const [kind, setKind] = useState<(typeof BOARD_KINDS)[number]>("execute");
  const [error, setError] = useState<TeamErrorCode | null>(null);
  const create = useMutation({
    mutationFn: () => createBoard({ data: { title, map, side, kind } }),
    onSuccess: (r) => {
      if (!r.ok) return setError(r.error);
      void navigate({ to: "/team/lab/$boardId", params: { boardId: r.data.id } });
    },
  });
  return (
    <div className="space-y-6">
      <form
        className="grid gap-2 rounded-xl border border-border bg-card p-4 sm:grid-cols-5"
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate();
        }}
        data-board-create
      >
        <input
          className={cn(field, "sm:col-span-2")}
          placeholder={t("team.lab.titlePlaceholder")}
          value={title}
          maxLength={80}
          onChange={(e) => setTitle(e.target.value)}
          aria-label={t("team.lab.title")}
        />
        <select
          className={field}
          value={map}
          onChange={(e) => setMap(e.target.value)}
          aria-label={t("team.stats.map")}
        >
          {maps.map((m) => {
            const code = m.startsWith("de_") ? m : `de_${m}`;
            return (
              <option key={code} value={code}>
                {code.replace(/^de_/, "")}
              </option>
            );
          })}
        </select>
        <select
          className={field}
          value={side}
          onChange={(e) => setSide(e.target.value as typeof side)}
          aria-label={t("team.lab.side")}
        >
          {BOARD_SIDES.map((s) => (
            <option key={s} value={s}>
              {t(`team.lab.side.${s}` as TranslationKey)}
            </option>
          ))}
        </select>
        <select
          className={field}
          value={kind}
          onChange={(e) => setKind(e.target.value as typeof kind)}
          aria-label={t("team.lab.kind")}
        >
          {BOARD_KINDS.map((k) => (
            <option key={k} value={k}>
              {t(`team.lab.kind.${k}` as TranslationKey)}
            </option>
          ))}
        </select>
        <button
          type="submit"
          className={cn(btn, "border-primary bg-primary text-primary-foreground sm:col-span-5")}
          disabled={title.trim().length < 2 || create.isPending}
        >
          {t("team.lab.create")}
        </button>
        {error ? (
          <p role="alert" className="text-sm text-destructive sm:col-span-5">
            {t(`team.err.${error}` as TranslationKey)}
          </p>
        ) : null}
      </form>
      {q.data?.length ? (
        <ul className="grid gap-2 sm:grid-cols-2" data-board-list>
          {q.data.map((b) => (
            <li key={b.id}>
              <Link
                to="/team/lab/$boardId"
                params={{ boardId: b.id }}
                className="block rounded-xl border border-border bg-card p-4 hover:border-primary"
              >
                <span className="font-display text-base font-bold text-foreground">{b.title}</span>
                <span className="block text-xs uppercase tracking-wide text-muted-foreground">
                  {b.map.replace(/^de_/, "")} · {t(`team.lab.side.${b.side}` as TranslationKey)} ·{" "}
                  {t(`team.lab.kind.${b.kind}` as TranslationKey)} · v{b.version} ·{" "}
                  {new Date(b.updatedAt).toLocaleDateString(intlTag)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">{t("team.lab.empty")}</p>
      )}
    </div>
  );
}

const TOOL_ICON: Partial<Record<BoardTool | "erase", typeof PenLine>> = {
  pen: PenLine,
  arrow: ArrowUpRight,
  line: Minus,
  circle: Circle,
  rect: RectangleHorizontal,
  text: Type,
  bomb: Bomb,
  marker: MapPin,
  erase: Eraser,
};
const TOOLS: Array<BoardTool | "erase"> = [
  "pen",
  "arrow",
  "line",
  "circle",
  "rect",
  "text",
  "ct",
  "t",
  "smoke",
  "flash",
  "molotov",
  "he",
  "bomb",
  "marker",
  "erase",
];

function ModeBadge({ mode, peers }: { mode: SyncMode; peers: number }) {
  const t = useT();
  return (
    <span
      className={cn(
        "inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold",
        mode === "realtime" ? "border-primary text-primary" : "border-border text-muted-foreground",
      )}
      data-sync-mode={mode}
    >
      <Users className="size-3.5" aria-hidden />
      {t(`team.lab.mode.${mode}` as TranslationKey)} · {peers}
    </span>
  );
}

function StepsEditor({ board, canEdit }: { board: BoardDetail; canEdit: boolean }) {
  const t = useT();
  const qc = useQueryClient();
  const [steps, setSteps] = useState<BoardStep[]>(board.steps);
  const [saved, setSaved] = useState(false);
  const save = useMutation({
    mutationFn: () => updateBoard({ data: { boardId: board.id, meta: { steps } } }),
    onSuccess: (r) => {
      if (r.ok) {
        setSaved(true);
        void qc.invalidateQueries({ queryKey: ["team", "board", board.id] });
      }
    },
  });
  const set = (i: number, k: keyof BoardStep, v: string) =>
    setSteps((s) => s.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  return (
    <section className="space-y-2" data-board-steps>
      <h2 className="font-display text-lg font-bold text-foreground">{t("team.lab.steps")}</h2>
      <ol className="space-y-2">
        {steps.map((s, i) => (
          <li key={i} className="grid gap-2 rounded-lg border border-border p-3 sm:grid-cols-5">
            {(["who", "action", "utility", "time", "note"] as const).map((k) => (
              <input
                key={k}
                className={field}
                value={s[k]}
                disabled={!canEdit}
                maxLength={k === "note" ? 200 : k === "action" ? 160 : 80}
                placeholder={t(`team.lab.step.${k}` as TranslationKey)}
                aria-label={`${i + 1} ${t(`team.lab.step.${k}` as TranslationKey)}`}
                onChange={(e) => set(i, k, e.target.value)}
              />
            ))}
          </li>
        ))}
      </ol>
      {canEdit ? (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={cn(btn, "border-border")}
            disabled={steps.length >= 12}
            onClick={() =>
              setSteps((s) => [...s, { who: "", action: "", utility: "", time: "", note: "" }])
            }
          >
            {t("team.lab.addStep")}
          </button>
          <button
            type="button"
            className={cn(btn, "border-primary text-primary")}
            onClick={() => save.mutate()}
            disabled={save.isPending}
          >
            {t("team.lab.saveSteps")}
          </button>
          {saved ? (
            <span className="self-center text-sm text-primary">{t("team.set.saved")}</span>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

function Editor({ board }: { board: BoardDetail }) {
  const t = useT();
  const sync = useBoardSync(board);
  const [tool, setTool] = useState<BoardTool | "erase">("arrow");
  const [color, setColor] = useState<BoardShape["c"]>(board.side === "ct" ? "ct" : "t");
  const [label, setLabel] = useState("");
  const [draft, setDraft] = useState<number[] | null>(null);
  const [drag, setDrag] = useState<{ id: string; shape: BoardShape; x: number; y: number } | null>(
    null,
  );
  const [versionMsg, setVersionMsg] = useState<string | null>(null);
  const svg = useRef<SVGSVGElement | null>(null);
  const pts = useRef<Array<[number, number]>>([]);
  const canEdit = board.canEdit;

  const toRadar = (e: ReactPointerEvent): [number, number] => {
    const r = svg.current?.getBoundingClientRect();
    if (!r) return [0, 0];
    const x = Math.min(1024, Math.max(0, ((e.clientX - r.left) / r.width) * 1024));
    const y = Math.min(1024, Math.max(0, ((e.clientY - r.top) / r.height) * 1024));
    return [Math.round(x * 10) / 10, Math.round(y * 10) / 10];
  };

  const down = (e: ReactPointerEvent) => {
    if (!canEdit || tool === "erase") return;
    const [x, y] = toRadar(e);
    if (TOKEN_TOOLS.includes(tool as BoardTool) || tool === "text") {
      if (tool === "text" && !label.trim()) return;
      void sync.add({
        t: tool as BoardTool,
        c: color,
        p: [x, y],
        ...(label.trim() ? { text: label.trim().slice(0, 40) } : {}),
      });
      return;
    }
    (e.target as Element).setPointerCapture?.(e.pointerId);
    pts.current = [[x, y]];
    setDraft([x, y, x, y]);
  };
  const move = (e: ReactPointerEvent) => {
    const [x, y] = toRadar(e);
    sync.sendCursor(x, y);
    if (drag) return setDrag({ ...drag, x, y });
    if (!draft) return;
    if (tool === "pen") {
      pts.current.push([x, y]);
      setDraft(pts.current.flat());
    } else setDraft([draft[0] as number, draft[1] as number, x, y]);
  };
  const up = () => {
    if (drag) {
      void sync.update(drag.id, { ...drag.shape, p: [drag.x, drag.y] });
      setDrag(null);
      return;
    }
    if (!draft) return;
    const p = tool === "pen" ? simplifyStroke(pts.current) : draft;
    setDraft(null);
    if (
      tool === "pen"
        ? p.length < 4
        : Math.hypot((p[2] as number) - (p[0] as number), (p[3] as number) - (p[1] as number)) < 6
    )
      return;
    void sync.add({ t: tool as BoardTool, c: color, p });
  };

  const shapes = visibleShapes(sync.state);
  return (
    <div className="space-y-4" data-board-editor>
      <div className="flex flex-wrap items-center gap-2">
        <ModeBadge mode={sync.mode} peers={sync.peers.length} />
        <span className="text-xs text-muted-foreground" data-board-peers>
          {sync.peers.map((p) => p.nick).join(" · ")}
        </span>
        <span className="ml-auto text-xs text-muted-foreground" data-board-seq={sync.state.lastSeq}>
          seq {sync.state.lastSeq} · v{board.version}
        </span>
      </div>
      {canEdit ? (
        <div
          className="flex flex-wrap items-center gap-1"
          role="toolbar"
          aria-label={t("team.lab.tools")}
          data-board-tools
        >
          {TOOLS.map((tl) => {
            const Icon = TOOL_ICON[tl];
            return (
              <button
                key={tl}
                type="button"
                aria-pressed={tool === tl}
                aria-label={t(`team.lab.tool.${tl}` as TranslationKey)}
                title={t(`team.lab.tool.${tl}` as TranslationKey)}
                className={cn(
                  btn,
                  "min-w-10 px-2",
                  tool === tl ? "border-primary text-primary" : "border-border",
                )}
                onClick={() => setTool(tl)}
              >
                {Icon ? (
                  <Icon className="size-4" aria-hidden />
                ) : (
                  <span className="text-xs font-bold uppercase">
                    {TOKEN_STYLE[tl]?.label ?? tl}
                  </span>
                )}
              </button>
            );
          })}
          <select
            className={cn(field, "w-auto")}
            value={color}
            onChange={(e) => setColor(e.target.value as BoardShape["c"])}
            aria-label={t("team.lab.color")}
          >
            {(["t", "ct", "brand", "danger", "neutral"] as const).map((c) => (
              <option key={c} value={c}>
                {t(`team.lab.color.${c}` as TranslationKey)}
              </option>
            ))}
          </select>
          <input
            className={cn(field, "w-36")}
            value={label}
            maxLength={40}
            onChange={(e) => setLabel(e.target.value)}
            placeholder={t("team.lab.label")}
            aria-label={t("team.lab.label")}
          />
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{t("team.lab.readOnly")}</p>
      )}
      {sync.rejected ? (
        <p role="alert" className="text-sm text-destructive" onClick={sync.clearRejected}>
          {t(sync.rejected === "DELETED" ? "team.lab.rejectedDeleted" : "team.lab.rejected")}
        </p>
      ) : null}
      <div className="relative mx-auto aspect-square w-full max-w-[760px] overflow-hidden rounded-xl border border-border bg-black">
        <svg
          ref={svg}
          viewBox="0 0 1024 1024"
          className="size-full touch-none select-none"
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerLeave={up}
          data-board-canvas
        >
          <image
            href={radarSrc(board.map, board.level)}
            x={0}
            y={0}
            width={1024}
            height={1024}
            preserveAspectRatio="xMidYMid meet"
          />
          {shapes.map(({ id, shape, pending }) => {
            const erase = canEdit && tool === "erase" ? () => void sync.remove(id) : undefined;
            const shown = drag?.id === id ? { ...shape, p: [drag.x, drag.y] } : shape;
            return (
              <g key={id} opacity={pending ? 0.6 : 1} data-shape-id={id}>
                {TOKEN_TOOLS.includes(shown.t) ? (
                  <TokenView
                    s={shown}
                    onDown={
                      canEdit
                        ? (e) => {
                            e.stopPropagation();
                            if (tool === "erase") return void sync.remove(id);
                            setDrag({
                              id,
                              shape,
                              x: shown.p[0] as number,
                              y: shown.p[1] as number,
                            });
                          }
                        : undefined
                    }
                  />
                ) : (
                  <ShapeView s={shown as unknown as Shape} onPick={erase} />
                )}
              </g>
            );
          })}
          {draft ? (
            <ShapeView
              s={{ t: tool === "pen" ? "pen" : (tool as Shape["t"]), c: color, p: draft } as Shape}
            />
          ) : null}
          {Object.values(sync.cursors).map((c) => (
            <g key={c.key} pointerEvents="none" data-remote-cursor={c.nick}>
              <circle cx={c.x} cy={c.y} r={8} fill="var(--primary)" />
              <text
                x={c.x + 12}
                y={c.y - 10}
                fontSize={22}
                fontWeight={700}
                fill="#fff"
                stroke="#000"
                strokeWidth={4}
                paintOrder="stroke"
              >
                {c.nick}
              </text>
            </g>
          ))}
        </svg>
      </div>
      {canEdit ? (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className={cn(btn, "border-border")}
            onClick={async () => {
              const r = await saveBoardVersion({ data: { boardId: board.id } });
              setVersionMsg(
                r.ok
                  ? t("team.lab.versionSaved").replace("{v}", String(r.data.version))
                  : t(`team.err.${r.error}` as TranslationKey),
              );
            }}
          >
            <Save className="size-4" aria-hidden />
            {t("team.lab.saveVersion")}
          </button>
          {versionMsg ? <span className="text-sm text-primary">{versionMsg}</span> : null}
        </div>
      ) : null}
      <StepsEditor board={board} canEdit={canEdit} />
    </div>
  );
}

export function BoardScreen({ boardId }: { boardId: string }) {
  const t = useT();
  const q = useQuery({
    queryKey: ["team", "board", boardId],
    queryFn: () => getBoard({ data: { boardId } }),
    staleTime: Infinity,
  });
  if (q.isLoading)
    return <div className="h-96 animate-pulse rounded-xl border border-border bg-card" />;
  if (!q.data?.ok)
    return (
      <p role="alert" className="text-sm text-destructive">
        {t(`team.err.${q.data && !q.data.ok ? q.data.error : "TEAM_UNKNOWN"}` as TranslationKey)}
      </p>
    );
  const b = q.data.data;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-baseline gap-3">
        <h2 className="font-display text-xl font-bold text-foreground">{b.title}</h2>
        <span className="text-xs uppercase tracking-wide text-muted-foreground">
          {b.map.replace(/^de_/, "")} · {t(`team.lab.side.${b.side}` as TranslationKey)} ·{" "}
          {t(`team.lab.kind.${b.kind}` as TranslationKey)}
        </span>
        <Link to="/team/lab" className="ml-auto text-sm font-semibold text-primary">
          {t("team.lab.back")}
        </Link>
      </div>
      <Editor board={b} />
    </div>
  );
}
