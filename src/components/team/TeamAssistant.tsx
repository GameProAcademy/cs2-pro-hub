/**
 * Missão 3 (1.4) — "Assistente Técnico" (/team/coach, ex-Team Coach). The same chat as the AI
 * Coach (ChatKit: reply card, bubbles, "Pensando..." line, composer), with no coach character and
 * only the team's context. The conversation is the member's own and lives on the server:
 *   - opening the page loads it and brings the last answer into view (once, reduced-motion aware);
 *   - a send is guarded on the client (ref) AND on the server (lock + request id), so a double
 *     Enter, a double click or two tabs never run two generations;
 *   - a timeout keeps the request id, so "Tentar de novo" replays an answer generated meanwhile.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { RotateCcw, Shield } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import {
  ChatComposer,
  ChatPending,
  ChatReplyCard,
  ChatUserMessage,
} from "@/components/coach/ChatKit";
import { CoachText } from "@/components/coach/RealCoachChat";
import { UserAvatar } from "@/components/common/UserAvatar";
import { Button } from "@/components/ui/button";
import { useAccount } from "@/hooks/useAccount";
import { useI18n, type TranslationKey } from "@/i18n";
import { withClientTimeout } from "@/lib/coach/clientTimeout";
import { formatChatTimestamp } from "@/lib/coach/coachDates";
import {
  askTeamAssistant,
  getTeamAssistantHistory,
  type TeamAssistantMessage,
} from "@/lib/team/coach/teamCoach.functions";
import { TEAM_COACH_MAX_QUESTION } from "@/lib/team/coach/teamCoachPrompt";
import type { TeamErrorCode } from "@/lib/team/teamCore";
import { cn } from "@/lib/utils";

const LOCALES = ["pt-BR", "pt-PT", "en", "es", "fr"] as const;
export const TEAM_ASSISTANT_KEY = ["team", "assistant", "history"] as const;
const tk = (k: string) => k as TranslationKey;

type Failure = TeamErrorCode | "TIMEOUT";

export function TeamAssistant() {
  const { t, intlTag, locale } = useI18n();
  const queryClient = useQueryClient();
  const { data: account } = useAccount();
  const history = useQuery({
    queryKey: TEAM_ASSISTANT_KEY,
    queryFn: () => getTeamAssistantHistory(),
  });
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<Failure | null>(null);
  const sending = useRef(false);
  const requestRef = useRef<{ id: string; question: string } | null>(null);
  const threadRef = useRef<HTMLDivElement | null>(null);
  const loc = (LOCALES as readonly string[]).includes(locale)
    ? (locale as (typeof LOCALES)[number])
    : "en";

  const messages: TeamAssistantMessage[] = history.data?.ok ? history.data.data.messages : [];
  const lastAnswerId = [...messages].reverse().find((m) => m.role === "assistant")?.id ?? null;

  // Bring the start of the last answer into view: once when the history loads, then after each
  // answer of the player's own send. Only the thread scrolls; never while the player reads older
  // messages between sends.
  const shownRef = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    const root = threadRef.current;
    if (!root || !history.data?.ok || shownRef.current === lastAnswerId) return;
    shownRef.current = lastAnswerId;
    if (!lastAnswerId) return;
    const el = root.querySelector<HTMLElement>(`[data-chat-msg="${CSS.escape(lastAnswerId)}"]`);
    if (!el) return;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const top =
      el.getBoundingClientRect().top - root.getBoundingClientRect().top + root.scrollTop - 16;
    root.scrollTo({ top: Math.max(0, top), behavior: reduce ? "auto" : "smooth" });
  }, [history.data, lastAnswerId]);
  useEffect(() => {
    if (pending === null) return;
    const root = threadRef.current;
    root?.scrollTo({ top: root.scrollHeight, behavior: "auto" });
  }, [pending]);

  const send = async (question = draft.trim()) => {
    if (question.length < 3 || sending.current) return; // anti double-send (client)
    sending.current = true;
    setPending(question);
    setError(null);
    try {
      const prior = requestRef.current;
      const requestId =
        prior && prior.question === question ? prior.id : globalThis.crypto.randomUUID();
      requestRef.current = { id: requestId, question };
      const r = await withClientTimeout(
        askTeamAssistant({ data: { question, locale: loc, requestId } }),
      );
      if (r === "TIMEOUT") return setError("TIMEOUT");
      if (!r.ok) {
        // busy: the earlier question is still being answered (another tab or a lost response)
        if (r.error !== "TEAM_ASSISTANT_BUSY") requestRef.current = null;
        return setError(r.error);
      }
      requestRef.current = null;
      setDraft("");
      await queryClient.invalidateQueries({ queryKey: TEAM_ASSISTANT_KEY });
    } finally {
      sending.current = false;
      setPending(null);
    }
  };

  const suggestions = ["team.coach.s1", "team.coach.s2", "team.coach.s3"] as const;
  const label = t("team.coach.title");
  return (
    <div
      className="flex h-[min(72dvh,760px)] min-h-[420px] flex-col overflow-hidden rounded-xl border border-border bg-card"
      data-team-assistant
    >
      <p className="border-b border-border bg-elevated/60 px-4 py-2 text-xs text-muted-foreground">
        {t("team.coach.scope")}
      </p>
      <div
        ref={threadRef}
        className="flex-1 overflow-y-auto p-4 sm:p-6"
        aria-live="polite"
        data-team-coach-thread
      >
        <div className="mx-auto max-w-3xl space-y-5">
          {history.isPending ? (
            <div className="h-24 animate-pulse rounded-lg border border-border bg-elevated/40" />
          ) : history.isError || (history.data && !history.data.ok) ? (
            <p role="alert" className="text-sm text-destructive">
              {t(tk("m3.assistant.loadError"))}
            </p>
          ) : messages.length === 0 && pending === null ? (
            <div className="space-y-3 py-6 text-center" data-team-assistant-empty>
              <span className="mx-auto flex size-12 items-center justify-center rounded-xl border border-primary/30 bg-primary/10 text-primary">
                <Shield className="size-6" aria-hidden />
              </span>
              <p className="text-sm text-muted-foreground">{t(tk("m3.assistant.empty"))}</p>
              <div className="flex flex-wrap justify-center gap-2">
                {suggestions.map((k) => (
                  <button
                    key={k}
                    type="button"
                    className="rounded-full border border-border px-3 py-1 text-sm text-foreground transition-colors hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={() => setDraft(t(k))}
                  >
                    {t(k)}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
          {messages.map((m) => (
            <div
              key={m.id}
              data-chat-msg={m.id}
              data-message-role={m.role}
              className={cn(
                "flex scroll-mt-4 gap-3",
                m.role === "assistant" ? "justify-start" : "justify-end",
              )}
            >
              {m.role === "assistant" ? (
                <>
                  <span
                    className="mt-1 flex size-8 shrink-0 items-center justify-center self-start rounded-md border border-primary/30 bg-primary/10 text-primary"
                    aria-hidden
                    data-team-assistant-avatar
                  >
                    <Shield className="size-4" />
                  </span>
                  <ChatReplyCard label={label} time={formatChatTimestamp(m.createdAt, intlTag)}>
                    <CoachText content={m.content} />
                  </ChatReplyCard>
                </>
              ) : (
                <>
                  <ChatUserMessage
                    content={m.content}
                    time={formatChatTimestamp(m.createdAt, intlTag)}
                  />
                  <span className="mt-1 shrink-0">
                    <UserAvatar
                      source={account?.avatar_url ?? null}
                      name={account?.nickname ?? t(tk("m3.assistant.you"))}
                      size={32}
                    />
                  </span>
                </>
              )}
            </div>
          ))}
          {pending !== null ? (
            <ChatPending question={pending} label={t(tk("m3.assistant.thinking"))} />
          ) : null}
          {error ? (
            <div
              role="alert"
              className="rounded-lg border border-destructive/30 bg-destructive/8 px-4 py-3 text-sm"
              data-team-assistant-error={error}
            >
              <p className="text-destructive">
                {error === "TIMEOUT" ? t(tk("m3.assistant.timeout")) : t(tk(`team.err.${error}`))}
              </p>
              {error === "TIMEOUT" ||
              error === "TEAM_COACH_UNAVAILABLE" ||
              error === "TEAM_ASSISTANT_BUSY" ? (
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-2"
                  disabled={pending !== null || draft.trim().length < 3}
                  onClick={() => void send()}
                >
                  <RotateCcw className="size-3.5" aria-hidden />
                  {t(tk("m3.assistant.retry"))}
                </Button>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
      <ChatComposer
        value={draft}
        onChange={setDraft}
        onSend={() => void send()}
        busy={pending !== null}
        canSend={history.data?.ok === true}
        minLength={3}
        maxLength={TEAM_COACH_MAX_QUESTION}
        placeholder={t("team.coach.placeholder")}
        sendAria={t("team.coach.ask")}
      />
    </div>
  );
}
