/**
 * Profile Experience 2.0 — multi-select over STABLE CODES as tiles, with one main choice. The tile
 * selects or removes; a separate button makes a selected one the main choice, so neither action
 * depends on the order of clicks. The stored value is always the code.
 */
import { Check, Star } from "lucide-react";

import { GameIcon, type GameIconName } from "@/components/common/GameIcon";
import { useT } from "@/i18n";
import type { TranslationKey } from "@/i18n/config";
import { fill } from "@/lib/format";
import { cn } from "@/lib/utils";

export function CodeTileSelect({
  codes,
  selected,
  primary,
  onToggle,
  onMakePrimary,
  labelKey,
  icons,
  disabled = false,
  labelledBy,
  className,
}: {
  codes: readonly string[];
  selected: readonly string[];
  primary: string | null;
  onToggle: (code: string) => void;
  onMakePrimary: (code: string) => void;
  labelKey: (code: string) => TranslationKey;
  icons: Record<string, GameIconName>;
  disabled?: boolean;
  labelledBy: string;
  className?: string;
}) {
  const t = useT();
  return (
    <div role="group" aria-labelledby={labelledBy} className={cn("grid gap-2", className)}>
      {codes.map((code) => {
        const on = selected.includes(code);
        const main = on && primary === code;
        const name = t(labelKey(code));
        return (
          <div
            key={code}
            className={cn(
              "flex min-w-0 flex-col rounded-lg border transition-colors motion-reduce:transition-none",
              main
                ? "border-primary bg-primary/10"
                : on
                  ? "border-primary/40 bg-primary/5"
                  : "border-border bg-card/40 hover:border-border-strong",
              disabled && "opacity-60",
            )}
            data-code-tile={code}
            data-selected={on ? "1" : "0"}
            data-primary={main ? "1" : "0"}
          >
            <button
              type="button"
              aria-pressed={on}
              disabled={disabled}
              onClick={() => onToggle(code)}
              className="flex min-h-11 w-full min-w-0 flex-1 items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <GameIcon
                name={icons[code] ?? "target"}
                className={cn("size-5 shrink-0", on ? "text-primary" : "text-muted-foreground")}
              />
              <span
                className={cn(
                  "min-w-0 flex-1 break-words leading-snug",
                  on ? "text-foreground" : "text-muted-foreground",
                )}
              >
                {name}
              </span>
              <span
                aria-hidden
                className={cn(
                  "flex size-5 shrink-0 items-center justify-center rounded border",
                  on
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border-strong bg-background/40",
                )}
              >
                {on ? <Check className="size-3.5" /> : null}
              </span>
            </button>
            {main ? (
              <span className="flex min-h-9 items-center gap-1.5 border-t border-primary/30 px-3 text-xs font-semibold text-primary">
                <Star className="size-3.5 fill-current" aria-hidden />
                {t("profile.primaryGoal")}
              </span>
            ) : on ? (
              <button
                type="button"
                disabled={disabled}
                onClick={() => onMakePrimary(code)}
                aria-label={fill(t("pf2.goal.makePrimaryA11y"), { name })}
                className="flex min-h-9 items-center gap-1.5 rounded-b-lg border-t border-border px-3 text-xs font-medium text-muted-foreground hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                data-make-primary={code}
              >
                <Star className="size-3.5" aria-hidden />
                {t("pf2.goal.makePrimary")}
              </button>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
