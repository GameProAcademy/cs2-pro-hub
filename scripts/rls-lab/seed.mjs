/** Creates the synthetic users in the disposable Supabase (real Auth) and loads seed.sql. No personal data. */
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";

const url = process.env["SUPABASE_URL"];
const key = process.env["SUPABASE_SERVICE_ROLE_KEY"];
if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(url ?? "")) throw new Error("local Supabase only");

export const NAMES = [
  "owner_a",
  "owner_b",
  "owner_big",
  "shared",
  "shared_job",
  "no_access",
  "staff",
  "staff_master",
  "inactive_inactivity",
  "inactive_other",
  "mfa_email",
  "mfa_totp",
  "revoked",
];
const personas = {};
for (const name of NAMES) {
  const email = `${name.replace("_", "-")}@rls-lab.example.com`;
  const password = randomBytes(18).toString("base64url");
  const res = await fetch(`${url}/auth/v1/admin/users`, {
    method: "POST",
    headers: { apikey: key, authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({ email, password, email_confirm: true }),
  });
  if (!res.ok) throw new Error(`create ${name}: ${res.status} ${await res.text()}`);
  personas[name] = { id: (await res.json()).id, email, password };
}
writeFileSync(process.env["RLS_LAB_PERSONAS"], JSON.stringify(personas), { mode: 0o600 });
const values = Object.entries(personas)
  .map(([n, p]) => `('${n}','${p.id}'::uuid)`)
  .join(",");
execFileSync(
  "psql",
  [
    process.env["RLS_LAB_ADMIN_DB"],
    "-X",
    "-q",
    "-v",
    "ON_ERROR_STOP=1",
    "-v",
    `personas=${values}`,
    "-f",
    new URL("seed.sql", import.meta.url).pathname,
  ],
  { stdio: "inherit" },
);
console.log(`seeded ${NAMES.length} users`);
