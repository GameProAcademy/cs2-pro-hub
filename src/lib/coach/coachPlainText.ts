/**
 * What the player reads. The model cites the source of each number as a PLAYER_FACTS path
 * ("matches[0].adr") because the reply guard checks it (rule 19, coachReplyGuard). That is a
 * check for the server, not information for a player: once the guard has run, this step takes the
 * paths out and writes map codes as names. Numbers and conclusions are never touched.
 *
 *  1. "(matches[0].openingKills, matches[0].openingDeaths)" → removed; in a mixed group only the
 *     technical items go: "(Player DNA, shown)" → "(Player DNA)".
 *  2. "mapRanking.maps: Mirage …" and "matches[0].openingDeaths = 3" keep only the content.
 *  3. Any other path inside a sentence becomes "your data" in the reply's language.
 *  4. "de_dust2" → "Dust II".
 */
import type { Locale } from "@/i18n/config";
import { CS2_MAP_NAMES, normalizeMapCode } from "@/lib/cs2/maps";

import type { CoachFacts } from "./coachContext";
import { NOTICE } from "./coachReplyGuard";

const YOUR_DATA: Record<Locale, string> = {
  "pt-BR": "seus dados",
  "pt-PT": "os seus dados",
  en: "your data",
  es: "tus datos",
  fr: "vos données",
};

const PATH = String.raw`[a-z][A-Za-z0-9_]{2,}(?:\[[^\]\s]*\])?(?:\.[A-Za-z_][A-Za-z0-9_]*(?:\[[^\]\s]*\])?)+|[a-z][A-Za-z0-9_]{2,}\[[^\]\s]*\]`;
const URLS = /(https?:\/\/[^\s)]+)/g;

/** Names of the facts block that no language uses as a word: camelCase / snake_case, or `shown`. */
function technicalKeys(facts: CoachFacts): Set<string> {
  const out = new Set<string>(["shown", "PLAYER_FACTS"]);
  const walk = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object")
      for (const [k, x] of Object.entries(v)) {
        if (/^[a-z]+(?:[A-Z_][A-Za-z0-9_]*)+$/.test(k)) out.add(k);
        walk(x);
      }
  };
  walk(facts);
  return out;
}

export function plainCoachText(text: string, facts: CoachFacts, locale: Locale): string {
  const keys = technicalKeys(facts);
  const onlyPath = new RegExp(`^(?:${PATH})$`);
  const isTechnical = (item: string) => {
    const words = item
      .replace(/[`*_]*$|^[`*_]*/g, "")
      .replace(/^(?:fonte|source|fuente)\s*:\s*/i, "")
      .split(/\s+(?:de|do|da|of|e|y|et|and|\/|÷|\+)\s+|\s*[/÷]\s*/)
      .map((w) => w.replace(/^`|`$/g, "").trim())
      .filter(Boolean);
    return words.length > 0 && words.every((w) => w === "—" || onlyPath.test(w) || keys.has(w));
  };

  const cleanChunk = (chunk: string) =>
    chunk
      // 1. parentheses
      .replace(/([ \t]*)\(([^()\n]*)\)/g, (whole, space: string, inner: string) => {
        const items = inner.split(/\s*[,;]\s+/);
        const kept = items.filter((item) => !isTechnical(item));
        if (kept.length === items.length) return whole;
        return kept.length ? `${space}(${kept.join(", ")})` : "";
      })
      // 2. "path: content" and "path = value"
      .replace(new RegExp(`\`?(?:${PATH})\`?\\s*(?::(?=\\s)|=)\\s*`, "g"), "")
      // 3. a path left inside a sentence
      .replace(new RegExp(`\`?(?<![\\w./])(?:${PATH})(?![\\w/])\`?`, "g"), YOUR_DATA[locale])
      // 4. map codes
      .replace(/\b(?:de|cs)_[a-z0-9_]+\b/g, (raw) => {
        const code = normalizeMapCode(raw);
        return code ? CS2_MAP_NAMES[code] : raw;
      })
      .replace(/[ \t]+([.,;:!?])(?=\s|$)/g, "$1");

  let out = text
    .split(URLS)
    .map((chunk, i) => (i % 2 === 1 ? chunk : cleanChunk(chunk)))
    .join("");
  // The "shown as —" notice only makes sense while a "—" stands for a source in the text.
  const notice = NOTICE[locale].sources;
  if (out.includes(notice) && !/(?:^|[\s(])—(?=[).,;]|$)/m.test(out.replace(notice, "")))
    out = out
      .replace(notice, "")
      .replace(/\n*_\s*_\s*$/, "")
      .replace(/[ \t]+_\s*$/, "_");
  return out.trim();
}
