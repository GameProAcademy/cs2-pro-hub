/**
 * Mission 2 — what an integration does, in ONE place: the same list is shown in the Player
 * Initialization (/setup) and in Contas conectadas, so both pages describe it the same way.
 */
import { Check } from "lucide-react";

import { useT, type TranslationKey } from "@/i18n";

export const CAPABILITIES = {
  steam: ["onb.steam.b1", "onb.steam.b2", "onb.steam.b3", "onb.steam.b4"],
  faceit: ["onb.faceit.b1", "onb.faceit.b2"],
} as const satisfies Record<string, readonly TranslationKey[]>;

export function CapabilityList({ kind }: { kind: keyof typeof CAPABILITIES }) {
  const t = useT();
  return (
    <ul className="grid gap-2 sm:grid-cols-2" data-capabilities={kind}>
      {CAPABILITIES[kind].map((k) => (
        <li key={k} className="flex items-start gap-2 text-sm text-foreground">
          <Check className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
          {t(k)}
        </li>
      ))}
    </ul>
  );
}
