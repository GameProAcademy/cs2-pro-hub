/**
 * "See more / See less" for long lists: shows the first `limit` items and toggles the rest.
 * Presentation only — the list order, filters and data stay the caller's.
 */
import { ChevronDown, ChevronUp } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import { fill } from "@/lib/format";

/** Pure: the slice to render. */
export function visibleSlice<T>(items: ReadonlyArray<T>, limit: number, expanded: boolean): T[] {
  return expanded || items.length <= limit ? [...items] : items.slice(0, limit);
}

export function useShowMore<T>(items: ReadonlyArray<T>, limit: number) {
  const [expanded, setExpanded] = useState(false);
  return {
    visible: visibleSlice(items, limit, expanded),
    hidden: Math.max(0, items.length - limit),
    expanded,
    toggle: () => setExpanded((e) => !e),
  };
}

export function ShowMoreButton({
  hidden,
  expanded,
  onToggle,
  controls,
  id,
}: {
  hidden: number;
  expanded: boolean;
  onToggle: () => void;
  /** id of the list this button expands (aria-controls). */
  controls?: string | undefined;
  id?: string | undefined;
}) {
  const t = useT();
  if (hidden <= 0) return null;
  return (
    <div className="mt-3 flex justify-center">
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="gap-1.5"
        onClick={onToggle}
        aria-expanded={expanded}
        aria-controls={controls}
        data-show-more={id}
      >
        {expanded ? (
          <ChevronUp className="size-4" aria-hidden />
        ) : (
          <ChevronDown className="size-4" aria-hidden />
        )}
        {expanded ? t("m2.showLess") : fill(t("m2.showMore"), { n: hidden })}
      </Button>
    </div>
  );
}
