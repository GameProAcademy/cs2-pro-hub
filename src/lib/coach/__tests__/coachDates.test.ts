import { describe, expect, it } from "vitest";

import { formatChatTimestamp, localizeIsoToken, splitIsoDates } from "@/lib/coach/coachDates";

const TZ = "America/Sao_Paulo";

describe("Coach dates — message timestamps in the viewer's locale", () => {
  const iso = "2026-12-09T17:30:00Z"; // 14:30 in São Paulo
  it("pt-BR / pt-PT / es / fr use day/month/year and 24 h", () => {
    expect(formatChatTimestamp(iso, "pt-BR", TZ)).toBe("09/12/2026, 14:30");
    expect(formatChatTimestamp(iso, "pt-PT", TZ)).toMatch(/^09\/12\/2026,? 14:30$/);
    expect(formatChatTimestamp(iso, "es-ES", TZ)).toMatch(/^9?0?9\/12\/2026,? 14:30$/);
    expect(formatChatTimestamp(iso, "fr-FR", TZ)).toMatch(/^09\/12\/2026( à|,)? 14:30$/);
  });
  it("en uses the local English form", () => {
    expect(formatChatTimestamp(iso, "en-US", TZ)).toBe("Dec 9, 2026, 2:30 PM");
  });
  it("the time zone is the viewer's (the instant does not change)", () => {
    expect(formatChatTimestamp(iso, "pt-BR", "Europe/Lisbon")).toBe("09/12/2026, 17:30");
  });
  it("invalid input yields nothing, never a wrong date", () => {
    expect(formatChatTimestamp("nope", "pt-BR", TZ)).toBe("");
  });
});

describe("Coach dates — ISO tokens inside free text", () => {
  it("a date alone stays the same calendar day in every zone", () => {
    expect(localizeIsoToken("2026-12-09", "pt-BR", "Pacific/Honolulu")).toBe("09/12/2026");
    expect(localizeIsoToken("2026-12-09", "en-US", "Asia/Tokyo")).toBe("Dec 9, 2026");
  });
  it("an instant with zone is shown in the viewer's zone", () => {
    expect(localizeIsoToken("2026-12-09T17:30:00Z", "pt-BR", TZ)).toBe("09/12/2026, 14:30");
    expect(localizeIsoToken("2026-12-09T14:30+01:00", "pt-BR", "Europe/Lisbon")).toBe(
      "09/12/2026, 13:30",
    );
  });
  it("a wall-clock time without zone is not shifted", () => {
    expect(localizeIsoToken("2026-12-09 14:30", "pt-BR", "Asia/Tokyo")).toBe("09/12/2026, 14:30");
  });
  it("impossible dates and non-ISO text are left exactly as written", () => {
    expect(localizeIsoToken("2026-02-30", "pt-BR", TZ)).toBeNull();
    expect(localizeIsoToken("2026-12-09T25:00", "pt-BR", TZ)).toBeNull();
    const parts = splitIsoDates("treino 09/12 e 2026-02-30, depois 2026-12-10.", "pt-BR", TZ);
    expect(parts.map((p) => (p.kind === "date" ? `[${p.label}]` : p.text)).join("")).toBe(
      "treino 09/12 e 2026-02-30, depois [10/12/2026].",
    );
  });
  it("numbers that are not dates are untouched", () => {
    const parts = splitIsoDates("ADR 85.4 em 24 rounds", "fr-FR", TZ);
    expect(parts).toEqual([{ kind: "text", text: "ADR 85.4 em 24 rounds" }]);
  });
});
