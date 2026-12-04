/**
 * PM2 / 4.2.4 — 2D replay page. Renders `cs2.replay-segment.v1`: one round at a time, observed
 * samples solid, interpolated positions dashed and only between two observed samples of a living
 * player, gaps never drawn, dead players as a cross at their last observed point. Only on a
 * VALIDATED map. Controls: play/pause, step, speed, timeline, player highlight, previous/next
 * event, event list. Keyboard: space, arrows.
 */
import { useQuery } from "@tanstack/react-query";
import {
  Film,
  MapPinned,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  StepBack,
  StepForward,
  UserX,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { ChartCard } from "@/components/common/ChartCard";
import { AskCoachButton } from "@/components/coach/AskCoachButton";
import { SaveMomentButton } from "@/components/moments/SaveMoment";
import { TacticalDrawing } from "@/components/real/TacticalDrawing";
import { EmptyState, ErrorState, LoadingState } from "@/components/common/States";
import { MatchSelectSlot, MaybePageHeader, MaybeShell } from "@/components/real/MatchScope";
import { useI18n, useT, type TranslationKey } from "@/i18n";
import { layoutLabels } from "@/lib/replay/labels";
import { replaySlotLabel } from "@/lib/replay/slotLabel";

/** Replay name label size, in radar pixels. */
const LABEL_FONT = 22;
import { mapDisplayName } from "@/lib/cs2/maps";
import { NOT_AVAILABLE_MARK, fill, formatDate, formatNumber } from "@/lib/format";
import { getReplayMatches, getReplaySegment, type ReplayResponse } from "@/lib/replay.functions";
import {
  positionAt,
  type ReplayEvent,
  type ReplaySegment,
  type ReplayUtility,
} from "@/lib/replay/segment";
import {
  activeUtility,
  focusEvents,
  playerStateAt,
  roundJumps,
  sampleIndex,
  timelineMarkers,
  trailUpTo,
  type MarkerKind,
} from "@/lib/replay/tactical";
import { cn } from "@/lib/utils";
import { RADAR_SIZE } from "@/lib/spatial/maps";
import { radarAsset } from "@/lib/spatial/radarAssets";

export interface ReplaySearch {
  matchId?: string | undefined;
  round?: number | undefined;
  tick?: number | undefined;
}

export interface ReplayMatchOption {
  matchId: string;
  map: string | null;
  playedAt: string;
}

const SPEEDS = [0.5, 1, 2, 4] as const;
/** Nominal playback when the round has no proven tick/time relation (samples per second). */
const NOMINAL_SAMPLES_PER_SECOND = 4;

export function RealReplayPage({
  search,
  onSearch,
}: {
  search: ReplaySearch;
  onSearch: (next: ReplaySearch) => void;
}) {
  const list = useQuery({
    queryKey: ["player", "replay", "matches"],
    queryFn: () => getReplayMatches(),
  });
  const matches: ReplayMatchOption[] = list.data ?? [];
  const t = useT();
  const { intlTag } = useI18n();
  const matchId = search.matchId ?? matches[0]?.matchId;
  const query = useQuery({
    queryKey: ["player", "replay", matchId ?? null, search.round ?? null],
    queryFn: () =>
      getReplaySegment({
        data: { matchId: matchId!, ...(search.round !== undefined ? { round: search.round } : {}) },
      }),
    enabled: Boolean(matchId),
  });
  return (
    <MaybeShell>
      <div className="space-y-6">
        <MaybePageHeader
          eyebrow={t("replay.eyebrow")}
          title={t("replay.title")}
          description={t("replay.description")}
        />
        {matches.length ? (
          <MatchSelectSlot>
            <label className="flex max-w-md flex-col gap-1 text-xs text-muted-foreground">
              <span className="font-mono uppercase tracking-[0.12em]">
                {t("replay.filter.match")}
              </span>
              <select
                name="match"
                className="h-9 rounded-md border border-border bg-background px-2 text-sm text-foreground"
                // A match id outside the caller's own list (NOT_FOUND) never shows another match as selected.
                value={matchId && matches.some((m) => m.matchId === matchId) ? matchId : ""}
                onChange={(e) => onSearch({ matchId: e.target.value })}
              >
                {matchId && !matches.some((m) => m.matchId === matchId) ? (
                  <option value="">{NOT_AVAILABLE_MARK}</option>
                ) : null}
                {matches.map((m) => (
                  <option key={m.matchId} value={m.matchId}>
                    {`${formatDate(m.playedAt, intlTag)} · ${m.map ? mapDisplayName(m.map) : NOT_AVAILABLE_MARK}`}
                  </option>
                ))}
              </select>
            </label>
          </MatchSelectSlot>
        ) : null}
        {list.isPending ? (
          <LoadingState />
        ) : !matchId ? (
          <EmptyState
            icon={<Film className="size-5" aria-hidden />}
            title={t("diagnosis.empty.title")}
          />
        ) : query.isPending ? (
          <LoadingState />
        ) : query.isError || !query.data ? (
          <ErrorState
            title={t("real.error.title")}
            description={t("real.error.description")}
            onRetry={() => void query.refetch()}
          />
        ) : (
          <ReplayBody
            r={query.data}
            initialTick={search.tick}
            onRound={(round) => onSearch({ matchId, round })}
            matchId={matchId}
          />
        )}
      </div>
    </MaybeShell>
  );
}

export function ReplayBody({
  r,
  initialTick,
  onRound,
  matchId,
}: {
  r: ReplayResponse;
  initialTick?: number | undefined;
  onRound: (round: number) => void;
  /** PM5: lets the player save the current moment of this match (module I). */
  matchId?: string | undefined;
}) {
  const t = useT();
  if (r.status === "NOT_FOUND" || r.status === "NO_PARTICIPANT")
    return (
      <div data-replay-status={r.status}>
        <EmptyState
          icon={<UserX className="size-5" aria-hidden />}
          title={t(`replay.state.${r.status}.title` as TranslationKey)}
          description={t(`replay.state.${r.status}.body` as TranslationKey)}
        />
      </div>
    );
  if (r.status === "NOT_RECORDED" || r.status === "UNAVAILABLE")
    return (
      <div data-replay-status={r.status}>
        <EmptyState
          icon={<Film className="size-5" aria-hidden />}
          title={t(`replay.state.${r.status}.title` as TranslationKey)}
          description={t(`replay.state.${r.status}.body` as TranslationKey)}
        />
      </div>
    );
  if (r.status === "MAP_NOT_VALIDATED" || r.status === "UNKNOWN_MAP")
    return (
      <div data-replay-status={r.status}>
        <EmptyState
          icon={<MapPinned className="size-5" aria-hidden />}
          title={t(`replay.state.${r.status}.title` as TranslationKey)}
          description={t(`replay.state.${r.status}.body` as TranslationKey)}
        />
      </div>
    );
  if (r.status !== "OK" && r.status !== "ROUND_UNAVAILABLE") return null;
  return (
    <div
      className="space-y-4"
      data-replay-status={r.status}
      data-trajectory-status={r.trajectoryStatus}
    >
      {r.trajectoryStatus === "PARTIAL" ? (
        <p className="text-sm text-muted-foreground">{t("replay.partial")}</p>
      ) : null}
      <nav aria-label={t("replay.rounds")} className="flex flex-wrap gap-1.5">
        {r.rounds.map((round) => (
          <button
            key={round.number}
            type="button"
            onClick={() => onRound(round.number)}
            aria-current={round.number === r.round ? "true" : undefined}
            title={t(`replay.availability.${round.availability}` as TranslationKey)}
            data-availability={round.availability}
            className={
              round.number === r.round
                ? "min-w-9 rounded border border-primary bg-primary/15 px-2 py-1 text-xs text-foreground"
                : round.availability === "AVAILABLE"
                  ? "min-w-9 rounded border border-border px-2 py-1 text-xs text-foreground"
                  : "min-w-9 rounded border border-dashed border-border px-2 py-1 text-xs text-muted-foreground"
            }
          >
            {round.number}
          </button>
        ))}
      </nav>
      {r.status === "ROUND_UNAVAILABLE" || !r.segment ? (
        <EmptyState
          icon={<Film className="size-5" aria-hidden />}
          title={t("replay.state.ROUND_UNAVAILABLE.title")}
          description={t(`replay.availability.${r.availability}` as TranslationKey)}
        />
      ) : (
        <ReplayPlayer
          key={`${r.round}`}
          segment={r.segment}
          map={r.map}
          initialTick={initialTick}
          {...(matchId ? { moment: { matchId, round: r.round } } : {})}
        />
      )}
    </div>
  );
}

const sideClass = (side: "T" | "CT") =>
  side === "CT" ? "fill-side-ct stroke-side-ct" : "fill-side-t stroke-side-t";
const sideText = (side: "T" | "CT") => (side === "CT" ? "text-side-ct" : "text-side-t");

const UTILITY_STYLE: Record<
  ReplayUtility["type"],
  { fill: string; icon: "flash" | "smoke" | "grenade" | "fire" }
> = {
  flash: { fill: "#f5f5f4", icon: "flash" },
  smoke: { fill: "#a8a29e", icon: "smoke" },
  he: { fill: "#ef4444", icon: "grenade" },
  incendiary: { fill: "#f97316", icon: "fire" },
};

const MARKER_COLOR: Partial<Record<MarkerKind, string>> = {
  death: "bg-destructive",
  kill: "bg-foreground",
  bomb_plant: "bg-warning",
  bomb_explode: "bg-warning",
  bomb_defuse: "bg-side-ct",
  flash: "bg-muted-foreground",
  smoke: "bg-muted-foreground",
  he: "bg-muted-foreground",
  incendiary: "bg-muted-foreground",
};

/** VGL 7.0 — Mini replay: the same player, limited to a window around one event. */
export interface ReplayWindow {
  startTick: number;
  endTick: number;
  /** Event the window is about (marked on the timeline). */
  eventId?: string | undefined;
}

export function ReplayPlayer({
  segment,
  map,
  initialTick,
  moment,
  initialFocus = "you",
  window: win,
  compact = false,
  onOpenFull,
}: {
  segment: ReplaySegment;
  map: string;
  initialTick?: number | undefined;
  moment?: { matchId: string; round: number };
  /** Slot highlighted on open (`you`, `ally:N`, `enemy:N`). */
  initialFocus?: string | undefined;
  /** Mini replay: restrict the timeline to this window (clamped to the recorded samples). */
  window?: ReplayWindow | undefined;
  /** Mini replay: map + controls only, no side panels. */
  compact?: boolean;
  onOpenFull?: (() => void) | undefined;
}) {
  const t = useT();
  const { intlTag } = useI18n();
  const last = segment.sampleCount - 1;
  const toIndex = (tick: number) => sampleIndex(segment, tick);
  const lo = win ? Math.floor(toIndex(win.startTick)) : 0;
  const hi = win ? Math.max(lo, Math.ceil(toIndex(win.endTick))) : last;
  const [pos, setPos] = useState(() =>
    initialTick !== undefined ? Math.min(hi, Math.max(lo, Math.round(toIndex(initialTick)))) : lo,
  );
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(1);
  const [focus, setFocus] = useState<string>(
    segment.players.some((p) => p.slot === initialFocus) ? initialFocus : "",
  );
  const [layers, setLayers] = useState({ trail: true, utility: true, labels: !compact });
  const frame = useRef<number | null>(null);
  const samplesPerSecond = segment.ticksPerSecond
    ? segment.ticksPerSecond / segment.stepTicks
    : NOMINAL_SAMPLES_PER_SECOND;

  useEffect(() => {
    if (!playing) return;
    let prev = performance.now();
    const loop = (now: number) => {
      const dt = (now - prev) / 1000;
      prev = now;
      setPos((p) => {
        const next = p + dt * samplesPerSecond * speed;
        if (next >= hi) {
          setPlaying(false);
          return hi;
        }
        return next;
      });
      frame.current = requestAnimationFrame(loop);
    };
    frame.current = requestAnimationFrame(loop);
    return () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
    };
  }, [playing, speed, samplesPerSecond, hi]);

  const tick = Math.round(segment.firstTick + pos * segment.stepTicks);
  const fmtTick = (k: number) =>
    segment.ticksPerSecond
      ? fill(t("replay.time.seconds"), {
          s: formatNumber((k - segment.firstTick) / segment.ticksPerSecond, intlTag, 1),
        })
      : fill(t("replay.time.ticks"), { t: k });
  const timeLabel = fmtTick(tick);
  const inWindow = (i: number) => i >= lo - 1e-6 && i <= hi + 1e-6;
  const eventIndex = (e: ReplayEvent) => toIndex(e.tick);
  const windowEvents = segment.events.filter((e) => inWindow(eventIndex(e)));
  const prevEvent = [...windowEvents].reverse().find((e) => eventIndex(e) < pos - 1e-6);
  const nextEvent = windowEvents.find((e) => eventIndex(e) > pos + 1e-6);
  const go = (i: number) => {
    setPlaying(false);
    setPos(Math.min(hi, Math.max(lo, i)));
  };
  const step = (d: number) => go(Math.round(pos) + d);
  const slotLabel = (slot: string | null) => replaySlotLabel(slot, t);
  // VGL 7.0.1: name labels laid out without overlap; the markers keep their recorded positions.
  const labelItems = segment.players.flatMap((p) => {
    const at = positionAt(p, pos);
    if (!at) return [];
    const hl = focus === p.slot;
    if (!(layers.labels || hl || p.isYou)) return [];
    return [
      {
        id: p.slot,
        x: at.x,
        y: at.y,
        r: hl ? 18 : 12,
        text: slotLabel(p.slot),
        priority: hl ? 2 : p.isYou ? 1 : 0,
        strong: hl || p.isYou,
      },
    ];
  });
  const labels = layoutLabels(labelItems, { fontSize: LABEL_FONT, size: RADAR_SIZE }).map(
    (l, i) => ({
      ...l,
      mx: labelItems[i]!.x,
      my: labelItems[i]!.y,
      text: labelItems[i]!.text,
      strong: labelItems[i]!.strong,
    }),
  );
  const background = useMemo(() => radarAsset(map, "default"), [map]);
  const markers = useMemo(
    () => timelineMarkers(segment, focus || null).filter((m) => inWindow(m.index)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [segment, focus, lo, hi],
  );
  const jumps = useMemo(() => roundJumps(segment, focus || null), [segment, focus]);
  const focused = segment.players.find((p) => p.slot === focus) ?? null;
  const trail = focused && layers.trail ? trailUpTo(focused, pos) : [];
  const detonations = layers.utility ? activeUtility(segment, pos) : [];
  const span = Math.max(1, hi - lo);
  const fe = focused ? focusEvents(segment, focused.slot) : null;

  const jumpButtons = (
    [
      ["firstKill", jumps.firstKill],
      ["firstDeath", jumps.firstDeath],
      ["plant", jumps.plant],
      ["defuse", jumps.defuse],
      ["clutch", jumps.clutch],
      ["lastEvent", jumps.lastEvent],
    ] as const
  ).filter(([, i]) => i !== null && inWindow(i));

  const mapSvg = (
    <svg
      viewBox={`0 0 ${RADAR_SIZE} ${RADAR_SIZE}`}
      className="aspect-square w-full rounded-lg border border-border bg-secondary/40"
      role="img"
      aria-label={`${mapDisplayName(map)} · ${fill(t("replay.round"), { n: segment.round })} · ${timeLabel}`}
      data-replay-svg
    >
      {background ? (
        <image
          href={background.src}
          x={0}
          y={0}
          width={RADAR_SIZE}
          height={RADAR_SIZE}
          preserveAspectRatio="none"
        />
      ) : null}
      {trail.map((line, i) => (
        <polyline
          key={`trail-${i}`}
          points={line.map(([x, y]) => `${x},${y}`).join(" ")}
          fill="none"
          className={focused ? (focused.side === "CT" ? "stroke-side-ct" : "stroke-side-t") : ""}
          strokeWidth={5}
          strokeOpacity={0.75}
          strokeLinejoin="round"
          strokeLinecap="round"
          data-replay-trail
        />
      ))}
      {detonations.map((u) => (
        <g
          key={u.id}
          data-replay-utility={u.type}
          transform={`translate(${u.point![0]} ${u.point![1]})`}
        >
          <circle
            r={u.type === "smoke" ? 34 : 22}
            fill={UTILITY_STYLE[u.type].fill}
            fillOpacity={0.35}
          />
          <circle r={9} fill={UTILITY_STYLE[u.type].fill} stroke="black" strokeWidth={2}>
            <title>{`${t(`tr.marker.${u.type}` as TranslationKey)} · ${slotLabel(u.actorSlot)} · ${fmtTick(u.tick)}`}</title>
          </circle>
        </g>
      ))}
      {segment.players.map((p) => {
        const at = positionAt(p, pos);
        if (!at) return null;
        const highlighted = focus === p.slot;
        const r = highlighted ? 18 : 12;
        const toggle = () => setFocus(highlighted ? "" : p.slot);
        return (
          <g
            key={p.slot}
            data-slot={p.slot}
            data-interpolated={at.interpolated}
            data-dead={at.dead}
            data-focus={highlighted || undefined}
            className="cursor-pointer outline-none [&:focus-visible>circle:last-of-type]:stroke-primary"
            onClick={toggle}
            // VGL 7.0.1: every marker is reachable by keyboard and names its player on hover.
            role="button"
            tabIndex={0}
            aria-pressed={highlighted}
            aria-label={`${slotLabel(p.slot)} · ${t(`tr.side.${p.side}` as TranslationKey)}`}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                toggle();
              }
            }}
          >
            <title>{`${slotLabel(p.slot)} · ${t(`tr.side.${p.side}` as TranslationKey)}`}</title>
            {at.dead ? (
              <g className={sideClass(p.side)} strokeWidth={5} opacity={0.7}>
                <line x1={at.x - r} y1={at.y - r} x2={at.x + r} y2={at.y + r} />
                <line x1={at.x - r} y1={at.y + r} x2={at.x + r} y2={at.y - r} />
              </g>
            ) : (
              <>
                {highlighted ? (
                  <circle
                    cx={at.x}
                    cy={at.y}
                    r={r + 9}
                    fill="none"
                    className="stroke-primary"
                    strokeWidth={4}
                  />
                ) : null}
                <circle
                  cx={at.x}
                  cy={at.y}
                  r={r}
                  className={sideClass(p.side)}
                  fillOpacity={at.interpolated ? 0.45 : 1}
                  stroke={p.isYou || highlighted ? "white" : "black"}
                  strokeWidth={p.isYou || highlighted ? 4 : 2}
                  strokeDasharray={at.interpolated ? "5 4" : undefined}
                />
              </>
            )}
          </g>
        );
      })}
      {/* VGL 7.0.1: labels in their own layer, placed without overlap (markers never move). */}
      <g pointerEvents="none" data-replay-labels>
        {labels.map((l) => (
          <g key={l.id} data-label-for={l.id} data-label-leader={l.leader || undefined}>
            {l.leader ? (
              <line
                x1={l.mx}
                y1={l.my}
                x2={l.lx}
                y2={l.ly}
                className="stroke-foreground"
                strokeOpacity={0.55}
                strokeWidth={2}
              />
            ) : null}
            <text
              x={l.lx}
              y={l.ly}
              textAnchor="middle"
              dominantBaseline="central"
              className="fill-foreground"
              fontSize={LABEL_FONT}
              fontWeight={l.strong ? 700 : 400}
              paintOrder="stroke"
              stroke="black"
              strokeWidth={4}
            >
              {l.text}
            </text>
          </g>
        ))}
      </g>
    </svg>
  );

  const controls = (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        className="min-h-9 min-w-9 rounded border border-border p-1.5"
        aria-label={t("replay.prevEvent")}
        disabled={!prevEvent}
        onClick={() => prevEvent && go(eventIndex(prevEvent))}
      >
        <SkipBack className="mx-auto size-4" aria-hidden />
      </button>
      <button
        type="button"
        className="min-h-9 min-w-9 rounded border border-border p-1.5"
        aria-label={t("replay.stepBack")}
        onClick={() => step(-1)}
      >
        <StepBack className="mx-auto size-4" aria-hidden />
      </button>
      <button
        type="button"
        className="min-h-9 min-w-9 rounded border border-primary bg-primary/15 p-1.5"
        aria-label={playing ? t("replay.pause") : t("replay.play")}
        aria-pressed={playing}
        onClick={() => {
          if (!playing && pos >= hi) setPos(lo);
          setPlaying((p) => !p);
        }}
      >
        {playing ? (
          <Pause className="mx-auto size-4" aria-hidden />
        ) : (
          <Play className="mx-auto size-4" aria-hidden />
        )}
      </button>
      <button
        type="button"
        className="min-h-9 min-w-9 rounded border border-border p-1.5"
        aria-label={t("replay.stepForward")}
        onClick={() => step(1)}
      >
        <StepForward className="mx-auto size-4" aria-hidden />
      </button>
      <button
        type="button"
        className="min-h-9 min-w-9 rounded border border-border p-1.5"
        aria-label={t("replay.nextEvent")}
        disabled={!nextEvent}
        onClick={() => nextEvent && go(eventIndex(nextEvent))}
      >
        <SkipForward className="mx-auto size-4" aria-hidden />
      </button>
      <label className="ml-1 flex items-center gap-1 text-xs text-muted-foreground">
        {t("replay.speed")}
        <select
          className="h-9 rounded border border-border bg-background px-1 text-xs text-foreground"
          value={speed}
          onChange={(e) => setSpeed(Number(e.target.value) as (typeof SPEEDS)[number])}
        >
          {SPEEDS.map((s) => (
            <option key={s} value={s}>{`${s}×`}</option>
          ))}
        </select>
      </label>
      <span className="ml-auto font-mono text-xs text-foreground" aria-live="off" data-replay-time>
        {timeLabel}
      </span>
      {moment && !compact ? (
        <AskCoachButton
          label={t("vgl71.ask.round")}
          draft={fill(t("vgl71.ask.round.draft"), { n: moment.round })}
          focus={{ matchId: moment.matchId, round: moment.round }}
        />
      ) : null}
      {moment && !compact ? (
        <SaveMomentButton
          compact
          matchId={moment.matchId}
          round={moment.round}
          tick={tick}
          source="REPLAY"
          defaultTitle={fill(t("moments.defaultTitle.replay"), {
            n: moment.round,
            time: timeLabel,
          })}
        />
      ) : null}
    </div>
  );

  const timeline = (
    <div className="space-y-1" data-replay-timeline>
      <div className="relative h-5" aria-hidden={markers.length === 0 || undefined}>
        {markers.map((m) => {
          const left = ((m.index - lo) / span) * 100;
          const kind = m.kinds[0]!;
          return (
            <button
              key={m.key}
              type="button"
              onClick={() => go(m.index)}
              className={cn(
                "absolute top-0.5 h-4 w-2 -translate-x-1/2 rounded-sm ring-offset-background transition-transform hover:scale-125 focus-visible:ring-2 focus-visible:ring-primary",
                MARKER_COLOR[kind] ?? "bg-foreground",
                m.kinds.includes("headshot") && "ring-1 ring-warning",
                m.focus && "h-5 top-0 w-2.5 outline outline-2 outline-primary",
              )}
              style={{ left: `${left}%` }}
              title={`${m.kinds.map((k) => t(`tr.marker.${k}` as TranslationKey)).join(" · ")} · ${fmtTick(m.tick)}`}
              aria-label={`${t("replay.event.jump")}: ${m.kinds.map((k) => t(`tr.marker.${k}` as TranslationKey)).join(", ")} · ${fmtTick(m.tick)}`}
              data-marker={m.kinds.join(" ")}
            />
          );
        })}
      </div>
      <input
        type="range"
        min={lo}
        max={hi}
        step={1}
        value={Math.round(pos)}
        aria-label={t("replay.timeline")}
        aria-valuetext={timeLabel}
        onChange={(e) => go(Number(e.target.value))}
        // UX-1.9a: 24 px touch height (WCAG 2.5.8); the track keeps its native look.
        className="h-6 w-full cursor-pointer"
      />
      <p
        className="text-xs text-muted-foreground"
        data-replay-unit={segment.ticksPerSecond ? "seconds" : "ticks"}
      >
        {segment.ticksPerSecond ? t("tr.timeline.seconds") : t("replay.time.nominal")}
      </p>
    </div>
  );

  if (compact) {
    return (
      <div className="space-y-3" data-replay-mini data-replay-window={`${lo}-${hi}`}>
        <div className="mx-auto max-w-[520px]">{mapSvg}</div>
        {controls}
        {timeline}
        {win ? (
          <p className="text-xs text-muted-foreground">
            {fill(t("tr.mini.window"), {
              a: fmtTick(Math.round(segment.firstTick + lo * segment.stepTicks)),
              b: fmtTick(Math.round(segment.firstTick + hi * segment.stepTicks)),
            })}
          </p>
        ) : null}
        {onOpenFull ? (
          <button
            type="button"
            className="text-sm font-medium text-primary hover:underline"
            onClick={onOpenFull}
            data-replay-open-full
          >
            {t("tr.mini.open")}
          </button>
        ) : null}
      </div>
    );
  }

  return (
    <ChartCard
      title={fill(t("replay.round"), { n: segment.round })}
      subtitle={fill(t("replay.coverage"), {
        observed: segment.coverage.observedSamples,
        possible: segment.coverage.possibleSamples,
        players: segment.coverage.players,
        step: segment.stepTicks,
      })}
      showDemoTag={false}
    >
      <div
        className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px] xl:grid-cols-[minmax(0,1fr)_340px]"
        tabIndex={0}
        aria-label={t("replay.keyboard")}
        data-tactical-replay
        onKeyDown={(e) => {
          if (e.key === " ") {
            e.preventDefault();
            setPlaying((p) => !p);
          } else if (e.key === "ArrowRight") {
            e.preventDefault();
            step(1);
          } else if (e.key === "ArrowLeft") {
            e.preventDefault();
            step(-1);
          }
        }}
      >
        <div className="min-w-0 space-y-3">
          {moment ? (
            <TacticalDrawing matchId={moment.matchId} map={map} round={moment.round} tick={tick}>
              {mapSvg}
            </TacticalDrawing>
          ) : (
            mapSvg
          )}
          {controls}
          {timeline}
          {jumpButtons.length ? (
            <nav
              aria-label={t("tr.jump.title")}
              className="flex flex-wrap items-center gap-1.5"
              data-replay-jumps
            >
              <span className="font-mono text-xs uppercase tracking-[0.14em] text-muted-foreground">
                {t("tr.jump.title")}
              </span>
              {jumpButtons.map(([key, i]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => go(i!)}
                  className="min-h-9 rounded-md border border-border px-2.5 text-xs text-foreground hover:border-primary/60 hover:bg-primary/10"
                  title={key === "clutch" ? t("tr.jump.clutchHint") : undefined}
                  data-jump={key}
                >
                  {t(`tr.jump.${key}` as TranslationKey)}
                </button>
              ))}
            </nav>
          ) : null}
          <div
            className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground"
            data-replay-layers
          >
            <span className="font-mono uppercase tracking-[0.14em]">{t("tr.layers")}</span>
            {(["trail", "utility", "labels"] as const).map((k) => (
              <label key={k} className="flex min-h-9 items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={layers[k]}
                  onChange={(e) => setLayers((l) => ({ ...l, [k]: e.target.checked }))}
                />
                {t(`tr.layer.${k}` as TranslationKey)}
              </label>
            ))}
          </div>
          <ul className="flex flex-wrap gap-4 text-xs text-muted-foreground">
            <li className="flex items-center gap-1.5">
              <span
                className="inline-block size-3 rounded-full border-2 border-black bg-side-t"
                aria-hidden
              />
              {t("replay.legend.observed")}
            </li>
            <li className="flex items-center gap-1.5">
              <span
                className="inline-block size-3 rounded-full border-2 border-dashed border-black bg-side-t/45"
                aria-hidden
              />
              {t("replay.legend.interpolated")}
            </li>
            <li className="flex items-center gap-1.5">
              <span aria-hidden>✕</span>
              {t("replay.legend.dead")}
            </li>
            <li className="flex items-center gap-1.5">
              <span className="inline-block h-1 w-4 rounded bg-primary" aria-hidden />
              {t("tr.legend.trail")}
            </li>
            <li className="flex items-center gap-1.5">
              <span className="inline-block size-3 rounded-full bg-muted-foreground" aria-hidden />
              {t("tr.legend.detonation")}
            </li>
            <li>{t("replay.legend.gap")}</li>
          </ul>
        </div>

        <div className="min-w-0 space-y-4">
          <details
            open
            className="group rounded-lg border border-border bg-background/40 p-3"
            data-replay-players
          >
            <summary className="cursor-pointer font-mono text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              {t("tr.players")}
            </summary>
            <div className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
              {(["CT", "T"] as const).map((side) => (
                <ul
                  key={side}
                  className="space-y-1"
                  aria-label={t(`tr.side.${side}` as TranslationKey)}
                >
                  <li
                    className={cn(
                      "font-mono text-xs font-semibold uppercase tracking-wider",
                      sideText(side),
                    )}
                  >
                    {t(`tr.side.${side}` as TranslationKey)}
                  </li>
                  {segment.players
                    .filter((p) => p.side === side)
                    .map((p) => {
                      const st = playerStateAt(p, pos);
                      const active = focus === p.slot;
                      return (
                        <li key={p.slot}>
                          <button
                            type="button"
                            onClick={() => setFocus(active ? "" : p.slot)}
                            aria-pressed={active}
                            className={cn(
                              "flex min-h-9 w-full items-center gap-2 rounded-md border px-2 text-left text-sm",
                              active
                                ? "border-primary bg-primary/10"
                                : "border-transparent hover:bg-secondary",
                              st === "dead" && "opacity-60",
                            )}
                            data-player-slot={p.slot}
                            data-player-state={st}
                          >
                            <span
                              className={cn(
                                "size-2.5 shrink-0 rounded-full",
                                st === "alive"
                                  ? side === "CT"
                                    ? "bg-side-ct"
                                    : "bg-side-t"
                                  : st === "dead"
                                    ? "bg-destructive"
                                    : "bg-muted",
                              )}
                              aria-hidden
                            />
                            <span className={cn("flex-1 truncate", p.isYou && "font-semibold")}>
                              {slotLabel(p.slot)}
                            </span>
                            <span className="text-xs text-muted-foreground">
                              {t(`tr.state.${st}` as TranslationKey)}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                </ul>
              ))}
            </div>
          </details>

          <details
            open
            className="rounded-lg border border-border bg-background/40 p-3"
            data-replay-focus
          >
            <summary className="cursor-pointer font-mono text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              {t("tr.focus.title")}
              {focused ? ` · ${slotLabel(focused.slot)}` : ""}
            </summary>
            {!focused || !fe ? (
              <p className="mt-2 text-sm text-muted-foreground">{t("tr.focus.pick")}</p>
            ) : (
              <div className="mt-2 space-y-3 text-sm">
                {(
                  [
                    ["kills", fe.kills],
                    ["deaths", fe.deaths],
                  ] as const
                ).map(([k, list]) => (
                  <div key={k}>
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      {t(`tr.focus.${k}` as TranslationKey)}
                    </p>
                    {list.length === 0 ? (
                      <p className="text-xs text-muted-foreground">{t("tr.focus.empty")}</p>
                    ) : (
                      <ul className="mt-1 space-y-0.5">
                        {list.map((e) => (
                          <li key={e.id}>
                            <button
                              type="button"
                              className="w-full rounded px-1.5 py-1 text-left hover:bg-secondary"
                              onClick={() => go(eventIndex(e))}
                            >
                              <span className="mr-2 font-mono text-xs">{fmtTick(e.tick)}</span>
                              {eventText(e, t, slotLabel)}
                              {e.headshot ? ` · ${t("tr.marker.headshot")}` : ""}
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))}
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    {t("tr.focus.utility")}
                  </p>
                  {fe.utility.length === 0 ? (
                    <p className="text-xs text-muted-foreground">{t("tr.focus.empty")}</p>
                  ) : (
                    <ul className="mt-1 space-y-0.5">
                      {fe.utility.map((u) => (
                        <li key={u.id}>
                          <button
                            type="button"
                            className="w-full rounded px-1.5 py-1 text-left hover:bg-secondary"
                            onClick={() => go(toIndex(u.tick))}
                          >
                            <span className="mr-2 font-mono text-xs">{fmtTick(u.tick)}</span>
                            {t(`tr.marker.${u.type}` as TranslationKey)}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <button
                  type="button"
                  className="text-xs text-primary hover:underline"
                  onClick={() => setFocus("")}
                >
                  {t("tr.focus.clear")}
                </button>
              </div>
            )}
          </details>

          <details open className="rounded-lg border border-border bg-background/40 p-3">
            <summary
              id="replay-events"
              className="cursor-pointer font-mono text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground"
            >
              {t("replay.events")}
            </summary>
            {segment.events.length === 0 ? (
              <p className="mt-2 text-sm text-muted-foreground">{t("replay.events.none")}</p>
            ) : (
              <ol className="mt-2 max-h-80 space-y-1 overflow-y-auto">
                {segment.events.map((e) => (
                  <li key={e.id}>
                    <button
                      type="button"
                      className={
                        e.involvesYou
                          ? "w-full rounded px-2 py-1 text-left text-sm font-medium text-foreground hover:bg-secondary"
                          : "w-full rounded px-2 py-1 text-left text-sm text-muted-foreground hover:bg-secondary"
                      }
                      aria-label={`${t("replay.event.jump")}: ${eventText(e, t, slotLabel)}`}
                      onClick={() => go(eventIndex(e))}
                      data-event={e.type}
                    >
                      <span className="mr-2 font-mono text-xs">{fmtTick(e.tick)}</span>
                      {eventText(e, t, slotLabel)}
                    </button>
                  </li>
                ))}
              </ol>
            )}
          </details>
        </div>
      </div>
    </ChartCard>
  );
}

function eventText(
  e: ReplayEvent,
  t: (k: TranslationKey) => string,
  slotLabel: (s: string | null) => string,
) {
  if (e.type !== "kill") return t(`replay.event.${e.type}` as TranslationKey);
  return (
    fill(t("replay.event.kill"), {
      actor:
        e.actorSlot === null && e.weapon === "planted_c4"
          ? t("replay.event.world")
          : slotLabel(e.actorSlot),
      victim: slotLabel(e.victimSlot),
    }) + (e.weapon ? ` · ${e.weapon}` : "")
  );
}

/** Seconds shown before / after the reference event in a mini replay (when the rate is proven). */
const MINI_BEFORE_S = 6;
const MINI_AFTER_S = 4;
/** Fallback in SAMPLES when the round does not prove its tick rate (no seconds are assumed). */
const MINI_BEFORE_SAMPLES = 12;
const MINI_AFTER_SAMPLES = 8;

/** Pure: the mini-replay window around `tick`, in ticks, clamped to the round. */
export function miniWindow(
  segment: Pick<ReplaySegment, "firstTick" | "endTick" | "stepTicks" | "ticksPerSecond">,
  tick: number,
): ReplayWindow {
  const before = segment.ticksPerSecond
    ? MINI_BEFORE_S * segment.ticksPerSecond
    : MINI_BEFORE_SAMPLES * segment.stepTicks;
  const after = segment.ticksPerSecond
    ? MINI_AFTER_S * segment.ticksPerSecond
    : MINI_AFTER_SAMPLES * segment.stepTicks;
  return {
    startTick: Math.max(segment.firstTick, Math.round(tick - before)),
    endTick: Math.min(segment.endTick, Math.round(tick + after)),
  };
}

/**
 * VGL 7.0 — Mini replay for Duels, Deaths and Moments: the SAME read (`getReplaySegment`, one
 * round) and the SAME player component, in compact mode around one event.
 */
export function MiniReplay({
  matchId,
  round,
  tick,
  focus = "you",
  onOpenFull,
}: {
  matchId: string;
  round: number;
  tick: number;
  focus?: string;
  onOpenFull?: () => void;
}) {
  const t = useT();
  const query = useQuery({
    queryKey: ["player", "replay", matchId, round],
    queryFn: () => getReplaySegment({ data: { matchId, round } }),
  });
  if (query.isPending) return <LoadingState />;
  if (query.isError || !query.data)
    return (
      <ErrorState
        title={t("real.error.title")}
        description={t("real.error.description")}
        onRetry={() => void query.refetch()}
      />
    );
  const r = query.data;
  if (r.status !== "OK" || !r.segment)
    return (
      <p className="text-sm text-muted-foreground" data-replay-status={r.status}>
        {r.status === "ROUND_UNAVAILABLE"
          ? t(`replay.availability.${r.availability}` as TranslationKey)
          : t(`replay.state.${r.status}.title` as TranslationKey)}
      </p>
    );
  return (
    <div className="space-y-2" data-mini-replay={`${matchId}:${round}:${tick}`}>
      <p className="font-mono text-xs uppercase tracking-[0.14em] text-muted-foreground">
        {fill(t("tr.mini.title"), { n: round })}
      </p>
      <ReplayPlayer
        segment={r.segment}
        map={r.map}
        initialTick={tick}
        initialFocus={focus}
        window={miniWindow(r.segment, tick)}
        compact
        onOpenFull={onOpenFull}
      />
    </div>
  );
}
