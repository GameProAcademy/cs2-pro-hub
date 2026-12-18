/**
 * Mission 2 — the multilingual auth templates exported for the auth backend stay in sync with the
 * renderer. Regenerate with: UPDATE_AUTH_EMAILS=1 npx vitest run src/lib/email/__tests__/authMultilang.test.ts
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import {
  AUTH_SUBJECT_MAX,
  AUTH_TEMPLATE_IDS,
  goLocaleSwitch,
  renderAuthEmail,
  renderAuthEmailMultilang,
} from "@/lib/email/email.templates";

const DIR = resolve("docs/email/supabase-auth/multilang");

describe("auth emails — five locales in one template", () => {
  it("switches on .Data.locale with pt-BR as the default", () => {
    expect(goLocaleSwitch({ "pt-BR": "P", en: "E", es: "S", fr: "F", "pt-PT": "T" })).toBe(
      '{{ if eq .Data.locale "en" }}E{{ else if eq .Data.locale "es" }}S{{ else if eq .Data.locale "fr" }}F{{ else if eq .Data.locale "pt-PT" }}T{{ else }}P{{ end }}',
    );
  });

  it("every template keeps its placeholder in every language", () => {
    for (const id of AUTH_TEMPLATE_IDS)
      for (const l of ["pt-BR", "en", "es", "fr", "pt-PT"] as const) {
        const r = renderAuthEmail(id, l);
        expect(r.html, `${id}/${l}`).toContain(
          id === "reauthentication" ? "{{ .Token }}" : "{{ .ConfirmationURL }}",
        );
        expect(r.subject, `${id}/${l}`).toMatch(/GamePro$/);
        expect(r.html, `${id}/${l}`).toContain(`lang="${l}"`);
      }
  });

  it("the exported files match the renderer", () => {
    if (process.env["UPDATE_AUTH_EMAILS"]) mkdirSync(DIR, { recursive: true });
    for (const id of AUTH_TEMPLATE_IDS) {
      const { subject, html } = renderAuthEmailMultilang(id);
      const h = resolve(DIR, `${id}.html`);
      const s = resolve(DIR, `${id}.subject.txt`);
      if (process.env["UPDATE_AUTH_EMAILS"]) {
        writeFileSync(h, html);
        writeFileSync(s, `${subject}\n`);
      }
      expect(existsSync(h), id).toBe(true);
      expect(readFileSync(h, "utf8")).toBe(html);
      expect(readFileSync(s, "utf8")).toBe(`${subject}\n`);
    }
  });

  it("every multilingual subject fits the auth backend limit and keeps all five languages", () => {
    for (const id of AUTH_TEMPLATE_IDS) {
      const { subject } = renderAuthEmailMultilang(id);
      expect([...subject].length, id).toBeLessThanOrEqual(AUTH_SUBJECT_MAX);
      for (const l of ["en", "es", "fr", "pt-PT"]) expect(subject, id).toContain(`eq $l "${l}"`);
      const ptBr = renderAuthEmail(id, "pt-BR").subject.replace(/\s+—\s+GamePro$/, "");
      expect(subject, id).toContain(`{{else}}${ptBr}{{end}}`);
    }
  });
});
