/**
 * Missão 3 (1.4) — the chat pieces shared by the AI Coach (RealCoachChat) and the Team Assistant
 * (TeamAssistant): the reply card, the player's bubble, the "thinking" line and the composer.
 * One source, so the two chats can never drift apart visually.
 */
import { Loader2, Send } from "lucide-react";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

/** VGL 2.0: radar sweep while the assistant is actually generating (real activity only). */
export function RadarSweep() {
  return (
    <span aria-hidden className="relative inline-flex size-6 shrink-0 items-center justify-center">
      <span className="absolute inset-0 rounded-full border border-primary/40" />
      <span className="absolute inset-1.5 rounded-full border border-primary/25" />
      <span className="vgl-sweep absolute inset-0 rounded-full bg-[conic-gradient(from_0deg,transparent_0deg,color-mix(in_oklab,var(--primary)_55%,transparent)_60deg,transparent_61deg)]" />
      <span className="size-1 rounded-full bg-primary" />
    </span>
  );
}

/** The assistant's reply: panel with the accent rule, a label row (name + time) and the body. */
export function ChatReplyCard({
  label,
  time,
  children,
}: {
  label: ReactNode;
  time: string;
  children: ReactNode;
}) {
  return (
    <div className="surface-panel relative min-w-0 max-w-full flex-1 overflow-hidden rounded-lg border border-border px-4 py-3 pl-5 text-sm leading-relaxed text-foreground">
      <span aria-hidden className="absolute inset-y-0 left-0 w-0.5 bg-primary/60" />
      <p className="mb-2 flex items-center justify-between gap-3 font-mono text-xs uppercase tracking-[0.16em] text-primary">
        <span className="min-w-0" data-coach-reply-label>
          {label}
        </span>
        <span className="shrink-0 normal-case tracking-normal text-muted-foreground">{time}</span>
      </p>
      {children}
    </div>
  );
}

/** The player's own message. */
export function ChatUserMessage({ content, time }: { content: string; time: string }) {
  return (
    <div className="min-w-0 max-w-[85%] rounded-2xl rounded-br-md border border-primary/25 bg-primary/10 px-4 py-2.5 text-sm leading-relaxed text-foreground">
      <p className="whitespace-pre-wrap">{content}</p>
      <p className="mt-1.5 text-right font-mono text-xs text-muted-foreground">{time}</p>
    </div>
  );
}

/** The question being answered right now, then the "thinking…" line (role=status). */
export function ChatPending({ question, label }: { question: string; label: string }) {
  return (
    <>
      <div className="flex justify-end">
        <p className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md border border-primary/25 bg-primary/5 px-4 py-2.5 text-sm opacity-70">
          {question}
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
        {label}
      </p>
    </>
  );
}

/**
 * The composer. Enter sends, Shift+Enter breaks the line. `busy` disables the field and the
 * button; the caller still guards the send itself (a ref), since a key repeat can arrive before
 * React re-renders the disabled state.
 */
export function ChatComposer({
  value,
  onChange,
  onSend,
  busy,
  canSend,
  maxLength,
  placeholder,
  sendAria,
  footerLeft,
  minLength = 1,
}: {
  value: string;
  onChange: (v: string) => void;
  onSend: () => void;
  busy: boolean;
  canSend: boolean;
  maxLength: number;
  placeholder: string;
  sendAria: string;
  footerLeft?: ReactNode;
  minLength?: number;
}) {
  const ready = !busy && canSend && value.trim().length >= minLength;
  return (
    <form
      className="border-t border-border bg-elevated/30 p-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) onSend();
      }}
      data-chat-composer
    >
      <div className="flex items-end gap-2">
        <Textarea
          value={value}
          maxLength={maxLength}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              if (ready && !e.repeat) onSend();
            }
          }}
          placeholder={placeholder}
          aria-label={placeholder}
          disabled={busy}
          rows={2}
          className="min-h-[3rem] resize-none"
        />
        <Button type="submit" size="icon" aria-label={sendAria} disabled={!ready}>
          <Send className="size-4" aria-hidden />
        </Button>
      </div>
      <p
        className={cn(
          "mt-1.5 flex font-mono text-xs text-muted-foreground",
          footerLeft ? "justify-between" : "justify-end",
        )}
      >
        {footerLeft ? <span>{footerLeft}</span> : null}
        <span>
          {value.length}/{maxLength}
        </span>
      </p>
    </form>
  );
}
