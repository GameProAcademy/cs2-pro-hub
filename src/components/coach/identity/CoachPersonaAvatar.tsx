/**
 * Coach Identity avatar: an ORIGINAL illustrated badge (hexagonal crest + abstract emblem) per
 * coach character. Never a photo and never a likeness of a real person. Everything comes from
 * the persona's `avatar` reference in coachIdentity.ts, so the art can be replaced (e.g. by a
 * licensed illustration) without touching the chat or the Coach logic. Never sent to the model.
 */
import { useId } from "react";

import {
  personaById,
  type CoachBadgeGlyph,
  type CoachPersonaId,
} from "@/lib/coach/identity/coachIdentity";
import { cn } from "@/lib/utils";

const GLYPHS: Record<CoachBadgeGlyph, string> = {
  chevron: "M14 31 24 21l10 10h-5l-5-5-5 5Zm0-8 10-10 10 10h-5l-5-5-5 5Z",
  blade: "M24 11l5 16-5 10-5-10Zm0 7-2 9 2 4 2-4Z",
  crown: "M13 31l2-13 6 6 3-9 3 9 6-6 2 13Zm2 2h18v3H15Z",
  bolt: "M27 11 15 27h8l-2 10 12-16h-8l3-10Z",
  radar:
    "M24 12a12 12 0 1 0 0 24 12 12 0 0 0 0-24Zm0 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18Zm0 4a5 5 0 1 0 0 10 5 5 0 0 0 0-10Zm-1 4h2v2h-2Zm1-11 1 12h-2Z",
  diamond: "M24 12l11 12-11 12-11-12Zm0 6-6 6 6 6 6-6Z",
  peak: "M11 33l9-14 4 6 5-9 8 17Zm13-8-3 5h6Z",
  star: "M24 11l3.6 8.3 9 .8-6.8 6 2 8.9L24 30.4 16.2 35l2-8.9-6.8-6 9-.8Z",
};

export function CoachPersonaAvatar({
  persona,
  size = 32,
  className,
}: {
  persona: CoachPersonaId;
  size?: number;
  className?: string;
}) {
  const p = personaById(persona);
  const gid = useId().replace(/:/g, "");
  const { hue, glyph } = p.avatar;
  return (
    <svg
      viewBox="0 0 48 48"
      width={size}
      height={size}
      className={cn("shrink-0", className)}
      aria-hidden
      focusable="false"
      data-coach-persona-avatar={persona}
    >
      <defs>
        <linearGradient id={`g${gid}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={`hsl(${hue} 70% 52%)`} />
          <stop offset="1" stopColor={`hsl(${(hue + 30) % 360} 65% 26%)`} />
        </linearGradient>
      </defs>
      <path
        d="M24 2 43 13v22L24 46 5 35V13Z"
        fill={`url(#g${gid})`}
        stroke={`hsl(${hue} 80% 72%)`}
        strokeOpacity="0.55"
        strokeWidth="1.5"
      />
      <path d="M24 6.5 39 15v18L24 41.5 9 33V15Z" fill="none" stroke="#fff" strokeOpacity="0.14" />
      <path d={GLYPHS[glyph]} fill="#fff" fillOpacity="0.92" fillRule="evenodd" />
    </svg>
  );
}
