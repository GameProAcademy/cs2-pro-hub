/**
 * Country flags as local SVG assets (`public/flags/<iso>.svg`, from flag-icons 7.8.0, MIT —
 * see public/flags/LICENSE-flag-icons.txt). Regional-indicator emoji are not used: Windows
 * ships no flag glyphs, so Chrome/Edge/Opera on Windows render them as two letters ("BR").
 * Assets are same-origin files, so no CDN is involved and each flag is fetched only when shown.
 *
 * `code` is an ISO 3166-1 alpha-2 country code. A missing or unknown code never yields a wrong
 * flag: the component renders a neutral placeholder (or nothing, for an empty code).
 */
import { cn } from "@/lib/utils";

import { FLAG_CODES } from "./countryFlagCodes";

const SIZES = {
  xs: "h-2.5 w-[0.833rem]",
  sm: "h-3 w-4",
  md: "h-4 w-[1.333rem]",
  lg: "h-6 w-8",
} as const;

export type CountryFlagSize = keyof typeof SIZES;

/** Normalized lower-case code when a local asset exists for it, otherwise null. */
export function flagAssetCode(code: string | null | undefined): string | null {
  const lower = (code ?? "").trim().toLowerCase();
  return /^[a-z]{2}$/.test(lower) && FLAG_CODES.has(lower) ? lower : null;
}

export function flagAssetUrl(code: string | null | undefined): string | null {
  const lower = flagAssetCode(code);
  return lower ? `/flags/${lower}.svg` : null;
}

export function CountryFlag({
  code,
  label,
  size = "sm",
  className,
}: {
  code: string | null | undefined;
  /**
   * Accessible name (usually the localized country or language name). Omit it when the name is
   * already written next to the flag: the flag is then decorative and hidden from screen readers.
   */
  label?: string;
  size?: CountryFlagSize;
  className?: string;
}) {
  if (!code || !code.trim()) return null;
  const url = flagAssetUrl(code);
  const box = cn(
    "inline-block shrink-0 overflow-hidden rounded-[2px] align-[-0.125em] ring-1 ring-inset ring-black/15",
    SIZES[size],
    className,
  );
  if (!url) {
    return (
      <span
        className={cn(box, "bg-muted")}
        data-country-flag="unknown"
        {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
      />
    );
  }
  return (
    <img
      src={url}
      alt={label ?? ""}
      {...(label ? {} : { "aria-hidden": true })}
      width={640}
      height={480}
      loading="lazy"
      decoding="async"
      draggable={false}
      className={cn(box, "object-cover")}
      data-country-flag={code.trim().toUpperCase()}
    />
  );
}
