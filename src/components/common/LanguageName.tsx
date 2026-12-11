/**
 * A language shown to people: flag + name in the reader's language (e.g. 🇧🇷 "Português (Brasil)"),
 * never the bare code. Same source as the team settings and the Team Finder
 * (`languageOption`: Intl.DisplayNames + the language → flag country map).
 */
import { CountryFlag } from "@/components/common/CountryFlag";
import { useI18n } from "@/i18n";
import { languageOption } from "@/lib/team/teamRegions";

export function LanguageName({ code }: { code: string }) {
  const { intlTag } = useI18n();
  const o = languageOption(code, intlTag);
  return (
    <span className="inline-flex items-center gap-1.5" data-language-name={code}>
      <CountryFlag code={o.flagCountry} />
      <span>{o.name}</span>
    </span>
  );
}

/** Plain-text list ("Português (Brasil), Inglês") for places that show text, not chips. */
export function useLanguageNames() {
  const { intlTag } = useI18n();
  return (codes: readonly string[]) => codes.map((c) => languageOption(c, intlTag).name).join(", ");
}
