import { ChevronDown, History } from "lucide-react";
import { useState } from "react";

import { ChartCard } from "@/components/common/ChartCard";
import { useI18n, useT } from "@/i18n";
import type { PlayerNicknameHistoryRow } from "@/lib/profile.functions";

const NICKS_VISIBLE = 5;

export function NicknameHistoryCard({
  history,
  className,
}: {
  history: PlayerNicknameHistoryRow[];
  className?: string;
}) {
  const t = useT();
  const { intlTag } = useI18n();
  // VGL 5.2 (12) / 5.3 (6): the most recent nicknames are visible; the rest behind "Ver todos".
  const [all, setAll] = useState(false);
  const sorted = [...history].sort(
    (a, b) => new Date(b.lastSeenAt).getTime() - new Date(a.lastSeenAt).getTime(),
  );
  const shown = all ? sorted : sorted.slice(0, NICKS_VISIBLE);
  const format = (value: string) =>
    new Intl.DateTimeFormat(intlTag, { dateStyle: "medium" }).format(new Date(value));

  return (
    <ChartCard
      title={t("profile.nicknameHistory.title")}
      subtitle={t("profile.nicknameHistory.subtitle")}
      showDemoTag={false}
      className={className}
    >
      {history.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("profile.nicknameHistory.empty")}</p>
      ) : (
        <>
          <ul className="divide-y divide-border" id="nickname-history-list" data-nickname-list>
            {shown.map((item) => (
              <li
                key={`${item.nickname}:${item.firstSeenAt}`}
                className="flex gap-3 py-3 first:pt-0 last:pb-0"
              >
                <History className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="break-words text-sm font-semibold text-foreground">
                    {item.nickname}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {t("profile.nicknameHistory.period")
                      .replace("{first}", format(item.firstSeenAt))
                      .replace("{last}", format(item.lastSeenAt))}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {t("profile.nicknameHistory.observations").replace(
                      "{count}",
                      String(item.timesSeen),
                    )}
                  </p>
                </div>
              </li>
            ))}
          </ul>
          {sorted.length > NICKS_VISIBLE ? (
            <button
              type="button"
              aria-expanded={all}
              aria-controls="nickname-history-list"
              onClick={() => setAll((v) => !v)}
              className="mt-3 inline-flex min-h-9 items-center gap-1.5 text-xs font-medium text-primary hover:underline"
              data-nickname-toggle
            >
              <ChevronDown
                className={"size-3.5 transition-transform " + (all ? "rotate-180" : "")}
                aria-hidden
              />
              {all
                ? t("vgl52.nick.showLess")
                : t("vgl52.nick.showAll").replace("{n}", String(sorted.length))}
            </button>
          ) : null}
        </>
      )}
    </ChartCard>
  );
}
