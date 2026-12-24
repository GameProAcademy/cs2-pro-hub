/** Compares the phases of the rehearsal and writes the report. usage: compare.mjs <dir> <phase>... */
import { readFileSync, writeFileSync } from "node:fs";

const [dir, ...phases] = process.argv.slice(2);
const read = (p) => JSON.parse(readFileSync(`${dir}/result-${p}.json`, "utf8"));
const calls = (p) =>
  readFileSync(`${dir}/calls-${p}.ndjson`, "utf8")
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l));
const personas = JSON.parse(readFileSync(process.env["RLS_LAB_PERSONAS"], "utf8"));
const who = Object.fromEntries(Object.entries(personas).map(([n, p]) => [p.id, n]));
const own = {
  owner_a: [1, 2, 3],
  owner_b: [4, 5],
  shared: [1, 4],
  shared_job: [2],
  mfa_email: [8],
  mfa_totp: [9],
  owner_big: Array.from({ length: 14 }, (_, i) => 12 + i),
};
const TARGET =
  /^(rpc\/(arsenal_usage_rows|arsenal_kill_rows|match_result_inputs)|round_events|round_players|match_participants|match_rounds)$/;
const TIMED = [
  "rpc/arsenal_usage_rows",
  "rpc/arsenal_kill_rows",
  "rpc/match_result_inputs",
  "round_events",
  "round_players",
];
const problems = [];
const lines = [];
const median = (v) => (v.length ? [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)] : null);
const base = phases[0];
const strip = (r) => JSON.stringify({ api: r.api, pages: r.pages });
const index = {};
const timing = {};

lines.push(
  "## Application calls, by phase",
  "",
  "| Phase | Calls to the database as a user | To the 4 tables and 3 functions | Failed | Rows of matches the user may not see | Coach prompts (with Arsenal) | Foreign matches in a prompt | Hosts refused |",
  "| --- | --- | --- | --- | --- | --- | --- | --- |",
);
for (const p of phases) {
  const all = calls(p);
  const db = all.filter((c) => c.kind === "db" && c.role === "authenticated");
  const target = db.filter((c) => TARGET.test(c.path));
  const failed = target.filter((c) => c.status >= 400 && own[who[c.sub]]);
  const leaks = target.filter((c) => {
    const name = who[c.sub] ?? "?";
    if (name.startsWith("staff"))
      return /round_players|participants/.test(c.path) && c.matches.length;
    if (c.path === "rpc/match_result_inputs")
      return c.rows && c.matches.some((i) => !(own[name] ?? []).includes(i));
    return c.matches.some((i) => !(own[name] ?? []).includes(i));
  });
  const ai = all.filter((c) => c.kind === "ai");
  // Every prompt must stay within the matches of one single user.
  const mixed = ai.filter(
    (c) => !Object.values(own).some((o) => c.matches.every((i) => o.includes(i))),
  );
  const refused = [...new Set(all.filter((c) => c.kind === "blocked").map((c) => c.host))];
  lines.push(
    `| ${p} | ${db.length} | ${target.length} | ${failed.length} | ${leaks.length} | ${ai.length} (${ai.filter((c) => c.arsenal).length}) | ${mixed.length} | ${refused.join(", ") || "none"} |`,
  );
  if (!target.length || !ai.length)
    problems.push(`${p}: the app did not reach the target tables or the Coach`);
  if (leaks.length)
    problems.push(
      `${p}: ${leaks.length} answers with foreign matches, e.g. ${who[leaks[0].sub]} ${leaks[0].path} ${leaks[0].matches}`,
    );
  if (failed.length)
    problems.push(
      `${p}: ${failed.length} failed calls, e.g. ${failed[0].path} ${failed[0].status}`,
    );
  if (mixed.length) problems.push(`${p}: a Coach prompt mixes matches of several users`);
  index[p] = new Map();
  for (const c of target)
    index[p].set(`${who[c.sub]}|${c.path}|${c.key}`, {
      v: c.digest + c.status,
      cut: c.rows === 1000,
    });
  for (const c of target.filter((x) => who[x.sub] === "owner_big" && TIMED.includes(x.path)))
    ((timing[c.path] ??= {})[p] ??= []).push(c.ms);
  for (const path of ["rpc/arsenal_usage_rows", "rpc/arsenal_kill_rows", "rpc/match_result_inputs"])
    if (!target.some((c) => c.path === path && c.rows))
      problems.push(`${p}: ${path} never returned rows to the app`);
}

lines.push(
  "",
  "## Same answers in every phase",
  "",
  `| Phase | Identical requests also made in \`${base}\` | Different answer | Different only in which 1,000 rows the API kept | API matrix, lists and pages equal to \`${base}\` | Replayed requests | Leaks |`,
  "| --- | --- | --- | --- | --- | --- | --- |",
);
const first = read(base);
for (const p of phases) {
  const r = read(p);
  let same = 0;
  const diff = [];
  let cut = 0;
  for (const [k, v] of index[p]) {
    const before = index[base].get(k);
    if (!before) continue;
    if (before.v === v.v) same += 1;
    else if (v.cut) cut += 1;
    else diff.push(k);
  }
  const equal = strip(r) === strip(first);
  lines.push(
    `| ${p} | ${same + diff.length + cut} | ${diff.length} | ${cut} | ${equal ? "yes" : "NO"} | ${r.replay.sent}: ${r.replay.own} with the caller's own data, ${r.replay.refused} refused, ${r.replay.empty} without match data | ${r.replay.leaks.length} |`,
  );
  if (!same) problems.push(`${p}: nothing to compare`);
  if (diff.length) problems.push(`${p}: ${diff.length} different answers, e.g. ${diff[0]}`);
  if (!equal) problems.push(`${p}: the visible result differs from ${base}`);
  if (r.replay.leaks.length) problems.push(`${p}: replay leaks ${r.replay.leaks[0]}`);
}

lines.push(
  "",
  "## Time of the database calls made by the app for `owner_big` (14 matches, production volume per match)",
  "",
  "Median in ms, on a CI runner, HTTP to the local API included. Not production times.",
  "",
  `| Call | ${phases.join(" | ")} |`,
  `| --- | ${phases.map(() => "---").join(" | ")} |`,
);
for (const path of TIMED)
  lines.push(
    `| ${path} | ${phases.map((p) => `${median(timing[path]?.[p] ?? []) ?? "-"} (n=${timing[path]?.[p]?.length ?? 0})`).join(" | ")} |`,
  );

lines.push(
  "",
  `## What each user saw (\`${phases[1] ?? base}\`)`,
  "",
  "| User | round_events / match_rounds | match_participants / round_players | 3 functions | Match list | Arsenal | Coach | Blocked at |",
  "| --- | --- | --- | --- | --- | --- | --- | --- |",
);
const shown = read(phases[1] ?? base);
const list = (v) =>
  !v?.length
    ? "none"
    : v.length === 25
      ? "all 25"
      : v.length > 5
        ? `${v[0]}–${v.at(-1)}`
        : v.join(", ");
for (const [n, a] of Object.entries(shown.api)) {
  const g = shown.pages[n] ?? {};
  const blocked = g["/arsenal"];
  lines.push(
    `| ${n} | ${list(a.seen.round_events)} | ${list(a.seen.match_participants)} | ${list(a.seen.arsenal_usage_rows)} | ${blocked ? "-" : list(g.list)} | ${blocked ? "-" : g.arsenalHero ? "yes" : "empty"} | ${blocked ? "-" : g.coach} | ${blocked ?? "-"} |`,
  );
}
lines.push(
  "",
  problems.length
    ? `Problems: ${problems.length}\n\n${problems.map((x) => `- ${x}`).join("\n")}`
    : "Problems: 0",
);
writeFileSync(
  `${dir}/APP.md`,
  `# Real application rehearsal (generated by scripts/rls-lab/compare.mjs)\n\n${lines.join("\n")}\n`,
);
console.log(lines.join("\n"));
process.exit(problems.length ? 1 : 0);
