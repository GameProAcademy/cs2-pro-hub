/**
 * VGL 6.0 finishing — original agent silhouettes for the Raio-X CT vs TR card.
 *
 * Drawn for CS2 PRO (no third-party artwork, no in-game agent reproduced): a generic helmeted
 * operator aiming a rifle (CT) and a generic beanie-and-balaclava fighter aiming a rifle (TR),
 * in profile. Both are drawn facing right; the TR one is mirrored by the caller so the two face
 * each other. Rendering: the shapes are stroked in the side colour underneath and filled on top,
 * so only the OUTER contour shows as a rim light (one solid silhouette, no SVG filter — cheap on
 * mobile); the visor and the top rail carry the side colour.
 */
import { useId } from "react";

import { cn } from "@/lib/utils";

const CT = {
  torso: "M24 280L30 176C32 144 52 120 84 110L128 104C150 104 164 112 172 128L180 160L176 280Z",
  neck: "M104 96L140 94L146 118L108 122Z",
  head: "M98 72C96 48 113 32 135 32C156 32 170 47 172 64L181 67L179 73L172 75C172 87 167 97 158 102L134 108C118 106 106 99 101 90L94 88L96 78Z",
  rearArm: "M104 128C88 150 96 176 124 178L150 150L132 126Z",
  gun: "M112 136L148 120L178 116L206 113L258 109L258 103L262 103L262 121L212 124L206 126L204 146L190 148L188 128L176 130L174 150L160 151L158 136L120 148Z",
  foreArm: "M140 134C164 136 190 132 214 124L218 132C194 142 166 148 144 150Z",
  visor: "M152 62L177 64L175 73L152 73Z",
  rail: "M178 112L254 106",
};
const T = {
  torso: "M24 280L30 176C32 144 52 120 84 110L128 104C150 104 164 112 172 128L180 160L176 280Z",
  neck: "M104 96L140 94L146 118L108 122Z",
  head: "M98 72C96 48 113 32 135 32C156 32 170 47 172 64L181 67L179 73L172 75C172 87 167 97 158 102L134 108C118 106 106 99 101 90L94 88L96 78Z",
  rearArm: "M104 128C88 150 96 176 124 178L150 150L132 126Z",
  gun: "M112 136L148 120L178 116L206 113L258 109L258 103L262 103L262 121L212 124L206 126L204 146L190 148L188 128L176 130L174 150L160 151L158 136L120 148Z",
  foreArm: "M140 134C164 136 190 132 214 124L218 132C194 142 166 148 144 150Z",
  visor: "M152 62L177 64L175 73L152 73Z",
  rail: "M178 112L254 106",
};

const ORDER = ["torso", "neck", "rearArm", "head", "beanie", "gun", "foreArm"] as const;

export function AgentSilhouette({
  side,
  className,
}: {
  side: "CT" | "T";
  className?: string | undefined;
}) {
  const p: Record<string, string> = side === "CT" ? CT : T;
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const id = `agent-${side}-${uid}`;
  const color = side === "CT" ? "var(--side-ct)" : "var(--side-t)";
  const shapes = ORDER.filter((k) => p[k]).map((k) => <path key={k} d={p[k]} />);
  return (
    <svg
      viewBox="0 0 262 280"
      className={cn("overflow-visible", className)}
      aria-hidden
      focusable="false"
      data-agent={side}
    >
      <defs>
        <linearGradient
          id={`${id}-body`}
          gradientUnits="userSpaceOnUse"
          x1="0"
          y1="30"
          x2="0"
          y2="280"
        >
          <stop offset="0%" style={{ stopColor: "var(--elevated)" }} />
          <stop offset="100%" style={{ stopColor: "var(--background)" }} />
        </linearGradient>
        <linearGradient id={`${id}-fade`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="62%" stopColor="#fff" />
          <stop offset="100%" stopColor="#fff" stopOpacity={0} />
        </linearGradient>
        <mask id={`${id}-mask`}>
          <rect x="0" y="0" width="262" height="280" fill={`url(#${id}-fade)`} />
        </mask>
      </defs>
      <g mask={`url(#${id}-mask)`}>
        <g fill="none" stroke={color} strokeWidth={5} strokeLinejoin="round" opacity={0.9}>
          {shapes}
        </g>
        <g fill={`url(#${id}-body)`}>{shapes}</g>
        <path d={p["visor"]} fill={color} opacity={0.85} />
        <path d={p["rail"]} fill="none" stroke={color} strokeOpacity={0.6} strokeWidth={1.5} />
      </g>
    </svg>
  );
}
