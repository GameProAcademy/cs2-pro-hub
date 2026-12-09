/**
 * Missão 3 (Frente 12) — country picker for team forms: flag + localized name from the app's
 * single country catalog, filtered by the chosen region. A stored value outside the list (older
 * data) stays visible so it is never silently replaced.
 */
import { useI18n } from "@/i18n";
import { countryFlagEmoji, countryName } from "@/lib/profile/taxonomy";
import { countriesForRegion, type TeamRegion } from "@/lib/team/teamRegions";

export function CountrySelect({
  region,
  value,
  onChange,
  className,
}: {
  region: TeamRegion | null;
  value: string;
  onChange: (code: string) => void;
  className?: string;
}) {
  const { intlTag } = useI18n();
  const options = countriesForRegion(region, intlTag);
  const legacy = value && !options.some((o) => o.code === value);
  return (
    <select
      className={className}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      data-team-country
    >
      <option value="">—</option>
      {legacy ? (
        <option value={value}>{`${countryFlagEmoji(value)} ${countryName(value, intlTag)}`}</option>
      ) : null}
      {options.map((c) => (
        <option key={c.code} value={c.code}>
          {`${c.flag} ${c.name}`}
        </option>
      ))}
    </select>
  );
}
