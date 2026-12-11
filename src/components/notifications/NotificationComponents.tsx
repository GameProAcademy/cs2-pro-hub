/**
 * Fase 4 — notification bell, center and preferences. Every action calls a real server
 * function; the list is keyset-paginated and deduplicated by id; nothing is simulated.
 */
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Bell, Check, Mail, MailOpen, Trash2 } from "lucide-react";

import { GameIcon, type GameIconName } from "@/components/common/GameIcon";
import { useEffect, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useI18n, useT, type TranslationKey } from "@/i18n";
import { NOT_AVAILABLE_MARK, fill, formatDateTime } from "@/lib/format";
import {
  NOTIFICATION_CATEGORIES,
  type NotificationCategory,
} from "@/lib/notifications/notificationEvents";
import {
  deleteNotification,
  getNotificationPreferences,
  listNotifications,
  markNotifications,
  saveNotificationPreferences,
  syncNotifications,
  type NotificationPage,
  type NotificationPrefs,
  type NotificationView,
} from "@/lib/notifications/notifications.functions";
import { cn } from "@/lib/utils";

export const NOTIFICATIONS_KEY = ["notifications"] as const;
const PREFS_KEY = ["notifications", "prefs"] as const;
/** Sync cadence while the app is open (the database ignores duplicates). */
const SYNC_MS = 120_000;

type T = (key: TranslationKey) => string;

export function notificationText(n: NotificationView, t: T): { title: string; body: string } {
  const p = n.params;
  const metric =
    typeof p["metric"] === "string" ? t(`notify.metric.${p["metric"]}` as TranslationKey) : "";
  const vars = { ...p, metric } as Record<string, string | number>;
  switch (n.type) {
    case "analysis_ready":
      return {
        title: t("notify.type.analysis_ready.title"),
        body: p["map"]
          ? fill(t("notify.type.analysis_ready.bodyMap"), vars)
          : t("notify.type.analysis_ready.body"),
      };
    case "demo_failed":
      return { title: t("notify.type.demo_failed.title"), body: t("notify.type.demo_failed.body") };
    case "evolution":
      return {
        title: fill(
          t(
            p["direction"] === "DOWN"
              ? "notify.type.evolution.titleDown"
              : "notify.type.evolution.titleUp",
          ),
          vars,
        ),
        body: fill(t("notify.type.evolution.body"), vars),
      };
    case "goal_reached":
      return {
        title: t("notify.type.goal_reached.title"),
        body: fill(t("notify.type.goal_reached.body"), vars),
      };
    case "steam_linked":
      return {
        title: t("notify.type.steam_linked.title"),
        body: t("notify.type.steam_linked.body"),
      };
    case "steam_unlinked":
      return {
        title: t("notify.type.steam_unlinked.title"),
        body: t("notify.type.steam_unlinked.body"),
      };
    case "goal_reminder":
      return {
        title: t("notify.type.goal_reminder.title"),
        body: fill(t("notify.type.goal_reminder.body"), vars),
      };
    case "campaign":
      // Approved text chosen by the server (reader's language, else the campaign's source);
      // without it, a generic notice — never an unapproved or another campaign's text.
      return (
        n.content ?? {
          title: t("notify.type.campaign.title"),
          body: t("notify.type.campaign.body"),
        }
      );
    default:
      // CS2 PRO Times notices (`team_<event>`): text from the team module, params filled in.
      if (/^team_[a-z_]+$/.test(n.type)) {
        const event = n.type.slice("team_".length);
        return {
          title: t(`team.notify.${event}.title` as TranslationKey),
          body: fill(t(`team.notify.${event}.body` as TranslationKey), vars),
        };
      }
      return { title: t(`notify.cat.${n.category}` as TranslationKey), body: "" };
  }
}

/**
 * "1 não lida" / "2 não lidas": the locale's own plural rules (Intl.PluralRules), with the
 * one/other forms in the dictionaries. Nothing hardcoded in the component.
 */
export function unreadLabel(count: number, locale: string, t: T): string {
  const form = new Intl.PluralRules(locale).select(count) === "one" ? "one" : "other";
  return fill(t(`notify.bell.unread.${form}` as TranslationKey), { count });
}

/** Keeps the caller's notifications in sync while the app is open. */
function useNotificationSync() {
  const queryClient = useQueryClient();
  useEffect(() => {
    let alive = true;
    const run = async () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      try {
        const r = await syncNotifications();
        if (alive && r.accepted > 0)
          await queryClient.invalidateQueries({ queryKey: NOTIFICATIONS_KEY });
      } catch {
        /* sync is best-effort; the center shows its own error state */
      }
    };
    void run();
    const id = setInterval(run, SYNC_MS);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [queryClient]);
}

function useMark() {
  const queryClient = useQueryClient();
  const [failed, setFailed] = useState(false);
  const run = async (input: { ids?: string[]; all?: boolean; read: boolean }) => {
    setFailed(false);
    try {
      const r = await markNotifications({ data: input });
      if (!r.ok) throw new Error("invalid");
      await queryClient.invalidateQueries({ queryKey: NOTIFICATIONS_KEY });
    } catch {
      setFailed(true);
    }
  };
  return { run, failed };
}

/** UX mobile 1.0: gap between two notifications entering the open panel (ms). */
export const NOTIFY_STEP_MS = 40;

export function NotificationBell() {
  const t = useT();
  const { intlTag, locale } = useI18n();
  const [open, setOpenState] = useState(false);
  // UX mobile 1.0: the items present when the panel opens enter one by one. The set is captured
  // once per opening; refetches and items that arrive while open never restart or replay it.
  const [enterIds, setEnterIds] = useState<ReadonlySet<string> | null>(null);
  const setOpen = (v: boolean) => {
    if (!v) setEnterIds(null);
    setOpenState(v);
  };
  useNotificationSync();
  const list = useQuery({
    queryKey: [...NOTIFICATIONS_KEY, "bell", locale],
    queryFn: () => listNotifications({ data: { locale } }),
    refetchInterval: 60_000,
  });
  const mark = useMark();
  const unread = list.data?.unread ?? 0;
  const shown = list.data?.items.slice(0, 8);
  useEffect(() => {
    if (open && shown && enterIds === null) setEnterIds(new Set(shown.map((n) => n.id)));
  }, [open, shown, enterIds]);
  if (list.data && !list.data.available) return null;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="relative shrink-0"
          aria-label={
            unread
              ? `${t("notify.bell.label")} — ${unreadLabel(unread, locale, t)}`
              : t("notify.bell.label")
          }
          data-notification-bell
        >
          <Bell className="size-4" aria-hidden />
          {unread > 0 ? (
            <span className="absolute -right-0.5 -top-0.5 min-w-4 rounded-full bg-primary px-1 text-center font-mono text-xs leading-4 text-primary-foreground">
              {unread > 99 ? "99+" : unread}
            </span>
          ) : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(92vw,22rem)] p-0">
        <div className="flex items-center justify-between border-b border-border px-3 py-2">
          <p className="text-sm font-semibold">{t("notify.title")}</p>
          {unread > 0 ? (
            <Button size="sm" variant="ghost" onClick={() => mark.run({ all: true, read: true })}>
              <Check className="size-3.5" aria-hidden />
              {t("notify.markAllRead")}
            </Button>
          ) : null}
        </div>
        {list.isPending ? (
          <p className="p-4 text-xs text-muted-foreground">{t("notify.loading")}</p>
        ) : list.isError ? (
          <div className="space-y-2 p-4">
            <p className="text-xs text-destructive" role="alert">
              {t("notify.error")}
            </p>
            <Button size="sm" variant="outline" onClick={() => list.refetch()}>
              {t("notify.retry")}
            </Button>
          </div>
        ) : !list.data.items.length ? (
          <p className="p-4 text-xs text-muted-foreground">{t("notify.empty")}</p>
        ) : (
          <ul className="max-h-80 overflow-y-auto">
            {list.data.items.slice(0, 8).map((n, i) => {
              const text = notificationText(n, t);
              const enters = enterIds === null || enterIds.has(n.id);
              return (
                <li
                  key={n.id}
                  className={cn(
                    "border-b border-border last:border-0",
                    !n.readAt && "bg-primary/5",
                    enters && "ux-rise",
                  )}
                  style={enters ? { animationDelay: `${60 + i * NOTIFY_STEP_MS}ms` } : undefined}
                  data-notify-item
                >
                  <Link
                    to={n.link}
                    className="block px-3 py-2 text-left hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={() => {
                      if (!n.readAt) void mark.run({ ids: [n.id], read: true });
                      setOpen(false);
                    }}
                  >
                    <span className="block text-sm font-medium">{text.title}</span>
                    <span className="block text-xs text-muted-foreground">{text.body}</span>
                    <time
                      className="block font-mono text-xs text-muted-foreground"
                      dateTime={n.createdAt}
                    >
                      {formatDateTime(n.createdAt, intlTag)}
                    </time>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
        {mark.failed ? (
          <p role="alert" className="px-3 py-1 text-xs text-destructive">
            {t("notify.actionError")}
          </p>
        ) : null}
        <div className="border-t border-border p-2 text-center">
          <Link
            to="/notifications"
            className="text-xs underline underline-offset-2"
            onClick={() => setOpen(false)}
          >
            {t("notify.viewAll")}
          </Link>
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** VGL: a game pictogram per real notification category (decorative; the category is written). */
const CATEGORY_ICON: Record<NotificationView["category"], GameIconName> = {
  demo_processing: "rounds",
  analysis_ready: "target",
  evolution: "trend",
  training: "crosshair",
  coach: "dna",
  account_security: "shield",
  operational: "clock",
  announcements: "map",
  marketing: "map",
};

function NotificationIcon({
  category,
  failed,
}: {
  category: NotificationView["category"];
  failed: boolean;
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-9 shrink-0 items-center justify-center rounded-lg border",
        failed
          ? "border-warning/30 bg-warning/10 text-warning"
          : "border-primary/25 bg-primary/10 text-primary",
      )}
      data-notification-icon={failed ? "alert" : CATEGORY_ICON[category]}
    >
      <GameIcon
        name={failed ? "alert" : (CATEGORY_ICON[category] ?? "rounds")}
        className="size-4"
      />
    </span>
  );
}

/** VGL 2.0 continuation: consecutive notifications grouped by their local calendar day (display only). */
function groupByDay(items: NotificationView[], intlTag: string) {
  // Same time zone as each item's own time (formatDateTime: the reader's), so a 22:21 item never
  // sits under the next day's header.
  const fmt = new Intl.DateTimeFormat(intlTag, { dateStyle: "short" });
  const groups: { day: string; items: NotificationView[] }[] = [];
  for (const n of items) {
    const d = new Date(n.createdAt);
    const day = Number.isNaN(d.getTime()) ? NOT_AVAILABLE_MARK : fmt.format(d);
    const last = groups[groups.length - 1];
    if (last && last.day === day) last.items.push(n);
    else groups.push({ day, items: [n] });
  }
  return groups;
}

export function NotificationCenter() {
  const t = useT();
  const { intlTag, locale } = useI18n();
  const [category, setCategory] = useState<NotificationCategory | null>(null);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const queryClient = useQueryClient();
  const mark = useMark();
  const [deleteFailed, setDeleteFailed] = useState(false);
  const pages = useInfiniteQuery({
    queryKey: [...NOTIFICATIONS_KEY, "center", category, unreadOnly, locale],
    queryFn: ({ pageParam }) =>
      listNotifications({
        data: { category, unreadOnly, cursor: pageParam ?? undefined, locale },
      }),
    initialPageParam: null as string | null,
    getNextPageParam: (last: NotificationPage) => last.nextCursor,
  });
  // A refetch or a new page can never show the same notification twice.
  const items = useMemo(() => {
    const seen = new Set<string>();
    return (pages.data?.pages ?? [])
      .flatMap((p) => p.items)
      .filter((n) => !seen.has(n.id) && seen.add(n.id));
  }, [pages.data]);
  const first = pages.data?.pages[0];
  if (first && !first.available)
    return <p className="text-sm text-muted-foreground">{t("notify.unavailable")}</p>;
  return (
    <section className="space-y-4" aria-label={t("notify.title")} data-notification-center>
      {first ? (
        <p
          className="flex items-center gap-2 font-mono text-xs uppercase tracking-[0.18em] text-muted-foreground"
          data-notification-unread={first.unread}
        >
          <span
            aria-hidden
            className={cn(
              "size-2 rounded-full",
              first.unread > 0 ? "bg-primary" : "bg-border-strong",
            )}
          />
          {unreadLabel(first.unread, locale, t)}
        </p>
      ) : null}
      <div
        className="flex flex-wrap items-center gap-2"
        role="group"
        aria-label={t("notify.filter.label")}
      >
        {[null, ...NOTIFICATION_CATEGORIES].map((c) => (
          <button
            key={c ?? "all"}
            type="button"
            aria-pressed={category === c}
            onClick={() => setCategory(c)}
            className={cn(
              "inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 py-1 text-xs",
              category === c
                ? "border-primary/50 bg-primary/10 text-primary"
                : "border-border text-muted-foreground hover:text-foreground",
            )}
          >
            {c ? <GameIcon name={CATEGORY_ICON[c] ?? "rounds"} className="size-3.5" /> : null}
            {c ? t(`notify.cat.${c}` as TranslationKey) : t("notify.filter.all")}
          </button>
        ))}
        <label className="ml-auto flex items-center gap-2 text-xs text-muted-foreground">
          <input
            type="checkbox"
            checked={unreadOnly}
            onChange={(e) => setUnreadOnly(e.target.checked)}
          />
          {t("notify.filter.unread")}
        </label>
        {first && first.unread > 0 ? (
          <Button size="sm" variant="outline" onClick={() => mark.run({ all: true, read: true })}>
            <Check className="size-3.5" aria-hidden />
            {t("notify.markAllRead")}
          </Button>
        ) : null}
      </div>
      {mark.failed || deleteFailed ? (
        <p role="alert" className="text-xs text-destructive">
          {t("notify.actionError")}
        </p>
      ) : null}
      {pages.isPending ? (
        <p className="text-sm text-muted-foreground" aria-live="polite">
          {t("notify.loading")}
        </p>
      ) : pages.isError ? (
        <div className="space-y-2">
          <p role="alert" className="text-sm text-destructive">
            {t("notify.error")}
          </p>
          <Button size="sm" variant="outline" onClick={() => pages.refetch()}>
            {t("notify.retry")}
          </Button>
        </div>
      ) : !items.length ? (
        <div className="rounded-md border border-dashed border-border p-6 text-center">
          <p className="text-sm font-medium">{t("notify.empty")}</p>
          <p className="mt-1 text-xs text-muted-foreground">{t("notify.emptyHint")}</p>
        </div>
      ) : (
        <div className="space-y-5">
          {groupByDay(items, intlTag).map((g) => (
            <section key={g.day} aria-label={g.day} data-notification-day>
              <h3 className="mb-2 font-mono text-xs uppercase tracking-[0.18em] text-muted-foreground">
                {g.day}
              </h3>
              <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
                {g.items.map((n) => {
                  const text = notificationText(n, t);
                  return (
                    <li
                      key={n.id}
                      className={cn(
                        "relative flex flex-wrap items-start gap-3 py-3 pl-4 pr-3",
                        !n.readAt && "bg-primary/5",
                      )}
                      data-notification-item={n.readAt ? "read" : "unread"}
                    >
                      <span
                        aria-hidden
                        className={cn(
                          "absolute left-0 top-0 h-full w-1",
                          n.type === "demo_failed"
                            ? "bg-warning"
                            : !n.readAt
                              ? "bg-primary"
                              : "bg-transparent",
                        )}
                      />
                      <NotificationIcon category={n.category} failed={n.type === "demo_failed"} />
                      <div className="min-w-0 flex-1">
                        <p className="font-mono text-xs uppercase tracking-wider text-muted-foreground">
                          {t(`notify.cat.${n.category}` as TranslationKey)} ·{" "}
                          <time dateTime={n.createdAt}>{formatDateTime(n.createdAt, intlTag)}</time>
                        </p>
                        <p
                          className={cn(
                            "flex items-center gap-2 text-sm",
                            n.readAt ? "font-medium" : "font-semibold text-foreground",
                          )}
                        >
                          {!n.readAt ? (
                            <span aria-hidden className="size-2 shrink-0 rounded-full bg-primary" />
                          ) : null}
                          {text.title}
                        </p>
                        <p className="text-sm text-muted-foreground">{text.body}</p>
                      </div>
                      <div className="flex w-full flex-wrap gap-1 sm:w-auto">
                        <Button asChild size="sm" variant="outline">
                          <Link
                            to={n.link}
                            onClick={() =>
                              !n.readAt ? void mark.run({ ids: [n.id], read: true }) : undefined
                            }
                          >
                            {t("notify.open")}
                          </Link>
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={n.readAt ? t("notify.markUnread") : t("notify.markRead")}
                          title={n.readAt ? t("notify.markUnread") : t("notify.markRead")}
                          onClick={() => mark.run({ ids: [n.id], read: !n.readAt })}
                        >
                          {n.readAt ? (
                            <Mail className="size-3.5" aria-hidden />
                          ) : (
                            <MailOpen className="size-3.5" aria-hidden />
                          )}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={t("notify.delete")}
                          title={t("notify.delete")}
                          onClick={async () => {
                            setDeleteFailed(false);
                            try {
                              await deleteNotification({ data: { id: n.id } });
                              await queryClient.invalidateQueries({ queryKey: NOTIFICATIONS_KEY });
                            } catch {
                              setDeleteFailed(true);
                            }
                          }}
                        >
                          <Trash2 className="size-3.5" aria-hidden />
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
      {pages.hasNextPage ? (
        <Button
          variant="outline"
          size="sm"
          disabled={pages.isFetchingNextPage}
          onClick={() => pages.fetchNextPage()}
        >
          {pages.isFetchingNextPage ? t("notify.loading") : t("notify.loadMore")}
        </Button>
      ) : null}
    </section>
  );
}

export function NotificationPreferences() {
  const t = useT();
  const prefs = useQuery({ queryKey: PREFS_KEY, queryFn: () => getNotificationPreferences() });
  if (prefs.isPending)
    return <p className="text-sm text-muted-foreground">{t("notify.loading")}</p>;
  if (prefs.isError)
    return (
      <div className="space-y-2">
        <p role="alert" className="text-sm text-destructive">
          {t("notify.error")}
        </p>
        <Button size="sm" variant="outline" onClick={() => prefs.refetch()}>
          {t("notify.retry")}
        </Button>
      </div>
    );
  if (!prefs.data.available) return null;
  return <PreferencesForm initial={prefs.data} />;
}

export function PreferencesForm({ initial }: { initial: NotificationPrefs }) {
  const t = useT();
  const { intlTag } = useI18n();
  const queryClient = useQueryClient();
  const [categories, setCategories] = useState(initial.categories);
  const [pause, setPause] = useState<0 | 24 | 168>(0);
  const [maxPerDay, setMaxPerDay] = useState(initial.maxPerDay);
  const [marketing, setMarketing] = useState(initial.marketingConsent === true);
  const [status, setStatus] = useState<"idle" | "busy" | "saved" | "error">("idle");
  const paused =
    initial.pausedUntil && Date.parse(initial.pausedUntil) > Date.now()
      ? initial.pausedUntil
      : null;
  return (
    <section
      className="space-y-4 rounded-md border border-border p-4"
      aria-label={t("notify.prefs.title")}
      data-notification-preferences
    >
      <div>
        <h2 className="text-sm font-semibold">{t("notify.prefs.title")}</h2>
        <p className="mt-1 text-xs text-muted-foreground">{t("notify.prefs.description")}</p>
      </div>
      <fieldset className="space-y-2">
        {(Object.keys(categories) as Array<keyof typeof categories>).map((c) => (
          <label key={c} className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={categories[c]}
              onChange={(e) => setCategories((s) => ({ ...s, [c]: e.target.checked }))}
            />
            {t(`notify.cat.${c}` as TranslationKey)}
          </label>
        ))}
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <input type="checkbox" checked disabled aria-describedby="security-locked" />
          <span id="security-locked">{t("notify.prefs.securityLocked")}</span>
        </p>
      </fieldset>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-xs font-medium">
          {t("notify.prefs.pause")}
          <select
            className="mt-1 block w-full rounded-md border border-input bg-background px-2 py-1.5 text-sm"
            value={pause}
            onChange={(e) => setPause(Number(e.target.value) as 0 | 24 | 168)}
          >
            <option value={0}>{t("notify.prefs.pause.none")}</option>
            <option value={24}>{t("notify.prefs.pause.24")}</option>
            <option value={168}>{t("notify.prefs.pause.168")}</option>
          </select>
          {paused ? (
            <span className="mt-1 block text-xs text-muted-foreground">
              {fill(t("notify.prefs.pausedUntil"), { date: formatDateTime(paused, intlTag) })}
            </span>
          ) : null}
        </label>
        <label className="block text-xs font-medium">
          {t("notify.prefs.maxPerDay")}
          <input
            type="number"
            min={1}
            max={30}
            className="mt-1 block w-full rounded-md border border-input bg-background px-2 py-1.5 text-sm"
            value={maxPerDay}
            onChange={(e) => setMaxPerDay(Math.max(1, Math.min(30, Number(e.target.value) || 1)))}
          />
        </label>
      </div>
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          className="mt-1"
          checked={marketing}
          aria-describedby="marketing-consent-hint"
          onChange={(e) => setMarketing(e.target.checked)}
          data-marketing-consent
        />
        <span>
          {t("notify.prefs.marketing")}
          <span id="marketing-consent-hint" className="block text-xs text-muted-foreground">
            {t("notify.prefs.marketingHint")}
          </span>
        </span>
      </label>
      <p className="text-xs text-muted-foreground">
        <strong className="font-medium text-foreground">{t("notify.prefs.email")}:</strong>{" "}
        {t("notify.prefs.emailOff")}
      </p>
      <div className="flex items-center gap-2">
        <Button
          size="sm"
          disabled={status === "busy"}
          onClick={async () => {
            setStatus("busy");
            try {
              const r = await saveNotificationPreferences({
                data: {
                  categories,
                  pauseHours: pause || 0,
                  maxPerDay,
                  // Sent only when the player changed it: re-saving never re-dates consent.
                  ...(marketing !== (initial.marketingConsent === true)
                    ? { marketingConsent: marketing }
                    : {}),
                },
              });
              if (!r.ok) throw new Error("invalid");
              await queryClient.invalidateQueries({ queryKey: PREFS_KEY });
              setStatus("saved");
            } catch {
              setStatus("error");
            }
          }}
        >
          {t("notify.prefs.save")}
        </Button>
        <span role="status" className="text-xs text-muted-foreground">
          {status === "saved"
            ? t("notify.prefs.saved")
            : status === "error"
              ? t("notify.prefs.error")
              : ""}
        </span>
      </div>
    </section>
  );
}
