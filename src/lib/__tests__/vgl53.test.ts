/** VGL 5.3 — owner's adjustments of 29/11/2026. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { MIN_PASSWORD_LENGTH } from "@/lib/auth";
import { passwordLevel, passwordScore } from "@/lib/passwordStrength";
import { dictionaries, type Locale } from "@/i18n/config";

const read = (p: string) => readFileSync(p, "utf8");
const LOCALES: Locale[] = ["pt-BR", "pt-PT", "en", "es", "fr"];

describe("password strength (9)", () => {
  it("below the minimum is tooShort; variety raises the score", () => {
    expect(passwordLevel("")).toBe("empty");
    expect(passwordLevel("a".repeat(MIN_PASSWORD_LENGTH - 1))).toBe("tooShort");
    expect(passwordLevel("aaaaaaaaaaaa")).toBe("weak");
    expect(passwordScore("abcdefgh")).toBe(1);
    expect(passwordLevel("Abcdefghij12!")).toBe("strong");
  });
});

describe("register page (9)", () => {
  it("creating an account = creating a GamePro ID (owner decision 2026-12-19): no local form", () => {
    const r = read("src/routes/register.tsx");
    expect(r).toContain("startGameProIdSignIn({ returnTo, register: true })");
    expect(r).not.toContain("signUp(");
    expect(r).not.toContain("<SafeForm");
    expect(r).not.toContain("/faceit/login");
  });
});

describe("coach drawer title (8)", () => {
  it("drawer header carries the title + tip; the chat has no second title", () => {
    expect(read("src/components/coach/CoachFab.tsx")).toContain("<CoachDisclaimerTip />");
    expect(read("src/components/coach/CoachFab.tsx")).toContain('t("coach2.persona.identity")');
    const chat = read("src/components/coach/RealCoachChat.tsx");
    expect(chat).not.toContain('name="crosshair" className="size-3.5"');
  });
});

describe("public profile header (4)", () => {
  it("language selector beside the CTA", () => {
    const v = read("src/components/publicProfile/PublicProfileView.tsx");
    expect(v.indexOf("<LanguageSelector")).toBeLessThan(v.lastIndexOf('to="/register"'));
  });
});

describe("five languages", () => {
  it("every vgl53 key exists in all locales", () => {
    const keys = Object.keys(dictionaries["pt-BR"]).filter((k) => k.startsWith("vgl53."));
    expect(keys.length).toBeGreaterThan(25);
    for (const l of LOCALES)
      for (const k of keys)
        expect((dictionaries[l] as Record<string, string>)[k], `${l} ${k}`).toBeTruthy();
  });
});
