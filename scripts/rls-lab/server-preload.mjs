/**
 * Loaded with `node --import` into the app's own server, ONLY by scripts/rls-lab/rehearse.sh.
 *
 * - records every call the app makes to Supabase: whose token, path, status, time, digest of the rows
 *   and which synthetic matches appear in the answer;
 * - answers the AI provider locally (no key, no cost, no player data out) and records which matches the
 *   Coach prompt mentions;
 * - refuses every other host, so the run cannot reach production.
 */
import { appendFileSync } from "node:fs";
import { createHash } from "node:crypto";

const out = process.env["RLS_LAB_CALLS"];
const local = new URL(process.env["SUPABASE_URL"] ?? "http://127.0.0.1:54321").host;
const real = globalThis.fetch;
const sha = (s) => createHash("sha256").update(s).digest("hex").slice(0, 16);

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;

/**
 * Every synthetic match mentioned in a text: by id or by a nickname / player key of that match.
 * Other ids are taken out first: they are random, and one in some hundred thousand contains the digits of a
 * player key by chance, which showed up as a match that does not exist (run 51670069516, match 771 of 25).
 */
export function matchesIn(raw) {
  const text = raw.replace(UUID, (id) => (id.startsWith("10000000-0000-4000-8000-") ? id : "id"));
  const found = new Set();
  for (const m of text.matchAll(/10000000-0000-4000-8000-0000000(\d{5})/g)) found.add(Number(m[1]));
  for (const m of text.matchAll(/mk(\d{3})p\d{2}/g)) found.add(Number(m[1]));
  for (const m of text.matchAll(/9000(\d{3})\d{2}(?!\d)/g)) found.add(Number(m[1]));
  return [...found].sort((a, b) => a - b);
}

function caller(headers) {
  const token = (headers.get("authorization") ?? "").replace(/^Bearer /i, "");
  try {
    const c = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString());
    return { sub: c.sub ?? null, role: c.role ?? null };
  } catch {
    return {
      sub: null,
      role: (headers.get("apikey") ?? "").startsWith("sb_secret_") ? "service_role" : "anon",
    };
  }
}

function record(line) {
  if (out) appendFileSync(out, JSON.stringify(line) + "\n");
}

if (out && !globalThis.__rlsLab) {
  globalThis.__rlsLab = true;
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    if (url.host === "api.anthropic.com") {
      const prompt = await request.text();
      record({
        kind: "ai",
        matches: matchesIn(prompt),
        chars: prompt.length,
        arsenal: /"arsenal"\s*:\s*\{|\\"arsenal\\"\s*:\s*\{/.test(prompt),
        digest: sha(prompt),
      });
      return Response.json({
        type: "message",
        model: "lab-stub",
        stop_reason: "end_turn",
        content: [
          { type: "text", text: "Resposta do laboratório: revise sua última partida com calma." },
        ],
        usage: { input_tokens: 1, output_tokens: 1 },
      });
    }
    if (url.host !== local) {
      record({ kind: "blocked", host: url.host });
      throw new TypeError(`rls-lab: ${url.host} is not reachable from the lab`);
    }
    const body = ["GET", "HEAD"].includes(request.method) ? "" : await request.clone().text();
    const started = performance.now();
    const response = await real(request);
    const text = await response.clone().text();
    const ms = performance.now() - started;
    if (!url.pathname.startsWith("/rest/")) return response;
    let rows = null;
    let digest = sha(text);
    try {
      const json = JSON.parse(text);
      if (Array.isArray(json)) {
        rows = json.length;
        digest = sha(
          json
            .map((r) => JSON.stringify(r))
            .sort()
            .join("\n"),
        );
      }
    } catch {
      // not JSON (204, HEAD)
    }
    record({
      kind: "db",
      ...caller(request.headers),
      method: request.method,
      path: url.pathname.replace("/rest/v1/", ""),
      key: sha(url.pathname + url.search + body),
      status: response.status,
      ms: Math.round(ms * 10) / 10,
      rows,
      digest,
      matches: matchesIn(text),
    });
    return response;
  };
}
