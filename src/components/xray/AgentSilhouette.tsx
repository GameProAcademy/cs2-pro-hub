/**
 * VGL 6.0 finishing — original agent silhouettes for the Raio-X CT vs TR card.
 *
 * Drawn for CS2 PRO (no third-party artwork, no in-game agent reproduced): a generic helmeted
 * operator with a rifle (CT) and a generic balaclava fighter with a rifle (TR). Both are drawn
 * facing right; the TR one is mirrored by the caller so the two face each other. The fill is a
 * dark body with a side-coloured rim light, so they read as silhouettes in the HUD.
 */
import { cn } from "@/lib/utils";

const CT = {
  head: "M92 38C92 18 132 10 150 28C160 38 162 52 160 62L167 66L160 71C158 85 150 98 138 104L112 106C100 100 92 88 90 72L84 70L90 64C88 56 88 46 92 38Z",
  visor: "M118 57L161 59L159 71L122 71Z",
  headset: "M100 60C96 64 96 76 100 80L106 80L106 60Z",
  neck: "M110 102L140 102L145 122L105 122Z",
  torso:
    "M60 132C70 118 96 115 108 117L146 117C166 119 186 131 192 149L206 280L34 280L44 160C46 148 52 138 60 132Z",
  vest: "M80 136L170 136L176 214L74 214Z",
  arm: "M150 138C172 148 182 168 174 184L156 188C158 172 150 160 138 152Z",
  gun: "M38 198L70 186L92 184L150 176L216 166L218 173L154 184L142 186L140 202L128 204L126 191L98 195L96 216L82 218L80 199L72 201L42 212Z",
};
const T = {
  head: "M96 40C100 17 146 15 154 40C161 58 159 84 148 98C140 106 116 108 106 100C94 88 92 60 96 40Z",
  slit: "M117 57L157 55L157 67L119 69Z",
  beanie: "M95 40C110 32 140 30 155 40L155 47C140 40 112 40 95 47Z",
  neck: "M110 100L140 100L146 122L104 122Z",
  torso:
    "M56 136C68 120 94 116 110 118L144 118C170 122 188 136 194 156L206 280L34 280L42 166C44 152 48 142 56 136Z",
  vest: "M82 140L168 140L172 220L78 220Z",
  arm: "M152 140C174 152 182 172 172 188L154 190C158 174 150 162 140 154Z",
  gun: "M36 200L66 190L92 188L146 182L214 174L215 181L150 190L144 192C147 202 143 214 135 221L124 216C130 208 132 200 130 194L98 198L96 214L84 216L82 200L70 204L40 214Z",
};

export function AgentSilhouette({
  side,
  className,
}: {
  side: "CT" | "T";
  className?: string | undefined;
}) {
  const p = side === "CT" ? CT : T;
  const id = `agent-${side}`;
  const color = side === "CT" ? "var(--side-ct)" : "var(--side-t)";
  return (
    <svg
      viewBox="0 0 220 280"
      className={cn("overflow-visible", className)}
      aria-hidden
      focusable="false"
      data-agent={side}
    >
      <defs>
        <linearGradient id={`${id}-body`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" style={{ stopColor: "var(--elevated)" }} />
          <stop offset="70%" style={{ stopColor: "var(--background)" }} />
          <stop offset="100%" style={{ stopColor: "var(--background)", stopOpacity: 0 }} />
        </linearGradient>
        <linearGradient id={`${id}-rim`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" style={{ stopColor: color, stopOpacity: 0.15 }} />
          <stop offset="100%" style={{ stopColor: color, stopOpacity: 1 }} />
        </linearGradient>
        <linearGradient id={`${id}-fade`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="60%" stopColor="#fff" />
          <stop offset="100%" stopColor="#fff" stopOpacity={0} />
        </linearGradient>
        <mask id={`${id}-mask`}>
          <rect x="0" y="0" width="220" height="280" fill={`url(#${id}-fade)`} />
        </mask>
      </defs>
      <g
        mask={`url(#${id}-mask)`}
        fill={`url(#${id}-body)`}
        stroke={`url(#${id}-rim)`}
        strokeWidth={2}
        strokeLinejoin="round"
      >
        <path d={p.torso} />
        <path d={p.vest} fill="none" strokeOpacity={0.45} />
        <path d={p.neck} />
        <path d={p.head} />
        {"visor" in p ? (
          <path d={p.visor} fill={color} fillOpacity={0.55} stroke="none" />
        ) : (
          <path d={(p as typeof T).slit} fill={color} fillOpacity={0.55} stroke="none" />
        )}
        {"headset" in p ? <path d={p.headset} /> : <path d={(p as typeof T).beanie} />}
        <path d={p.arm} />
        <path d={p.gun} fill={color} fillOpacity={0.18} />
      </g>
    </svg>
  );
}
