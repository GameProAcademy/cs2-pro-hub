/**
 * NAV 1.0 — global search over the navigation catalog (`config/navCatalog`). Desktop: a field
 * that is always open in the header; mobile: a search icon that opens a dialog with the field
 * focused. Ctrl+K / Cmd+K focus or open it anywhere. Arrow keys move, Enter opens, Escape
 * closes. Results only list pages this user may open (Times pages from the server-authorized
 * Times state, admin only for admins); it never invents pages.
 */
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { useNavigate } from "@tanstack/react-router";
import { CornerDownLeft, Search, X } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";

import { useTeamNav } from "@/components/team/useTeamNav";
import { Button } from "@/components/ui/button";
import {
  SEARCH_GROUP_LABEL,
  buildSearchCatalog,
  searchNav,
  synonymsKey,
  visibleSearchEntries,
  type SearchHit,
} from "@/config/navCatalog";
import { useAdminSession } from "@/hooks/useAdminSession";
import { useI18n, type TranslationKey } from "@/i18n";
import { fill } from "@/lib/format";
import { cn } from "@/lib/utils";

const CATALOG = buildSearchCatalog();

/** True for Ctrl+K / Cmd+K. */
export function isSearchShortcut(e: { key: string; ctrlKey: boolean; metaKey: boolean }) {
  return (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k";
}

function useSearch(query: string, active: boolean) {
  const { t } = useI18n();
  const team = useTeamNav(active);
  const { data: admin } = useAdminSession();
  const entries = useMemo(
    () =>
      visibleSearchEntries(CATALOG, {
        teamPaths: team.items.map((i) => i.to),
        admin: Boolean(admin),
      }),
    [team.items, admin],
  );
  const hits = useMemo(
    () =>
      searchNav(entries, query, (e) => {
        const key = synonymsKey(e) as TranslationKey;
        const syn = t(key);
        return {
          label: t(e.labelKey),
          // A missing synonyms key falls back to the key itself: ignore it.
          synonyms: syn === key ? "" : syn,
          context: e.contextKey ? t(e.contextKey) : "",
        };
      }),
    [entries, query, t],
  );
  return hits;
}

function SearchResults({
  id,
  hits,
  active,
  query,
  onPick,
  onHover,
}: {
  id: string;
  hits: SearchHit[];
  active: number;
  query: string;
  onPick: (hit: SearchHit) => void;
  onHover: (i: number) => void;
}) {
  const { t } = useI18n();
  if (!query.trim()) return null;
  return (
    <div className="py-1" data-nav-search-results>
      {hits.length === 0 ? (
        <p className="px-3 py-3 text-sm text-muted-foreground" role="status">
          {fill(t("nav1.search.empty"), { q: query.trim() })}
        </p>
      ) : (
        <>
          <p className="sr-only" role="status">
            {fill(t("nav1.search.results"), { n: String(hits.length) })}
          </p>
          <ul id={id} role="listbox" aria-label={t("nav1.search.label")}>
            {hits.map((hit, i) => (
              <li
                key={hit.entry.to}
                id={`${id}-${i}`}
                role="option"
                aria-selected={i === active}
                data-nav-search-hit={hit.entry.to}
                onMouseDown={(e) => {
                  e.preventDefault(); // keep focus in the field
                  onPick(hit);
                }}
                onMouseEnter={() => onHover(i)}
                className={cn(
                  "flex cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-sm",
                  i === active ? "bg-primary/15 text-foreground" : "text-muted-foreground",
                )}
              >
                <span className="min-w-0 flex-1 truncate">
                  <span className="font-medium text-foreground">{t(hit.entry.labelKey)}</span>
                  {hit.entry.contextKey ? (
                    <span className="ml-2 text-xs text-muted-foreground">
                      {t(hit.entry.contextKey)}
                    </span>
                  ) : null}
                </span>
                <span className="shrink-0 font-mono text-xs uppercase tracking-wider text-muted-foreground/80">
                  {t(SEARCH_GROUP_LABEL[hit.entry.group])}
                </span>
                {i === active ? (
                  <CornerDownLeft className="size-3.5 shrink-0 text-primary" aria-hidden />
                ) : null}
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="hidden border-t border-border px-3 pt-2 text-xs text-muted-foreground lg:block">
        {t("nav1.search.hint")}
      </p>
    </div>
  );
}

/** Field + keyboard logic shared by the desktop header and the mobile dialog. */
function SearchField({
  autoFocus,
  onDone,
  inputRef,
  dropdown,
}: {
  autoFocus?: boolean;
  onDone?: () => void;
  inputRef?: React.RefObject<HTMLInputElement | null>;
  /** Desktop: results float under the field; mobile: they flow below it. */
  dropdown: boolean;
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [focused, setFocused] = useState(false);
  const [active, setActive] = useState(0);
  const hits = useSearch(query, focused || query.length > 0);
  const listId = useId();
  const open = query.trim().length > 0 && (focused || !dropdown);

  useEffect(() => setActive(0), [query]);

  const pick = (hit: SearchHit) => {
    setQuery("");
    inputRef?.current?.blur();
    onDone?.();
    void navigate({ to: hit.entry.to });
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => (hits.length ? (i + 1) % hits.length : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => (hits.length ? (i - 1 + hits.length) % hits.length : 0));
    } else if (e.key === "Enter") {
      const hit = hits[active];
      if (hit) {
        e.preventDefault();
        pick(hit);
      }
    } else if (e.key === "Escape") {
      if (query) {
        e.preventDefault();
        e.stopPropagation();
        setQuery("");
      } else {
        inputRef?.current?.blur();
        onDone?.();
      }
    }
  };

  return (
    <div className="relative w-full">
      <div className="relative">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <input
          ref={inputRef}
          type="search"
          role="combobox"
          aria-label={t("nav1.search.label")}
          aria-expanded={open && hits.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && hits[active] ? `${listId}-${active}` : undefined}
          autoComplete="off"
          spellCheck={false}
          autoFocus={autoFocus}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onKeyDown={onKeyDown}
          placeholder={t("nav1.search.placeholder")}
          data-nav-search-input
          className="h-9 w-full rounded-md border border-border bg-card/60 pl-9 pr-14 text-sm text-foreground placeholder:text-muted-foreground/80 focus-visible:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-search-cancel-button]:hidden"
        />
        {dropdown ? (
          <kbd className="pointer-events-none absolute right-2 top-1/2 hidden -translate-y-1/2 rounded border border-border bg-background px-1.5 font-mono text-xs text-muted-foreground xl:inline">
            Ctrl K
          </kbd>
        ) : null}
      </div>
      {open ? (
        <div
          className={cn(
            dropdown
              ? "absolute inset-x-0 top-full z-50 mt-1 rounded-md border border-border bg-popover p-1 shadow-lg"
              : "mt-3",
          )}
        >
          <SearchResults
            id={listId}
            hits={hits}
            active={active}
            query={query}
            onPick={pick}
            onHover={setActive}
          />
        </div>
      ) : null}
    </div>
  );
}

/** Desktop header field (lg and up), always open. */
export function DesktopNavSearch() {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (!isSearchShortcut(e)) return;
      if (!window.matchMedia?.("(min-width: 1024px)").matches) return;
      e.preventDefault();
      ref.current?.focus();
      ref.current?.select();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <div className="hidden w-full max-w-sm lg:block" data-nav-search="desktop">
      <SearchField inputRef={ref} dropdown />
    </div>
  );
}

/** Mobile header icon (below lg) → dialog with the field focused. */
export function MobileNavSearch() {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (!isSearchShortcut(e)) return;
      if (window.matchMedia?.("(min-width: 1024px)").matches) return;
      e.preventDefault();
      setOpen(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <DialogPrimitive.Root open={open} onOpenChange={setOpen}>
      <DialogPrimitive.Trigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-10 shrink-0 text-muted-foreground hover:text-foreground lg:hidden"
          aria-label={t("nav1.search.open")}
          data-nav-search="mobile"
        >
          <Search className="size-5" aria-hidden />
        </Button>
      </DialogPrimitive.Trigger>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-background/80 backdrop-blur-sm" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className="fixed inset-x-0 top-0 z-50 max-h-[85vh] overflow-y-auto border-b border-border bg-background p-3 pt-[calc(0.75rem+env(safe-area-inset-top))] shadow-xl focus:outline-none"
          data-nav-search-dialog
        >
          <DialogPrimitive.Title className="sr-only">
            {t("nav1.search.label")}
          </DialogPrimitive.Title>
          <div className="flex items-start gap-2">
            <SearchField autoFocus dropdown={false} onDone={() => setOpen(false)} />
            <DialogPrimitive.Close asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-9 shrink-0"
                aria-label={t("nav.closeMenu")}
              >
                <X className="size-4" aria-hidden />
              </Button>
            </DialogPrimitive.Close>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
