// Lab 5.2 — contract tests of the cs2parser compatibility layer. They fail on ANY change of the
// installed cs2parser (version, file contents, exports, private members the hooks use), so an
// update can never be silent: the procedure (full equivalence matrix first) is in
// docs/parser-lab/PARSER_LAB_5_2_ADAPTER_CONTRACT.md.
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  CS2PARSER_VERSION,
  Cs2parserIncompatible,
  decodeFlattenedSerializer,
  installReaderHooks,
  loadCs2parser,
} from "../adapter/cs2parserCompat";
import { scanDemo } from "../adapter/demoScan";

const here = path.dirname(fileURLToPath(import.meta.url));
const dist = path.join(here, "../node_modules/cs2parser/dist");
const sha = (f: string) => createHash("sha256").update(readFileSync(path.join(dist, f))).digest("hex");

/** SHA-256 of the cs2parser 3.1.1 files the adapter depends on (npm tarball, lockfile integrity). */
const PINNED_FILES: Record<string, string> = {
  "browser.mjs": "aabfcb24f1ccf283666653d02e43255688d5f6012e335fec1b92379224b56d15",
  "replayKeys-Bg_Q5SFA.mjs": "b7d4780808f9aa0ee29dcbb3e97a1f480526baf721b2e9b12c60ecccf6b1cbb9",
};

describe("cs2parser compatibility contract", () => {
  it("installed version is the pinned one", () => {
    const pkg = JSON.parse(readFileSync(path.join(dist, "../package.json"), "utf8"));
    expect(pkg.version).toBe(CS2PARSER_VERSION);
  });

  it("the files the hooks rely on are byte-identical to the pinned release", () => {
    for (const [f, h] of Object.entries(PINNED_FILES)) expect(`${f}:${sha(f)}`).toBe(`${f}:${h}`);
  });

  it("public exports used by the adapter exist", async () => {
    const api = await loadCs2parser();
    expect(typeof api.DemoReader).toBe("function");
    expect(typeof api.DemoReader.parseHeaderAsync).toBe("function");
    expect(typeof api.EntityMode.gameplayWith).toBe("function");
    expect(typeof new api.SnappyDecoder().uncompress).toBe("function");
  });

  it("the private reader members have the expected shape and the hooks install", async () => {
    const api = await loadCs2parser();
    const r = new api.DemoReader({ entities: api.EntityMode.gameplayWith([]) });
    const seen: string[] = [];
    const h = installReaderHooks(r, { onPacketStart: () => seen.push("p"), onEntitySlot: (id) => seen.push(`e${id}`) });
    h.start();
    void r._listenerEpoch;
    r.entities[3] = { className: "X" };
    expect(seen).toEqual(["p", "e3"]);
    expect(h.slots[3]).toEqual({ className: "X" });
  });

  it("an incompatible reader is refused (fail closed)", () => {
    expect(() => installReaderHooks({ entities: [] }, { onPacketStart() {}, onEntitySlot() {} })).toThrow(Cs2parserIncompatible);
    expect(() => installReaderHooks({ _listenerEpoch: 0, entities: {} }, { onPacketStart() {}, onEntitySlot() {} })).toThrow(Cs2parserIncompatible);
  });

  // The adapter's own CSVCMsg_FlattenedSerializer decoder must equal cs2parser's generated one on a
  // real demo (the internal chunk is imported only here, as the reference).
  const demo = process.env["DEMO"] ?? "/tmp/l3/test60.dem";
  const required = process.env["CI"] === "true";
  it.runIf(existsSync(demo) || required)("serializer decoder equals cs2parser's on the public demo", async () => {
    const api = await loadCs2parser();
    const snappy = new api.SnappyDecoder();
    const scan = scanDemo(new Uint8Array(readFileSync(demo)), (b) => snappy.uncompress(b).slice());
    expect(scan.sendTablesData).not.toBeNull();
    const b = scan.sendTablesData!;
    let p = 0;
    let len = 0;
    for (let s = 0; ; s += 7) {
      const x = b[p++]!;
      len |= (x & 0x7f) << s;
      if (!(x & 0x80)) break;
    }
    const bytes = b.subarray(p, p + len);
    const ref = (await import(path.join(dist, "entityParser-CRY9Z89M.mjs"))).p.decode(bytes);
    const mine = decodeFlattenedSerializer(bytes);
    expect(mine.symbols).toEqual(ref.symbols);
    expect(mine.serializers).toEqual(ref.serializers.map((s: Record<string, unknown>) => ({ serializer_name_sym: s.serializer_name_sym, serializer_version: s.serializer_version, fields_index: s.fields_index })));
    const pick = (f: Record<string, unknown>) => {
      const o: Record<string, unknown> = {};
      for (const k of ["var_type_sym", "var_name_sym", "field_serializer_name_sym", "send_node_sym"]) if (f[k] !== undefined) o[k] = f[k];
      return o;
    };
    expect(mine.fields).toEqual(ref.fields.map(pick));
    expect(mine.fields.length).toBeGreaterThan(1000);
  });
});
