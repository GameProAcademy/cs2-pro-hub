/** CS2 PRO TIMES — the data-sharing consent shown before joining or creating a team (governance §5). */
import { useT } from "@/i18n";

export function TeamConsent({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  const t = useT();
  return (
    <div className="rounded-lg border border-border bg-muted/30 p-3 text-sm" data-team-consent-box>
      <p className="font-semibold text-foreground">{t("team.consent.title")}</p>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-muted-foreground">
        <li>{t("team.consent.item1")}</li>
        <li>{t("team.consent.item2")}</li>
        <li>{t("team.consent.item3")}</li>
        <li>{t("team.consent.item4")}</li>
      </ul>
      <label className="mt-3 flex items-start gap-2 text-foreground">
        <input
          type="checkbox"
          className="mt-1"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          data-team-consent
        />
        <span>{t("team.consent.accept")}</span>
      </label>
    </div>
  );
}
