/**
 * Lab 5.1 — cs2parser 3.1.1 → demoparser2-compatible bridge (EXPERIMENTAL, laboratory only).
 *
 * The official parser (services/cs2-demo-parser, untouched) runs in Pyodide and calls the
 * demoparser2 shim, which asks the host `gpBridge.call(method, argsJson)` for JSON frames
 * (scripts/client-parser/p3_official_frames.rs). This module answers those calls from ONE
 * cs2parser pass over the demo instead of one demoparser2 WASM pass per call.
 *
 * Contract: every answer must be the frame demoparser2 0.42.2 gives for the same call. The
 * semantics are ported from the demoparser2 source (see demoparser2Semantics.ts and the
 * comments below, which cite the Rust function each rule comes from). A call the adapter does
 * not reproduce answers {"error", "errorKind": "error"} — it never guesses. Equivalence is
 * decided outside this module (golden frame diff + compare.py on the official output).
 *
 * Timing model. demoparser2 handles the messages of a packet in wire order and collects tick
 * rows right after each svc_PacketEntities. cs2parser applies all PacketEntities of a packet
 * at the end of the packet and emits the packet's game events later, from a queue. The adapter
 * therefore (1) scans the wire order itself (demoScan.ts), (2) is told synchronously when each
 * packet starts — the only synchronous per-packet hook cs2parser 3.1.1 offers is its read of
 * `reader._listenerEpoch` at the top of `parsePacket` — and (3) watches entity slot creation and
 * deletion through a Proxy over `reader.entities`, which cs2parser writes directly. At each packet
 * boundary the entity state is the state after the previous packet; that is where tick rows are
 * collected and where event snapshots are taken. These hooks depend on cs2parser internals of the
 * pinned version 3.1.1; the adapter verifies the hook counts against the scan and fails if they
 * disagree.
 */
import { F64NullCol, I32Col, InternCol, Timeline } from "./columns";
import { decodeFlattenedSerializer, installReaderHooks, loadCs2parser } from "./cs2parserCompat";
import WEAPINDICIES from "./weapindicies.json";
import { ColumnBuilder, columnarToJson, encodeGpf1Columnar, type ColumnarFrame, type Kind } from "./columnar";
import { scanDemo, type DemoScan, type Occurrence } from "./demoScan";
import { buildNameMap, type NameMap } from "./dp2Names";
import { encodeGpb1, encodeGpe1, encodeGpf1, type JsonFrame } from "./gpf1";
import {
  coordFromCell,
  convertWeaponPrefix,
  ENTITIES_FIRST_EVENTS,
  entityHandleIndex,
  FRIENDLY_PATH,
  HIT_GROUP,
  INTERNAL_EVENT_FIELDS,
  PROP_KIND,
  PROP_ORDER,
  REMOVED_EVENTS,
  CUSTOM_ORDER,
  realName,
  ROUND_WIN_REASON,
  ROUND_WIN_REASON_TO_WINNER,
  shouldEmitPropToListen,
} from "./demoparser2Semantics";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
type Cell = unknown;
interface Frame {
  columns: string[];
  kinds: string[];
  data: Cell[][];
  emptyList: boolean;
}
interface Field {
  name: string;
  kind: string | null; // null = missing (None)
  value: Cell;
}
interface PlayerMeta {
  name: string | null;
  teamNum: number | null;
  pawn: number;
  steamid: string | null; // decimal u64, null = None
  controller: number;
}

const WEAPON_NAMES: Record<string, string> = WEAPINDICIES as Record<string, string>;

/** demoparser2 names drop the embedded-struct member segments cs2parser keeps (m_skeletonInstance…). */
export function demoparser2Name(cs2parserName: string): string {
  const s = cs2parserName.split(".");
  const out = [s[0]!];
  for (let i = 1; i < s.length; i++) if (i === s.length - 1 || !s[i]!.startsWith("m_")) out.push(s[i]!);
  return out.join(".");
}

function f32(v: unknown): number | null {
  return typeof v === "number" ? Math.fround(v) : null;
}
function u64Text(v: unknown): string | null {
  if (typeof v === "bigint") return v.toString();
  if (typeof v === "string" && /^\d+$/.test(v)) return v;
  if (typeof v === "number" && Number.isSafeInteger(v) && v >= 0) return String(v);
  return null;
}
function jsonCell(v: Cell): Cell {
  if (typeof v === "number" && !Number.isFinite(v)) return { $f: Number.isNaN(v) ? "nan" : v > 0 ? "inf" : "-inf" };
  return v;
}
function norm(v: Cell): Cell {
  if (typeof v === "bigint") return v.toString();
  if (v && typeof v === "object" && !Array.isArray(v) && "x" in (v as Any)) {
    const o = v as Any;
    return "z" in o ? [o.x, o.y, o.z] : [o.x, o.y];
  }
  return v;
}

/**
 * m_angEyeAngles uses the "qangle_precise" encoder: 20-bit components. Both parsers read the
 * same integer k; demoparser2 (second_pass/decoder.rs read_bit_coord_pres) computes
 * `k as f32 * 360.0 / (1 << 20) as f32 - 180.0` in f32, cs2parser computes k * 360 / 2^20 - 180
 * in f64 (exact). k is recovered exactly from the cs2parser value and the f32 formula is
 * re-applied. A value that is not on the 20-bit grid is refused.
 */
export function qanglePresF32(v: number): number {
  const k = (v + 180) * 1048576 / 360;
  if (v === 0) return 0; // component absent from the update: both parsers leave 0.0
  if (!Number.isInteger(k) || k < 0 || k >= 1048576) throw new Error(`adapter: eye angle ${v} is not a 20-bit qangle_precise value`);
  const f = Math.fround;
  return f(f(f(f(k) * 360) / 1048576) - 180);
}

/**
 * Quantized float (second_pass/decoder.rs QuantalizedFloat::decode). Both parsers read the same
 * `bits`; demoparser2 computes `low + (high - low) * bits as f32 * dec_mul` in f32, cs2parser
 * computes the same expression in f64 (entityParser decodeQfloat). `bits` is recovered exactly
 * (the cs2parser expression is re-evaluated and must give back the same number) and the f32
 * expression is applied. The flag shortcuts return low/high/0 as f32 in demoparser2.
 */
export function qfloatF32(v: number, qf: { low: number; high: number; dec_mul: number; bit_count: number }): number {
  const f = Math.fround;
  if (v === qf.low || v === qf.high || v === 0) return f(v);
  const bits = Math.round((v - qf.low) / ((qf.high - qf.low) * qf.dec_mul));
  if (qf.low + (qf.high - qf.low) * bits * qf.dec_mul !== v || bits < 0 || bits >= 2 ** qf.bit_count)
    throw new Error(`adapter: quantized float ${v} not reproducible`);
  return f(f(qf.low) + f(f(f(f(qf.high) - f(qf.low)) * f(bits)) * f(qf.dec_mul)));
}

/** entities.rs check_entity_type: which created entities enter `projectiles`. */
function isProjectileClass(name: string): boolean {
  if (name === "CCSPlayerController" || name === "CCSGameRulesProxy" || name === "CCSTeam" || name === "CC4") return false;
  return (name.includes("Projectile") || name.includes("Grenade") || name.includes("Flash")) && !name.includes("Player");
}
/** prop_controller.rs is_grenade_or_weapon (prefix stripped from these classes' prop names). */
const gwCache = new Map<string, boolean>();
function isGrenadeOrWeaponClass(cls: string): boolean {
  let v = gwCache.get(cls);
  if (v === undefined) gwCache.set(cls, (v = isGrenadeOrWeaponClassUncached(cls)));
  return v;
}
function isGrenadeOrWeaponClassUncached(cls: string): boolean {
  const weapon =
    ((cls.includes("Weapon") || cls.includes("AK")) && !cls.includes("Player")) ||
    cls.includes("Knife") || cls.includes("CDEagle") || cls.includes("C4") || cls.includes("Molo") ||
    cls.includes("Inc") || cls.includes("Infer");
  const proj = (cls.includes("Projectile") || cls.includes("Grenade") || cls.includes("Flash")) && !cls.includes("Player");
  return weapon || proj;
}

export interface AdapterStats {
  passMs: number;
  scanMs: number;
  packets: number;
  collections: number;
  events: number;
  rowsStored: number;
  grenadeRows: number;
  snapshots: number;
  perf: Record<string, number>;
  unsupported: string[];
  integrity: Record<string, unknown>;
}

interface Snapshot {
  players: PlayerMeta[]; // BTreeMap order (pawn id)
  xyz: Map<number, (number | null)[]>; // pawn -> X,Y,Z (null = None)
  gamePhase: Cell;
  totalRounds: Cell;
  owners: Map<number, number>; // entity id -> owner entity (m_nOwnerId handle index)
}

interface EventRow {
  name: string;
  tick: number;
  fields: Field[];
  refs: { prefix: string; entity: number | null; snap: Snapshot }[];
  gamePhase: Field;
  /** raw game event: find_extra adds `tick`, drops internal fields, maps hitgroup */
  raw: boolean;
  /** find_non_player_props() is appended (Rules/Team/GameTime "other" props) */
  nonPlayer: boolean;
  /** demoparser2 push order: packet * 1e5 + wire position (wrong-order events: end of packet) */
  seq: number;
}
const LIST_EVERY = 32;
const RAW = Symbol("cs2pro.rawProperties");
/** The entity's properties without the observation Proxy. */
const P = (e: Any): Any => e[RAW] ?? e.properties;
const VER = Symbol("cs2pro.ver");
/** dirty-tracking version of an instrumented entity (NaN = not instrumented: never "unchanged") */
const V = (e: Any): number => (e ? (e[VER] ?? NaN) : -1);
const SEQ = (packet: number, msgIndex: number) => packet * 1e5 + msgIndex;
const phaseField = (v: Cell): Field => ({ name: "game_phase", kind: v === undefined ? null : "i32", value: v ?? null });

interface PlanEntry {
  prop: string;
  kind: "pawn" | "ctrl" | "rules" | "team" | "custom";
  key?: string;
}
interface Plan {
  player: PlanEntry[];
  rules: PlanEntry[];
  team: PlanEntry[];
  index: Map<string, { where: "player" | "rules" | "team"; j: number }>;
}
/** norm() for the values cs2parser stores (bigint and vector objects). */
function nv(v: Cell): Cell {
  if (v === undefined || typeof v === "number" || typeof v === "string" || typeof v === "boolean") return v;
  return norm(v);
}
const ALL_PROPS = [...new Set([...PROP_ORDER, ...Object.keys(FRIENDLY_PATH), ...CUSTOM_ORDER, "active_weapon_ammo", "total_ammo_left"])];

/** Index of cs2parser property names by class and demoparser2 name. */
class KeyIndex {
  private byClass = new Map<string, Map<string, string>>();
  conflicts: string[] = [];
  /** Sub-fields of a vector of structs (cs2parser `containerKey` + `subKey`) are left out: in
   *  demoparser2 (prop_controller.rs traverse_fields, Field::Vector) those fields end up with the
   *  id of `<parent>.<ElemSerializer>.<field>`, not of the plain `<parent>.<field>` name. */
  /**
   * First position of each demoparser2 prop name in the serializer traversal (prop_controller.rs
   * insert_propinfo runs on the first handle_prop of a name). Vector-of-struct element fields are
   * first handled as `<parent>.<field>` (traverse_fields, Field::Vector), which is why, e.g.,
   * `…ActionTrackingServices.m_iDamage` comes before `m_iEnemy5Ks`. Weapon/grenade names are
   * stripped of their class. HYPOTHESIS verified on the goldens: cs2parser prop ids follow the
   * same traversal order.
   */
  firstIndex = new Map<string, number>();
  build(propIdToName: Any, propIdToInfo: Any) {
    let pos = 0;
    for (const [id, n] of Object.entries(propIdToName ?? {}).sort((a, b) => Number(a[0]) - Number(b[0]))) {
      if (typeof n !== "string") continue;
      const info = propIdToInfo?.[id];
      const cls0 = n.slice(0, n.indexOf("."));
      let orderName: string;
      if (info?.subKey !== undefined) {
        const parent = demoparser2Name(String(info.containerKey)).split(".").slice(0, -1).join(".");
        orderName = `${parent}.${info.subKey}`;
      } else orderName = demoparser2Name(n);
      if (isGrenadeOrWeaponClass(cls0)) orderName = orderName.slice(cls0.length + 1);
      if (!this.firstIndex.has(orderName)) this.firstIndex.set(orderName, pos);
      pos++;
      if (info?.subKey !== undefined) continue;
      const cls = n.slice(0, n.indexOf("."));
      let m = this.byClass.get(cls);
      if (!m) this.byClass.set(cls, (m = new Map()));
      const d = demoparser2Name(n);
      const prev = m.get(d);
      if (prev !== undefined && prev !== n) this.conflicts.push(`${d} <= ${prev} | ${n}`);
      else m.set(d, n);
    }
  }
  /** cs2parser key for a demoparser2 full name (class-prefixed), or undefined. */
  key(cls: string, dp2Full: string): string | undefined {
    return this.byClass.get(cls)?.get(dp2Full);
  }
  /** Weapon/grenade props: demoparser2 strips the class, so match `<cls>.<rest>`. */
  private weaponKeys = new Map<string, Map<string, string | undefined>>();
  weaponKey(cls: string, rest: string): string | undefined {
    // memoized (hot path: every weapon read of every collection); same lookup as before
    let m = this.weaponKeys.get(cls);
    if (!m) this.weaponKeys.set(cls, (m = new Map()));
    if (m.has(rest)) return m.get(rest);
    const k = this.byClass.get(cls)?.get(`${cls}.${rest}`);
    if (this.byClass.size > 0) m.set(rest, k);
    return k;
  }
  get size() {
    return this.byClass.size;
  }
  private idByName = new Map<string, string>();
  private decoders = new Map<string, Any>();
  decoder(name: string, r: Any): Any {
    if (this.decoders.has(name)) return this.decoders.get(name);
    if (this.idByName.size === 0) for (const [id, n] of Object.entries(r.propIdToName ?? {})) this.idByName.set(n as string, id);
    const id = this.idByName.get(name);
    const d = id === undefined ? undefined : r.propIdToDecoder?.[id];
    this.decoders.set(name, d);
    return d;
  }
}

export class Store {
  scan!: DemoScan;
  header: Any;
  keys = new KeyIndex();
  // tick collections (one per non-full PacketEntities)
  colTick = new I32Col(1024);
  colNetTick = new I32Col(1024);
  /** player keys per collection, BTreeMap (pawn) order, for each second-pass mode (interned sets) */
  presentSingle = new I32Col(1024);
  presentChunk = new I32Col(1024);
  presentSets: string[][] = [];
  private presentIds = new Map<string, number>();
  /** PlayerMeta objects are replaced (never mutated) when a player changes: key memoized per object */
  private metaKeys = new WeakMap<PlayerMeta, string>();
  metaKey(m: PlayerMeta): string {
    let k = this.metaKeys.get(m);
    if (k === undefined) this.metaKeys.set(m, (k = `${m.steamid ?? "0"}|${m.pawn}|${m.controller}|${m.name}`));
    return k;
  }
  /** same players (same objects, same order) as the previous collection of this mode: same id */
  private lastPresent: [PlayerMeta[] | null, PlayerMeta[] | null] = [null, null];
  private lastPresentId: [number, number] = [-1, -1];
  private presentIdOf(metas: PlayerMeta[], mode: 0 | 1): number {
    const prev = this.lastPresent[mode];
    if (prev && prev.length === metas.length && prev.every((m, i) => m === metas[i])) return this.lastPresentId[mode];
    const id = this.presentId(metas.map((m) => this.metaKey(m)));
    this.lastPresent[mode] = metas;
    this.lastPresentId[mode] = id;
    return id;
  }
  private presentId(keys: string[]): number {
    const j = keys.join("\u0001");
    let id = this.presentIds.get(j);
    if (id === undefined) {
      id = this.presentSets.length;
      this.presentIds.set(j, id);
      this.presentSets.push(keys);
    }
    return id;
  }
  colChunk = new I32Col(1024);
  keySteamid = new Map<string, string>();
  timelines = new Map<string, Timeline[]>(); // player key -> plan.player index -> timeline
  names = new Map<string, Timeline>();
  changeCount = 0;
  /** time spent by the adapter inside cs2parser's parse, per step (ms) */
  perf: Record<string, number> = {};
  private t(k: string, t0: number) {
    this.perf[k] = (this.perf[k] ?? 0) + performance.now() - t0;
  }
  grenades = {
    tick: new I32Col(1024), entity: new I32Col(1024), type: new InternCol<string>(), x: new F64NullCol(),
    y: new F64NullCol(), z: new F64NullCol(), steamid: new InternCol<string>(), name: new InternCol<string>(),
  };
  /**
   * Lab 5.2 memory: after the pass, keep only what the official calls read (timelines, columns,
   * events with their snapshots, header, player metadata, the schema order). The prop-key index
   * (with cs2parser's decoders), the name map, the reader, the entity slots and the per-pass
   * memos are dropped: on ancient329 the key index alone retained 116 MiB and the name map 41 MiB
   * (tools/heapBreakdown.ts).
   */
  releaseAfterPass() {
    const firstIndex = this.keys.firstIndex;
    const conflicts = this.keys.conflicts;
    this.keys = { firstIndex, conflicts } as unknown as KeyIndex;
    this.nameMap = null;
    this.r = null;
    this.rawEntities = [];
    this.playerState = new Map();
    this.rulesLog = [];
    this.newKeys = [];
    this.seenRawNames = new Set();
    this.pendingByClass = new Map();
    this.remainingSub = new Map();
    this.reserveLast = new WeakMap();
    this.proxyOf = new WeakMap();
    this.rawOf = new WeakMap();
  }
  /** Release slack capacity of every typed column once the pass is over. */
  shrinkColumns() {
    for (const c of [this.colTick, this.colNetTick, this.colChunk, this.presentSingle, this.presentChunk]) c.shrink();
    for (const c of Object.values(this.grenades)) c.shrink();
    for (const tl of this.timelines.values()) for (const t of tl) t.shrink();
    for (const t of this.names.values()) t.shrink();
    for (const t of this.rulesTL) t.shrink();
    for (const tl of this.teamTL.values()) for (const t of tl) t.shrink();
  }
  events: EventRow[] = [];
  eventNames = new Set<string>();
  updatedFields = new Set<string>();
  players = new Map<number, PlayerMeta>();
  finalPlayers: PlayerMeta[] = [];
  playerMd: { steamid: string | null; name: string | null; team: number | null }[] = [];
  projectiles = new Set<number>();
  unsupported = new Set<string>();
  integrity: Record<string, unknown> = {};
  snapshots = new Map<number, Snapshot>();
  snapshotCount = 0;
  incomplete: string | null = null;
  r: Any;
  private rawEntities: Any[] = [];
  private seenRawNames = new Set<string>();
  nameMap: NameMap | null = null;
  extraClasses: string[] = [];
  unmappedKeys = new Set<string>();
  ambiguousVectorKeys = new Set<string>();
  private listName(dp2FullName: string) {
    if (shouldEmitPropToListen(dp2FullName)) this.updatedFields.add(convertWeaponPrefix(dp2FullName));
  }
  /**
   * Container keys whose element writes are still to be listed, by class. A container key is
   * dropped once every element field of it has been listed (or, for a vector of values, once one
   * element write was seen).
   */
  private pendingByClass = new Map<string, Set<string>>();
  private remainingSub = new Map<string, Set<string>>();
  private addPending(key: string) {
    const cls = key.slice(0, key.indexOf("."));
    let set = this.pendingByClass.get(cls);
    if (!set) this.pendingByClass.set(cls, (set = new Set()));
    set.add(key);
  }
  listWrittenFields(rescanContainers = true) {
    const nm = this.nameMap;
    if (!nm) return;
    if (this.remainingSub.size === 0 && nm.sub.size > 0) {
      for (const id of nm.sub.keys()) {
        const [k, sk] = id.split("\u0000") as [string, string];
        let r = this.remainingSub.get(k);
        if (!r) this.remainingSub.set(k, (r = new Set()));
        r.add(sk);
      }
    }
    const keys = this.newKeys;
    this.newKeys = [];
    for (const { raw, key } of keys) {
      if (this.seenRawNames.has(key)) continue;
      this.seenRawNames.add(key);
      const plain = nm.plain.get(key);
      if (plain !== undefined && !nm.vectorsOfValues.has(key)) {
        this.listName(plain);
        continue;
      }
      const v = raw[key];
      if (plain !== undefined || Array.isArray(v) || ArrayBuffer.isView(v)) this.addPending(key);
      else this.unmappedKeys.add(key);
    }
    if (!rescanContainers || this.pendingByClass.size === 0) return;
    for (const e of this.rawEntities) {
      if (!e) continue;
      const pend = this.pendingByClass.get(e.className);
      if (!pend || pend.size === 0) continue;
      const raw = P(e);
      for (const key of [...pend]) {
        const v = raw[key] as Any;
        if (!v || typeof v.length !== "number") continue;
        const plain = nm.plain.get(key);
        if (plain !== undefined) {
          for (let i = 0; i < v.length; i++)
            if (v[i] !== undefined) {
              this.listName(plain);
              pend.delete(key);
              break;
            }
          continue;
        }
        const remaining = this.remainingSub.get(key);
        for (const el of v) {
          if (!el || typeof el !== "object") continue;
          for (const sk of Object.keys(el)) {
            const id = `${key}\u0000${sk}`;
            if (this.seenRawNames.has(id)) continue;
            this.seenRawNames.add(id);
            remaining?.delete(sk);
            const name = nm.sub.get(id);
            if (name === undefined) this.unmappedKeys.add(`${key}[].${sk}`);
            else this.listName(name);
          }
        }
        if (!remaining || remaining.size === 0) pend.delete(key);
      }
    }
  }


  constructor(header: Any) {
    this.header = header;
  }

  // ------------------------------------------------------------ entity access
  ent(id: number): Any {
    return id >= 0 ? this.rawEntities[id] : undefined;
  }
  private rulesProps(): Any {
    for (const e of this.rawEntities) if (e && e.className === "CCSGameRulesProxy") return e.properties;
    return undefined;
  }
  private read(e: Any, dp2Full: string): Cell {
    if (!e) return undefined;
    const k = this.keys.key(e.className, dp2Full);
    if (k === undefined) return undefined;
    const v = P(e)?.[k];
    return v === undefined ? undefined : norm(v);
  }
  /** A float weapon/grenade prop with demoparser2's f32 decoding (quantized floats re-derived). */
  private readWeaponF32(e: Any, rest: string): Cell {
    if (!e) return undefined;
    const k = this.keys.weaponKey(e.className, rest);
    if (k === undefined) return undefined;
    const v = P(e)?.[k];
    if (typeof v !== "number") return v;
    const dec = this.keys.decoder(k, this.r);
    if (dec && typeof dec === "object" && dec.decoder && typeof dec.decoder.bit_count === "number" && !dec.decoder.no_scale)
      return qfloatF32(v, dec.decoder);
    return Math.fround(v);
  }
  private readWeapon(e: Any, rest: string): Cell {
    if (!e) return undefined;
    const k = this.keys.weaponKey(e.className, rest);
    if (k === undefined) return undefined;
    const v = P(e)?.[k];
    return v === undefined ? undefined : norm(v);
  }

  /** entities.rs/game_events.rs handle_player_connect, from the controllers' current state. */
  refreshPlayers() {
    this.refreshMap(this.players);
    this.refreshMap(this.chunkPlayers);
  }
  controllerIds = new Set<number>();
  rulesTeamIds = new Set<number>();
  /** per players map: controller id -> what the last pass concluded for an unchanged controller */
  private refreshMemo = new WeakMap<Map<number, PlayerMeta>, Map<number, { e: Any; ver: number; meta: PlayerMeta | null; pawn: number }>>();
  dirtyStats = { refreshSkipped: 0, refreshRead: 0, playerSkipped: 0, playerRead: 0 };
  private refreshMap(players: Map<number, PlayerMeta>) {
    const ents = this.rawEntities;
    let memo = this.refreshMemo.get(players);
    if (!memo) this.refreshMemo.set(players, (memo = new Map()));
    for (const id of [...this.controllerIds].sort((a, b) => a - b)) {
      const e = ents[id];
      if (!e || e.className !== "CCSPlayerController") continue;
      // unchanged controller (same object, same version) and the map still holds what it led to
      const m = memo.get(id);
      const ver = V(e);
      if (m && m.e === e && m.ver === ver && (m.meta === null || players.get(m.pawn) === m.meta)) {
        this.dirtyStats.refreshSkipped++;
        continue;
      }
      this.dirtyStats.refreshRead++;
      memo.set(id, { e, ver, meta: null, pawn: -1 });
      const team = this.read(e, "CCSPlayerController.m_iTeamNum");
      const name = this.read(e, "CCSPlayerController.m_iszPlayerName");
      const steamRaw = this.read(e, "CCSPlayerController.m_steamID");
      const pawnHandle = this.read(e, "CCSPlayerController.m_hPlayerPawn");
      if (typeof pawnHandle !== "number") continue;
      const pawn = entityHandleIndex(pawnHandle);
      const steamid = steamRaw === undefined ? null : u64Text(steamRaw);
      const teamNum = typeof team === "number" ? team : null;
      if (pawn === -1 || steamid === "0" || teamNum === 1) continue;
      const cur = players.get(pawn);
      if (cur && cur.steamid === steamid && cur.name === (typeof name === "string" ? name : null) && cur.teamNum === teamNum && cur.controller === id) {
        memo.set(id, { e, ver, meta: cur, pawn });
        continue;
      }
      // should_remove: first entry (BTreeMap order) with the same steamid
      const sorted = [...players.keys()].sort((a, b) => a - b);
      for (const k of sorted) {
        if (players.get(k)!.steamid === steamid) {
          players.delete(k);
          break;
        }
      }
      const meta: PlayerMeta = { name: typeof name === "string" ? name : null, teamNum, pawn, steamid, controller: id };
      players.set(pawn, meta);
      memo.set(id, { e, ver, meta, pawn });
    }
  }
  sortedPlayers(players: Map<number, PlayerMeta> = this.players): PlayerMeta[] {
    return [...players.values()].sort((a, b) => a.pawn - b.pawn);
  }

  /**
   * demoparser2 runs a second pass in one of two modes (parse_demo.rs): single-threaded when a
   * wanted player prop is in NON_MULTITHREADABLE_PROPS, otherwise "multi-threaded": one fresh
   * SecondPassParser per DEM_FullPacket, whose state starts from that full packet (entities parsed
   * from the snapshot, `players`, `projectiles` and the velocity history empty) and which stops at
   * the next full packet. The adapter keeps the single-threaded entity state (full packets frozen,
   * see beginFull) and, alongside it, the per-chunk structures of the multi-threaded mode.
   */
  chunkPlayers = new Map<number, PlayerMeta>();
  chunkProjectiles = new Set<number>();
  chunkIndex = 0;

  /** collect_data.rs collect_cell_coordinate_player */
  private playerXYZ(pawnEnt: Any): (number | null)[] {
    return ["X", "Y", "Z"].map((ax) => {
      const c = coordFromCell(
        this.read(pawnEnt, `CCSPlayerPawn.CBodyComponentBaseAnimGraph.m_cell${ax}`),
        this.read(pawnEnt, `CCSPlayerPawn.CBodyComponentBaseAnimGraph.m_vec${ax}`),
      );
      return c;
    });
  }

  /** collect_data.rs find_prop for one player and one official property; undefined = None. */
  propValue(name: string, meta: PlayerMeta, xyz: (number | null)[]): Cell {
    const pawn = this.ent(meta.pawn);
    switch (name) {
      case "X":
        return xyz[0] ?? undefined;
      case "Y":
        return xyz[1] ?? undefined;
      case "Z":
        return xyz[2] ?? undefined;
      case "pitch":
      case "yaw": {
        const a = this.read(pawn, "CCSPlayerPawn.m_angEyeAngles");
        if (!Array.isArray(a)) return undefined;
        const v = a[name === "pitch" ? 0 : 1];
        return typeof v === "number" ? qanglePresF32(v) : undefined;
      }
      case "is_alive": {
        const v = this.read(pawn, "CCSPlayerPawn.m_lifeState");
        return v === 0;
      }
      case "is_airborne": {
        const v = this.read(pawn, "CCSPlayerPawn.m_hGroundEntity");
        return v === 0xffffff;
      }
      case "stamina":
        return f32(this.read(pawn, "CCSPlayerPawn.CCSPlayer_MovementServices.m_flStamina")) ?? undefined;
      case "active_weapon_name":
      case "active_weapon_ammo":
      case "total_ammo_left": {
        const h = this.read(pawn, "CCSPlayerPawn.CCSPlayer_WeaponServices.m_hActiveWeapon");
        if (typeof h !== "number") return undefined;
        const w = this.ent(entityHandleIndex(h));
        if (!w) return undefined;
        if (name === "active_weapon_name") {
          const def = this.readWeapon(w, "m_iItemDefinitionIndex");
          return typeof def === "number" ? (WEAPON_NAMES[String(def)] ?? undefined) : undefined;
        }
        if (name === "active_weapon_ammo") return this.readWeapon(w, "m_iClip1");
        // demoparser2 gives every element of the fixed array m_pReserveAmmo the same prop id, so
        // the value is the element written last (see trackReserveAmmo).
        const r = this.readWeapon(w, "m_pReserveAmmo") as Any;
        if (r === undefined) return undefined;
        const last = this.reserveLast.get(w)?.last;
        return last === undefined ? undefined : r[last];
      }
      default:
        break;
    }
    const path = FRIENDLY_PATH[name];
    if (!path) {
      this.unsupported.add(`prop:${name}`);
      return undefined;
    }
    if (path.startsWith("CCSGameRulesProxy.")) return this.read(this.cache.rules, path);
    if (path.startsWith("CCSTeam.")) {
      const team = this.read(pawn, "CCSPlayerPawn.m_iTeamNum");
      if (typeof team !== "number" || team < 1 || team > 3) return undefined;
      return this.read(this.cache.teams.get(team), path);
    }
    if (path.startsWith("CCSPlayerController.")) return this.read(this.ent(meta.controller), path);
    return this.read(pawn, path);
  }

  /**
   * Custom events demoparser2 derives from entity field WRITES (game_events.rs listen_for_events +
   * emit_events at the end of the PacketEntities message; never for baseline writes nor in full
   * packets). The rules entity's `properties` object is wrapped in a Proxy that logs every write of
   * the four fields involved, in wire order, so a write of an unchanged value is seen as well.
   * At entity creation cs2parser applies the instance baseline and then the create update to the
   * same object: when a field is written twice in the creation packet, the first write is the
   * baseline one; a single write there is ambiguous (baseline or update) and is counted in
   * `integrity.rulesCreationAmbiguousWrites`.
   */
  rulesLog: { packet: number; field: string; value: Cell; creation: boolean }[] = [];
  rulesCreationAmbiguous = 0;
  private rulesLast: Record<string, Cell> = {};
  /**
   * Every stored entity's `properties` object is wrapped in a Proxy whose `set` trap (1) records the
   * first write of each property key (list_updated_fields is the set of decoded field names) and
   * (2) logs, for the rules entity, every write of the four fields that drive demoparser2's custom
   * events. The adapter itself reads the unwrapped object (RAW).
   */
  private proxyOf = new WeakMap<object, object>();
  private rawOf = new WeakMap<object, object>();
  newKeys: { raw: Any; key: string }[] = [];
  instrumentEntity(entity: Any) {
    if (entity[RAW] !== undefined) return;
    const store = this;
    const RULES_FIELDS: Record<string, string> = {
      "CCSGameRulesProxy.CCSGameRules.m_nRoundEndCount": "endCount",
      "CCSGameRulesProxy.CCSGameRules.m_eRoundWinReason": "reason",
      "CCSGameRulesProxy.CCSGameRules.m_nRoundStartCount": "startCount",
      "CCSGameRulesProxy.CCSGameRules.m_nMatchEndCount": "matchEnd",
    };
    const isRules = entity.className === "CCSGameRulesProxy";
    const creationPacket = this.packetIndex;
    // Lab 5.2 dirty tracking: `ver` changes on ANY access cs2parser makes through the properties
    // Proxy. Scalars are written through `set`; container elements are written in place, but always
    // after cs2parser fetched the container through `get` in the same update (writeToContainer /
    // the update-local fast path / resizeContainer), so a write can never happen without a bump.
    // The adapter itself reads through RAW (no trap), so its reads never bump. Conservative: a read
    // by cs2parser also bumps (only costs a re-read).
    let ver = 0;
    const wrap = (obj: Any): Any => {
      const known = this.proxyOf.get(obj);
      if (known) return known;
      const px = new Proxy(obj, {
        get(t, k) {
          ver++;
          return t[k as string];
        },
        set(t, k, v) {
          ver++;
          if (typeof k === "string") {
            if (!(k in t)) store.newKeys.push({ raw: t, key: k });
            if (isRules && !store.freezeMembership) {
              const f = RULES_FIELDS[demoparser2Name(k)];
              if (f) store.rulesLog.push({ packet: store.packetIndex, field: f, value: norm(v), creation: store.packetIndex === creationPacket });
            }
          }
          t[k] = v;
          return true;
        },
      });
      this.proxyOf.set(obj, px);
      this.rawOf.set(px, obj);
      return px;
    };
    let raw: Any = entity.properties ?? {};
    let px = wrap(raw);
    for (const k of Object.keys(raw)) this.newKeys.push({ raw, key: k });
    Object.defineProperty(entity, "properties", {
      configurable: true,
      enumerable: true,
      get: () => px,
      set: (v: Any) => {
        ver++;
        raw = (this.rawOf.get(v) as Any) ?? v;
        px = wrap(raw);
        for (const k of Object.keys(raw)) this.newKeys.push({ raw, key: k });
      },
    });
    Object.defineProperty(entity, RAW, { configurable: true, enumerable: false, get: () => raw });
    Object.defineProperty(entity, VER, { configurable: true, enumerable: false, get: () => ver });
  }
  private entityCustomEvents(packet: number, p: { tick: number; peMsgIndex: number[] }) {
    const writes = this.rulesLog.filter((w) => w.packet === packet);
    this.rulesLog = this.rulesLog.filter((w) => w.packet > packet);
    if (writes.length === 0) return;
    // creation: first of two writes of a field is the baseline write
    const counts: Record<string, number> = {};
    for (const w of writes) if (w.creation) counts[w.field] = (counts[w.field] ?? 0) + 1;
    const seen: Record<string, number> = {};
    const real: { field: string; value: Cell; old: Cell }[] = [];
    for (const w of writes) {
      const old = this.rulesLast[w.field];
      this.rulesLast[w.field] = w.value;
      if (w.creation) {
        seen[w.field] = (seen[w.field] ?? 0) + 1;
        if (counts[w.field] === 1) {
          this.rulesCreationAmbiguous++;
          continue; // treated as the baseline write
        }
        if (seen[w.field] === 1) continue; // baseline write
      }
      real.push({ field: w.field, value: w.value, old });
    }
    if (real.length === 0) return;
    const rules = this.cache.rules;
    const seq = SEQ(packet, p.peMsgIndex[p.peMsgIndex.length - 1] ?? 0) + 0.5;
    const phase = phaseField(this.read(rules, FRIENDLY_PATH.game_phase!));
    const tick = p.tick;
    const reasonW = real.find((w) => w.field === "reason" && typeof w.value === "number");
    const endW = real.find((w) => w.field === "endCount");
    if (endW && typeof endW.old === "number" && typeof endW.value === "number" && endW.value - endW.old === 1) {
      const r = reasonW?.value as number | undefined;
      const reason = r === undefined ? null : (ROUND_WIN_REASON[r] ?? String(r));
      const winner = r === undefined ? null : (ROUND_WIN_REASON_TO_WINNER[r] ?? String(r));
      this.events.push({
        name: "round_end", tick, raw: false, nonPlayer: true, seq, gamePhase: phase, refs: [],
        fields: [
          { name: "round", kind: "u32", value: endW.old },
          { name: "reason", kind: reason === null ? null : "str", value: reason },
          { name: "winner", kind: winner === null ? null : "str", value: winner },
          { name: "tick", kind: "i32", value: tick },
        ],
      });
    }
    if (real.some((w) => w.field === "startCount")) {
      const trp = this.read(rules, FRIENDLY_PATH.total_rounds_played!);
      const round = typeof trp === "number" ? trp + 1 : undefined;
      if (!(typeof round === "number" && round <= 1))
        this.events.push({ name: "round_officially_ended", tick, raw: false, nonPlayer: true, seq, gamePhase: phase, refs: [], fields: [{ name: "tick", kind: "i32", value: tick }] });
      this.events.push({
        name: "round_start", tick, raw: false, nonPlayer: true, seq: seq + 0.1, gamePhase: phase, refs: [],
        fields: [{ name: "round", kind: round === undefined ? null : "i32", value: round ?? null }, { name: "tick", kind: "i32", value: tick }],
      });
    }
    if (real.some((w) => w.field === "matchEnd"))
      this.events.push({ name: "cs_win_panel_match", tick, raw: false, nonPlayer: true, seq: seq + 0.2, gamePhase: phase, refs: [], fields: [{ name: "tick", kind: "i32", value: tick }] });
  }

  /** rules/team entities of the current boundary (demoparser2 keeps their ids). */
  cache: { rules: Any; teams: Map<number, Any> } = { rules: undefined, teams: new Map() };
  refreshCache() {
    this.cache.rules = undefined;
    this.cache.teams = new Map();
    for (const id of this.rulesTeamIds) {
      const e = this.rawEntities[id];
      if (!e) continue;
      if (e.className === "CCSGameRulesProxy") this.cache.rules = e;
      else if (e.className === "CCSTeam") {
        const n = this.read(e, "CCSTeam.m_iTeamNum");
        if (typeof n === "number") this.cache.teams.set(n, e);
      }
    }
  }

  // ------------------------------------------------------------ hooks
  install(r: Any) {
    this.r = r;
    const store = this;
    const hooks = installReaderHooks(r, {
      onPacketStart: () => store.onPacketStart(),
      onEntitySlot(id, value, prev) {
        if (store.freezeMembership) return;
        if (value === undefined) {
          store.projectiles.delete(id);
          store.chunkProjectiles.delete(id);
        }
        if (value !== undefined && value !== prev && typeof value === "object") store.instrumentEntity(value);
        if (value !== undefined && typeof value?.className === "string" && isGrenadeOrWeaponClass(value.className)) store.weaponIds.add(id);
        if (value?.className === "CCSPlayerController") store.controllerIds.add(id);
        if (value?.className === "CCSGameRulesProxy" || value?.className === "CCSTeam") store.rulesTeamIds.add(id);
        if (value !== undefined && value !== prev && typeof value?.className === "string" && isProjectileClass(value.className)) {
          store.projectiles.add(id);
          store.chunkProjectiles.add(id);
        }
      },
    });
    this.rawEntities = hooks.slots;
    return hooks;
  }

  packetIndex = -1;
  /** While cs2parser re-applies a DEM_FullPacket, the projectile membership is not touched. */
  freezeMembership = false;
  private fullSave: { slots: Any[]; props: Map<Any, Any> } | null = null;
  fullPacketDivergences = 0;
  /**
   * demoparser2 (second_pass/parser.rs parse_full_packet_and_break_if_needed with parse_all_packets)
   * parses a DEM_FullPacket with should_parse_entities = false: its entity snapshot never reaches the
   * entity state. cs2parser re-applies it (and a refreshed entity restarts from `properties = {}`),
   * which drops fields the snapshot omits. The adapter keeps demoparser2's state: before a full
   * packet it gives every entity a private copy of its properties, and after it puts the original
   * slots and properties back. Slots whose class changed inside the full packet are counted.
   */
  private beginFull() {
    const slots = this.rawEntities.slice();
    const props = new Map<Any, Any>();
    for (const e of slots) {
      if (!e) continue;
      const raw = P(e);
      props.set(e, raw);
      const copy: Any = {};
      for (const k of Object.keys(raw)) copy[k] = structuredClone(raw[k]);
      e.properties = copy;
    }
    this.fullSave = { slots, props };
    this.freezeMembership = true;
  }
  private endFull() {
    // list_updated_fields runs in the multi-threaded mode, whose chunks DO parse the full packet's
    // entities: the names decoded there count.
    this.listWrittenFields();
    const save = this.fullSave!;
    const raw = this.rawEntities;
    const n = Math.max(raw.length, save.slots.length);
    for (let id = 0; id < n; id++) {
      const before = save.slots[id];
      const after = raw[id];
      if (before !== after) {
        if ((before?.className ?? null) !== (after?.className ?? null)) this.fullPacketDivergences++;
        raw[id] = before;
      }
    }
    for (const [e, p] of save.props) e.properties = p;
    this.fullSave = null;
    this.freezeMembership = false;
    // a new multi-threaded chunk starts from this full packet
    this.chunkIndex++;
    this.chunkProjectiles = new Set();
    for (let id = 0; id < raw.length; id++) if (raw[id] && isProjectileClass(raw[id].className)) this.chunkProjectiles.add(id);
    this.chunkPlayers = new Map();
    this.refreshMap(this.chunkPlayers);
  }
  private needSnap = new Set<number>();
  prepare(scan: DemoScan) {
    this.scan = scan;
    const addOcc = (o: Occurrence, both: boolean) => {
      this.needSnap.add(o.pesBefore > 0 ? o.packet + 1 : o.packet);
      if (both) this.needSnap.add(o.packet + 1);
    };
    for (const o of scan.gameEvents) addOcc(o, true);
    for (const o of scan.fireBullets) addOcc(o, false);
    for (const o of scan.rankUpdates) addOcc(o, false);
    for (const o of scan.convars) addOcc(o, false);
    for (const o of scan.sayText) addOcc(o, false);
    for (const o of scan.sayText2) addOcc(o, false);
  }

  /** Boundary b = state before packet b = state after packet b-1. */
  /** real progress checkpoints for the run supervisor (fraction of scanned packets) */
  onProgress: ((fraction: number, stage: string) => void) | null = null;
  onPacketStart() {
    this.packetIndex++;
    this.boundary(this.packetIndex);
    if (this.onProgress && (this.packetIndex & 2047) === 0) this.onProgress(this.packetIndex / Math.max(1, this.scan.packets.length), "adapter:parse");
  }
  /**
   * Observation patch (does not change any value): vectors of values are stored by cs2parser in
   * zero-filled typed arrays, so an element written as 0 cannot be told from a resize. demoparser2
   * lists an element write, not a resize. Before the first entity is decoded, the adapter removes
   * `elementCtor` from the metadata of variable-length vectors of values, so cs2parser stores them
   * in plain arrays whose unwritten slots stay empty.
   */
  private vectorsPatched = false;
  private patchVectorsOfValues() {
    const info = this.r?.propIdToInfo;
    if (this.vectorsPatched || !info) return;
    this.vectorsPatched = true;
    let n = 0;
    for (const m of Object.values(info) as Any[]) {
      if (m && m.elementCtor && m.fixedLength === undefined && m.containerKey === m.name && m.subKey === undefined) {
        delete m.elementCtor;
        n++;
      }
    }
    this.integrity.vectorsOfValuesPatched = n;
  }
  boundary(b: number) {
    this.patchVectorsOfValues();
    if (this.fullSave) this.endFull();
    if (b % 2048 === 0) for (const k of this.snapshots.keys()) if (k < b - 4096) this.snapshots.delete(k);
    if (b > 0) {
      const p = this.scan.packets[b - 1];
      if (p && !p.full && p.peNetTicks.length > 0) {
        if (p.peNetTicks.length > 1) this.unsupported.add("packet-with-several-PacketEntities");
        if (this.keys.size === 0) this.keys.build(this.r.propIdToName, this.r.propIdToInfo);
        let t0 = performance.now();
        this.refreshPlayers();
        this.refreshCache();
        this.t("refresh", t0);
        t0 = performance.now();
        this.entityCustomEvents(b - 1, p);
        this.t("entityEvents", t0);
        this.collect(p.tick, p.peNetTicks[p.peNetTicks.length - 1]!);
      }
    }
    if (this.needSnap.has(b) && !this.snapshots.has(b)) {
      if (this.keys.size === 0 && this.r.propIdToName) this.keys.build(this.r.propIdToName, this.r.propIdToInfo);
      this.refreshPlayers();
      const t0 = performance.now();
      this.snapshots.set(b, this.capture());
      this.t("snapshots", t0);
    }
    if (this.scan.packets[b]?.full) this.beginFull();
  }

  private capture(): Snapshot {
    this.snapshotCount++;
    // parse_event runs in the multi-threaded mode for the official calls (X/Y/Z, game_phase)
    const players = this.sortedPlayers(this.chunkPlayers).map((p) => ({ ...p }));
    const xyz = new Map<number, (number | null)[]>();
    for (const p of players) xyz.set(p.pawn, this.playerXYZ(this.ent(p.pawn)));
    const rules = this.rawEntities.find((e) => e && e.className === "CCSGameRulesProxy");
    const owners = new Map<number, number>();
    for (let id = 0; id < this.rawEntities.length; id++) {
      const e = this.rawEntities[id];
      if (!e || !isGrenadeOrWeaponClass(e.className)) continue;
      const v = this.readWeapon(e, "m_nOwnerId");
      if (typeof v === "number") owners.set(id, entityHandleIndex(v));
    }
    return {
      players,
      xyz,
      gamePhase: this.read(rules, FRIENDLY_PATH.game_phase!),
      totalRounds: this.read(rules, FRIENDLY_PATH.total_rounds_played!),
      owners,
    };
  }

  /**
   * Last-written element of m_pReserveAmmo per weapon entity, inferred from the changes seen at
   * each packet boundary (all PacketEntities of a packet are applied between two boundaries).
   * HYPOTHESIS recorded in the report: within one entity update the elements are written in
   * field-path order and an element is only sent when its value changes (or at creation, when
   * every element is written). A write of an unchanged value cannot be seen through cs2parser.
   */
  reserveLast = new WeakMap<Any, { arr: Any; prev: number[]; last: number | undefined }>();
  weaponIds = new Set<number>();
  private trackReserveAmmo() {
    for (const id of this.weaponIds) {
      const e = this.rawEntities[id];
      if (!e || !isGrenadeOrWeaponClass(e.className)) continue;
      const arr = this.readWeapon(e, "m_pReserveAmmo") as ArrayLike<number> | undefined;
      if (arr === undefined) continue;
      const t = this.reserveLast.get(e);
      if (!t || t.arr !== arr) {
        this.reserveLast.set(e, { arr, prev: Array.from(arr), last: arr.length - 1 });
        continue;
      }
      let changed = -1;
      for (let i = 0; i < arr.length; i++)
        if (arr[i] !== t.prev[i]) {
          changed = i;
          t.prev[i] = arr[i]!;
        }
      if (changed >= 0) t.last = changed;
    }
  }

  /**
   * Collection plan: every supported prop resolved once to the cs2parser key of the class that
   * holds it (prop_controller.rs PropType: Player = pawn, Controller, Rules, Team, Custom).
   */
  plan: Plan | null = null;
  rulesTL: Timeline[] = [];
  teamTL = new Map<number, Timeline[]>();
  private buildPlan(): Plan {
    const k = (cls: string, path: string) => this.keys.key(cls, path);
    const plan: Plan = { player: [], rules: [], team: [], index: new Map() };
    const CUSTOM = new Set([...CUSTOM_ORDER, "active_weapon_ammo", "total_ammo_left"]);
    for (const prop of ALL_PROPS) {
      if (prop === "game_time" || prop.startsWith("velocity")) continue;
      if (CUSTOM.has(prop)) {
        plan.index.set(prop, { where: "player", j: plan.player.length });
        plan.player.push({ prop, kind: "custom" });
        continue;
      }
      const path = FRIENDLY_PATH[prop];
      if (!path) continue;
      if (path.startsWith("CCSGameRulesProxy.")) {
        plan.index.set(prop, { where: "rules", j: plan.rules.length });
        plan.rules.push({ prop, kind: "rules", key: k("CCSGameRulesProxy", path) });
      } else if (path.startsWith("CCSTeam.")) {
        plan.index.set(prop, { where: "team", j: plan.team.length });
        plan.team.push({ prop, kind: "team", key: k("CCSTeam", path) });
      } else if (path.startsWith("CCSPlayerController.")) {
        plan.index.set(prop, { where: "player", j: plan.player.length });
        plan.player.push({ prop, kind: "ctrl", key: k("CCSPlayerController", path) });
      } else {
        plan.index.set(prop, { where: "player", j: plan.player.length });
        plan.player.push({ prop, kind: "pawn", key: k("CCSPlayerPawn", path) });
      }
    }
    this.rulesTL = plan.rules.map(() => new Timeline());
    const pk = (path: string) => k("CCSPlayerPawn", path) ?? "\u0000missing";
    this.pawnKeys = {
      cell: ["X", "Y", "Z"].map((a) => pk(`CCSPlayerPawn.CBodyComponentBaseAnimGraph.m_cell${a}`)),
      vec: ["X", "Y", "Z"].map((a) => pk(`CCSPlayerPawn.CBodyComponentBaseAnimGraph.m_vec${a}`)),
      eye: pk("CCSPlayerPawn.m_angEyeAngles"),
      life: pk("CCSPlayerPawn.m_lifeState"),
      ground: pk("CCSPlayerPawn.m_hGroundEntity"),
      stamina: pk("CCSPlayerPawn.CCSPlayer_MovementServices.m_flStamina"),
      active: pk("CCSPlayerPawn.CCSPlayer_WeaponServices.m_hActiveWeapon"),
    };
    return plan;
  }
  private pawnKeys!: { cell: string[]; vec: string[]; eye: string; life: string; ground: string; stamina: string; active: string };
  /**
   * Dirty tracking (Lab 5.2): every player prop is a pure function of the player's meta, its pawn,
   * its controller, its active weapon entity and that weapon's last written reserve-ammo index. When
   * none of them changed since this player's previous collection (same objects, same versions), every
   * value is the one already at the end of its timeline, and the change-only timelines would not
   * store anything: the player is skipped. Equality against demoparser2 is re-proven by the golden
   * digests and the end-to-end runs (PARSER_LAB_5_2_EQUIVALENCE_MATRIX.md).
   */
  private playerState = new Map<Timeline[], { meta: PlayerMeta; pawnE: Any; pawnV: number; ctrlE: Any; ctrlV: number; wE: Any; wV: number; rl: number | undefined; K: Any; ks: number }>();
  private weaponOf(pr: Any): Any {
    const h = pr?.[this.pawnKeys.active];
    return typeof h === "number" ? (this.ent(entityHandleIndex(h)) ?? null) : null;
  }
  private collectPlayer(plan: Plan, tl: Timeline[], i: number, meta: PlayerMeta) {
    const pawnEnt = this.ent(meta.pawn);
    const ctrlEnt = this.ent(meta.controller);
    const pr = pawnEnt ? P(pawnEnt) : undefined;
    const cr = ctrlEnt ? P(ctrlEnt) : undefined;
    const K = this.pawnKeys;
    {
      const st = this.playerState.get(tl);
      const pawnV = V(pawnEnt);
      const ctrlV = V(ctrlEnt);
      if (st && st.meta === meta && st.K === K && st.ks === this.keys.size && st.pawnE === pawnEnt && st.pawnV === pawnV && st.ctrlE === ctrlEnt && st.ctrlV === ctrlV) {
        const wE = this.weaponOf(pr);
        if (st.wE === wE && st.wV === V(wE) && st.rl === (wE ? this.reserveLast.get(wE)?.last : undefined)) {
          this.dirtyStats.playerSkipped++;
          return;
        }
      }
      this.dirtyStats.playerRead++;
      const wE = this.weaponOf(pr);
      this.playerState.set(tl, { meta, pawnE: pawnEnt, pawnV, ctrlE: ctrlEnt, ctrlV, wE, wV: V(wE), rl: wE ? this.reserveLast.get(wE)?.last : undefined, K, ks: this.keys.size });
    }
    let xyz: (number | null)[] | null = null;
    let weapon: Any = null;
    let weaponResolved = false;
    for (let j = 0; j < plan.player.length; j++) {
      const s = plan.player[j]!;
      let v: Cell;
      if (s.kind === "pawn") v = pr && s.key !== undefined ? nv(pr[s.key]) : undefined;
      else if (s.kind === "ctrl") v = cr && s.key !== undefined ? nv(cr[s.key]) : undefined;
      else {
        switch (s.prop) {
          case "X":
          case "Y":
          case "Z": {
            if (!xyz) xyz = pr ? [0, 1, 2].map((a) => coordFromCell(pr[K.cell[a]!], pr[K.vec[a]!])) : [null, null, null];
            v = xyz[s.prop === "X" ? 0 : s.prop === "Y" ? 1 : 2] ?? undefined;
            break;
          }
          case "pitch":
          case "yaw": {
            const a = pr?.[K.eye];
            const c = Array.isArray(a) ? a[s.prop === "pitch" ? 0 : 1] : undefined;
            v = typeof c === "number" ? qanglePresF32(c) : undefined;
            break;
          }
          case "is_alive":
            v = pr?.[K.life] === 0;
            break;
          case "is_airborne":
            v = pr?.[K.ground] === 0xffffff;
            break;
          case "stamina":
            v = f32(pr?.[K.stamina]) ?? undefined;
            break;
          default: {
            if (!weaponResolved) {
              weaponResolved = true;
              const h = pr?.[K.active];
              weapon = typeof h === "number" ? (this.ent(entityHandleIndex(h)) ?? null) : null;
            }
            if (!weapon) {
              v = undefined;
              break;
            }
            if (s.prop === "active_weapon_name") {
              const def = this.readWeapon(weapon, "m_iItemDefinitionIndex");
              v = typeof def === "number" ? (WEAPON_NAMES[String(def)] ?? undefined) : undefined;
            } else if (s.prop === "active_weapon_ammo") v = this.readWeapon(weapon, "m_iClip1");
            else if (s.prop === "total_ammo_left") {
              // demoparser2 gives every element of the fixed array m_pReserveAmmo the same prop id,
              // so the value is the element written last (see trackReserveAmmo).
              const r = this.readWeapon(weapon, "m_pReserveAmmo") as Any;
              const last = this.reserveLast.get(weapon)?.last;
              v = r === undefined || last === undefined ? undefined : r[last];
            } else {
              this.unsupported.add(`prop:${s.prop}`);
              v = undefined;
            }
          }
        }
      }
      if (tl[j]!.push(i, v)) this.changeCount++;
    }
  }

  /** collect_entities (players) + collect_projectiles, once per non-full PacketEntities. */
  private collect(tick: number, netTick: number) {
    let t0 = performance.now();
    this.trackReserveAmmo();
    this.t("reserveAmmo", t0);
    t0 = performance.now();
    const i = this.colTick.length;
    this.colTick.push(tick);
    this.colNetTick.push(netTick);
    const single = this.sortedPlayers(this.players);
    const chunk = this.sortedPlayers(this.chunkPlayers);
    const key = (m: PlayerMeta) => this.metaKey(m);
    this.presentSingle.push(this.presentIdOf(single, 0));
    this.presentChunk.push(this.presentIdOf(chunk, 1));
    this.colChunk.push(this.chunkIndex);
    const plan = this.plan ?? (this.plan = this.buildPlan());
    // Rules and team props do not depend on the player: recorded once per collection.
    const rules = this.cache.rules ? P(this.cache.rules) : undefined;
    for (let j = 0; j < plan.rules.length; j++) this.rulesTL[j]!.push(i, rules ? nv(rules[plan.rules[j]!.key!]) : undefined);
    for (const [num, ent] of this.cache.teams) {
      let ttl = this.teamTL.get(num);
      if (!ttl) this.teamTL.set(num, (ttl = plan.team.map(() => new Timeline())));
      const raw = P(ent);
      for (let j = 0; j < plan.team.length; j++) ttl[j]!.push(i, nv(raw[plan.team[j]!.key!]));
    }
    for (const [num, ttl] of this.teamTL) if (!this.cache.teams.has(num)) for (const t of ttl) t.push(i, undefined);
    const done = new Set<string>();
    for (const meta of [...single, ...chunk]) {
      const sid = key(meta);
      if (done.has(sid)) continue;
      done.add(sid);
      this.keySteamid.set(sid, meta.steamid ?? "0");
      let tl = this.timelines.get(sid);
      if (!tl) this.timelines.set(sid, (tl = plan.player.map(() => new Timeline())));
      this.collectPlayer(plan, tl, i, meta);
      let n = this.names.get(sid);
      if (!n) this.names.set(sid, (n = new Timeline()));
      n.push(i, meta.name);
    }

    // collect_projectiles: BTreeSet order
    const g = this.grenades;
    this.t("playerProps", t0);
    t0 = performance.now();
    // parse_grenades has no player props: multi-threaded mode (per-chunk projectiles and players)
    for (const id of [...this.chunkProjectiles].sort((a, b) => a - b)) {
      const e = this.rawEntities[id];
      if (!e) continue;
      const cls: string = e.className;
      const ownerRaw = this.readWeapon(e, "m_nOwnerId");
      if (typeof ownerRaw !== "number") continue;
      const meta = this.chunkPlayers.get(entityHandleIndex(ownerRaw));
      if (!meta || meta.name === null) continue;
      let x: number | null = null;
      let y: number | null = null;
      let z: number | null = null;
      if (cls.includes("Project")) {
        const c = (ax: string) =>
          coordFromCell(this.readWeapon(e, `CBodyComponentBaseAnimGraph.m_cell${ax}`), this.readWeaponF32(e, `CBodyComponentBaseAnimGraph.m_vec${ax}`));
        x = c("X");
        y = c("Y");
        z = c("Z");
      }
      g.tick.push(tick);
      g.entity.push(id);
      g.type.push(cls);
      g.x.push(x);
      g.y.push(y);
      g.z.push(z);
      g.steamid.push(meta.steamid ?? "0");
      g.name.push(meta.name);
    }
    this.t("grenades", t0);
    t0 = performance.now();
    // uniq_prop_names (list_updated_fields): demoparser2's full_name of every decoded value field.
    // Scanned every LIST_EVERY collections, before every full packet is undone and at the end:
    // property keys only disappear when an entity is deleted or re-created (HYPOTHESIS: no field
    // name exists only on an entity that lives shorter than LIST_EVERY collections).
    this.listWrittenFields(i % LIST_EVERY === 0);
    this.t("updatedFields", t0);
  }

  takeSnapshot(b: number): Snapshot {
    let s = this.snapshots.get(b);
    if (!s && b === this.packetIndex + 1) {
      if (this.fullSave) this.endFull();
      // The queue was flushed before the next packet started: nothing has touched the entities
      // since packet b-1 ended, so the live state is boundary b.
      if (this.keys.size === 0 && this.r.propIdToName) this.keys.build(this.r.propIdToName, this.r.propIdToInfo);
      this.refreshPlayers();
      s = this.capture();
      this.snapshots.set(b, s);
    }
    if (!s) throw new Error(`adapter: no entity snapshot for packet boundary ${b}`);
    return s;
  }
}

// ---------------------------------------------------------------- events

function parseKey(name: string, key: Any): Field {
  switch (key.type) {
    case 1:
      return { name, kind: "str", value: String(key.val_string ?? "") };
    case 2:
      return { name, kind: "f32", value: f32(key.val_float ?? 0) };
    case 3:
      return { name, kind: "i32", value: key.val_long ?? 0 };
    case 4:
      return { name, kind: "i32", value: key.val_short ?? 0 };
    case 5:
      return { name, kind: "i32", value: key.val_byte ?? 0 };
    case 6:
      return { name, kind: "bool", value: Boolean(key.val_bool) };
    case 7:
      return { name, kind: "u64", value: u64Text(key.val_uint64 ?? 0n) };
    case 8:
      return { name, kind: "i32", value: key.val_long ?? 0 };
    case 9:
      return { name, kind: "i32", value: key.val_short ?? 0 };
    default:
      return { name, kind: null, value: null };
  }
}

/** game_events.rs entity_id_from_userid (via the userinfo table, then players by steamid). */
function entityFromUserid(r: Any, snap: Snapshot, userid: number): number | null {
  const infos: Any[] = (r.players ?? []).filter(Boolean);
  let info = infos.find((p) => (Number(p.userid) & 0xff) === userid);
  if (!info) info = infos.find((p) => Number(p.userid) === userid);
  if (!info) return null;
  const sid = u64Text(info.steamid);
  for (const m of snap.players) if (m.steamid === sid) return m.pawn;
  return null;
}

function refsFor(r: Any, fields: Field[], snap: Snapshot): EventRow["refs"] {
  const names = new Set(fields.map((f) => f.name));
  const refs: EventRow["refs"] = [];
  for (const f of fields) {
    let prefix: string | null = null;
    if (f.name === "attacker") prefix = "attacker";
    else if (f.name === "userid") prefix = "user";
    else if (f.name === "assister") prefix = "assister";
    else if (f.name === "victim") prefix = "victim";
    else if (f.name === "entityid") prefix = names.has("userid") ? null : "user";
    else if (f.name === "userid_pawn") prefix = !names.has("userid") && !names.has("entityid") ? "user" : null;
    if (!prefix || f.kind !== "i32") continue;
    const u = f.value as number;
    let ent: number | null;
    if (f.name === "entityid") ent = snap.owners.get(u) ?? null;
    else if (f.name === "userid_pawn") ent = entityHandleIndex(u);
    else ent = entityFromUserid(r, snap, u);
    refs.push({ prefix, entity: ent, snap });
  }
  return refs;
}

function refFields(ref: EventRow["refs"][number], playerProps: string[], unsupported: Set<string>): Field[] {
  const out: Field[] = [];
  const empty = () => {
    for (const p of playerProps) out.push({ name: `${ref.prefix}_${p}`, kind: null, value: null });
    out.push({ name: `${ref.prefix}_steamid`, kind: null, value: null });
    out.push({ name: `${ref.prefix}_name`, kind: null, value: null });
    return out;
  };
  if (ref.entity === null) return empty(); // generate_empty_fields
  const meta = ref.snap.players.find((m) => m.pawn === ref.entity) ?? null;
  out.push({ name: `${ref.prefix}_name`, kind: meta?.name == null ? null : "str", value: meta?.name ?? null });
  out.push({ name: `${ref.prefix}_steamid`, kind: meta?.steamid == null ? null : "str", value: meta?.steamid ?? null });
  for (const p of playerProps) {
    const i = ["X", "Y", "Z"].indexOf(p);
    if (i < 0) {
      unsupported.add(`event-player-prop:${p}`);
      out.push({ name: `${ref.prefix}_${p}`, kind: null, value: null });
      continue;
    }
    const v = meta ? (ref.snap.xyz.get(meta.pawn)?.[i] ?? null) : null;
    out.push({ name: `${ref.prefix}_${p}`, kind: v === null ? null : "f32", value: v });
  }
  return out;
}

// ---------------------------------------------------------------- collection pass

/**
 * The demo is given as bytes (browser: the File's bytes; Node: read by the caller) or, in Node
 * only, as a path. `onProgress` gets real checkpoints (fraction of packets parsed).
 */
export async function collect(
  demo: string | Uint8Array,
  onProgress?: (fraction: number, stage: string) => void,
): Promise<{ store: Store; stats: AdapterStats }> {
  const api = await loadCs2parser();
  const { DemoReader, EntityMode } = api;
  const snappy = new api.SnappyDecoder();
  const file = typeof demo === "string" ? new Uint8Array((await import("node:fs")).readFileSync(demo)) : demo;
  const t0 = performance.now();
  const scan = scanDemo(file, (b) => snappy.uncompress(b).slice());
  const scanMs = performance.now() - t0;
  onProgress?.(0, "adapter:scan");
  const header = await DemoReader.parseHeaderAsync(file);
  const store = new Store(header);
  store.onProgress = onProgress ?? null;
  store.prepare(scan);
  // demoparser2 decodes every entity; cs2parser's GAMEPLAY mode stores a subset of classes. The
  // classes the official calls can observe beyond that subset are added: classes with a field that
  // list_updated_fields would list, and classes demoparser2 treats as projectiles.
  const extra = new Set<string>();
  if (scan.sendTablesData) {
    store.nameMap = buildNameMap(scan.sendTablesData, decodeFlattenedSerializer, new Set(scan.classNames));
    for (const [k, v] of [...store.nameMap.plain, ...store.nameMap.sub])
      if (shouldEmitPropToListen(v)) extra.add(k.slice(0, k.indexOf(".")));
  } else store.unsupported.add("no-send-tables");
  for (const c of scan.classNames) if (isProjectileClass(c) || isGrenadeOrWeaponClass(c)) extra.add(c);
  store.extraClasses = [...extra].sort();
  const r: Any = new DemoReader({ entities: EntityMode.gameplayWith(store.extraClasses) });
  let descriptors: Record<number, { name: string; keys: { name: string; type: number }[] }> = {};
  let geIndex = 0;
  let fbIndex = 0;
  let rkIndex = 0;
  let cvIndex = 0;
  r.on("gameeventlist", (l: Any) => {
    descriptors = {};
    for (const d of l.descriptors) descriptors[d.eventid] = d;
  });
  r.on("gameevent", (e: Any) => {
    const occ = scan.gameEvents[geIndex++];
    if (!occ) throw new Error("adapter: more game events than scanned");
    const desc = descriptors[e.eventid];
    if (!desc) return;
    store.eventNames.add(desc.name);
    const fields: Field[] = [];
    for (let i = 0; i < e.keys.length; i++) {
      const kd = desc.keys[i];
      if (!kd) return; // MalformedMessage in demoparser2
      fields.push(parseKey(kd.name, e.keys[i]));
    }
    if (REMOVED_EVENTS.has(desc.name)) return;
    const wrongOrder = ENTITIES_FIRST_EVENTS.has(desc.name);
    const b = wrongOrder || occ.pesBefore > 0 ? occ.packet + 1 : occ.packet;
    const snap = store.takeSnapshot(b);
    store.events.push({
      name: desc.name,
      tick: occ.tick,
      fields,
      refs: refsFor(r, fields, snap),
      gamePhase: phaseField(snap.gamePhase),
      raw: true,
      nonPlayer: true,
      seq: wrongOrder ? SEQ(occ.packet, 99999) : SEQ(occ.packet, occ.msgIndex),
    });
  });
  r.on("GE_FireBulletsId", (m: Any) => {
    const occ = scan.fireBullets[fbIndex++]!;
    store.eventNames.add("fire_bullets");
    const snap = store.takeSnapshot(occ.pesBefore > 0 ? occ.packet + 1 : occ.packet);
    const fields: Field[] = [];
    const F = (name: string, kind: string, v: unknown) =>
      fields.push({ name, kind: v === undefined || v === null ? null : kind, value: v ?? null });
    F("tick", "i32", occ.tick);
    F("round", "i32", typeof snap.totalRounds === "number" ? snap.totalRounds + 1 : undefined);
    const v3 = (o: Any, k: string) => (o && o[k] !== undefined ? f32(o[k]) : undefined);
    F("origin_x", "f32", v3(m.origin, "x"));
    F("origin_y", "f32", v3(m.origin, "y"));
    F("origin_z", "f32", v3(m.origin, "z"));
    F("angles_x", "f32", v3(m.angles, "x"));
    F("angles_y", "f32", v3(m.angles, "y"));
    F("angles_z", "f32", v3(m.angles, "z"));
    F("ent_origin_x", "f32", v3(m.ent_origin, "x"));
    F("ent_origin_y", "f32", v3(m.ent_origin, "y"));
    F("ent_origin_z", "f32", v3(m.ent_origin, "z"));
    F("weapon_id", "u32", m.weapon_id);
    F("item_def_index", "u32", m.item_def_index === undefined ? undefined : m.item_def_index >>> 0);
    F("player", "u32", m.player);
    F("mode", "u32", m.mode);
    F("attack_type", "u32", m.attack_type);
    F("seed", "u32", m.seed);
    F("inaccuracy", "f32", m.inaccuracy === undefined ? undefined : f32(m.inaccuracy));
    F("recoil_index", "f32", m.recoil_index === undefined ? undefined : f32(m.recoil_index));
    F("spread", "f32", m.spread === undefined ? undefined : f32(m.spread));
    F("num_bullets_remaining", "u32", m.num_bullets_remaining);
    F("sound_type", "i32", m.sound_type);
    F("sound_dsp_effect", "u32", m.sound_dsp_effect);
    F("player_inair", "bool", m.player_inair);
    F("player_scoped", "bool", m.player_scoped);
    const ent = entityHandleIndex(m.player ?? 0);
    store.events.push({ name: "fire_bullets", tick: occ.tick, fields, refs: [{ prefix: "user", entity: ent, snap }], gamePhase: phaseField(undefined), raw: false, nonPlayer: false, seq: SEQ(occ.packet, occ.msgIndex) });
  });
  r.on("CS_UM_ServerRankUpdate", (m: Any) => {
    const occ = scan.rankUpdates[rkIndex++]!;
    store.eventNames.add("rank_update");
    const snap = store.takeSnapshot(occ.pesBefore > 0 ? occ.packet + 1 : occ.packet);
    for (const u of m.rank_update ?? []) {
      const account = BigInt(u.account_id ?? -1);
      // player_from_steamid32: steamid - 76561197960265728 == account (BTreeMap order)
      const meta = snap.players.find((p) => p.steamid !== null && BigInt(p.steamid) - 76561197960265728n === account);
      if (!meta) continue;
      const fields: Field[] = [
        { name: "num_wins", kind: "i32", value: u.num_wins ?? 0 },
        { name: "rank_old", kind: "i32", value: u.rank_old ?? 0 },
        { name: "rank_new", kind: "i32", value: u.rank_new ?? 0 },
        { name: "rank_change", kind: "f32", value: f32(u.rank_change ?? 0) },
        { name: "rank_type_id", kind: "i32", value: u.rank_type_id ?? 0 },
        { name: "tick", kind: "i32", value: occ.tick },
      ];
      store.events.push({ name: "rank_update", tick: occ.tick, fields, refs: [{ prefix: "user", entity: meta.pawn, snap }], gamePhase: phaseField(snap.gamePhase), raw: false, nonPlayer: true, seq: SEQ(occ.packet, occ.msgIndex) });
    }
  });
  // parse_player_info = output.player_md, appended by parse_player_end_msg for every
  // CS_UM_EndOfMatchAllPlayersData message (second_pass/other_netmessages.rs).
  r.on("CS_UM_EndOfMatchAllPlayersData", (m: Any) => {
    for (const p of m.allplayerdata ?? [])
      store.playerMd.push({ steamid: p.xuid === undefined ? null : u64Text(p.xuid), name: p.name ?? null, team: p.teamnumber ?? null });
  });
  r.on("net_SetConVar", (m: Any) => {
    const occ = scan.convars[cvIndex++]!;
    store.eventNames.add("server_cvar");
    // create_custom_event_parse_convars: `fields` is not reset between the cvars of a message.
    // find_non_player_props() is extended into the same vector for every cvar as well.
    const snap = store.takeSnapshot(occ.pesBefore > 0 ? occ.packet + 1 : occ.packet);
    const fields: Field[] = [];
    let i = 0;
    for (const v of m.convars?.cvars ?? []) {
      fields.push({ name: "value", kind: "str", value: String(v.value ?? "") });
      fields.push({ name: "name", kind: "str", value: String(v.name ?? "") });
      fields.push({ name: "tick", kind: "i32", value: occ.tick });
      const repeats = ++i;
      store.events.push({ name: "server_cvar", tick: occ.tick, fields: [...fields], refs: [], gamePhase: phaseField(snap.gamePhase), raw: false, nonPlayer: true, nonPlayerRepeats: repeats, seq: SEQ(occ.packet, occ.msgIndex) } as EventRow);
    }
  });
  // create_custom_event_chat_message (UM_SayText2) and create_custom_event_server_message (UM_SayText)
  let s2Index = 0;
  let s1Index = 0;
  r.on("UM_SayText2", (m: Any) => {
    const occ = scan.sayText2[s2Index++]!;
    store.eventNames.add("chat_message");
    const snap = store.takeSnapshot(occ.pesBefore > 0 ? occ.packet + 1 : occ.packet);
    const controller = Number(m.entityindex ?? 0);
    const meta = snap.players.find((p) => p.controller === controller);
    const fields: Field[] = [
      { name: "chat_message", kind: "str", value: String(m.param2 ?? "") },
      { name: "tick", kind: "i32", value: occ.tick },
    ];
    store.events.push({ name: "chat_message", tick: occ.tick, fields, refs: [{ prefix: "user", entity: meta ? meta.pawn : 2147483647, snap }], gamePhase: phaseField(snap.gamePhase), raw: false, nonPlayer: true, seq: SEQ(occ.packet, occ.msgIndex) });
  });
  r.on("UM_SayText", (m: Any) => {
    const occ = scan.sayText[s1Index++]!;
    store.eventNames.add("server_message");
    const snap = store.takeSnapshot(occ.pesBefore > 0 ? occ.packet + 1 : occ.packet);
    const fields: Field[] = [
      { name: "server_message", kind: "str", value: String(m.text ?? "") },
      { name: "tick", kind: "i32", value: occ.tick },
    ];
    store.events.push({ name: "server_message", tick: occ.tick, fields, refs: [], gamePhase: phaseField(snap.gamePhase), raw: false, nonPlayer: true, seq: SEQ(occ.packet, occ.msgIndex) });
  });
  // create_custom_event_player_bullet_hit (game_events.rs): pushed when the message is read, no
  // player or non-player props appended; `round` = find_current_round (m_totalRoundsPlayed + 1).
  let bhIndex = 0;
  r.on("GE_PlayerBulletHitId", (m: Any) => {
    const occ = scan.bulletHits[bhIndex++]!;
    store.eventNames.add("player_bullet_hit");
    const snap = store.takeSnapshot(occ.pesBefore > 0 ? occ.packet + 1 : occ.packet);
    const fields: Field[] = [];
    const F = (name: string, kind: string, v: unknown) =>
      fields.push({ name, kind: v === undefined || v === null ? null : kind, value: v ?? null });
    const pos = (k: string) => (m.victim_pos && m.victim_pos[k] !== undefined ? f32(m.victim_pos[k]) : undefined);
    F("tick", "i32", occ.tick);
    F("round", "i32", typeof snap.totalRounds === "number" ? snap.totalRounds + 1 : undefined);
    F("attacker_slot", "i32", m.attacker_slot);
    F("victim_slot", "i32", m.victim_slot);
    F("victim_pos_x", "f32", pos("x"));
    F("victim_pos_y", "f32", pos("y"));
    F("victim_pos_z", "f32", pos("z"));
    F("hit_group", "i32", m.hit_group);
    F("damage", "i32", m.damage);
    F("penetration_count", "i32", m.penetration_count);
    F("is_kill", "bool", m.is_kill);
    store.events.push({ name: "player_bullet_hit", tick: occ.tick, fields, refs: [], gamePhase: phaseField(undefined), raw: false, nonPlayer: false, seq: SEQ(occ.packet, occ.msgIndex) });
  });
  const hook = store.install(r);
  const started = performance.now();
  hook.start();
  const outcome = await r.parseDemo(file);
  if (outcome?.status && outcome.status !== "complete") store.incomplete = outcome.status;
  store.boundary(scan.packets.length);
  store.packetIndex++;
  store.listWrittenFields();
  store.refreshPlayers();
  store.finalPlayers = store.sortedPlayers(store.players);
  store.integrity = {
    dirtyTracking: { ...store.dirtyStats },
    ...store.integrity,
    scannedPackets: scan.packets.length,
    hookedPackets: store.packetIndex,
    scannedGameEvents: scan.gameEvents.length,
    emittedGameEvents: geIndex,
    scannedFireBullets: scan.fireBullets.length,
    emittedFireBullets: fbIndex,
    scannedBulletHits: scan.bulletHits.length,
    emittedBulletHits: bhIndex,
    scannedSayText: scan.sayText.length + scan.sayText2.length,
    emittedSayText: s1Index + s2Index,
    scannedRankUpdates: scan.rankUpdates.length,
    emittedRankUpdates: rkIndex,
    scannedConvars: scan.convars.length,
    emittedConvars: cvIndex,
    multiPePackets: scan.multiPePackets,
    storedExtraClasses: store.extraClasses.length,
    fullPackets: scan.packets.filter((p) => p.full).length,
    fullPacketClassDivergences: store.fullPacketDivergences,
    rulesCreationAmbiguousWrites: store.rulesCreationAmbiguous,
    unmappedPropertyKeys: [...store.unmappedKeys].slice(0, 50),
    unmappedPropertyKeyCount: store.unmappedKeys.size,
    ambiguousVectorKeys: [...store.ambiguousVectorKeys].slice(0, 50),
    keyConflicts: store.keys.conflicts.length,
    outcome: outcome?.status ?? null,
  };
  store.shrinkColumns();
  store.releaseAfterPass();
  const i = store.integrity;
  if (i.scannedPackets !== i.hookedPackets || i.scannedGameEvents !== i.emittedGameEvents || i.scannedFireBullets !== i.emittedFireBullets || i.scannedRankUpdates !== i.emittedRankUpdates || i.scannedConvars !== i.emittedConvars || i.scannedBulletHits !== i.emittedBulletHits || i.scannedSayText !== i.emittedSayText)
    store.unsupported.add("hook-integrity-mismatch");
  return {
    store,
    stats: {
      passMs: performance.now() - started,
      scanMs,
      packets: scan.packets.length,
      collections: store.colTick.length,
      events: store.events.length,
      rowsStored: store.changeCount,
      grenadeRows: store.grenades.tick.length,
      snapshots: store.snapshotCount,
      perf: store.perf,
      unsupported: [...store.unsupported],
      integrity: store.integrity,
    },
  };
}

// ---------------------------------------------------------------- frames

function frameFromEvents(unsorted: EventRow[], playerProps: string[], otherProps: string[], unsupported: Set<string>): Frame {
  for (const p of otherProps) if (p !== "game_phase") throw new Error(`adapter: event other prop not reproduced: ${p}`);
  const rows = unsorted.map((r, i) => [r, i] as const).sort((a, b) => a[0].seq - b[0].seq || a[1] - b[1]).map((x) => x[0]);
  const order: string[] = [];
  const groups = new Map<string, Field[]>();
  const push = (f: Field) => {
    if (!groups.has(f.name)) {
      order.push(f.name);
      groups.set(f.name, []);
    }
    groups.get(f.name)!.push(f);
  };
  for (const ev of rows) {
    const out: Field[] = [...ev.fields];
    if (ev.raw) out.push({ name: "tick", kind: "i32", value: ev.tick });
    for (const ref of ev.refs) out.push(...refFields(ref, playerProps, unsupported));
    if (ev.nonPlayer && otherProps.includes("game_phase")) {
      const n = (ev as EventRow & { nonPlayerRepeats?: number }).nonPlayerRepeats ?? 1;
      for (let i = 0; i < n; i++) out.push(ev.gamePhase);
    }
    for (const f of out) {
      if (ev.raw && INTERNAL_EVENT_FIELDS.has(f.name)) continue;
      if (ev.raw && f.name === "hitgroup" && f.kind === "i32")
        push({ name: f.name, kind: "str", value: HIT_GROUP[f.value as number] ?? String(f.value) });
      else push(f);
    }
  }
  order.sort();
  const frame: Frame = { columns: [], kinds: [], data: [], emptyList: false };
  for (const name of order) {
    const vals = groups.get(name)!;
    const kind = vals.find((v) => v.kind !== null)?.kind ?? "null";
    frame.columns.push(name);
    frame.kinds.push(kind);
    frame.data.push(vals.map((v) => (v.kind === kind ? jsonCell(v.value) : null)));
  }
  if (frame.columns.length === 0) frame.emptyList = true;
  return frame;
}

/** maps.rs NON_MULTITHREADABLE_PROPS (real names) and the real names of the custom friendly props. */
const NON_MULTITHREADABLE = new Set([
  "CCSPlayerController.CCSPlayerController_ActionTrackingServices.m_iUtilityDamage",
  "CCSPlayerController.CCSPlayerController_ActionTrackingServices.CSPerRoundStats_t.m_iCashEarned",
  "CCSPlayerController.CCSPlayerController_ActionTrackingServices.m_iEnemiesFlashed",
  "CCSPlayerController.CCSPlayerController_ActionTrackingServices.m_iDamage",
  "CCSPlayerController.CCSPlayerController_ActionTrackingServices.m_iObjective",
  "CCSPlayerPawn.CCSPlayer_MovementServices.m_flFallVelocity",
  "CCSPlayerPawn.CCSPlayer_MovementServices.m_flLastDuckTime",
  "CCSPlayerPawn.CCSPlayer_MovementServices.m_bDucked",
  "CCSPlayerPawn.CCSPlayer_MovementServices.m_bInCrouch",
  "CCSPlayerPawn.CCSPlayer_MovementServices.m_nCrouchState",
  "CCSPlayerPawn.CCSPlayer_WeaponServices.m_flNextAttack",
  "CCSPlayerPawn.CCSPlayer_MovementServices.m_nDuckTimeMsecs",
  "CCSPlayerController.CCSPlayerController_ActionTrackingServices.CSPerRoundStats_t.m_iLiveTime",
  "m_pReserveAmmo",
  "CCSPlayerPawn.CCSPlayer_MovementServices.m_bInDuckJump",
  "CCSPlayerPawn.CCSPlayer_MovementServices.m_bDucking",
  "CCSPlayerPawn.CCSPlayer_MovementServices.m_nJumpTimeMsecs",
]);
const REAL_NAME: Record<string, string> = { total_ammo_left: "m_pReserveAmmo", active_weapon_ammo: "m_iClip1" };

/** Value of a prop for one player at collection i (rules/team props from their own timelines). */
function valueAt(store: Store, tl: Timeline[], prop: string, i: number): Cell {
  const plan = store.plan;
  if (!plan) return undefined;
  const ix = plan.index.get(prop);
  if (!ix) return undefined;
  if (ix.where === "player") return tl[ix.j]!.at(i);
  if (ix.where === "rules") return store.rulesTL[ix.j]!.at(i);
  // collect_data.rs find_team_prop: team of the pawn (m_iTeamNum), then that CCSTeam entity
  const team = tl[plan.index.get("team_num")!.j]!.at(i);
  if (typeof team !== "number" || team < 1 || team > 3) return undefined;
  return store.teamTL.get(team)?.[ix.j]!.at(i);
}

function frameFromTicks(store: Store, props: string[], ticks: number[] | null, players: string[] | null): ColumnarFrame {
  for (const p of props)
    if (realName(p) === undefined && !CUSTOM_ORDER.includes(p) && p !== "game_time") throw new Error(`adapter: property not reproduced: ${p}`);
  const fi = store.keys.firstIndex;
  const schemaProps = props.filter((p) => realName(p) !== undefined && fi.has(realName(p)!)).sort((a, b) => fi.get(realName(a)!)! - fi.get(realName(b)!)!);
  const ordered = [...schemaProps, ...CUSTOM_ORDER.filter((p) => props.includes(p)), ...(props.includes("game_time") ? ["game_time"] : [])];
  const single = props.some((p) => NON_MULTITHREADABLE.has(FRIENDLY_PATH[p] ?? REAL_NAME[p] ?? p));
  const presentCol = single ? store.presentSingle : store.presentChunk;
  const wantTicks = ticks && ticks.length > 0 ? new Set(ticks) : null;
  const wantPlayers = players && players.length > 0 ? new Set(players) : null;
  const cols = ordered.map((p) => new ColumnBuilder(p, PROP_KIND[p]! as Kind));
  const tickCol = new ColumnBuilder("tick", "i32");
  const sidCol = new ColumnBuilder("steamid", "u64");
  const nameCol = new ColumnBuilder("name", "str");
  const needsVel = ordered.some((p) => p.startsWith("velocity"));
  const hist = new Map<string, { last: number[] | null; prev: number[] | null }>();
  const AX: Record<string, number> = { velocity_X: 0, velocity_Y: 1, velocity_Z: 2 };
  let chunkSeen = -1;
  const nCol = store.colTick.length;
  for (let i = 0; i < nCol; i++) {
    const tick = store.colTick.get(i);
    if (!single && store.colChunk.get(i) !== chunkSeen) {
      chunkSeen = store.colChunk.get(i);
      hist.clear(); // velocity history lives in the chunk's SecondPassParser
    }
    if (wantTicks && !wantTicks.has(tick)) continue; // event_with_velocity is false for parse_ticks
    const rowsSids: string[] = [];
    for (const sid of store.presentSets[presentCol.get(i)]!) {
      if (wantPlayers && !wantPlayers.has(store.keySteamid.get(sid)!)) continue;
      rowsSids.push(sid);
      const tl = store.timelines.get(sid)!;
      for (let j = 0; j < ordered.length; j++) {
        const p = ordered[j]!;
        let v: Cell;
        if (p === "game_time") v = Math.fround(store.colNetTick.get(i) / 64);
        else if (p.startsWith("velocity")) {
          const h = hist.get(sid);
          if (!h || !h.last || !h.prev) v = undefined;
          else {
            const d = [0, 1, 2].map((k) => Math.fround(Math.fround(h.last![k]! * 64) - Math.fround(h.prev![k]! * 64)));
            v = p === "velocity" ? Math.fround(Math.sqrt(Math.fround(Math.fround(d[0]! * d[0]!) + Math.fround(d[1]! * d[1]!)))) : d[AX[p]!];
          }
        } else v = valueAt(store, tl, p, i);
        cols[j]!.push(v);
      }
      tickCol.push(tick);
      sidCol.push(store.keySteamid.get(sid)!);
      nameCol.push(store.names.get(sid)?.at(i) ?? null);
    }
    if (needsVel) {
      for (const sid of rowsSids) {
        const tl = store.timelines.get(sid)!;
        const xyz = ["X", "Y", "Z"].map((a) => valueAt(store, tl, a, i));
        const h = hist.get(sid) ?? { last: null, prev: null };
        h.prev = h.last;
        h.last = xyz.every((v) => typeof v === "number") ? (xyz as number[]) : null;
        hist.set(sid, h);
      }
    }
  }
  // p3_frame_from_df: a column without any value (PropColumn data None) is not emitted
  const columns = cols.filter((c) => c.missing < c.n);
  columns.push(tickCol, sidCol, nameCol);
  return { columnar: true, emptyList: false, columns };
}

function frameFromGrenades(store: Store): ColumnarFrame {
  const g = store.grenades;
  const n = g.tick.length;
  const type = new ColumnBuilder("grenade_type", "str");
  const entity = new ColumnBuilder("grenade_entity_id", "i32");
  const x = new ColumnBuilder("x", "f32");
  const y = new ColumnBuilder("y", "f32");
  const z = new ColumnBuilder("z", "f32");
  const tick = new ColumnBuilder("tick", "i32");
  const steamid = new ColumnBuilder("steamid", "u64");
  const name = new ColumnBuilder("name", "str");
  const f = (c: typeof g.x, i: number) => (c.isNull[i] ? null : c.a[i]!);
  for (let i = 0; i < n; i++) {
    type.push(g.type.get(i));
    entity.push(g.entity.get(i));
    x.push(f(g.x, i));
    y.push(f(g.y, i));
    z.push(f(g.z, i));
    tick.push(g.tick.get(i));
    steamid.push(g.steamid.get(i));
    name.push(g.name.get(i));
  }
  return { columnar: true, emptyList: false, columns: [type, entity, x, y, z, tick, steamid, name] };
}

function headerDict(h: Any): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of [
    "addons", "allow_clientside_entities", "allow_clientside_particles", "client_name", "demo_file_stamp",
    "demo_version_guid", "demo_version_name", "fullpackets_version", "game_directory", "map_name",
    "patch_version", "server_name",
  ]) {
    const v = h[k];
    if (v === undefined || v === null) continue;
    out[k] = String(v);
  }
  return out;
}

export interface Cs2parserBridge {
  call(method: string, argsJson: string): string;
  /** GPF1/GPB1 binary transport (TRANSPORT=binary in the shim); same frames as `call`. */
  callBinary(method: string, argsJson: string): Uint8Array;
  probe(label: string): void;
}

/** The gpBridge the shim calls (JSON transport only: there is no callBinary on purpose). */
export async function createCs2parserBridge(
  demo: string | Uint8Array,
  records: unknown[],
  onProgress?: (fraction: number, stage: string) => void,
): Promise<{ bridge: Cs2parserBridge; stats: () => unknown; store: Store }> {
  let collected: Awaited<ReturnType<typeof collect>>;
  try {
    collected = await collect(demo, onProgress);
  } catch (e) {
    // Fail closed: the adapter could not read the demo (scan or cs2parser error). Every call
    // answers with an error, as demoparser2 does for a demo it cannot parse; nothing is invented.
    const message = `adapter: demo not readable by the cs2parser adapter: ${String((e as Error)?.message ?? e)}`;
    const fail = JSON.stringify({ value: null, error: message, errorKind: "error" });
    const encoder = new TextEncoder();
    const bridge: Cs2parserBridge = {
      call: () => fail,
      callBinary: () => encoder.encode("GPE1" + JSON.stringify({ error: message, errorKind: "error" })),
      probe() {},
    };
    const empty = new Store({});
    return { bridge, stats: () => ({ failedClosed: message }), store: empty };
  }
  const { store, stats } = collected;
  const calls: { method: string; ms: number; error: string | null }[] = [];
  const answer = (value: unknown) => JSON.stringify({ value, error: null });
  const fail = (error: string) => JSON.stringify({ value: null, error, errorKind: "error" });
  /** The answer of one call: a JSON value, or a typed column frame (large calls). Throws on error. */
  const compute = (method: string, a: Any): { value: unknown } | { columnar: ColumnarFrame } => {
    if (store.unsupported.has("hook-integrity-mismatch")) throw new Error("adapter: cs2parser hook integrity mismatch");
    switch (method) {
      case "parseHeader":
        return { value: headerDict(store.header) };
      case "listGameEventsNormal":
        return { value: [...store.eventNames] };
      case "listUpdatedFieldsNormal":
        // parse_demo.rs combine_outputs: all_prop_names.sort(); dedup()
        return { value: [...store.updatedFields].sort() };
      case "parsePlayerInfoFrame": {
        const ps = store.playerMd;
        return {
          value: {
            columns: ["steamid", "name", "team_number"],
            kinds: ["u64", "str", "i32"],
            data: [ps.map((p) => p.steamid), ps.map((p) => p.name), ps.map((p) => p.team)],
            emptyList: false,
          },
        };
      }
      case "parseEventFrame": {
        const rows = store.events.filter((e) => e.name === a.event_name);
        return { value: frameFromEvents(rows, a.player ?? [], a.other ?? [], store.unsupported) };
      }
      case "parseTicksFrame":
        return { columnar: frameFromTicks(store, a.props, a.ticks ?? null, a.players ?? null) };
      case "parseGrenadesFrame":
        return { columnar: frameFromGrenades(store) };
      default:
        throw new Error(`adapter: method not reproduced: ${method}`);
    }
  };
  const bridge: Cs2parserBridge = {
    call(method, argsJson) {
      const t = performance.now();
      let out: string;
      let err: string | null = null;
      try {
        const r = compute(method, JSON.parse(argsJson));
        out = answer("columnar" in r ? columnarToJson(r.columnar) : r.value);
      } catch (e) {
        err = String((e as Error)?.message ?? e);
        out = fail(err);
      }
      calls.push({ method, ms: performance.now() - t, error: err });
      records.push({ method, transport: "json", eventName: null, batchSize: null, durationMs: performance.now() - t, preloadMs: 0, wasmMemoryBytes: null, resultChars: out.length, resultBytes: 0, pythonHeapBeforeBytes: null, pythonHeapAfterBytes: null, input: "stream", instanceReused: false, stream: null, error: err, errorKind: null });
      return out;
    },
    callBinary(method, argsJson) {
      const t = performance.now();
      let out: Uint8Array;
      let err: string | null = null;
      try {
        const a = JSON.parse(argsJson);
        if (method === "parseEventFrames") {
          const entries = (a.event_names as string[]).map((name) => {
            try {
              const r = compute("parseEventFrame", { event_name: name, player: a.player ?? [], other: a.other ?? [] }) as { value: JsonFrame };
              return { name, frame: r.value };
            } catch (e) {
              return { name, error: String((e as Error)?.message ?? e) };
            }
          });
          out = encodeGpb1(entries);
        } else if (method === "parseEventFrame" || method === "parseTicksFrame" || method === "parseGrenadesFrame") {
          const r = compute(method, a);
          out = "columnar" in r ? encodeGpf1Columnar(r.columnar) : encodeGpf1(r.value as JsonFrame);
        } else {
          err = `adapter: no binary form of ${method}`;
          out = encodeGpe1(err, "error");
        }
      } catch (e) {
        err = String((e as Error)?.message ?? e);
        out = encodeGpe1(err, "error");
      }
      calls.push({ method: `${method}#binary`, ms: performance.now() - t, error: err });
      records.push({ method, transport: "binary", eventName: null, batchSize: null, durationMs: performance.now() - t, preloadMs: 0, wasmMemoryBytes: null, resultChars: 0, resultBytes: out.byteLength, pythonHeapBeforeBytes: null, pythonHeapAfterBytes: null, input: "stream", instanceReused: false, stream: null, error: err, errorKind: null });
      return out;
    },
    probe() {},
  };
  return { bridge, stats: () => ({ ...stats, unsupported: [...store.unsupported], calls }), store };
}
