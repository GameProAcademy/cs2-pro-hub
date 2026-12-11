/**
 * A language as the app writes it everywhere a language is chosen or shown: the flag plus the
 * language's name in the reader's locale (same rule as the language selector, /teams filters and
 * team settings — `languageOption`). Never a bare code such as "PT-BR".
 */
import { CountryFlag } from "@/components/common/CountryFlag";
import { useI18n } from "@/i18n";
import { languageOption } from "@/lib/team/teamRegions";

export function LanguageName({ code }: { code: string }) {
  const { intlTag } = useI18n();
  const o = languageOption(code, intlTag);
  return (
    <span className="inline-flex items-center gap-1.5" data-language={code}>
      <CountryFlag code={o.flagCountry} />
      <span>{o.name}</span>
    </span>
  );
}
