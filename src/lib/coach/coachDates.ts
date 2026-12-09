/**
 * Missão 3 (Frente 1.3) — dates and times shown by the AI Coach and the Team Assistant, in the
 * viewer's locale.
 *
 * - Message timestamps are structured values (ISO from the server): `formatChatTimestamp`.
 * - Free text written by the model is never rewritten wholesale. Only UNAMBIGUOUS ISO tokens are
 *   localized (`2026-12-09`, `2026-12-09 14:30`, `2026-12-09T14:30:00Z`, with offset), keeping
 *   their meaning:
 *     · a date alone is a calendar day: formatted as that same day (no time-zone shift);
 *     · a date-time WITH a zone (Z or ±hh:mm) is an instant: shown in the viewer's time zone;
 *     · a date-time WITHOUT a zone is a wall-clock time: shown as written (no shift).
 *   Anything else (e.g. "09/12", "dia 9") is left exactly as the model wrote it.
 */

const ISO_RE =
  /\b(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?\b/g;

export type DatePart =
  { kind: "text"; text: string } | { kind: "date"; text: string; iso: string; label: string };

/** en: "Dec 9, 2026, 2:30 PM"; the others: "09/12/2026, 14:30" (the locale's own order). */
function options(intlTag: string, withTime: boolean): Intl.DateTimeFormatOptions {
  const en = intlTag.toLowerCase().startsWith("en");
  const date: Intl.DateTimeFormatOptions = en
    ? { month: "short", day: "numeric", year: "numeric" }
    : { day: "2-digit", month: "2-digit", year: "numeric" };
  if (!withTime) return date;
  return en
    ? { ...date, hour: "numeric", minute: "2-digit" }
    : { ...date, hour: "2-digit", minute: "2-digit" };
}

/** A message timestamp (ISO instant from the server) in the viewer's locale and time zone. */
export function formatChatTimestamp(iso: string, intlTag: string, timeZone?: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat(intlTag, { ...options(intlTag, true), timeZone }).format(d);
}

function validDay(y: number, m: number, d: number): boolean {
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

/** Localize one ISO token; null when it is not a real date (then the text stays as written). */
export function localizeIsoToken(token: string, intlTag: string, timeZone?: string): string | null {
  ISO_RE.lastIndex = 0;
  const m = ISO_RE.exec(token);
  if (!m || m[0] !== token) return null;
  const [, ys, ms, ds, hh, mi, ss, zone] = m;
  const y = Number(ys),
    mo = Number(ms),
    d = Number(ds);
  if (!validDay(y, mo, d)) return null;
  if (hh === undefined) {
    // calendar day: format in UTC so the day never moves
    return new Intl.DateTimeFormat(intlTag, { ...options(intlTag, false), timeZone: "UTC" }).format(
      new Date(Date.UTC(y, mo - 1, d)),
    );
  }
  const h = Number(hh),
    min = Number(mi),
    s = Number(ss ?? 0);
  if (h > 23 || min > 59 || s > 59) return null;
  if (zone) {
    // an instant: the viewer's own time zone
    const iso = `${ys}-${ms}-${ds}T${hh}:${mi}:${ss ?? "00"}${zone === "Z" ? "Z" : zone.length === 5 ? `${zone.slice(0, 3)}:${zone.slice(3)}` : zone}`;
    const t = new Date(iso);
    if (Number.isNaN(t.getTime())) return null;
    return new Intl.DateTimeFormat(intlTag, { ...options(intlTag, true), timeZone }).format(t);
  }
  // wall-clock time with no zone: shown as written (formatted in UTC from its own parts)
  return new Intl.DateTimeFormat(intlTag, { ...options(intlTag, true), timeZone: "UTC" }).format(
    new Date(Date.UTC(y, mo - 1, d, h, min, s)),
  );
}

/** Split free text into plain parts and localized ISO date parts. */
export function splitIsoDates(text: string, intlTag: string, timeZone?: string): DatePart[] {
  const out: DatePart[] = [];
  let last = 0;
  for (const m of text.matchAll(ISO_RE)) {
    const i = m.index ?? 0;
    const label = localizeIsoToken(m[0], intlTag, timeZone);
    if (!label) continue;
    if (i > last) out.push({ kind: "text", text: text.slice(last, i) });
    out.push({ kind: "date", text: m[0], iso: m[0], label });
    last = i + m[0].length;
  }
  if (last < text.length) out.push({ kind: "text", text: text.slice(last) });
  return out.length ? out : [{ kind: "text", text }];
}
