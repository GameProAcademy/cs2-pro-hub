/**
 * Coach Identity portrait: the artistic illustration supplied for each coach character (never a
 * photograph), served from public/coach-identity/. The small size (≤ 48 px) uses the 96 px WebP,
 * larger ones the 400 px WebP; both keep the original square framing. If the file ever fails to
 * load, the nick's initial is shown instead of a broken image. Never sent to the model.
 */
import { useState } from "react";

import { avatarSrc, personaById, type CoachPersonaId } from "@/lib/coach/identity/coachIdentity";
import { cn } from "@/lib/utils";

export function CoachPersonaAvatar({
  persona,
  size = 32,
  className,
  alt,
  rounded = "md",
}: {
  persona: CoachPersonaId;
  size?: number;
  className?: string;
  /** Accessible name; omit for a decorative avatar next to the nick. */
  alt?: string;
  rounded?: "md" | "lg" | "xl";
}) {
  const p = personaById(persona);
  const [failed, setFailed] = useState(false);
  const ring = `hsl(${p.avatar.hue} 80% 55% / 0.55)`;
  const radius = rounded === "xl" ? "rounded-xl" : rounded === "lg" ? "rounded-lg" : "rounded-md";
  if (failed)
    return (
      <span
        role={alt ? "img" : undefined}
        aria-label={alt}
        aria-hidden={alt ? undefined : true}
        className={cn(
          "inline-flex shrink-0 items-center justify-center border bg-elevated font-display font-semibold text-foreground",
          radius,
          className,
        )}
        style={{ width: size, height: size, borderColor: ring, fontSize: Math.round(size * 0.42) }}
        data-coach-persona-avatar={persona}
        data-avatar-fallback
      >
        {p.nick.charAt(0).toUpperCase()}
      </span>
    );
  return (
    <img
      src={avatarSrc(p, size <= 48 ? 96 : 400)}
      width={size}
      height={size}
      alt={alt ?? ""}
      aria-hidden={alt ? undefined : true}
      loading="lazy"
      decoding="async"
      draggable={false}
      onError={() => setFailed(true)}
      className={cn("shrink-0 border object-cover", radius, className)}
      style={{ width: size, height: size, borderColor: ring }}
      data-coach-persona-avatar={persona}
    />
  );
}
