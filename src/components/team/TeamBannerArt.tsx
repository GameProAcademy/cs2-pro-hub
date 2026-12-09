/**
 * Background art of a team header: the owner's banner, or (without one) a stable CS2 map artwork
 * chosen from the team's slug — see src/lib/team/teamBanner.ts. Same component on the dashboard
 * hero and on the public profile, so both always show the same picture. A dark VGL overlay keeps
 * the name and chips readable; a broken image falls back one step (custom → map → gradient).
 */
import { useState, type ReactNode } from "react";

import { teamBannerSource } from "@/lib/team/teamBanner";
import { cn } from "@/lib/utils";

export function TeamBannerArt({
  bannerUrl,
  seed,
  children,
  className,
}: {
  bannerUrl: string | null | undefined;
  /** The team slug: the stable seed of the automatic map. */
  seed: string;
  children?: ReactNode;
  className?: string | undefined;
}) {
  const [customFailed, setCustomFailed] = useState(false);
  const [mapFailed, setMapFailed] = useState(false);
  const src = teamBannerSource(bannerUrl, seed, { customFailed });
  const shown = src.kind === "map" && mapFailed ? { kind: "none" as const } : src;
  return (
    <div
      className={cn("relative isolate overflow-hidden bg-elevated", className)}
      data-team-banner={shown.kind}
      data-team-banner-map={shown.kind === "map" ? shown.map : undefined}
    >
      {shown.kind !== "none" ? (
        <img
          key={shown.url}
          src={shown.url}
          alt=""
          aria-hidden
          decoding="async"
          onError={() => (shown.kind === "custom" ? setCustomFailed(true) : setMapFailed(true))}
          className={cn(
            "absolute inset-0 -z-10 size-full object-cover object-center",
            shown.kind === "map" && "vgl-art",
          )}
        />
      ) : (
        <div
          aria-hidden
          className="absolute inset-0 -z-10 bg-gradient-to-r from-side-t/30 via-background to-side-ct/30"
        />
      )}
      <div
        aria-hidden
        className="absolute inset-0 -z-10 bg-[linear-gradient(90deg,var(--background)_0%,color-mix(in_oklab,var(--background)_86%,transparent)_45%,color-mix(in_oklab,var(--background)_50%,transparent)_100%)]"
      />
      <div
        aria-hidden
        className="absolute inset-x-0 bottom-0 -z-10 h-1/2 bg-[linear-gradient(180deg,transparent_0%,color-mix(in_oklab,var(--background)_80%,transparent)_100%)]"
      />
      {children}
    </div>
  );
}
