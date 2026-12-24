/** What people reading the four tables notice while the change runs. Real HTTP API. usage: impact.mjs <db url> */
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";

const [db] = process.argv.slice(2);
const API = process.env["SUPABASE_URL"];
const KEY = process.env["SUPABASE_PUBLISHABLE_KEY"];
const personas = JSON.parse(readFileSync(process.env["RLS_LAB_PERSONAS"], "utf8"));
const P = "docs/database/rls-owned-matches";
const mid = (i) => `10000000-0000-4000-8000-0000000${String(i).padStart(5, "0")}`;
const pairs = (ids) => ids.map((i) => ({ m: mid(i), k: `9000${String(i).padStart(3, "0")}01` }));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const psql = (args) =>
  new Promise((done) => {
    const t = performance.now();
    let err = "";
    const c = spawn("psql", [db, "-X", "-q", "-v", "ON_ERROR_STOP=1", ...args], {
      stdio: ["ignore", "ignore", "pipe"],
    });
    c.stderr.on("data", (d) => (err += d));
    c.on("close", (code) =>
      done({ code, ms: performance.now() - t, err: err.match(/(ERROR|FATAL).*/)?.[0] ?? "" }),
    );
  });

const tokens = {};
for (const n of ["owner_a", "owner_b", "shared", "staff"]) {
  const r = await fetch(`${API}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: KEY, "content-type": "application/json" },
    body: JSON.stringify({ email: personas[n].email, password: personas[n].password }),
  });
  tokens[n] = (await r.json()).access_token;
}
const own = { owner_a: [1, 2, 3], owner_b: [4, 5], shared: [1, 4], staff: [1] };
/** Paths under /rest/v1, or a full path starting with /. */
const REQUESTS = [
  () => ["/auth/v1/user"],
  (n) => [`round_events?select=id&event_type=eq.kill&match_id=eq.${mid(own[n][0])}`],
  (n) => [`match_rounds?select=id&match_id=eq.${mid(own[n][0])}`],
  (n) => [`round_players?select=id&match_id=eq.${mid(own[n][0])}`],
  (n) => [`match_participants?select=id&match_id=eq.${mid(own[n][0])}`],
  (n) => ["rpc/arsenal_usage_rows", { p_pairs: pairs(own[n]) }],
  (n) => ["rpc/arsenal_kill_rows", { p_pairs: pairs(own[n]) }],
  (n) => ["rpc/match_result_inputs", { p_match_ids: own[n].map(mid), p_player_ids: [] }],
];

/** Quiet state change between scenarios, with no reader. */
const isApplied = async () =>
  (
    await psql([
      "-c",
      "do $$ begin if to_regprocedure('private.caller_canonical_match_ids()') is null then raise exception 'absent'; end if; end $$",
    ])
  ).code === 0;
async function prepare(change) {
  const wanted = change.includes("rollback");
  if ((await isApplied()) !== wanted)
    await psql(["-f", `${P}/${wanted ? "04_apply_guarded" : "02_rollback"}.sql`]);
}

/** ok: true = must commit, false = must refuse, null = either, but never harm a reader. */
async function scenario(name, change, { hold = 0, ok = true, pause = 400 } = {}) {
  await prepare(change);
  const seen = [];
  let stop = false;
  const t0 = performance.now();
  const reader = async (seed) => {
    for (let i = seed; !stop; i += 1) {
      const n = Object.keys(own)[i % 4];
      const [path, body] = REQUESTS[(i * 3) % REQUESTS.length](n);
      const at = performance.now() - t0;
      const r = await fetch(`${API}${path.startsWith("/") ? path : `/rest/v1/${path}`}`, {
        method: body ? "POST" : "GET",
        headers: {
          apikey: KEY,
          authorization: `Bearer ${tokens[n]}`,
          "content-type": "application/json",
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      await r.arrayBuffer();
      seen.push({ at, end: performance.now() - t0, status: r.status });
      if (pause) await sleep(pause * (0.5 + Math.random()));
    }
  };
  const readers = Array.from({ length: 8 }, (_, i) => reader(i * 5));
  await sleep(3000);
  const holder = hold
    ? psql([
        "-c",
        `begin; select 1 from public.round_players limit 1; select pg_sleep(${hold}); commit`,
      ])
    : null;
  if (hold) await sleep(300);
  const from = performance.now() - t0;
  const res = await psql(["-f", change]);
  const to = performance.now() - t0;
  await holder;
  await sleep(2000);
  stop = true;
  await Promise.all(readers);
  const ms = (v) => v.map((x) => x.end - x.at).sort((a, b) => a - b);
  const before = ms(seen.filter((x) => x.end < from));
  const during = ms(seen.filter((x) => x.end >= from && x.at <= to));
  const errors = seen.filter((x) => x.status >= 400).length;
  const good =
    (ok === null || (res.code === 0) === ok) &&
    (await isApplied()) === (change.includes("rollback") ? res.code !== 0 : res.code === 0) &&
    errors === 0 &&
    (during.at(-1) ?? 0) < 8000;
  const q = (v, p) =>
    v.length ? Math.round(v[Math.min(v.length - 1, Math.floor(p * v.length))]) : "-";
  console.log(
    `| ${name} | ${good ? "PASS" : "FAIL"} | ${Math.round(res.ms)} ms ${res.code ? `(undone: ${res.err.slice(0, 70)})` : "(committed)"} | ${seen.length} | ${errors} | ${q(before, 0.5)} / ${q(before, 1)} | ${q(during, 0.5)} / ${q(during, 1)} |`,
  );
  if (!good)
    console.error(
      name,
      JSON.stringify(res),
      JSON.stringify(
        Object.entries(Object.groupBy(seen, (x) => x.status)).map(([k, v]) => [k, v.length]),
      ),
      during.at(-1),
    );
  return good;
}

console.log("# Readers during the change (generated by scripts/rls-lab/impact.mjs)\n");
console.log(
  "8 simultaneous clients: the four tables, the three functions and the signed-in user (Auth), through the real API (limit 8 s per request).\n",
);
console.log(
  "| Scenario | Result | Change | Requests | Errors | Before: median / longest ms | During: median / longest ms |\n| --- | --- | --- | --- | --- | --- | --- |",
);
const [apply, rollback] = [`${P}/04_apply_guarded.sql`, `${P}/02_rollback.sql`];
const all = [
  await scenario("Apply, 8 people browsing", apply),
  await scenario("Roll back, 8 people browsing", rollback),
  await scenario("Apply behind a 2 s query", apply, { hold: 2 }),
  await scenario("Roll back behind a 2 s query", rollback, { hold: 2 }),
  await scenario("Apply, 8 clients without a pause", apply, { pause: 0, ok: null }),
  await scenario("Roll back, 8 clients without a pause", rollback, { pause: 0, ok: null }),
  await scenario("Apply behind a 25 s query", apply, { hold: 25, ok: false }),
  await scenario("Roll back behind a 25 s query", rollback, { hold: 25, ok: false }),
];
await prepare(apply);

// Many changes in a row with people browsing fast: how often does a change fail, and does a reader ever notice?
async function repeat(times) {
  let stop = false;
  let requests = 0;
  let errors = 0;
  let longest = 0;
  const reader = async (seed) => {
    for (let i = seed; !stop; i += 1) {
      const n = Object.keys(own)[i % 4];
      const [path, body] = REQUESTS[(i * 3) % REQUESTS.length](n);
      const t = performance.now();
      const r = await fetch(`${API}${path.startsWith("/") ? path : `/rest/v1/${path}`}`, {
        method: body ? "POST" : "GET",
        headers: {
          apikey: KEY,
          authorization: `Bearer ${tokens[n]}`,
          "content-type": "application/json",
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      const text = await r.text();
      requests += 1;
      longest = Math.max(longest, performance.now() - t);
      if (r.status >= 400) {
        errors += 1;
        console.error(path.slice(0, 40), r.status, text.slice(0, 200));
      }
      await sleep(60 * Math.random());
    }
  };
  const readers = Array.from({ length: 8 }, (_, i) => reader(i * 5));
  const ends = {};
  for (let i = 0; i < times; i += 1) {
    const change = (await isApplied()) ? rollback : apply;
    const r = await psql(["-f", change]);
    const key = `${change === apply ? "apply" : "roll back"}: ${r.code ? r.err.slice(0, 60) : "committed"}`;
    ends[key] = (ends[key] ?? 0) + 1;
  }
  stop = true;
  await Promise.all(readers);
  await prepare(apply);
  const summary = Object.entries(ends)
    .map(([k, v]) => `${k} (${v})`)
    .join("; ");
  console.log(
    `\n${times} changes in a row, 8 clients browsing fast: ${summary}. ${requests} requests, ${errors} errors, longest ${Math.round(longest)} ms.`,
  );
  return errors === 0;
}
all.push(await repeat(40));
const failed = all.filter((x) => !x).length;
console.log(`\n${all.length} scenarios, ${failed} with errors for readers or an unexpected end`);
process.exit(failed ? 1 : 0);
