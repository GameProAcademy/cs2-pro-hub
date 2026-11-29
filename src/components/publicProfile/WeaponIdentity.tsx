/**
 * VGL 6.0 — "Identidade de armamento" on the public profile and in the public duel. Renders only
 * the whitelisted `PublicWeaponIdentity` (weapon names and counts; no opponents, no events).
 */
import { WeaponArt, useWeaponName } from "@/components/arsenal/Arsenal";
import { GameIcon } from "@/components/common/GameIcon";
import { useI18n, useT, type TranslationKey } from "@/i18n";
import type { PublicProfile, PublicWeaponIdentity } from "@/lib/publicProfile/publicProfile";
import { NOT_AVAILABLE_MARK, fill, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";

function rows(w: PublicWeaponIdentity, t: (k: TranslationKey) => string, intl: string) {
  const n = (v: number | null, d = 0) => formatNumber(v, intl, d);
  return [
    {
      key: "mostUsed",
      label: t("vgl6.pub.mostUsed"),
      weapon: w.mostUsed?.weapon ?? null,
      value: w.mostUsed ? fill(t("vgl6.unit.shots"), { n: n(w.mostUsed.shots) }) : null,
    },
    {
      key: "mostKills",
      label: t("vgl6.pub.mostKills"),
      weapon: w.mostKills?.weapon ?? null,
      value: w.mostKills
        ? `${fill(t("vgl6.unit.kills"), { n: n(w.mostKills.kills) })} · ${fill(t("vgl6.unit.hs"), { n: w.mostKills.headshots })}${
            w.mostKills.hsRate !== null ? ` (${n(w.mostKills.hsRate * 100)}%)` : ""
          }`
        : null,
    },
    {
      key: "efficient",
      label: t("vgl6.pub.efficient"),
      weapon: w.mostEfficient?.weapon ?? null,
      value: w.mostEfficient
        ? fill(t("vgl6.unit.dpr"), { v: n(w.mostEfficient.damagePerRound, 1) })
        : null,
    },
    {
      key: "pistolEfficient",
      label: t("vgl6.pub.pistolEfficient"),
      weapon: w.pistolMostEfficient?.weapon ?? null,
      value: w.pistolMostEfficient
        ? fill(t("vgl6.unit.dpr"), { v: n(w.pistolMostEfficient.damagePerRound, 1) })
        : null,
    },
    {
      key: "pistolMain",
      label: t("vgl6.pub.pistolMain"),
      weapon: w.pistolMain?.weapon ?? null,
      value: w.pistolMain ? fill(t("vgl6.unit.kills"), { n: n(w.pistolMain.kills) }) : null,
    },
  ];
}

export function WeaponIdentityPanel({ p }: { p: PublicProfile }) {
  const t = useT();
  const { intlTag } = useI18n();
  const name = useWeaponName();
  const w = p.weapons;
  return (
    <section
      aria-labelledby="pub-weapons-title"
      className="surface-panel vgl-grid relative isolate overflow-hidden rounded-xl border border-border p-4 sm:p-5"
      data-public-weapons
    >
      <h2
        id="pub-weapons-title"
        className="mb-4 flex items-center gap-2 font-mono text-xs uppercase tracking-[0.2em] text-primary"
      >
        <GameIcon name="rifle" className="size-4" />
        {t("vgl6.pub.title")}
      </h2>
      {w ? (
        <>
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
            {rows(w, t, intlTag).map((r) => (
              <li
                key={r.key}
                className="group relative isolate flex min-h-28 flex-col overflow-hidden rounded-lg border border-border bg-background/55 p-3"
                data-public-weapon={r.key}
              >
                <WeaponArt
                  weapon={r.weapon}
                  className="pointer-events-none absolute -right-3 bottom-1 -z-10 h-12 w-28 text-primary opacity-25 transition-opacity group-hover:opacity-45"
                />
                <span className="text-[0.7rem] uppercase tracking-wider text-muted-foreground">
                  {r.label}
                </span>
                <span className="mt-1 font-display text-lg font-semibold uppercase">
                  {r.weapon ? name(r.weapon) : NOT_AVAILABLE_MARK}
                </span>
                <span className="mt-auto font-mono text-xs text-primary">{r.value ?? ""}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            {w.favoriteCategory ? (
              <span>
                {t("vgl6.pub.category")}:{" "}
                <span className="text-foreground">
                  {t(`vgl6.cat.${w.favoriteCategory.category}` as TranslationKey)}
                </span>
              </span>
            ) : null}
            <span>{fill(t("vgl6.pub.sample"), { n: w.matches })}</span>
          </p>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">{t("vgl6.pub.none")}</p>
      )}
    </section>
  );
}

/** Duel: the two weapon identities side by side, descriptive (no winner between weapons). */
export function DuelWeaponIdentity({ a, b }: { a: PublicProfile; b: PublicProfile }) {
  const t = useT();
  const { intlTag } = useI18n();
  const name = useWeaponName();
  const ra = a.weapons ? rows(a.weapons, t, intlTag) : null;
  const rb = b.weapons ? rows(b.weapons, t, intlTag) : null;
  const keys = (ra ?? rb ?? []).map((r) => ({ key: r.key, label: r.label }));
  if (!keys.length) return null;
  const cell = (r: ReturnType<typeof rows>[number] | undefined, side: "A" | "B") => (
    <div className={cn("min-w-0", side === "A" ? "text-right" : "text-left")}>
      <span
        className={cn(
          "block font-display text-sm font-semibold uppercase sm:text-base",
          side === "A" ? "text-primary" : "text-side-ct",
        )}
      >
        {r?.weapon ? name(r.weapon) : NOT_AVAILABLE_MARK}
      </span>
      <span className="block font-mono text-[0.7rem] text-muted-foreground">{r?.value ?? ""}</span>
    </div>
  );
  return (
    <div className="mt-6 border-t border-border pt-5" data-duel-weapons>
      <p className="mb-3 text-center font-mono text-xs uppercase tracking-[0.2em] text-muted-foreground">
        {t("vgl6.pub.compare")}
      </p>
      <ul className="space-y-2">
        {keys.map(({ key, label }) => (
          <li
            key={key}
            className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 sm:gap-4"
            data-duel-weapon-row={key}
          >
            {cell(
              ra?.find((r) => r.key === key),
              "A",
            )}
            <span className="w-24 text-center text-[0.7rem] uppercase tracking-wider text-muted-foreground sm:w-32">
              {label}
            </span>
            {cell(
              rb?.find((r) => r.key === key),
              "B",
            )}
          </li>
        ))}
      </ul>
      <p className="mt-3 text-center text-xs text-muted-foreground">{t("vgl6.pub.compareNote")}</p>
    </div>
  );
}
