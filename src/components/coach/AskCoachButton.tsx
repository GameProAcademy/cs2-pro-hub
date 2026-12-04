/**
 * VGL 7.0.1 — a contextual entry point to the ONE AI Coach ("Perguntar sobre este mapa",
 * "Explicar este round"…). It opens the existing Coach drawer with a suggested question in the
 * composer (never sent automatically) and, when the page URL does not say it, the focus it is
 * about (a moment, a round, a map). No new chat, no new page, same conversation history.
 */
import { Bot } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { CoachFocusHint } from "@/lib/coach/coachScreen";
import { openCoachWith } from "@/lib/coachWord/coachWordBridge";
import { cn } from "@/lib/utils";

export function AskCoachButton({
  label,
  draft,
  focus,
  className,
  size = "sm",
}: {
  label: string;
  draft: string;
  focus?: CoachFocusHint | undefined;
  className?: string | undefined;
  size?: "sm" | "default";
}) {
  return (
    <Button
      type="button"
      variant="outline"
      size={size}
      className={cn("gap-1.5 border-primary/40 hover:border-primary", className)}
      onClick={() => openCoachWith(draft, focus)}
      data-ask-coach
    >
      <Bot className="size-4 text-primary" aria-hidden />
      {label}
    </Button>
  );
}
