// What the API answers to real users of a DISPOSABLE Supabase, on the five tables of the migration
// and, reading only, on the 16 that keep MAINTAIN.
// Writes one line per request (who, what, status, answer); live.sh compares the run before the migration
// with the run after it. Synthetic users only.  usage: node behaviour.mjs <out file>
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const { API_URL, ANON, SERVICE, ADMIN_DB } = process.env;
if (!/^http:\/\/127\.0\.0\.1:/.test(API_URL ?? "") || !/@127\.0\.0\.1:/.test(ADMIN_DB ?? ""))
  throw new Error("local Supabase only");
const sql = (q) =>
  execFileSync("psql", [ADMIN_DB, "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1"], {
    input: q,
    encoding: "utf8",
  }).trim();
const call = async (path, { key = ANON, token = key, method = "GET", body, prefer } = {}) => {
  const r = await fetch(API_URL + path, {
    method,
    body: body && JSON.stringify(body),
    headers: {
      apikey: key,
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...(prefer ? { Prefer: prefer } : {}),
    },
  });
  const text = await r.text();
  return { status: r.status, json: text ? JSON.parse(text) : null };
};

const people = {};
for (const name of ["one", "two"]) {
  const email = `privilege-${name}@example.com`,
    password = "lab-Only-password-1!";
  sql(`delete from auth.users where email='${email}'`);
  const made = await call("/auth/v1/admin/users", {
    key: SERVICE,
    method: "POST",
    body: { email, password, email_confirm: true },
  });
  const signed = await call("/auth/v1/token?grant_type=password", {
    method: "POST",
    body: { email, password },
  });
  if (!made.json?.id || !signed.json?.access_token)
    throw new Error(
      `user ${name}: ${made.status} ${signed.status} ${JSON.stringify(signed.json).slice(0, 200)}`,
    );
  people[name] = { id: made.json.id, token: signed.json.access_token };
}
const id = {
  one: "11111111-1111-4111-8111-111111111111",
  two: "22222222-2222-4222-8222-222222222222",
};
for (const [name, p] of Object.entries(people)) {
  p.match = id[name];
  p.event = id[name].replace(/^./, "e");
  p.player = sql(`
    insert into public.player_profiles(user_id, public_id) select '${p.id}', 'lab${name}' where not exists (select 1 from public.player_profiles where user_id='${p.id}');
    select id from public.player_profiles where user_id='${p.id}'`);
  sql(`
    set session_replication_role = replica; -- seed only: skips triggers that are not under test
    delete from public.matches where id='${p.match}'; delete from public.match_participants where match_id='${p.match}';
    delete from public.round_events where match_id='${p.match}'; delete from public.death_feedback where match_id='${p.match}';
    delete from public.round_trajectories where match_id='${p.match}'; delete from public.match_trajectories where match_id='${p.match}';
    insert into public.matches(id, player_id) values ('${p.match}', '${p.player}');
    insert into public.match_participants(match_id, participant_key, internal_player_id, source) values ('${p.match}', 'k${name}', '${p.player}', 'demo');
    insert into public.round_events(id, match_id, round_number, tick, event_type, victim_steam_id) values ('${p.event}', '${p.match}', 3, 900, 'kill', 'k${name}');
    insert into public.match_trajectories(match_id, schema, status) select '${p.match}', coalesce((select (regexp_match(pg_get_constraintdef(oid), '''([^'']+)'''))[1] from pg_constraint where conrelid='public.match_trajectories'::regclass and contype='c' and pg_get_constraintdef(oid) ~ '\\mschema\\M' limit 1), 'lab'), coalesce((select (regexp_match(pg_get_constraintdef(oid), '''([^'']+)'''))[1] from pg_constraint where conrelid='public.match_trajectories'::regclass and contype='c' and pg_get_constraintdef(oid) ~ '\\mstatus\\M' limit 1), 'READY');`);
}

const lines = [];
const names = Object.entries(people).flatMap(([n, p]) => [
  [p.id, `<${n}>`],
  [p.player, `<player ${n}>`],
]);
const step = async (who, what, path, o = {}) => {
  const auth =
    who === "service" ? { key: SERVICE } : who === "anon" ? {} : { token: people[who].token };
  const r = await call(path, { ...auth, ...o });
  let answer = JSON.stringify(r.json, (k, v) =>
    ["id", "created_at", "updated_at"].includes(k) ? undefined : v,
  );
  for (const [a, b] of names) answer = answer?.replaceAll(a, b);
  lines.push(`${who} | ${what} | ${r.status} | ${answer}`);
  return r;
};
const expect = (what, ok) => {
  if (!ok) {
    console.error(`FAIL ${what}: ${lines.at(-1)}`);
    process.exitCode = 1;
  }
};
const back = "return=representation";
const { one, two } = people;

// paid access: written by the server only, read by its owner only
for (const p of [one, two])
  await step("service", "write entitlements", "/rest/v1/gamepro_entitlements?on_conflict=user_id", {
    method: "POST",
    body: {
      user_id: p.id,
      version: 1,
      entitlements: [{ app: "cs2pro", entitlement: "all_access", status: "active" }],
    },
    prefer: `resolution=merge-duplicates,${back}`,
  });
expect("server writes entitlements", lines.at(-1).includes("| 20"));
let r = await step(
  "one",
  "read all entitlements",
  "/rest/v1/gamepro_entitlements?select=user_id,entitlements",
);
expect(
  "a user sees only the own entitlement",
  r.json?.length === 1 && r.json[0].user_id === one.id,
);
r = await step("one", "my_gamepro_access", "/rest/v1/rpc/my_gamepro_access", {
  method: "POST",
  body: {},
});
expect("the access function works", r.json?.active === true);
r = await step("one", "insert entitlement", "/rest/v1/gamepro_entitlements", {
  method: "POST",
  body: { user_id: one.id, version: 9 },
});
expect("a user cannot write entitlements", r.status === 403);
r = await step("one", "delete entitlements", `/rest/v1/gamepro_entitlements?user_id=eq.${one.id}`, {
  method: "DELETE",
});
expect("a user cannot delete entitlements", r.status === 403);
r = await step("anon", "read entitlements", "/rest/v1/gamepro_entitlements?select=user_id");
expect("a visitor sees no entitlement", !r.json?.length);

// own notes: full use
const note = { player_id: one.player, goal_code: "CONSISTENCY", note: "lab" };
r = await step("one", "create note", "/rest/v1/player_goal_notes", {
  method: "POST",
  body: note,
  prefer: back,
});
expect("a user creates a note", r.status === 201);
r = await step("one", "edit note", `/rest/v1/player_goal_notes?player_id=eq.${one.player}`, {
  method: "PATCH",
  body: { note: "edited" },
  prefer: back,
});
expect("a user edits the note", r.json?.[0]?.note === "edited");
r = await step(
  "two",
  "read note of another",
  `/rest/v1/player_goal_notes?player_id=eq.${one.player}`,
);
expect("another user does not see it", r.json?.length === 0);
r = await step(
  "two",
  "delete note of another",
  `/rest/v1/player_goal_notes?player_id=eq.${one.player}`,
  { method: "DELETE", prefer: back },
);
expect("nor deletes it", r.json?.length === 0);
r = await step("one", "delete note", `/rest/v1/player_goal_notes?player_id=eq.${one.player}`, {
  method: "DELETE",
  prefer: back,
});
expect("the owner deletes it", r.json?.length === 1);
r = await step("anon", "read notes", "/rest/v1/player_goal_notes?select=id");
expect("a visitor is refused", r.status === 401);

// opinion on a death: only on the own death
const opinion = (p) => ({
  match_id: p.match,
  round_event_id: p.event,
  round_number: 3,
  death_tick: 900,
  rules_version: "cs2.death-rules.v1",
  verdict: "USEFUL",
});
r = await step("one", "give opinion", "/rest/v1/death_feedback", {
  method: "POST",
  body: opinion(one),
  prefer: back,
});
expect("a user gives an opinion", r.status === 201);
r = await step("one", "opinion on the death of another", "/rest/v1/death_feedback", {
  method: "POST",
  body: opinion(two),
  prefer: back,
});
expect("only on the own death", r.status === 403);
r = await step("one", "edit opinion", `/rest/v1/death_feedback?match_id=eq.${one.match}`, {
  method: "PATCH",
  body: { verdict: "NOT_USEFUL" },
  prefer: back,
});
expect("edits it", r.json?.[0]?.verdict === "NOT_USEFUL");
r = await step(
  "two",
  "read opinion of another",
  `/rest/v1/death_feedback?match_id=eq.${one.match}`,
);
expect("another user does not see it", r.json?.length === 0);
r = await step("one", "delete opinion", `/rest/v1/death_feedback?match_id=eq.${one.match}`, {
  method: "DELETE",
  prefer: back,
});
expect("deletes it", r.json?.length === 1);

// movement of the players: read only, own matches
r = await step("one", "read trajectories", "/rest/v1/match_trajectories?select=match_id");
expect("a user sees only the own match", r.json?.length === 1 && r.json[0].match_id === one.match);
r = await step("one", "read rounds", "/rest/v1/round_trajectories?select=match_id");
expect("rounds readable", r.status === 200);
r = await step("one", "write trajectories", "/rest/v1/match_trajectories", {
  method: "POST",
  body: { match_id: one.match, schema: "x", status: "x" },
});
expect("not writable", r.status === 403);
r = await step("anon", "read trajectories", "/rest/v1/match_trajectories?select=match_id");
expect("a visitor is refused", r.status === 401);
r = await step("service", "read trajectories", "/rest/v1/match_trajectories?select=match_id");
expect("the server reads all", r.json?.length >= 2);

// the 16 tables that keep MAINTAIN: readable by the user with or without it (status and number of rows)
for (const t of JSON.parse(readFileSync(new URL("contract.json", import.meta.url), "utf8"))
  .maintain_known) {
  const a = await call(`/rest/v1/${t}?select=*&limit=5`, { token: one.token });
  lines.push(`one | read ${t} | ${a.status} | ${a.json?.length}`);
  expect(`${t} readable`, a.status === 200);
}

writeFileSync(process.argv[2], lines.join("\n") + "\n");
console.log(
  `${lines.length} requests, ${process.exitCode ? "with unexpected answers" : "all as expected"}`,
);
