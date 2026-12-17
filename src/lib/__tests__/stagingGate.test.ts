import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  evaluateStagingGate,
  MAX_ACCEPTED_TOKENS,
  parseAcceptedDigests,
  readCookie,
  STAGING_COOKIE,
  STAGING_HEADER,
  tokenMatches,
} from "@/lib/stagingGate";

const TOKEN = "s".repeat(20) + "taging-token-0123456789abcdef";
const HASH = createHash("sha256").update(TOKEN).digest("hex");
const ON = { STAGING_GATE: "on", STAGING_ACCESS_TOKEN_SHA256: HASH };
const BASE = "https://cs2pro-web.example.workers.dev";

const req = (path: string, init: RequestInit = {}) => new Request(BASE + path, init);
const status = async (path: string, init: RequestInit = {}, env: unknown = ON) => {
  const d = await evaluateStagingGate(req(path, init), env);
  return d.kind === "respond" ? d.response.status : d.kind;
};
const PROTECTED = [
  "/",
  "/login",
  "/upload",
  "/admin",
  "/admin/users",
  "/api/public/pipeline-cron",
  "/api/public/storage-transfer-r2",
  "/_serverFn/abc123",
  "/assets/index-abc.js",
  "/favicon.ico",
  "/__stagingX",
  "/__staging/extra",
];

describe("staging gate — activation", () => {
  it("A: off when STAGING_GATE is absent (production unaffected)", async () => {
    expect(await status("/admin", {}, {})).toBe("off");
    expect(await status("/admin", {}, null)).toBe("off");
    expect(await status("/admin", {}, { STAGING_GATE: "" })).toBe("off");
  });
  it("B: misconfigured gate fails closed with 503 on every path", async () => {
    for (const env of [
      { STAGING_GATE: "on" },
      { STAGING_GATE: "on", STAGING_ACCESS_TOKEN_SHA256: "abc" },
    ]) {
      for (const p of ["/", "/__staging", "/api/public/pipeline-cron"])
        expect(await status(p, {}, env)).toBe(503);
    }
  });
  it("C: any non-empty STAGING_GATE value (even 'off') turns the gate on", async () => {
    expect(await status("/", {}, { ...ON, STAGING_GATE: "off" })).toBe(404);
    expect(await status("/", {}, { ...ON, STAGING_GATE: true })).toBe(404);
  });
});

describe("staging gate — refusal without proof", () => {
  it("D: every page, asset, API and server function is 404 without proof, for every method", async () => {
    for (const p of PROTECTED) {
      for (const method of ["GET", "POST", "PUT", "DELETE", "PATCH", "HEAD", "OPTIONS"]) {
        expect(await status(p, { method })).toBe(404);
      }
    }
  });
  it("E: wrong, short, empty or oversized tokens never pass (header or cookie)", async () => {
    for (const t of [
      "",
      "x",
      TOKEN.slice(0, -1),
      TOKEN + "x",
      "z".repeat(300),
      TOKEN.toUpperCase(),
    ]) {
      expect(await status("/", { headers: { [STAGING_HEADER]: t } })).toBe(404);
      expect(
        await status("/", { headers: { cookie: `${STAGING_COOKIE}=${encodeURIComponent(t)}` } }),
      ).toBe(404);
    }
  });
  it("F: the token in a query string or another cookie name does not pass", async () => {
    expect(await status(`/?token=${TOKEN}`)).toBe(404);
    expect(await status(`/?${STAGING_HEADER}=${TOKEN}`)).toBe(404);
    expect(await status("/", { headers: { cookie: `gp_staging=${TOKEN}` } })).toBe(404);
    expect(await status("/", { headers: { authorization: `Bearer ${TOKEN}` } })).toBe(404);
  });
  it("G: refusals carry no app content and noindex/no-store", async () => {
    const d = await evaluateStagingGate(req("/admin"), ON);
    if (d.kind !== "respond") throw new Error("expected respond");
    expect(await d.response.text()).toBe("Not found.");
    expect(d.response.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(d.response.headers.get("cache-control")).toBe("no-store");
  });
});

describe("staging gate — proofs", () => {
  it("H: valid header passes on any path; uppercase hash in env accepted", async () => {
    for (const p of PROTECTED)
      expect(await status(p, { headers: { [STAGING_HEADER]: TOKEN } })).toBe("pass");
    expect(
      await status(
        "/",
        { headers: { [STAGING_HEADER]: TOKEN } },
        { ...ON, STAGING_ACCESS_TOKEN_SHA256: HASH.toUpperCase() },
      ),
    ).toBe("pass");
  });
  it("I: valid cookie passes", async () => {
    expect(
      await status("/upload", {
        headers: { cookie: `a=1; ${STAGING_COOKIE}=${encodeURIComponent(TOKEN)}; b=2` },
      }),
    ).toBe("pass");
  });
  it("J: GET /__staging serves only the unlock form; other methods 405", async () => {
    const d = await evaluateStagingGate(req("/__staging"), ON);
    if (d.kind !== "respond") throw new Error("expected respond");
    expect(d.response.status).toBe(200);
    const html = await d.response.text();
    expect(html).toContain('method=post action="/__staging"');
    expect(html).not.toContain("<script");
    expect(await status("/__staging", { method: "PUT" })).toBe(405);
  });
  it("K: POST /__staging with a wrong token is 401 and sets no cookie", async () => {
    const body = new URLSearchParams({ token: "w".repeat(40) });
    const d = await evaluateStagingGate(req("/__staging", { method: "POST", body }), ON);
    if (d.kind !== "respond") throw new Error("expected respond");
    expect(d.response.status).toBe(401);
    expect(d.response.headers.get("set-cookie")).toBeNull();
  });
  it("L: POST /__staging with the token sets a __Host- HttpOnly Secure SameSite=Lax cookie and redirects to /", async () => {
    const body = new URLSearchParams({ token: TOKEN });
    const d = await evaluateStagingGate(req("/__staging", { method: "POST", body }), ON);
    if (d.kind !== "respond") throw new Error("expected respond");
    expect(d.response.status).toBe(303);
    expect(d.response.headers.get("location")).toBe("/");
    const c = d.response.headers.get("set-cookie") ?? "";
    expect(c.startsWith(`${STAGING_COOKIE}=`)).toBe(true);
    for (const attr of ["Path=/", "HttpOnly", "Secure", "SameSite=Lax", "Max-Age=43200"])
      expect(c).toContain(attr);
    expect(c).not.toContain("Domain=");
  });
  it("M: oversized unlock body is refused", async () => {
    const d = await evaluateStagingGate(
      req("/__staging", {
        method: "POST",
        body: "token=" + "a".repeat(5000),
        headers: { "content-length": "5006" },
      }),
      ON,
    );
    if (d.kind !== "respond") throw new Error("expected respond");
    expect(d.response.status).toBe(413);
  });
  it("N: helpers", async () => {
    expect(readCookie("a=1; b=2", "b")).toBe("2");
    expect(readCookie(null, "b")).toBeNull();
    expect(await tokenMatches(TOKEN, HASH)).toBe(true);
    expect(await tokenMatches(null, HASH)).toBe(false);
  });
});

describe("staging gate — several accepted tokens (W6: people + scheduler)", () => {
  const SCHED = "scheduler-" + "z".repeat(40);
  const SCHED_HASH = createHash("sha256").update(SCHED).digest("hex");
  const TWO = {
    STAGING_GATE: "on",
    STAGING_ACCESS_TOKEN_SHA256: `${HASH}, ${SCHED_HASH.toUpperCase()}`,
  };

  it("Q: each listed token passes by header; an unlisted one does not", async () => {
    for (const token of [TOKEN, SCHED])
      expect(
        await status(
          "/api/public/pipeline-cron",
          { method: "POST", headers: { [STAGING_HEADER]: token } },
          TWO,
        ),
      ).toBe("pass");
    expect(
      await status("/", { headers: { [STAGING_HEADER]: "other-" + "q".repeat(40) } }, TWO),
    ).toBe(404);
  });

  it("R: any malformed entry, an empty entry or too many entries keep the gate closed (503)", async () => {
    for (const value of [
      `${HASH},abc`,
      `${HASH},`,
      `,${HASH}`,
      Array.from({ length: MAX_ACCEPTED_TOKENS + 1 }, () => HASH).join(","),
    ]) {
      const env = { STAGING_GATE: "on", STAGING_ACCESS_TOKEN_SHA256: value };
      expect(await status("/", { headers: { [STAGING_HEADER]: TOKEN } }, env)).toBe(503);
    }
  });

  it("S: parsing and matching helpers", async () => {
    expect(parseAcceptedDigests(HASH)).toEqual([HASH]);
    expect(parseAcceptedDigests(` ${HASH} ,${SCHED_HASH} `)).toEqual([HASH, SCHED_HASH]);
    expect(parseAcceptedDigests(undefined)).toBeNull();
    expect(await tokenMatches(SCHED, [HASH, SCHED_HASH])).toBe(true);
    expect(await tokenMatches(SCHED, [HASH])).toBe(false);
  });
});

describe("staging gate — wiring in src/server.ts", () => {
  const SERVER = readFileSync("src/server.ts", "utf8");
  it("O: the gate runs before the server entry is loaded and before any app code", () => {
    const fetchStart = SERVER.indexOf("async fetch(request: Request, env: unknown, ctx: unknown)");
    const gateAt = SERVER.indexOf("evaluateStagingGate(request, env)", fetchStart);
    const entryAt = SERVER.indexOf("getServerEntry()", fetchStart);
    const bindAt = SERVER.indexOf("bindAttestationRuntimeSecrets(env)", fetchStart);
    expect(gateAt).toBeGreaterThan(fetchStart);
    expect(gateAt).toBeLessThan(entryAt);
    expect(gateAt).toBeLessThan(bindAt);
    expect(SERVER).toContain('if (gate.kind === "respond") return gate.response;');
  });
  it("P: a gate exception fails closed with 503", () => {
    expect(SERVER).toMatch(
      /catch \{\s*return new Response\("Staging gate error\.", \{\s*status: 503/,
    );
  });
});
