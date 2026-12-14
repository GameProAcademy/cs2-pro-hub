/**
 * Lab 5.2 — compatibility layer: the ONLY module that knows cs2parser's internals.
 *
 * Lab 5.1 imported two hashed chunk files of cs2parser 3.1.1 by name (`replayKeys-Bg_Q5SFA.mjs`
 * for snappy, `entityParser-CRY9Z89M.mjs` for the serializer protobuf) and touched two private
 * members of the reader (`_listenerEpoch`, `entities`) from the adapter. Now:
 * - snappy comes from the PUBLIC `cs2parser/browser` export `SnappyDecoder` (same in Node and
 *   in the browser);
 * - CSVCMsg_FlattenedSerializer is decoded here (decodeFlattenedSerializer, proto field numbers of
 *   netmessages.proto), so no chunk file is imported any more;
 * - the two private hooks that remain (packet start, entity slots) are installed by
 *   installReaderHooks(), which first checks that the members exist with the expected shape and
 *   throws `Cs2parserIncompatible` otherwise (fail closed, never a silent partial run);
 * - the version is pinned (CS2PARSER_VERSION) and the adapter's integrity counters (packets and
 *   messages seen by the hooks = demo scan) still guard every run at runtime.
 * An update of cs2parser therefore fails here (tests/cs2parserCompat.test.ts) or at the
 * integrity check, never silently; the procedure is in PARSER_LAB_5_2_ADAPTER_CONTRACT.md.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

export const CS2PARSER_VERSION = "3.1.1";

export class Cs2parserIncompatible extends Error {
  constructor(detail: string) {
    super(`cs2parser incompatible with the adapter (pinned ${CS2PARSER_VERSION}): ${detail}`);
    this.name = "Cs2parserIncompatible";
  }
}

export interface Cs2parserApi {
  DemoReader: Any;
  EntityMode: { gameplayWith(classes: string[]): Any };
  SnappyDecoder: new () => { uncompress(b: Uint8Array): Uint8Array };
}

/** Public API of cs2parser (browser entry, also valid in Node). */
export async function loadCs2parser(): Promise<Cs2parserApi> {
  const mod: Any = await import("cs2parser/browser");
  for (const k of ["DemoReader", "EntityMode", "SnappyDecoder"])
    if (!mod[k]) throw new Cs2parserIncompatible(`export ${k} missing`);
  if (typeof mod.EntityMode.gameplayWith !== "function") throw new Cs2parserIncompatible("EntityMode.gameplayWith missing");
  return mod as Cs2parserApi;
}

// ------------------------------------------------------------------ protobuf (serializer message)

class PbReader {
  pos = 0;
  constructor(private readonly b: Uint8Array, readonly end = b.length) {}
  varint(): number {
    let r = 0;
    let s = 0;
    for (;;) {
      if (this.pos >= this.end) throw new Error("protobuf: truncated varint");
      const x = this.b[this.pos++]!;
      if (s < 28) r |= (x & 0x7f) << s;
      else r += (x & 0x7f) * 2 ** s;
      if (!(x & 0x80)) break;
      s += 7;
      if (s > 63) throw new Error("protobuf: varint too long");
    }
    return r;
  }
  /** int32 as protobuf encodes it (negative values are 10-byte varints) */
  int32(): number {
    return this.varint() | 0;
  }
  sub(): PbReader {
    const len = this.varint();
    if (this.pos + len > this.end) throw new Error("protobuf: truncated field");
    const r = new PbReader(this.b, this.pos + len);
    r.pos = this.pos;
    this.pos += len;
    return r;
  }
  string(): string {
    const r = this.sub();
    return new TextDecoder().decode(this.b.subarray(r.pos, r.end));
  }
  skip(wire: number) {
    if (wire === 0) this.varint();
    else if (wire === 1) this.pos += 8;
    else if (wire === 2) this.sub();
    else if (wire === 5) this.pos += 4;
    else throw new Error(`protobuf: unsupported wire type ${wire}`);
  }
}

export interface FlattenedSerializer {
  serializers: { serializer_name_sym?: number; serializer_version?: number; fields_index: number[] }[];
  symbols: string[];
  fields: { var_type_sym?: number; var_name_sym?: number; field_serializer_name_sym?: number; send_node_sym?: number }[];
}

/** CSVCMsg_FlattenedSerializer (only the members the name map reads). */
export function decodeFlattenedSerializer(bytes: Uint8Array): FlattenedSerializer {
  const out: FlattenedSerializer = { serializers: [], symbols: [], fields: [] };
  const r = new PbReader(bytes);
  while (r.pos < r.end) {
    const tag = r.varint();
    const no = tag >>> 3;
    const wire = tag & 7;
    if (no === 1 && wire === 2) {
      const m = r.sub();
      const s: FlattenedSerializer["serializers"][number] = { fields_index: [] };
      while (m.pos < m.end) {
        const t = m.varint();
        if (t === 8) s.serializer_name_sym = m.int32();
        else if (t === 16) s.serializer_version = m.int32();
        else if (t === 24) s.fields_index.push(m.int32());
        else if (t === 26) {
          const p = m.sub();
          while (p.pos < p.end) s.fields_index.push(p.int32());
        } else m.skip(t & 7);
      }
      out.serializers.push(s);
    } else if (no === 2 && wire === 2) out.symbols.push(r.string());
    else if (no === 3 && wire === 2) {
      const m = r.sub();
      const f: FlattenedSerializer["fields"][number] = {};
      while (m.pos < m.end) {
        const t = m.varint();
        if (t === 8) f.var_type_sym = m.int32();
        else if (t === 16) f.var_name_sym = m.int32();
        else if (t === 56) f.field_serializer_name_sym = m.int32();
        else if (t === 72) f.send_node_sym = m.int32();
        else m.skip(t & 7);
      }
      out.fields.push(f);
    } else r.skip(wire);
  }
  return out;
}

// ------------------------------------------------------------------ private reader hooks

export interface ReaderHooks {
  /** called synchronously at the start of every packet (before its messages) */
  onPacketStart(): void;
  /** every write to an entity slot (create, replace, delete = undefined) */
  onEntitySlot(id: number, value: Any, prev: Any): void;
}

/**
 * Installs the two hooks on a DemoReader created by the caller (before parseDemo).
 * Shape checks first: `_listenerEpoch` must be an own number property and `entities` an array.
 */
export function installReaderHooks(reader: Any, hooks: ReaderHooks): { start(): void; slots: Any[] } {
  const d = Object.getOwnPropertyDescriptor(reader, "_listenerEpoch");
  if (!d || !("value" in d) || typeof d.value !== "number") throw new Cs2parserIncompatible("reader._listenerEpoch is not an own number property");
  if (!Array.isArray(reader.entities)) throw new Cs2parserIncompatible("reader.entities is not an array");
  const slots: Any[] = [];
  reader.entities = new Proxy(slots, {
    set(target, key, value) {
      if (typeof key === "string" && /^\d+$/.test(key)) hooks.onEntitySlot(Number(key), value, (target as Any)[key]);
      (target as Any)[key] = value;
      return true;
    },
  });
  let epoch = d.value as number;
  let started = false;
  Object.defineProperty(reader, "_listenerEpoch", {
    configurable: true,
    get() {
      if (started) hooks.onPacketStart();
      return epoch;
    },
    set(v) {
      epoch = v;
    },
  });
  return {
    start() {
      started = true;
    },
    slots,
  };
}

/** Read-only members of the reader the adapter reads after parsing starts (shape-checked). */
export function readerPropTables(reader: Any): { propIdToName: Record<string, string>; propIdToInfo: Record<string, Any>; propIdToDecoder: Record<string, Any> } | null {
  if (!reader.propIdToName) return null;
  if (typeof reader.propIdToName !== "object" || typeof reader.propIdToInfo !== "object")
    throw new Cs2parserIncompatible("reader.propIdToName / propIdToInfo have an unexpected shape");
  return reader;
}
