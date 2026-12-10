/**
 * Public support form (/account-support) and the GamePro sender name (2026-12-10).
 * Database limits are covered by scripts/security/sql-harness/40_two_switches_support.test.sql.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  accountSupportInput,
  oneLine,
  renderSupportEmail,
  SUPPORT_INBOX,
} from "@/lib/support/accountSupport.functions";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

describe("support form", () => {
  it("accepts a normal message and goes to the support inbox", () => {
    expect(SUPPORT_INBOX).toBe("support@gamepro.academy");
    expect(
      accountSupportInput.parse({
        name: "Ana",
        email: "ana@example.com",
        message: "Quero reativar a minha conta.",
      }),
    ).toBeTruthy();
  });

  it.each([
    ["no name", { name: "", email: "a@example.com", message: "mensagem longa ok" }],
    ["bad e-mail", { name: "A", email: "nope", message: "mensagem longa ok" }],
    ["short message", { name: "A", email: "a@example.com", message: "curta" }],
    ["huge message", { name: "A", email: "a@example.com", message: "x".repeat(4001) }],
    [
      "extra field",
      { name: "A", email: "a@example.com", message: "mensagem longa ok", to: "x@y.z" },
    ],
  ])("refuses %s", (_label, input) => {
    expect(() => accountSupportInput.parse(input)).toThrow();
  });

  it("escapes everything typed and keeps the subject on one line", () => {
    const m = renderSupportEmail({
      id: "1",
      name: "<script>x</script>\r\nBcc: x@example.com",
      email: "a@example.com",
      message: "<img src=x onerror=alert(1)>",
      locale: "pt-BR",
    });
    expect(m.html).not.toContain("<script>");
    expect(m.html).not.toContain("<img");
    expect(m.subject).not.toMatch(/[\r\n]/);
    expect(oneLine("a\u0000b\nc")).toBe("a b c");
  });

  it("never sends anything to the address typed in the form, and the honeypot drops bots", () => {
    const src = read("src/lib/support/accountSupport.functions.ts");
    expect(src).toContain("to: SUPPORT_INBOX,");
    expect(src).not.toMatch(/to:\s*data\.email/);
    expect(src).toContain("if (data.website) return { ok: true };");
    expect(src).toContain("cs2pro-ban:support-form:");
  });

  it("the page is a form with name, e-mail, message and a send button", () => {
    const page = read("src/routes/account-support.tsx");
    for (const id of [
      'id="support-name"',
      'id="support-email"',
      'id="support-message"',
      'type="submit"',
    ])
      expect(page).toContain(id);
    expect(page).not.toContain("support@gamepro.academy");
  });
});

describe("sender name", () => {
  it("every automatic / transactional e-mail is sent as GamePro", () => {
    const cfg = read("src/lib/email/email.config.server.ts");
    expect(cfg).toContain('export const EMAIL_SENDER_NAME = "GamePro";');
    expect(cfg).toContain("return { address, name: EMAIL_SENDER_NAME };");
    expect(cfg).not.toContain('env("EMAIL_FROM_NAME")');
  });
});
