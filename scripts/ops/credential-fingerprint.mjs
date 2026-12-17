#!/usr/bin/env node
// W6 — compute the fingerprint of a credential on YOUR machine, without echoing it.
// Usage: node scripts/ops/credential-fingerprint.mjs   (paste the value, press Enter)
// Prints only: first 16 hex chars of SHA-256("gamepro-fp-v1:" + value) and its length.
// Same function as src/lib/security/credentialAudit.server.ts; compare with the staging report.
import { createHash } from "node:crypto";

const PREFIX = "gamepro-fp-v1:";

export function fingerprint(value) {
  return createHash("sha256")
    .update(PREFIX + value)
    .digest("hex")
    .slice(0, 16);
}

async function readHidden() {
  const { stdin, stdout } = process;
  if (!stdin.isTTY) {
    let data = "";
    for await (const chunk of stdin) data += chunk;
    return data;
  }
  stdout.write("Valor (não aparece na tela): ");
  stdin.setRawMode(true);
  stdin.resume();
  stdin.setEncoding("utf8");
  return new Promise((resolve) => {
    let value = "";
    stdin.on("data", (ch) => {
      for (const c of ch) {
        if (c === "\r" || c === "\n") {
          stdin.setRawMode(false);
          stdin.pause();
          stdout.write("\n");
          resolve(value);
          return;
        }
        if (c === "\u0003") process.exit(130);
        if (c === "\u007f") value = value.slice(0, -1);
        else value += c;
      }
    });
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const value = (await readHidden()).trim();
  if (!value) {
    console.error("vazio");
    process.exit(1);
  }
  console.log(`fingerprint=${fingerprint(value)} length=${value.length}`);
}
