/**
 * VGL 7.0 — Tactical Drawing over the replay radar. An INDEPENDENT overlay (same viewBox as the
 * radar, `radar-transform-v1` pixels): the radar image and the match data are never touched.
 * Tools: pen, arrow, line, circle, rectangle, text, erase; CT/T/brand/danger/neutral colours;
 * undo / redo / clear. Saved per match + round (own rows only, RLS).
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowUpRight,
  Circle,
  Eraser,
  Minus,
  PenLine,
  Redo2,
  RectangleHorizontal,
  Save,
  Trash2,
  Type,
  Undo2,
} from "lucide-react";
import { useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";

import { useT, type TranslationKey } from "@/i18n";
import {
  deleteTacticalAnnotation,
  listTacticalAnnotations,
  saveTacticalAnnotation,
  type TacticalAnnotation,
} from "@/lib/annotations.functions";
import {
  MAX_SHAPES,
  commit,
  emptyHistory,
  redo,
  simplifyStroke,
  undo,
  type History,
  type Shape,
  type ShapeColor,
  type ShapeTool,
} from "@/lib/annotations/shapes";
import { RADAR_SIZE } from "@/lib/spatial/maps";
import { cn } from "@/lib/utils";

const STROKE: Record<ShapeColor, string> = {
  ct: "var(--side-ct)",
  t: "var(--side-t)",
  brand: "var(--primary)",
  danger: "var(--destructive)",
  neutral: "#f5f5f4",
};

const TOOL_ICON: Record<ShapeTool | "erase", typeof PenLine> = {
  pen: PenLine,
  arrow: ArrowUpRight,
  line: Minus,
  circle: Circle,
  rect: RectangleHorizontal,
  text: Type,
  erase: Eraser,
};

export function ShapeView({ s, onPick }: { s: Shape; onPick?: (() => void) | undefined }) {
  const stroke = STROKE[s.c];
  const common = {
    stroke,
    strokeWidth: 6,
    fill: "none",
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    onClick: onPick,
    className: onPick ? "cursor-pointer" : undefined,
    "data-shape": s.t,
  };
  const p = s.p;
  if (s.t === "pen")
    return (
      <polyline
        {...common}
        points={p
          .reduce<string[]>((acc, v, i) => (i % 2 ? acc : [...acc, `${v},${p[i + 1]}`]), [])
          .join(" ")}
      />
    );
  if (s.t === "line" || s.t === "arrow") {
    const [x1, y1, x2, y2] = p as [number, number, number, number];
    const a = Math.atan2(y2 - y1, x2 - x1);
    const head = 26;
    return (
      <g {...common}>
        <line x1={x1} y1={y1} x2={x2} y2={y2} />
        {s.t === "arrow" ? (
          <polyline
            points={`${x2 - head * Math.cos(a - 0.45)},${y2 - head * Math.sin(a - 0.45)} ${x2},${y2} ${x2 - head * Math.cos(a + 0.45)},${y2 - head * Math.sin(a + 0.45)}`}
          />
        ) : null}
      </g>
    );
  }
  if (s.t === "circle") {
    const [x1, y1, x2, y2] = p as [number, number, number, number];
    return <circle {...common} cx={x1} cy={y1} r={Math.hypot(x2 - x1, y2 - y1)} />;
  }
  if (s.t === "rect") {
    const [x1, y1, x2, y2] = p as [number, number, number, number];
    return (
      <rect
        {...common}
        x={Math.min(x1, x2)}
        y={Math.min(y1, y2)}
        width={Math.abs(x2 - x1)}
        height={Math.abs(y2 - y1)}
      />
    );
  }
  return (
    <text
      x={p[0]}
      y={p[1]}
      fill={stroke}
      fontSize={34}
      fontWeight={700}
      paintOrder="stroke"
      stroke="black"
      strokeWidth={5}
      onClick={onPick}
      className={onPick ? "cursor-pointer" : undefined}
      data-shape="text"
    >
      {s.text}
    </text>
  );
}

export function TacticalDrawing({
  matchId,
  map,
  round,
  tick,
  children,
}: {
  matchId: string;
  map: string;
  round: number;
  tick: number;
  children: ReactNode;
}) {
  const t = useT();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [tool, setTool] = useState<ShapeTool | "erase">("arrow");
  const [color, setColor] = useState<ShapeColor>("brand");
  const [hist, setHist] = useState<History>(emptyHistory());
  const [draft, setDraft] = useState<Shape | null>(null);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [notice, setNotice] = useState<"saved" | "failed" | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const stroke = useRef<Array<[number, number]>>([]);

  const list = useQuery({
    queryKey: ["annotations", matchId, round],
    queryFn: () => listTacticalAnnotations({ data: { matchId, round } }),
    enabled: open,
  });
  const save = useMutation({
    mutationFn: () =>
      saveTacticalAnnotation({
        data: {
          ...(currentId ? { id: currentId } : {}),
          matchId,
          map,
          level: "default",
          round,
          tick,
          title,
          shapes: hist.present,
        },
      }),
    onSuccess: (r) => {
      setNotice(r.ok ? "saved" : "failed");
      if (r.ok) setCurrentId(r.id);
      void qc.invalidateQueries({ queryKey: ["annotations", matchId, round] });
    },
    onError: () => setNotice("failed"),
  });
  const remove = useMutation({
    mutationFn: (id: string) => deleteTacticalAnnotation({ data: { id } }),
    onSuccess: (_r, id) => {
      if (id === currentId) {
        setCurrentId(null);
        setHist(emptyHistory());
      }
      void qc.invalidateQueries({ queryKey: ["annotations", matchId, round] });
    },
  });

  const toRadar = (e: ReactPointerEvent): [number, number] => {
    const box = svgRef.current!.getBoundingClientRect();
    const clamp = (v: number) => Math.min(RADAR_SIZE, Math.max(0, v));
    return [
      clamp(((e.clientX - box.left) / box.width) * RADAR_SIZE),
      clamp(((e.clientY - box.top) / box.height) * RADAR_SIZE),
    ];
  };
  const full = hist.present.length >= MAX_SHAPES;

  const onDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (tool === "erase" || full) return;
    const pt = toRadar(e);
    if (tool === "text") {
      const text = window.prompt(t("draw.textPrompt"))?.trim().slice(0, 80);
      if (text) setHist((h) => commit(h, [...h.present, { t: "text", c: color, p: pt, text }]));
      return;
    }
    (e.target as Element).setPointerCapture?.(e.pointerId);
    stroke.current = [pt];
    setDraft({ t: tool, c: color, p: [pt[0], pt[1], pt[0], pt[1]] });
  };
  const onMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (!draft) return;
    const pt = toRadar(e);
    if (draft.t === "pen") {
      stroke.current.push(pt);
      setDraft({ ...draft, p: stroke.current.flat() });
    } else setDraft({ ...draft, p: [draft.p[0]!, draft.p[1]!, pt[0], pt[1]] });
  };
  const onUp = () => {
    if (!draft) return;
    const shape: Shape =
      draft.t === "pen" ? { ...draft, p: simplifyStroke(stroke.current) } : draft;
    const big =
      shape.t === "pen"
        ? shape.p.length >= 4
        : Math.hypot(shape.p[2]! - shape.p[0]!, shape.p[3]! - shape.p[1]!) > 6;
    if (big) setHist((h) => commit(h, [...h.present, shape]));
    setDraft(null);
    stroke.current = [];
  };

  const load = (a: TacticalAnnotation) => {
    setCurrentId(a.id);
    setTitle(a.title);
    setHist(emptyHistory(a.shapes));
    setNotice(null);
  };

  return (
    <div className="space-y-2" data-tactical-drawing={open ? "open" : "closed"}>
      <div className="relative">
        {children}
        {open ? (
          <svg
            ref={svgRef}
            viewBox={`0 0 ${RADAR_SIZE} ${RADAR_SIZE}`}
            className={cn(
              "absolute inset-0 size-full touch-none rounded-lg",
              tool === "erase" ? "cursor-pointer" : "cursor-crosshair",
            )}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerLeave={onUp}
            data-drawing-overlay
          >
            {hist.present.map((s, i) => (
              <ShapeView
                key={i}
                s={s}
                onPick={
                  tool === "erase"
                    ? () =>
                        setHist((h) =>
                          commit(
                            h,
                            h.present.filter((_, k) => k !== i),
                          ),
                        )
                    : undefined
                }
              />
            ))}
            {draft ? <ShapeView s={draft} /> : null}
          </svg>
        ) : hist.present.length ? (
          <svg
            viewBox={`0 0 ${RADAR_SIZE} ${RADAR_SIZE}`}
            className="pointer-events-none absolute inset-0 size-full"
          >
            {hist.present.map((s, i) => (
              <ShapeView key={i} s={s} />
            ))}
          </svg>
        ) : null}
      </div>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-border px-2.5 text-xs font-medium text-foreground hover:border-primary/60"
        data-drawing-toggle
      >
        <PenLine className="size-3.5" aria-hidden />
        {open ? t("draw.close") : t("draw.toggle")}
      </button>
      {open ? (
        <div
          className="space-y-2 rounded-lg border border-border bg-background/40 p-3"
          data-drawing-toolbar
        >
          <p className="text-xs text-muted-foreground">{t("draw.hint")}</p>
          <div
            className="flex flex-wrap items-center gap-1.5"
            role="toolbar"
            aria-label={t("draw.tools")}
          >
            {(["pen", "arrow", "line", "circle", "rect", "text", "erase"] as const).map((k) => {
              const Icon = TOOL_ICON[k];
              return (
                <button
                  key={k}
                  type="button"
                  aria-pressed={tool === k}
                  aria-label={t(`draw.tool.${k}` as TranslationKey)}
                  title={t(`draw.tool.${k}` as TranslationKey)}
                  onClick={() => setTool(k)}
                  className={cn(
                    "flex size-9 items-center justify-center rounded-md border",
                    tool === k
                      ? "border-primary bg-primary/15"
                      : "border-border hover:bg-secondary",
                  )}
                  data-tool={k}
                >
                  <Icon className="size-4" aria-hidden />
                </button>
              );
            })}
            <span className="mx-1 h-6 w-px bg-border" aria-hidden />
            {(["ct", "t", "brand", "danger", "neutral"] as const).map((c) => (
              <button
                key={c}
                type="button"
                aria-pressed={color === c}
                aria-label={t(`draw.color.${c}` as TranslationKey)}
                title={t(`draw.color.${c}` as TranslationKey)}
                onClick={() => setColor(c)}
                className={cn(
                  "size-9 rounded-md border-2",
                  color === c ? "border-foreground" : "border-transparent",
                )}
                style={{ background: STROKE[c] }}
                data-color={c}
              />
            ))}
            <span className="mx-1 h-6 w-px bg-border" aria-hidden />
            <button
              type="button"
              className="flex size-9 items-center justify-center rounded-md border border-border disabled:opacity-40"
              aria-label={t("draw.undo")}
              title={t("draw.undo")}
              disabled={!hist.past.length}
              onClick={() => setHist(undo)}
            >
              <Undo2 className="size-4" aria-hidden />
            </button>
            <button
              type="button"
              className="flex size-9 items-center justify-center rounded-md border border-border disabled:opacity-40"
              aria-label={t("draw.redo")}
              title={t("draw.redo")}
              disabled={!hist.future.length}
              onClick={() => setHist(redo)}
            >
              <Redo2 className="size-4" aria-hidden />
            </button>
            <button
              type="button"
              className="flex size-9 items-center justify-center rounded-md border border-border disabled:opacity-40"
              aria-label={t("draw.clear")}
              title={t("draw.clear")}
              disabled={!hist.present.length}
              onClick={() => setHist((h) => commit(h, []))}
            >
              <Trash2 className="size-4" aria-hidden />
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value.slice(0, 120))}
              placeholder={t("draw.title")}
              aria-label={t("draw.title")}
              className="h-9 min-w-0 flex-1 rounded-md border border-border bg-background px-2 text-sm"
            />
            <button
              type="button"
              onClick={() => save.mutate()}
              disabled={save.isPending || !hist.present.length}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-md bg-primary px-3 text-xs font-semibold text-primary-foreground disabled:opacity-50"
              data-drawing-save
            >
              <Save className="size-4" aria-hidden /> {t("draw.save")}
            </button>
            {currentId ? (
              <button
                type="button"
                className="text-xs text-primary hover:underline"
                onClick={() => {
                  setCurrentId(null);
                  setTitle("");
                  setHist(emptyHistory());
                }}
              >
                {t("draw.new")}
              </button>
            ) : null}
          </div>
          {notice ? (
            <p
              role="status"
              className={cn("text-xs", notice === "saved" ? "text-primary" : "text-destructive")}
            >
              {notice === "saved" ? t("draw.saved") : t("draw.saveFailed")}
            </p>
          ) : null}
          <div>
            <p className="font-mono text-xs uppercase tracking-[0.14em] text-muted-foreground">
              {t("draw.list")}
            </p>
            {(list.data ?? []).length === 0 ? (
              <p className="text-xs text-muted-foreground">{t("draw.none")}</p>
            ) : (
              <ul className="mt-1 space-y-1">
                {(list.data ?? []).map((a) => (
                  <li key={a.id} className="flex items-center gap-2 text-sm" data-annotation={a.id}>
                    <span
                      className={cn(
                        "min-w-0 flex-1 truncate",
                        a.id === currentId && "font-semibold",
                      )}
                    >
                      {a.title || t("draw.untitled")}
                    </span>
                    <button
                      type="button"
                      className="min-h-9 px-2 text-xs text-primary hover:underline"
                      onClick={() => load(a)}
                    >
                      {t("draw.open")}
                    </button>
                    <button
                      type="button"
                      className="min-h-9 px-2 text-xs text-destructive hover:underline"
                      onClick={() => remove.mutate(a.id)}
                    >
                      {t("draw.delete")}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
