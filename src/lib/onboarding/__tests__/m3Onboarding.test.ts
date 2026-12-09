import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { dictionaries } from "@/i18n/config";

const read = (p: string) => readFileSync(p, "utf8");
const OVERLAY = read("src/components/onboarding/ProcessingOverlay.tsx");
const CHOICE = read("src/components/onboarding/OnboardingIdentityChoice.tsx");

describe("Missão 3 · F6 — onboarding nickname choice and completion", () => {
  it("the exact question and answers, five languages", () => {
    const pt = dictionaries["pt-BR"] as Record<string, string>;
    expect(pt["m3.onb.sameNick.other"]!.replace("{n}", "2")).toBe(
      "Encontramos o mesmo nickname nas outras 2 partidas. É você também?",
    );
    expect(pt["m3.onb.yes"]).toBe("Sim, sou eu");
    expect(pt["m3.onb.no"]).toBe("Não, quero escolher outro");
    expect(pt["m3.onb.goDashboard"]).toBe("Ir para o Painel");
    for (const l of ["pt-BR", "pt-PT", "en", "es", "fr"] as const)
      for (const k of [
        "m3.onb.sameNick.one",
        "m3.onb.sameNick.other",
        "m3.onb.yes",
        "m3.onb.no",
        "m3.onb.goDashboard",
      ])
        expect((dictionaries[l] as Record<string, string>)[k], `${l} ${k}`).toBeTruthy();
  });
  it("never automatic: the targets are declared only on 'Sim, sou eu'", () => {
    const confirm = OVERLAY.slice(
      OVERLAY.indexOf("const confirmSame"),
      OVERLAY.indexOf("const confirmSame") + 600,
    );
    expect(confirm).toContain("declareDemoPlayer(");
    expect(OVERLAY).toContain("onClick={() => void confirmSame()}");
    expect(OVERLAY.match(/declareDemoPlayer\(/g)).toHaveLength(1);
    expect(OVERLAY).toContain("onClick={() => setDeclined(true)}");
    expect(OVERLAY).toContain("forceList={declined}");
  });
  it("mandatory for new users: no 'Deixar para depois' in the onboarding choice", () => {
    expect(CHOICE).not.toContain("pipeline.identify.later");
    expect(OVERLAY).not.toContain("pipeline.identify.later");
  });
  it("completion: big centered check animation and a single 'Ir para o Painel' button, no timer", () => {
    expect(OVERLAY).toContain("data-done-check");
    expect(OVERLAY).toMatch(/done \? "size-32 sm:size-40"/);
    expect(OVERLAY).not.toMatch(/setTimeout\(goDashboard/);
    expect(OVERLAY).toContain('t("m3.onb.goDashboard" as TranslationKey)');
    expect(read("src/styles.css")).toContain("@keyframes onb-draw");
  });
  it("the frozen /upload identification component is untouched (imports only)", () => {
    expect(CHOICE).toContain('from "@/components/pipeline/DemoPlayerIdentity"');
    expect(OVERLAY).not.toContain("<DemoPlayerIdentity");
  });
});
