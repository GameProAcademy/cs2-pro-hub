/**
 * Lab 5.1 — demoparser2 property naming (list_updated_fields), ported from demoparser2 0.42.2
 * first_pass/sendtables.rs (create_fields, generate_serializer, create_field, find_field_type,
 * find_category) and first_pass/prop_controller.rs (traverse_fields, handle_prop).
 *
 * demoparser2 lists `ValueField.full_name` of every decoded value field (second_pass/entities.rs,
 * listen_to_props). full_name starts as the bare var_name and is rewritten by handle_prop when the
 * serializer that holds the field is traversed; only serializers whose name contains one of a
 * fixed list of words are traversed, fields inside arrays of structs are not, and a serializer is
 * cloned into the fields that reference it in the state it has at that moment. The adapter rebuilds
 * the same tree from the demo's CSVCMsg_FlattenedSerializer and, in the same walk, the name
 * cs2parser gives each field, so a property cs2parser decoded can be listed under demoparser2's name.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

interface FieldType {
  base: string;
  generic: FieldType | null;
  pointer: boolean;
  count: number | null;
}

type F =
  | { kind: "value"; varName: string; sendNode: string; fullName: string }
  | { kind: "array"; varName: string; sendNode: string; inner: F; length: number }
  | { kind: "vector"; varName: string; sendNode: string; inner: F }
  | { kind: "ser"; ser: Ser }
  | { kind: "ptr"; ser: Ser }
  | { kind: "none" };
interface Ser {
  name: string;
  fields: F[];
}

const RE = /([^<[*]+)(<\s(.*)\s>)?(\*)?(\[(.*)\])?/;
const POINTER_TYPES = ["CBodyComponent", "CLightComponent", "CPhysicsComponent", "CRenderComponent", "CPlayerLocalData"];

function findFieldType(name: string): FieldType {
  const m = RE.exec(name);
  if (!m) throw new Error(`field type ${name}`);
  const base = m[1] ?? "";
  const pointer = m[4] === "*" ? true : POINTER_TYPES.includes(name);
  return {
    base,
    pointer,
    generic: m[3] !== undefined ? findFieldType(m[3]) : null,
    count: m[6] !== undefined ? Number.parseInt(m[6], 10) || 0 : null,
  };
}

function category(ft: FieldType, serName: string | null): "pointer" | "vector" | "array" | "value" {
  if (ft.pointer || POINTER_TYPES.includes(ft.base)) return "pointer";
  if (serName !== null || ft.base === "CUtlVector" || ft.base === "CNetworkUtlVectorBase") return "vector";
  if (ft.count !== null && ft.base !== "char") return "array";
  return "value";
}

function clone(f: F): F {
  switch (f.kind) {
    case "value":
      return { ...f };
    case "array":
      return { ...f, inner: clone(f.inner) };
    case "vector":
      return { ...f, inner: clone(f.inner) };
    case "ser":
    case "ptr":
      return { kind: f.kind, ser: cloneSer(f.ser) };
    default:
      return f;
  }
}
function cloneSer(s: Ser): Ser {
  return { name: s.name, fields: s.fields.map(clone) };
}

const TRAVERSED = ["Player", "Controller", "Team", "Weapon", "AK", "cell", "vec", "Projectile", "Knife", "CDEagle", "Rules", "C4", "Grenade", "Flash", "Molo", "Inc", "Infer"];

/** prop_controller.rs traverse_fields, names only. */
function traverse(fields: F[], serName: string) {
  for (const f of fields) {
    switch (f.kind) {
      case "value":
        f.fullName = `${serName}.${f.varName}`;
        break;
      case "ser":
        // a plain Serializer field only appears as the element of a vector or array
        traverse(f.ser.fields, `${serName}.${f.ser.name}`);
        break;
      case "ptr":
        traverse(f.ser.fields, `${serName}.${f.ser.name}`);
        break;
      case "array":
        if (f.inner.kind === "value") f.inner.fullName = `${serName}.${f.inner.varName}`;
        break;
      case "vector": {
        const inner = f.inner;
        if (inner.kind === "ser") {
          for (const v of inner.ser.fields) if (v.kind === "value") v.fullName = `${serName}.${v.varName}`;
          traverse(inner.ser.fields, `${serName}.${inner.ser.name}`);
        } else if (inner.kind === "value") inner.fullName = `${serName}.${inner.varName}`;
        break;
      }
      default:
        break;
    }
  }
}

export interface NameMap {
  /** `${cs2parserKey}` (values, fixed arrays, vectors of values) -> demoparser2 full_name */
  plain: Map<string, string>;
  /** `${containerKey}\u0000${subKey}` (fields of vector/array elements) -> demoparser2 full_name */
  sub: Map<string, string>;
  vectorsOfValues: Set<string>;
  classes: number;
}

/**
 * @param sendTablesData CDemoSendTables.data (varint length + CSVCMsg_FlattenedSerializer)
 * @param decodeFlattened cs2parser's CSVCMsg_FlattenedSerializer.decode
 * @param classNames network names of the demo's classes (CDemoClassInfo)
 */
export function buildNameMap(sendTablesData: Uint8Array, decodeFlattened: (b: Uint8Array) => Any, classNames: Set<string>): NameMap {
  let p = 0;
  let len = 0;
  let shift = 0;
  for (;;) {
    const b = sendTablesData[p++]!;
    len |= (b & 0x7f) << shift;
    if ((b & 0x80) === 0) break;
    shift += 7;
  }
  const msg = decodeFlattened(sendTablesData.subarray(p, p + len));
  const sym = (i: number | undefined) => (i === undefined ? undefined : msg.symbols[i]);
  interface CF {
    varName: string;
    sendNode: string;
    serName: string | null;
    ft: FieldType;
    cat: string;
    enumType: F | null;
  }
  const cfs: CF[] = msg.fields.map((f: Any) => {
    const ft = findFieldType(sym(f.var_type_sym)!);
    const serName = f.field_serializer_name_sym !== undefined ? sym(f.field_serializer_name_sym)! : null;
    return { varName: sym(f.var_name_sym)!, sendNode: sym(f.send_node_sym ?? 0) ?? "", serName, ft, cat: category(ft, serName), enumType: null };
  });
  const serializers = new Map<string, Ser>();
  const createField = (cf: CF): F => {
    let element: F;
    if (cf.serName !== null) {
      const ser = serializers.get(cf.serName);
      if (!ser) throw new Error(`serializer ${cf.serName} not found`);
      element = cf.cat === "pointer" ? { kind: "ptr", ser: cloneSer(ser) } : { kind: "ser", ser: cloneSer(ser) };
    } else element = { kind: "value", varName: cf.varName, sendNode: cf.sendNode, fullName: cf.varName };
    if (cf.cat === "array") return { kind: "array", varName: cf.varName, sendNode: cf.sendNode, inner: element, length: cf.ft.count ?? 0 };
    if (cf.cat === "vector") return { kind: "vector", varName: cf.varName, sendNode: cf.sendNode, inner: element };
    return element;
  };
  const out: NameMap = { plain: new Map(), sub: new Map(), vectorsOfValues: new Set(), classes: 0 };
  for (const s of msg.serializers) {
    const name = sym(s.serializer_name_sym)!;
    const fields: F[] = [];
    for (const fi of s.fields_index as number[]) {
      const cf = cfs[fi];
      if (!cf) {
        fields.push({ kind: "none" });
        continue;
      }
      if (cf.enumType === null) cf.enumType = createField(cf);
      fields.push(clone(cf.enumType));
    }
    const ser: Ser = { name, fields };
    if (TRAVERSED.some((w) => name.includes(w))) traverse(ser.fields, name);
    serializers.set(name, ser);
    if (classNames.has(name)) {
      out.classes++;
      mapNames(ser.fields, name, null, out);
    }
  }
  return out;
}

/** Walks the tree with cs2parser's naming (entityParser traverseFields) and records each leaf. */
function mapNames(fields: F[], csPrefix: string, container: string | null, out: NameMap) {
  const q = (f: { sendNode: string; varName: string }) => (f.sendNode ? `${f.sendNode}.${f.varName}` : f.varName);
  for (const f of fields) {
    switch (f.kind) {
      case "value":
        if (container) out.sub.set(`${container}\u0000${q(f)}`, f.fullName);
        else out.plain.set(`${csPrefix}.${q(f)}`, f.fullName);
        break;
      case "ser":
      case "ptr":
        mapNames(f.ser.fields, `${csPrefix}.${f.ser.name}`, container, out);
        break;
      case "array":
      case "vector": {
        const key = `${csPrefix}.${q(f)}`;
        if (f.inner.kind === "value") {
          if (container) out.sub.set(`${container}\u0000${q(f)}`, f.inner.fullName);
          else out.plain.set(key, f.inner.fullName);
          if (f.kind === "vector") out.vectorsOfValues.add(key);
        } else if (f.inner.kind === "ser" || f.inner.kind === "ptr") {
          mapNames(f.inner.ser.fields, key, container ?? key, out);
        }
        break;
      }
      default:
        break;
    }
  }
}
