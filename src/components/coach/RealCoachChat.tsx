/**
 * Real AI Coach chat (authenticated). Replies come only from `sendCoachMessage`
 * (OpenRouter, grounded on the player's own data through coach-context-v1); there is
 * no local or fixed reply. Text is rendered as React text nodes, never as HTML.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useRouterState } from "@tanstack/react-router";
import { Bot, CircleHelp, History, Loader2, Plus, RotateCcw, Send } from "lucide-react";
import { Fragment, useEffect, useRef, useState } from "react";

import { EmptyState, ErrorState, LoadingState } from "@/components/common/States";
import { Button } from "@/components/ui/button";
import { UserAvatar } from "@/components/common/UserAvatar";
import { useAccount } from "@/hooks/useAccount";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Textarea } from "@/components/ui/textarea";
import { useI18n, useT } from "@/i18n";
import { CoachPersonaAvatar } from "@/components/coach/identity/CoachPersonaAvatar";
import { MyCoachButton, ReplyOf, temperamentName } from "@/components/coach/identity/MyCoachDialog";
import { COACH_IDENTITY_ENABLED, personaById } from "@/lib/coach/identity/coachIdentity";
import { withClientTimeout } from "@/lib/coach/clientTimeout";
import { COACH_STATE_KEY, coachErrorKey } from "@/components/coach/coachErrors";

const FRESH_ID_AFTER = new Set<string>([
  "COACH_OUTCOME_UNKNOWN",
  "COACH_REQUEST_ID_CONFLICT",
  "COACH_REQUEST_FAILED",
]);
import {
  ConversationMenu,
  ConversationSidebar,
  COACH_CONVERSATIONS_KEY,
  COACH_PREFERENCES_KEY,
  DeleteConversationButton,
  PersonalizeButton,
  PreferencesPanel,
  SuggestedQuestions,
} from "@/components/coach/CoachControls";
import {
  getCoachState,
  sendCoachMessage,
  type CoachErrorCode,
  type CoachMessageView,
  type CoachState,
} from "@/lib/coach.functions";
import { COACH_MAX_MESSAGE_CHARS } from "@/lib/coach/coachContext";
import { coachScreenFrom, type CoachFocusHint } from "@/lib/coach/coachScreen";
import { getCoachConversation, getCoachPreferences } from "@/lib/coachSession.functions";
import { coachBlocks, inlineParts } from "@/lib/coach/coachText";
import { cn } from "@/lib/utils";
import { CoachEmptyBriefing, CoachMapContext } from "@/components/cs2/BriefingKit";
import { GameIcon, type GameIconName } from "@/components/common/GameIcon";
import { coachSectionKind, coachTokens, type CoachSectionKind } from "@/lib/coach/coachSections";
import { MapEmblem, SideLogo, WeaponArt } from "@/components/cs2/Cs2Art";

function Inline({ text }: { text: string }) {
  return (
    <>
      {inlineParts(text).map((part, i) =>
        part.kind === "bold" ? (
          <strong key={i}>{part.text}</strong>
        ) : part.kind === "italic" ? (
          <em key={i}>{part.text}</em>
        ) : part.kind === "code" ? (
          <code
            key={i}
            className="rounded border border-border bg-elevated px-1 py-0.5 font-mono text-xs text-foreground"
          >
            {part.text}
          </code>
        ) : (
          <Fragment key={i}>
            {coachTokens(part.text).map((p, j) =>
              p.kind === "number" ? (
                <span
                  key={j}
                  className="font-mono font-semibold tabular-nums text-foreground"
                  data-coach-number
                >
                  {p.text}
                </span>
              ) : p.kind === "map" ? (
                <span key={j} className="inline-flex items-baseline gap-1" data-coach-map={p.map}>
                  <MapEmblem map={p.map} className="size-4 self-center" />
                  <span className="font-semibold text-foreground">{p.text}</span>
                </span>
              ) : p.kind === "weapon" ? (
                <span
                  key={j}
                  className="inline-flex items-baseline gap-1"
                  data-coach-weapon={p.weapon}
                >
                  <span className="font-semibold text-foreground">{p.text}</span>
                  <WeaponArt
                    weapon={p.weapon}
                    className="h-3 w-7 self-center text-muted-foreground"
                  />
                </span>
              ) : p.kind === "side" ? (
                <span
                  key={j}
                  className={cn(
                    "inline-flex items-baseline gap-1 font-semibold",
                    p.side === "CT" ? "text-side-ct" : "text-side-t",
                  )}
                  data-coach-side={p.side}
                >
                  <SideLogo side={p.side} className="size-3.5 self-center" />
                  {p.text}
                </span>
              ) : (
                <Fragment key={j}>{p.text}</Fragment>
              ),
            )}
          </Fragment>
        ),
      )}
    </>
  );
}

/** VGL: tone and pictogram of a Coach section the model itself titled (presentation only). */
const SECTION_STYLE: Record<CoachSectionKind, { icon: GameIconName; tile: string; rule: string }> =
  {
    observed: {
      icon: "crosshair",
      tile: "border-context/30 bg-context/10 text-context",
      rule: "border-l-context/60",
    },
    interpretation: {
      icon: "dna",
      tile: "border-border-strong bg-elevated text-foreground",
      rule: "border-l-border-strong",
    },
    action: {
      icon: "target",
      tile: "border-primary/30 bg-primary/10 text-primary",
      rule: "border-l-primary/70",
    },
    strength: {
      icon: "trend",
      tile: "border-primary/30 bg-primary/10 text-primary",
      rule: "border-l-primary/50",
    },
    weakness: {
      icon: "alert",
      tile: "border-warning/30 bg-warning/10 text-warning",
      rule: "border-l-warning/60",
    },
  };

/**
 * Safe rendering of the model's light Markdown (headings, bullets, bold, code, pipe
 * tables) after math markup is rewritten as plain text. Text nodes only: no HTML.
 */
export function CoachText({ content }: { content: string }) {
  type Block = ReturnType<typeof coachBlocks>[number];
  // Group the blocks under the heading that precedes them (the Coach's own structure).
  const groups: Array<{ heading: Extract<Block, { kind: "heading" }> | null; items: Block[] }> = [
    { heading: null, items: [] },
  ];
  for (const block of coachBlocks(content)) {
    if (block.kind === "heading") groups.push({ heading: block, items: [] });
    else groups[groups.length - 1]!.items.push(block);
  }
  let key = 0;
  let leadDone = false;
  const renderBlock = (block: Block) => {
    const i = key++;
    if (block.kind === "space") return <div key={i} className="h-1" />;
    if (block.kind === "heading") return null;
    if (block.kind === "bullet")
      return (
        <p key={i} className="flex gap-2.5" data-coach-bullet>
          <span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-primary/80" />
          <span className="min-w-0">
            <Inline text={block.text} />
          </span>
        </p>
      );
    if (block.kind === "table")
      return (
        <div key={i} className="my-1 overflow-x-auto rounded-md border border-border">
          <table className="w-full border-collapse text-xs tabular-nums" data-coach-table>
            <thead>
              <tr className="bg-elevated/60">
                {block.header.map((cell, c) => (
                  <th
                    key={c}
                    className="border-b border-border px-2.5 py-1.5 text-left font-mono font-semibold uppercase tracking-wider text-muted-foreground"
                  >
                    <Inline text={cell} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, r) => (
                <tr key={r} className="even:bg-elevated/20">
                  {row.map((cell, c) => (
                    <td key={c} className="border-b border-border/50 px-2.5 py-1.5 last:border-b-0">
                      <Inline text={cell} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    // VGL 2.0 continuation: the reply's first paragraph reads as its lead (typography only).
    const lead = !leadDone;
    leadDone = true;
    return (
      <p
        key={i}
        className={lead ? "text-[15px] leading-relaxed text-foreground" : undefined}
        data-coach-lead={lead ? "" : undefined}
      >
        <Inline text={block.text} />
      </p>
    );
  };
  return (
    <div className="space-y-2" data-coach-text>
      {groups.map((g, gi) => {
        if (!g.heading) return <Fragment key={gi}>{g.items.map(renderBlock)}</Fragment>;
        const kind = coachSectionKind(g.heading.text);
        if (!kind)
          return (
            <Fragment key={gi}>
              <p
                className="mt-1 border-l-2 border-primary/60 pl-2.5 pt-0.5 font-display font-semibold tracking-wide text-foreground"
                data-coach-heading
              >
                <Inline text={g.heading.text} />
              </p>
              {g.items.map(renderBlock)}
            </Fragment>
          );
        const style = SECTION_STYLE[kind];
        return (
          <section
            key={gi}
            className={cn(
              "mt-2 space-y-2 rounded-md border border-border border-l-2 bg-elevated/30 px-3 py-2.5",
              style.rule,
            )}
            data-coach-section={kind}
          >
            <p
              className="flex items-center gap-2 font-display font-semibold tracking-wide text-foreground"
              data-coach-heading
            >
              <span
                aria-hidden
                className={cn(
                  "flex size-6 shrink-0 items-center justify-center rounded-md border",
                  style.tile,
                )}
              >
                <GameIcon name={style.icon} className="size-3.5" />
              </span>
              <Inline text={g.heading.text} />
            </p>
            {g.items.map(renderBlock)}
          </section>
        );
      })}
    </div>
  );
}

/** VGL 2.0: radar sweep while the Coach is actually generating (real activity only). */
function RadarSweep() {
  return (
    <span aria-hidden className="relative inline-flex size-6 shrink-0 items-center justify-center">
      <span className="absolute inset-0 rounded-full border border-primary/40" />
      <span className="absolute inset-1.5 rounded-full border border-primary/25" />
      <span className="vgl-sweep absolute inset-0 rounded-full bg-[conic-gradient(from_0deg,transparent_0deg,color-mix(in_oklab,var(--primary)_55%,transparent)_60deg,transparent_61deg)]" />
      <span className="size-1 rounded-full bg-primary" />
    </span>
  );
}

function Bubble({
  message,
  aiLabel,
  intlTag,
  account,
  youLabel,
  onOpenConfig,
}: {
  message: CoachMessageView;
  aiLabel: string;
  intlTag: string;
  account?: { avatar_url?: string | null; nickname?: string | null } | null | undefined;
  youLabel?: string;
  /** Mission 2: the coach's photo (or the robot when none is set) opens the coach configuration. */
  onOpenConfig?: (() => void) | undefined;
}) {
  const t = useT();
  const isCoach = message.role === "coach";
  const persona =
    isCoach && COACH_IDENTITY_ENABLED && message.identity
      ? personaById(message.identity.persona)
      : null;
  const time = new Date(message.createdAt).toLocaleString(intlTag, {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
  return (
    <div
      className={cn("flex gap-3", isCoach ? "justify-start" : "justify-end")}
      data-message-role={message.role}
    >
      {isCoach && persona ? (
        // Coach Identity: the character the reply was WRITTEN with (its own tag), so old replies
        // keep their original identity after the player switches coach. Mission 2: the photo
        // opens the CURRENT coach's configuration (never the selection).
        <button
          type="button"
          onClick={onOpenConfig}
          disabled={!onOpenConfig}
          className="mt-1 h-8 w-8 shrink-0 self-start rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default"
          aria-label={t("m2.coach.openConfig").replace("{nick}", persona.nick)}
          data-coach-avatar="persona"
        >
          <CoachPersonaAvatar persona={persona.id} size={32} />
        </button>
      ) : isCoach ? (
        // VGL 5.1: the same icon that identifies the Coach in the side menu (lucide Bot). With no
        // coach configured, it opens the configuration to set one up.
        <button
          type="button"
          onClick={onOpenConfig}
          disabled={!onOpenConfig}
          className="mt-1 flex size-8 shrink-0 items-center justify-center rounded-md border border-primary/30 bg-primary/10 text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default"
          aria-label={t("m2.coach.setup")}
          data-coach-avatar="coach"
        >
          <Bot className="size-4" aria-hidden />
        </button>
      ) : null}
      <div
        className={cn(
          "min-w-0 text-sm leading-relaxed",
          isCoach
            ? "surface-panel relative min-w-0 max-w-full flex-1 overflow-hidden rounded-lg border border-border px-4 py-3 pl-5 text-foreground"
            : "max-w-[85%] rounded-2xl rounded-br-md border border-primary/25 bg-primary/10 px-4 py-2.5 text-foreground",
        )}
      >
        {isCoach ? (
          <>
            <span aria-hidden className="absolute inset-y-0 left-0 w-0.5 bg-primary/60" />
            <p className="mb-2 flex items-center justify-between gap-3 font-mono text-xs uppercase tracking-[0.16em] text-primary">
              <span className="min-w-0" data-coach-reply-label>
                {persona ? <ReplyOf nick={persona.nick} /> : aiLabel}
                {persona ? (
                  <span
                    className="block font-sans text-xs normal-case tracking-normal text-muted-foreground"
                    data-coach-inspired
                  >
                    {t("coachid.inspired").replace("{nick}", persona.nick)}
                    {message.identity
                      ? ` · ${temperamentName(t, message.identity.temperament)}`
                      : ""}
                  </span>
                ) : null}
              </span>
              <span className="shrink-0 normal-case tracking-normal text-muted-foreground">
                {time}
              </span>
            </p>
            <CoachText content={message.content} />
            <CoachMapContext content={message.content} />
          </>
        ) : (
          <>
            <p className="whitespace-pre-wrap">{message.content}</p>
            <p className="mt-1.5 text-right font-mono text-xs text-muted-foreground">{time}</p>
          </>
        )}
      </div>
      {!isCoach ? (
        // VGL 5.1: the signed-in player's own profile photo (signed URL via resolveAvatarUrl),
        // else the platform's default avatar; never another user's picture.
        <span className="mt-1 shrink-0" data-coach-avatar="user">
          <UserAvatar
            source={account?.avatar_url ?? null}
            name={account?.nickname ?? youLabel ?? null}
            size={32}
          />
        </span>
      ) : null}
    </div>
  );
}

const ONBOARDING_DISMISSED = "cs2pro.coach.onboardingDismissed";
function readDismissed(): boolean {
  try {
    return globalThis.localStorage?.getItem(ONBOARDING_DISMISSED) === "1";
  } catch {
    return false;
  }
}
function writeDismissed() {
  try {
    globalThis.localStorage?.setItem(ONBOARDING_DISMISSED, "1");
  } catch {
    /* per-viewer convenience only */
  }
}

export function RealCoachChat({
  className,
  layout = "drawer",
  initialConversationId,
  initialDraft,
  focusHint,
}: {
  className?: string | undefined;
  /**
   * VGL 5.0. "page" (/coach): on desktop (lg+) the conversations are a sidebar beside the chat;
   * below lg the dropdown stays. "drawer" (floating chat): on desktop "Conversations" opens
   * /coach with the current conversation; below lg the dropdown stays.
   */
  layout?: "page" | "drawer";
  /** A conversation to open first (e.g. /coach?conversation=… from the floating chat). */
  initialConversationId?: string | undefined;
  /** A suggested question placed in the composer (never sent automatically). */
  initialDraft?: string | undefined;
  /** VGL 7.0.1: what a contextual action asked about (moment, round, map), merged into the screen. */
  focusHint?: CoachFocusHint | null | undefined;
}) {
  const { t, intlTag, locale } = useI18n();
  const queryClient = useQueryClient();
  const state = useQuery({ queryKey: COACH_STATE_KEY, queryFn: () => getCoachState() });
  const prefs = useQuery({ queryKey: COACH_PREFERENCES_KEY, queryFn: () => getCoachPreferences() });
  const { data: account } = useAccount();
  const [draft, setDraft] = useState(() => (initialDraft ?? "").slice(0, COACH_MAX_MESSAGE_CHARS));
  // UX-1.8: the page behind the drawer (or /coach itself) goes with each question.
  const location = useRouterState({ select: (st) => st.location });
  const screen = coachScreenFrom(
    location.pathname,
    location.search as Record<string, unknown>,
    focusHint ?? null,
  );
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<CoachErrorCode | null>(null);
  /** undefined: the latest conversation; null: a new one; string: one picked from the list. */
  const [selected, setSelected] = useState<string | null | undefined>(initialConversationId);
  const [showPrefs, setShowPrefs] = useState(false);
  const [dismissed, setDismissed] = useState(readDismissed);
  const requestRef = useRef<{
    id: string;
    message: string;
    conversationId: string | null;
  } | null>(null);
  const sending = useRef(false);
  // Mission 2: after an answer, bring ITS start into view (not the input). Only on the player's
  // own send — reading older messages is never interrupted.
  const threadRef = useRef<HTMLDivElement | null>(null);
  const [answeredId, setAnsweredId] = useState<string | null>(null);
  useEffect(() => {
    const root = threadRef.current;
    if (!root) return;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const behavior: ScrollBehavior = reduce ? "auto" : "smooth";
    if (answeredId) {
      const el = root.querySelector<HTMLElement>(`[data-coach-msg="${CSS.escape(answeredId)}"]`);
      el?.scrollIntoView({ block: "start", behavior });
    } else if (pending !== null) {
      root
        .querySelector<HTMLElement>("[data-coach-thinking]")
        ?.scrollIntoView({ block: "end", behavior });
    }
  }, [answeredId, pending]);
  const latestId = state.data?.conversationId ?? null;
  const picked = typeof selected === "string" && selected !== latestId ? selected : null;
  const other = useQuery({
    queryKey: ["coach", "conversation", picked],
    queryFn: () => getCoachConversation({ data: { conversationId: picked } }),
    enabled: picked !== null,
  });

  if (state.isPending) return <LoadingState className={className} />;
  if (state.isError || !state.data)
    return (
      <ErrorState
        className={className}
        title={t("real.error.title")}
        description={t("real.error.description")}
        onRetry={() => void state.refetch()}
      />
    );
  const data: CoachState = state.data;
  if (data.player !== "OK")
    return (
      <EmptyState
        className={className}
        title={t("coach.title")}
        description={t("real.aicoach.noPlayer")}
      />
    );
  if (data.dataState === "NO_MATCHES")
    return (
      <EmptyState
        className={className}
        title={t("coach.title")}
        description={t("real.aicoach.noData")}
      />
    );

  const conversationId: string | null =
    selected === undefined ? data.conversationId : selected === null ? null : selected;
  const loadingOther = picked !== null && other.isPending;
  const otherFailed = picked !== null && (other.isError || other.data?.found === false);
  const messages: CoachMessageView[] =
    conversationId === null
      ? []
      : conversationId === data.conversationId
        ? data.messages
        : (other.data?.messages ?? []);

  const send = async () => {
    const message = draft.trim();
    if (!message || sending.current) return; // anti double-send
    sending.current = true;
    setPending(message);
    setError(null);
    setAnsweredId(null);
    try {
      // Idempotency: the same question retried in the same conversation reuses its request
      // id, so a reply that was generated but not received is returned instead of re-billed.
      const prior = requestRef.current;
      const requestId =
        prior && prior.message === message && prior.conversationId === conversationId
          ? prior.id
          : globalThis.crypto.randomUUID();
      requestRef.current = { id: requestId, message, conversationId };
      // Never an endless spinner: past COACH_CLIENT_TIMEOUT_MS the outcome is unknown (the same
      // request id is kept, so a retry replays a reply that was generated meanwhile).
      const result = await withClientTimeout(
        sendCoachMessage({ data: { message, locale, conversationId, requestId, screen } }),
      );
      if (result === "TIMEOUT") {
        setError("COACH_OUTCOME_UNKNOWN");
        return;
      }
      if (result.ok) {
        requestRef.current = null;
        setDraft("");
        // The answered conversation is now the most recent one: it becomes "latest".
        queryClient.setQueryData<CoachState>(COACH_STATE_KEY, (prev) =>
          prev
            ? {
                ...prev,
                conversationId: result.conversationId,
                messages: [...messages, result.player, result.coach],
                remainingThisHour: Math.max(0, prev.remainingThisHour - 1),
              }
            : prev,
        );
        setSelected(undefined);
        setAnsweredId(result.coach.id);
        void queryClient.invalidateQueries({ queryKey: COACH_CONVERSATIONS_KEY });
      } else {
        // Fase 3.5: when the outcome is uncertain or the id can no longer be used, the next
        // send is a NEW request (a deliberate retry); otherwise the same id is reused so a
        // reply that was generated but not received is replayed instead of billed again.
        if (FRESH_ID_AFTER.has(result.error)) requestRef.current = null;
        setError(result.error); // the draft is kept so the player can retry
      }
    } catch {
      setError("COACH_INTERNAL");
    } finally {
      sending.current = false;
      setPending(null);
    }
  };

  // Optional onboarding: only when preferences can be stored and none were saved.
  const prefsAvailable = prefs.data?.available === true;
  const showOnboarding =
    prefsAvailable &&
    !dismissed &&
    !showPrefs &&
    prefs.data?.saved === false &&
    messages.length === 0;

  const chat = (
    <div className={cn("flex min-h-0 flex-col", layout === "page" ? "min-w-0 flex-1" : className)}>
      {/* VGL 5.1 (Frente 10): on the Coach page the chat has no title bar (the page title is
          "Treinador CS2 PRO"), no "delete conversation" at the top (each conversation keeps its
          own two-step delete in the list) and, on desktop, no bar at all — "Personalizar" is in
          the sidebar under "Nova conversa". Phones keep a slim row: conversations, personalize,
          new. The floating chat (drawer) is unchanged. */}
      <div
        className={cn(
          "vgl-grid relative isolate flex flex-wrap items-center justify-between gap-2 border-b border-border bg-elevated/60 px-4 py-2 sm:py-2.5",
          layout === "page" && "py-1.5 lg:hidden",
        )}
        data-coach-topbar={layout}
      >
        {layout === "drawer" ? (
          <span aria-hidden className="absolute bottom-0 left-0 h-0.5 w-20 bg-primary" />
        ) : null}
        {/* VGL 5.3 (8): the floating chat's title ("Treinador CS2 PRO" + tip) lives in the
            drawer header (CoachFab); no second title here, on desktop or mobile. */}
        <div
          className={cn(
            "flex flex-wrap items-center gap-1 max-sm:order-2",
            layout === "drawer" && "sm:flex-nowrap",
          )}
          data-coach-actions
        >
          <div className="lg:hidden">
            <ConversationMenu
              activeId={conversationId}
              disabled={pending !== null}
              onSelect={(id) => {
                setSelected(id);
                setError(null);
              }}
            />
          </div>
          {layout === "drawer" ? (
            <Button
              asChild
              variant="ghost"
              size="sm"
              className="hidden lg:inline-flex"
              data-coach-conversations-page
            >
              <Link to="/coach" search={conversationId ? { conversation: conversationId } : {}}>
                <History className="size-3.5" aria-hidden />
                <span>{t("coach2.conversations")}</span>
              </Link>
            </Button>
          ) : null}
          <span className={layout === "page" ? "lg:hidden" : undefined}>
            <MyCoachButton />
          </span>
          {prefsAvailable ? (
            <span className={layout === "page" ? "lg:hidden" : undefined}>
              <PersonalizeButton onClick={() => setShowPrefs((v) => !v)} />
            </span>
          ) : null}
          {layout === "drawer" ? (
            <DeleteConversationButton
              conversationId={conversationId}
              disabled={pending !== null}
              onDeleted={() => {
                setSelected(undefined);
                setError(null);
                void queryClient.invalidateQueries({ queryKey: COACH_STATE_KEY });
              }}
            />
          ) : null}
          <Button
            variant="ghost"
            size="sm"
            className={layout === "page" ? "lg:hidden" : undefined}
            disabled={pending !== null || messages.length === 0}
            onClick={() => {
              setSelected(null);
              setError(null);
            }}
          >
            <Plus className="size-3.5" aria-hidden />
            <span className="max-sm:sr-only">{t("real.aicoach.newConversation")}</span>
          </Button>
        </div>
      </div>
      {showPrefs && prefsAvailable ? (
        <PreferencesPanel onClose={() => setShowPrefs(false)} />
      ) : null}
      {data.dataState === "INSUFFICIENT_SAMPLE" ? (
        <p className="flex items-start gap-2 border-b border-warning/20 bg-warning/8 px-4 py-2 text-xs text-muted-foreground">
          <GameIcon name="alert" className="mt-0.5 size-3.5 shrink-0 text-warning" />
          {t("real.aicoach.insufficient")}
        </p>
      ) : null}
      <div className="flex-1 overflow-y-auto p-4 sm:p-6" aria-live="polite" ref={threadRef}>
        <div
          className={cn("mx-auto w-full space-y-5", layout === "page" ? "max-w-5xl" : "max-w-4xl")}
          data-coach-thread
        >
          {loadingOther ? <LoadingState /> : null}
          {otherFailed ? (
            <p role="alert" className="text-sm text-destructive">
              {t("coach2.loadError")}
            </p>
          ) : null}
          {!loadingOther && !otherFailed && messages.length === 0 && pending === null ? (
            <div className="space-y-6">
              <EmptyState
                title={
                  data.playerName
                    ? t("coach2.persona.greetingNamed").replace("{name}", data.playerName)
                    : t("coach2.persona.greeting")
                }
                description={`${t("coach2.persona.intro")} ${t("real.aicoach.emptyDescription")}`}
                icon={<GameIcon name="target" className="size-5" />}
              />
              <CoachEmptyBriefing />
              {showOnboarding ? (
                <div
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-info/30 bg-info/5 px-4 py-3 text-xs text-muted-foreground"
                  data-coach-onboarding
                >
                  <span className="min-w-0 flex-1">{t("coach2.onboarding.hint")}</span>
                  <span className="flex gap-1">
                    <Button size="sm" variant="outline" onClick={() => setShowPrefs(true)}>
                      {t("coach2.personalize")}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        writeDismissed();
                        setDismissed(true);
                      }}
                    >
                      {t("coach2.onboarding.dismiss")}
                    </Button>
                  </span>
                </div>
              ) : null}
              <SuggestedQuestions onPick={(text) => setDraft(text)} />
            </div>
          ) : null}
          {messages.map((m) => (
            <div key={m.id} data-coach-msg={m.id} className="scroll-mt-4">
              <Bubble
                message={m}
                aiLabel={t("real.aicoach.aiLabel")}
                intlTag={intlTag}
                account={account}
                youLabel={t("vgl51.coach.you")}
                onOpenConfig={prefsAvailable ? () => setShowPrefs(true) : undefined}
              />
            </div>
          ))}
          {pending !== null ? (
            <>
              <div className="flex justify-end">
                <p className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md border border-primary/25 bg-primary/5 px-4 py-2.5 text-sm opacity-70">
                  {pending}
                </p>
              </div>
              <p
                className="flex items-center gap-2.5 font-mono text-xs text-muted-foreground"
                role="status"
                data-coach-thinking
              >
                <Loader2
                  className="size-4 shrink-0 animate-spin text-primary motion-reduce:animate-none"
                  aria-hidden
                />
                <RadarSweep />
                {t("coach.thinking")}
              </p>
            </>
          ) : null}
          {error ? (
            <div
              role="alert"
              className="rounded-lg border border-destructive/30 bg-destructive/8 px-4 py-3 text-sm"
            >
              <p className="flex items-center gap-2 font-medium text-destructive">
                <GameIcon name="alert" className="size-4 shrink-0" />
                {t("coach.errorTitle")}
              </p>
              <p className="mt-1 text-muted-foreground">{t(coachErrorKey(error))}</p>
              {error === "COACH_CONVERSATION_NOT_FOUND" ? null : (
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-2"
                  onClick={() => void send()}
                  disabled={!draft.trim()}
                >
                  <RotateCcw className="size-3.5" aria-hidden />
                  {t("real.aicoach.retry")}
                </Button>
              )}
            </div>
          ) : null}
        </div>
      </div>
      <form
        className="border-t border-border bg-elevated/30 p-3"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <div className="flex items-end gap-2">
          <Textarea
            value={draft}
            maxLength={COACH_MAX_MESSAGE_CHARS}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void send();
              }
            }}
            placeholder={t("coach.placeholder")}
            disabled={pending !== null}
            rows={2}
            className="min-h-[3rem] resize-none"
          />
          <Button
            type="submit"
            size="icon"
            aria-label={t("coach.sendAria")}
            disabled={pending !== null || !draft.trim() || data.remainingThisHour === 0}
          >
            <Send className="size-4" aria-hidden />
          </Button>
        </div>
        <p className="mt-1.5 flex justify-between font-mono text-xs text-muted-foreground">
          <span>{t("real.aicoach.remaining").replace("{n}", String(data.remainingThisHour))}</span>
          <span>
            {draft.length}/{COACH_MAX_MESSAGE_CHARS}
          </span>
        </p>
      </form>
    </div>
  );
  if (layout !== "page") return chat;
  return (
    <div className={cn("flex min-h-0", className)} data-coach-layout="page">
      <div className="hidden min-h-0 lg:flex">
        <ConversationSidebar
          activeId={conversationId}
          disabled={pending !== null}
          canStartNew={messages.length > 0}
          onPersonalize={prefsAvailable ? () => setShowPrefs((v) => !v) : undefined}
          onSelect={(id) => {
            setSelected(id);
            setError(null);
          }}
          onNew={() => {
            setSelected(null);
            setError(null);
          }}
          onDeleted={(id) => {
            if (id === conversationId) setSelected(undefined);
            setError(null);
            void queryClient.invalidateQueries({ queryKey: COACH_STATE_KEY });
          }}
        />
      </div>
      {chat}
    </div>
  );
}

/** VGL 5.3 (8): the "what is this coach" tip, shown beside the drawer title. */
export function CoachDisclaimerTip() {
  const { t } = useI18n();
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="inline-flex size-6 shrink-0 items-center justify-center rounded-full text-muted-foreground/80 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label={t("glossary.open").replace("{term}", t("coach2.persona.identity"))}
          data-coach-disclaimer-trigger
        >
          <CircleHelp className="size-3.5" aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-72 text-left normal-case tracking-normal" align="start">
        <p className="text-xs leading-relaxed text-muted-foreground">
          {t("real.aicoach.disclaimer")}
        </p>
      </PopoverContent>
    </Popover>
  );
}
