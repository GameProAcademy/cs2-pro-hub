import { ChevronDown, Info } from "lucide-react";
import type { ReactNode } from "react";

/**
 * VGLX: "what is not measured yet" panels. Technical limits stay available but out of the
 * way — always the last block of a page, always starting closed (a native <details>, so it is
 * keyboard- and screen-reader-accessible without any script).
 */
export function LimitsDisclosure({
  title,
  subtitle,
  children,
  data,
}: {
  title: string;
  subtitle?: string | undefined;
  children: ReactNode;
  data?: Record<string, string> | undefined;
}) {
  return (
    <details className="surface-panel group rounded-lg border border-border" {...data}>
      <summary className="flex cursor-pointer list-none items-start gap-3 px-5 py-4 [&::-webkit-details-marker]:hidden">
        <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md border border-border bg-secondary/60 text-muted-foreground">
          <Info className="size-4" aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-display text-base font-semibold text-foreground">
            {title}
          </span>
          {subtitle ? (
            <span className="mt-0.5 block text-sm text-muted-foreground">{subtitle}</span>
          ) : null}
        </span>
        <ChevronDown
          className="mt-1 size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
          aria-hidden
        />
      </summary>
      <div className="border-t border-border px-5 py-4">{children}</div>
    </details>
  );
}
