/**
 * Lab 5.1 — message-order scan of a CS2 demo (laboratory only).
 *
 * demoparser2 handles the messages of a packet in wire order: a game event that precedes the
 * svc_PacketEntities of its packet sees the entity state before that packet, one that follows
 * sees the state after it, and the per-tick collection runs right after each PacketEntities
 * (demoparser2 second_pass/parser.rs parse_packet_from_bitreader). cs2parser applies all the
 * PacketEntities of a packet first and emits the packet's game events afterwards, through a
 * queue flushed at the next tick. To reproduce demoparser2, the adapter needs the wire order,
 * which this scan reads from the file: frames, snappy, CDemoPacket.data, message ids.
 *
 * The scan only reads message ids, the frame tick and net_Tick values; it decodes no entity.
 */
export const MSG = {
  net_Tick: 4,
  net_SetConVar: 6,
  svc_PacketEntities: 55,
  GE_Source1LegacyGameEvent: 207,
  UM_SayText: 117,
  UM_SayText2: 118,
  CS_UM_ServerRankUpdate: 352,
  GE_FireBulletsId: 452,
  GE_PlayerBulletHitId: 453,
} as const;

const DEM = { Stop: 0, Packet: 7, SignonPacket: 8, FullPacket: 13 } as const;

export interface ScannedPacket {
  /** frame tick as demoparser2 stores it (`tick as i32`, so 0xFFFFFFFF -> -1) */
  tick: number;
  full: boolean;
  /** message ids in wire order */
  ids: number[];
  /** net_Tick value in force right after each PacketEntities of this packet */
  peNetTicks: number[];
  /** wire position of each PacketEntities of this packet */
  peMsgIndex: number[];
}

export interface Occurrence {
  packet: number;
  /** PacketEntities messages of the same packet that come before this message */
  pesBefore: number;
  tick: number;
  /** position of the message in its packet (wire order) */
  msgIndex: number;
}

export interface DemoScan {
  packets: ScannedPacket[];
  gameEvents: Occurrence[];
  fireBullets: Occurrence[];
  rankUpdates: Occurrence[];
  convars: Occurrence[];
  sayText: Occurrence[];
  sayText2: Occurrence[];
  bulletHits: Occurrence[];
  multiPePackets: number;
  frames: number;
  /** CDemoSendTables.data and the class network names (CDemoClassInfo), for the naming port */
  sendTablesData: Uint8Array | null;
  classNames: string[];
}

function varint(buf: Uint8Array, pos: { p: number }): number {
  let result = 0;
  let shift = 0;
  for (;;) {
    const b = buf[pos.p++];
    if (b === undefined) throw new RangeError("varint past end");
    result += (b & 0x7f) * 2 ** shift;
    if ((b & 0x80) === 0) return result;
    shift += 7;
    if (shift > 63) throw new RangeError("varint too long");
  }
}

/** First length-delimited field `field` of a protobuf message. */
function lenField(buf: Uint8Array, field: number): Uint8Array | null {
  const pos = { p: 0 };
  while (pos.p < buf.length) {
    const key = varint(buf, pos);
    const f = Math.floor(key / 8);
    const wt = key & 7;
    if (wt === 0) varint(buf, pos);
    else if (wt === 1) pos.p += 8;
    else if (wt === 5) pos.p += 4;
    else if (wt === 2) {
      const len = varint(buf, pos);
      if (f === field) return buf.subarray(pos.p, pos.p + len);
      pos.p += len;
    } else throw new Error(`protobuf wire type ${wt}`);
  }
  return null;
}
function varintField(buf: Uint8Array, field: number): number | null {
  const pos = { p: 0 };
  while (pos.p < buf.length) {
    const key = varint(buf, pos);
    const f = Math.floor(key / 8);
    const wt = key & 7;
    if (wt === 0) {
      const v = varint(buf, pos);
      if (f === field) return v;
    } else if (wt === 1) pos.p += 8;
    else if (wt === 5) pos.p += 4;
    else if (wt === 2) pos.p += varint(buf, pos);
    else throw new Error(`protobuf wire type ${wt}`);
  }
  return null;
}

/** Bit reader with the demoparser2/Valve bit order (LSB first). */
class Bits {
  private bit = 0;
  constructor(private readonly b: Uint8Array) {}
  remaining(): number {
    return this.b.length * 8 - this.bit;
  }
  read(n: number): number {
    let v = 0;
    let got = 0;
    while (got < n) {
      const off = this.bit & 7;
      const take = Math.min(8 - off, n - got);
      const bits = (this.b[this.bit >> 3]! >> off) & ((1 << take) - 1);
      v += bits * 2 ** got;
      got += take;
      this.bit += take;
    }
    return v;
  }
  skip(nBytes: number) {
    this.bit += nBytes * 8;
  }
  ubitvar(): number {
    const ret = this.read(6);
    switch (ret & 0x30) {
      case 16:
        return (ret & 15) | (this.read(4) << 4);
      case 32:
        return (ret & 15) | (this.read(8) << 4);
      case 48:
        return (ret & 15) + this.read(28) * 16;
      default:
        return ret;
    }
  }
  varint32(): number {
    let result = 0;
    for (let i = 0; i < 5; i++) {
      const b = this.read(8);
      result |= (b & 0x7f) << (7 * i);
      if ((b & 0x80) === 0) break;
    }
    return result >>> 0;
  }
  bytes(n: number): Uint8Array {
    if ((this.bit & 7) === 0) {
      const s = this.bit >> 3;
      this.bit += n * 8;
      return this.b.subarray(s, s + n);
    }
    const out = new Uint8Array(n);
    for (let i = 0; i < n; i++) out[i] = this.read(8);
    return out;
  }
}

/** CDemoClassInfo { repeated class_t classes = 1 { class_id = 1; network_name = 2; } } */
function classNamesOf(body: Uint8Array): string[] {
  const out: string[] = [];
  const dec = new TextDecoder();
  const pos = { p: 0 };
  while (pos.p < body.length) {
    const key = varint(body, pos);
    const wt = key & 7;
    if (wt !== 2) {
      if (wt === 0) varint(body, pos);
      else if (wt === 1) pos.p += 8;
      else if (wt === 5) pos.p += 4;
      continue;
    }
    const len = varint(body, pos);
    const sub = body.subarray(pos.p, pos.p + len);
    pos.p += len;
    if (key >> 3 !== 1) continue;
    const name = lenField(sub, 2);
    if (name) out.push(dec.decode(name));
  }
  return out;
}

export function scanDemo(file: Uint8Array, snappy: (input: Uint8Array) => Uint8Array): DemoScan {
  const packets: ScannedPacket[] = [];
  const scan: DemoScan = { packets, gameEvents: [], fireBullets: [], rankUpdates: [], convars: [], sayText: [], sayText2: [], bulletHits: [], multiPePackets: 0, frames: 0, sendTablesData: null, classNames: [] };
  let netTick = 0;
  const pos = { p: 16 };
  while (pos.p + 3 <= file.length) {
    const cmd = varint(file, pos);
    const rawTick = varint(file, pos);
    const size = varint(file, pos);
    scan.frames++;
    const tick = rawTick > 0x7fffffff ? rawTick - 0x100000000 : rawTick;
    const type = cmd & ~64;
    const compressed = (cmd & 64) !== 0;
    if (pos.p + size > file.length) break;
    const payload = file.subarray(pos.p, pos.p + size);
    pos.p += size;
    if (type === DEM.Stop) break;
    if (type === 4 || type === 5) {
      const body = compressed ? snappy(payload) : payload;
      if (type === 4) scan.sendTablesData = lenField(body, 1)?.slice() ?? null;
      else scan.classNames = classNamesOf(body);
      continue;
    }
    if (type !== DEM.Packet && type !== DEM.SignonPacket && type !== DEM.FullPacket) continue;
    const body = compressed ? snappy(payload) : payload;
    let data: Uint8Array | null;
    if (type === DEM.FullPacket) {
      const pkt = lenField(body, 2);
      data = pkt ? lenField(pkt, 3) : null;
      // cs2parser parses the embedded packet only when it carries data (fullPacket.packet?.data)
      if (!data || data.length === 0) continue;
    } else {
      data = lenField(body, 3) ?? new Uint8Array(0);
    }
    const packetIndex = packets.length;
    const ids: number[] = [];
    const peNetTicks: number[] = [];
    const peMsgIndex: number[] = [];
    let pes = 0;
    const bits = new Bits(data);
    while (bits.remaining() > 8) {
      const id = bits.ubitvar();
      const len = bits.varint32();
      const msg = id === MSG.net_Tick ? bits.bytes(len) : (bits.skip(len), null);
      const occ = { packet: packetIndex, pesBefore: pes, tick, msgIndex: ids.length };
      ids.push(id);
      switch (id) {
        case MSG.net_Tick:
          netTick = varintField(msg!, 1) ?? 0;
          break;
        case MSG.svc_PacketEntities:
          pes++;
          peNetTicks.push(netTick);
          peMsgIndex.push(occ.msgIndex);
          break;
        case MSG.GE_Source1LegacyGameEvent:
          scan.gameEvents.push(occ);
          break;
        case MSG.GE_FireBulletsId:
          scan.fireBullets.push(occ);
          break;
        case MSG.CS_UM_ServerRankUpdate:
          scan.rankUpdates.push(occ);
          break;
        case MSG.net_SetConVar:
          scan.convars.push(occ);
          break;
        case MSG.UM_SayText:
          scan.sayText.push(occ);
          break;
        case MSG.UM_SayText2:
          scan.sayText2.push(occ);
          break;
        case MSG.GE_PlayerBulletHitId:
          scan.bulletHits.push(occ);
          break;
      }
    }
    if (pes > 1) scan.multiPePackets++;
    packets.push({ tick, full: type === DEM.FullPacket, ids, peNetTicks, peMsgIndex });
  }
  return scan;
}
