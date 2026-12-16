// ../../../node_modules/fzstd/esm/index.mjs
var ab = ArrayBuffer;
var u8 = Uint8Array;
var u16 = Uint16Array;
var i16 = Int16Array;
var i32 = Int32Array;
var slc = function (v, s, e) {
  if (u8.prototype.slice) return u8.prototype.slice.call(v, s, e);
  if (s == null || s < 0) s = 0;
  if (e == null || e > v.length) e = v.length;
  var n = new u8(e - s);
  n.set(v.subarray(s, e));
  return n;
};
var fill = function (v, n, s, e) {
  if (u8.prototype.fill) return u8.prototype.fill.call(v, n, s, e);
  if (s == null || s < 0) s = 0;
  if (e == null || e > v.length) e = v.length;
  for (; s < e; ++s) v[s] = n;
  return v;
};
var cpw = function (v, t, s, e) {
  if (u8.prototype.copyWithin) return u8.prototype.copyWithin.call(v, t, s, e);
  if (s == null || s < 0) s = 0;
  if (e == null || e > v.length) e = v.length;
  while (s < e) {
    v[t++] = v[s++];
  }
};
var ec = [
  "invalid zstd data",
  "window size too large (>2046MB)",
  "invalid block type",
  "FSE accuracy too high",
  "match distance too far back",
  "unexpected EOF",
];
var err = function (ind, msg, nt) {
  var e = new Error(msg || ec[ind]);
  e.code = ind;
  if (Error.captureStackTrace) Error.captureStackTrace(e, err);
  if (!nt) throw e;
  return e;
};
var rb = function (d, b, n) {
  var i = 0,
    o = 0;
  for (; i < n; ++i) o |= d[b++] << (i << 3);
  return o;
};
var b4 = function (d, b) {
  return (d[b] | (d[b + 1] << 8) | (d[b + 2] << 16) | (d[b + 3] << 24)) >>> 0;
};
var rzfh = function (dat, w) {
  var n3 = dat[0] | (dat[1] << 8) | (dat[2] << 16);
  if (n3 == 3126568 && dat[3] == 253) {
    var flg = dat[4];
    var ss = (flg >> 5) & 1,
      cc = (flg >> 2) & 1,
      df = flg & 3,
      fcf = flg >> 6;
    if (flg & 8) err(0);
    var bt = 6 - ss;
    var db = df == 3 ? 4 : df;
    var di = rb(dat, bt, db);
    bt += db;
    var fsb = fcf ? 1 << fcf : ss;
    var fss = rb(dat, bt, fsb) + (fcf == 1 && 256);
    var ws = fss;
    if (!ss) {
      var wb = 1 << (10 + (dat[5] >> 3));
      ws = wb + (wb >> 3) * (dat[5] & 7);
    }
    if (ws > 2145386496) err(1);
    var buf = new u8((w == 1 ? fss || ws : w ? 0 : ws) + 12);
    ((buf[0] = 1), (buf[4] = 4), (buf[8] = 8));
    return {
      b: bt + fsb,
      y: 0,
      l: 0,
      d: di,
      w: w && w != 1 ? w : buf.subarray(12),
      e: ws,
      o: new i32(buf.buffer, 0, 3),
      u: fss,
      c: cc,
      m: Math.min(131072, ws),
    };
  } else if (((n3 >> 4) | (dat[3] << 20)) == 25481893) {
    return b4(dat, 4) + 8;
  }
  err(0);
};
var msb = function (val) {
  var bits = 0;
  for (; 1 << bits <= val; ++bits);
  return bits - 1;
};
var rfse = function (dat, bt, mal) {
  var tpos = (bt << 3) + 4;
  var al = (dat[bt] & 15) + 5;
  if (al > mal) err(3);
  var sz = 1 << al;
  var probs = sz,
    sym = -1,
    re = -1,
    i = -1,
    ht = sz;
  var buf = new ab(512 + (sz << 2));
  var freq = new i16(buf, 0, 256);
  var dstate = new u16(buf, 0, 256);
  var nstate = new u16(buf, 512, sz);
  var bb1 = 512 + (sz << 1);
  var syms = new u8(buf, bb1, sz);
  var nbits = new u8(buf, bb1 + sz);
  while (sym < 255 && probs > 0) {
    var bits = msb(probs + 1);
    var cbt = tpos >> 3;
    var msk = (1 << (bits + 1)) - 1;
    var val = ((dat[cbt] | (dat[cbt + 1] << 8) | (dat[cbt + 2] << 16)) >> (tpos & 7)) & msk;
    var msk1fb = (1 << bits) - 1;
    var msv = msk - probs - 1;
    var sval = val & msk1fb;
    if (sval < msv) ((tpos += bits), (val = sval));
    else {
      tpos += bits + 1;
      if (val > msk1fb) val -= msv;
    }
    freq[++sym] = --val;
    if (val == -1) {
      probs += val;
      syms[--ht] = sym;
    } else probs -= val;
    if (!val) {
      do {
        var rbt = tpos >> 3;
        re = ((dat[rbt] | (dat[rbt + 1] << 8)) >> (tpos & 7)) & 3;
        tpos += 2;
        sym += re;
      } while (re == 3);
    }
  }
  if (sym > 255 || probs) err(0);
  var sympos = 0;
  var sstep = (sz >> 1) + (sz >> 3) + 3;
  var smask = sz - 1;
  for (var s = 0; s <= sym; ++s) {
    var sf = freq[s];
    if (sf < 1) {
      dstate[s] = -sf;
      continue;
    }
    for (i = 0; i < sf; ++i) {
      syms[sympos] = s;
      do {
        sympos = (sympos + sstep) & smask;
      } while (sympos >= ht);
    }
  }
  if (sympos) err(0);
  for (i = 0; i < sz; ++i) {
    var ns = dstate[syms[i]]++;
    var nb = (nbits[i] = al - msb(ns));
    nstate[i] = (ns << nb) - sz;
  }
  return [
    (tpos + 7) >> 3,
    {
      b: al,
      s: syms,
      n: nbits,
      t: nstate,
    },
  ];
};
var rhu = function (dat, bt) {
  var i = 0,
    wc = -1;
  var buf = new u8(292),
    hb = dat[bt];
  var hw = buf.subarray(0, 256);
  var rc = buf.subarray(256, 268);
  var ri = new u16(buf.buffer, 268);
  if (hb < 128) {
    var _a = rfse(dat, bt + 1, 6),
      ebt = _a[0],
      fdt = _a[1];
    bt += hb;
    var epos = ebt << 3;
    var lb = dat[bt];
    if (!lb) err(0);
    var st1 = 0,
      st2 = 0,
      btr1 = fdt.b,
      btr2 = btr1;
    var fpos = (++bt << 3) - 8 + msb(lb);
    for (;;) {
      fpos -= btr1;
      if (fpos < epos) break;
      var cbt = fpos >> 3;
      st1 += ((dat[cbt] | (dat[cbt + 1] << 8)) >> (fpos & 7)) & ((1 << btr1) - 1);
      hw[++wc] = fdt.s[st1];
      fpos -= btr2;
      if (fpos < epos) break;
      cbt = fpos >> 3;
      st2 += ((dat[cbt] | (dat[cbt + 1] << 8)) >> (fpos & 7)) & ((1 << btr2) - 1);
      hw[++wc] = fdt.s[st2];
      btr1 = fdt.n[st1];
      st1 = fdt.t[st1];
      btr2 = fdt.n[st2];
      st2 = fdt.t[st2];
    }
    if (++wc > 255) err(0);
  } else {
    wc = hb - 127;
    for (; i < wc; i += 2) {
      var byte = dat[++bt];
      hw[i] = byte >> 4;
      hw[i + 1] = byte & 15;
    }
    ++bt;
  }
  var wes = 0;
  for (i = 0; i < wc; ++i) {
    var wt = hw[i];
    if (wt > 11) err(0);
    wes += wt && 1 << (wt - 1);
  }
  var mb = msb(wes) + 1;
  var ts = 1 << mb;
  var rem = ts - wes;
  if (rem & (rem - 1)) err(0);
  hw[wc++] = msb(rem) + 1;
  for (i = 0; i < wc; ++i) {
    var wt = hw[i];
    ++rc[(hw[i] = wt && mb + 1 - wt)];
  }
  var hbuf = new u8(ts << 1);
  var syms = hbuf.subarray(0, ts),
    nb = hbuf.subarray(ts);
  ri[mb] = 0;
  for (i = mb; i > 0; --i) {
    var pv = ri[i];
    fill(nb, i, pv, (ri[i - 1] = pv + rc[i] * (1 << (mb - i))));
  }
  if (ri[0] != ts) err(0);
  for (i = 0; i < wc; ++i) {
    var bits = hw[i];
    if (bits) {
      var code = ri[bits];
      fill(syms, i, code, (ri[bits] = code + (1 << (mb - bits))));
    }
  }
  return [
    bt,
    {
      n: nb,
      b: mb,
      s: syms,
    },
  ];
};
var dllt = rfse(
  /* @__PURE__ */ new u8([
    81, 16, 99, 140, 49, 198, 24, 99, 12, 33, 196, 24, 99, 102, 102, 134, 70, 146, 4,
  ]),
  0,
  6,
)[1];
var dmlt = rfse(
  /* @__PURE__ */ new u8([
    33, 20, 196, 24, 99, 140, 33, 132, 16, 66, 8, 33, 132, 16, 66, 8, 33, 68, 68, 68, 68, 68, 68,
    68, 68, 36, 9,
  ]),
  0,
  6,
)[1];
var doct = rfse(
  /* @__PURE__ */ new u8([32, 132, 16, 66, 102, 70, 68, 68, 68, 68, 36, 73, 2]),
  0,
  5,
)[1];
var b2bl = function (b, s) {
  var len = b.length,
    bl = new i32(len);
  for (var i = 0; i < len; ++i) {
    bl[i] = s;
    s += 1 << b[i];
  }
  return bl;
};
var llb = /* @__PURE__ */ new u8(
  /* @__PURE__ */ new i32([0, 0, 0, 0, 16843009, 50528770, 134678020, 202050057, 269422093]).buffer,
  0,
  36,
);
var llbl = /* @__PURE__ */ b2bl(llb, 0);
var mlb = /* @__PURE__ */ new u8(
  /* @__PURE__ */ new i32([
    0, 0, 0, 0, 0, 0, 0, 0, 16843009, 50528770, 117769220, 185207048, 252579084, 16,
  ]).buffer,
  0,
  53,
);
var mlbl = /* @__PURE__ */ b2bl(mlb, 3);
var dhu = function (dat, out, hu) {
  var len = dat.length,
    ss = out.length,
    lb = dat[len - 1],
    msk = (1 << hu.b) - 1,
    eb = -hu.b;
  if (!lb) err(0);
  var st = 0,
    btr = hu.b,
    pos = (len << 3) - 8 + msb(lb) - btr,
    i = -1;
  for (; pos > eb && i < ss;) {
    var cbt = pos >> 3;
    var val = (dat[cbt] | (dat[cbt + 1] << 8) | (dat[cbt + 2] << 16)) >> (pos & 7);
    st = ((st << btr) | val) & msk;
    out[++i] = hu.s[st];
    pos -= btr = hu.n[st];
  }
  if (pos != eb || i + 1 != ss) err(0);
};
var dhu4 = function (dat, out, hu) {
  var bt = 6;
  var ss = out.length,
    sz1 = (ss + 3) >> 2,
    sz2 = sz1 << 1,
    sz3 = sz1 + sz2;
  dhu(dat.subarray(bt, (bt += dat[0] | (dat[1] << 8))), out.subarray(0, sz1), hu);
  dhu(dat.subarray(bt, (bt += dat[2] | (dat[3] << 8))), out.subarray(sz1, sz2), hu);
  dhu(dat.subarray(bt, (bt += dat[4] | (dat[5] << 8))), out.subarray(sz2, sz3), hu);
  dhu(dat.subarray(bt), out.subarray(sz3), hu);
};
var rzb = function (dat, st, out) {
  var _a;
  var bt = st.b;
  var b0 = dat[bt],
    btype = (b0 >> 1) & 3;
  st.l = b0 & 1;
  var sz = (b0 >> 3) | (dat[bt + 1] << 5) | (dat[bt + 2] << 13);
  var ebt = (bt += 3) + sz;
  if (btype == 1) {
    if (bt >= dat.length) return;
    st.b = bt + 1;
    if (out) {
      fill(out, dat[bt], st.y, (st.y += sz));
      return out;
    }
    return fill(new u8(sz), dat[bt]);
  }
  if (ebt > dat.length) return;
  if (btype == 0) {
    st.b = ebt;
    if (out) {
      out.set(dat.subarray(bt, ebt), st.y);
      st.y += sz;
      return out;
    }
    return slc(dat, bt, ebt);
  }
  if (btype == 2) {
    var b3 = dat[bt],
      lbt = b3 & 3,
      sf = (b3 >> 2) & 3;
    var lss = b3 >> 4,
      lcs = 0,
      s4 = 0;
    if (lbt < 2) {
      if (sf & 1) lss |= (dat[++bt] << 4) | (sf & 2 && dat[++bt] << 12);
      else lss = b3 >> 3;
    } else {
      s4 = sf;
      if (sf < 2) ((lss |= (dat[++bt] & 63) << 4), (lcs = (dat[bt] >> 6) | (dat[++bt] << 2)));
      else if (sf == 2)
        ((lss |= (dat[++bt] << 4) | ((dat[++bt] & 3) << 12)),
          (lcs = (dat[bt] >> 2) | (dat[++bt] << 6)));
      else
        ((lss |= (dat[++bt] << 4) | ((dat[++bt] & 63) << 12)),
          (lcs = (dat[bt] >> 6) | (dat[++bt] << 2) | (dat[++bt] << 10)));
    }
    ++bt;
    var buf = out ? out.subarray(st.y, st.y + st.m) : new u8(st.m);
    var spl = buf.length - lss;
    if (lbt == 0) buf.set(dat.subarray(bt, (bt += lss)), spl);
    else if (lbt == 1) fill(buf, dat[bt++], spl);
    else {
      var hu = st.h;
      if (lbt == 2) {
        var hud = rhu(dat, bt);
        lcs += bt - (bt = hud[0]);
        st.h = hu = hud[1];
      } else if (!hu) err(0);
      (s4 ? dhu4 : dhu)(dat.subarray(bt, (bt += lcs)), buf.subarray(spl), hu);
    }
    var ns = dat[bt++];
    if (ns) {
      if (ns == 255) ns = (dat[bt++] | (dat[bt++] << 8)) + 32512;
      else if (ns > 127) ns = ((ns - 128) << 8) | dat[bt++];
      var scm = dat[bt++];
      if (scm & 3) err(0);
      var dts = [dmlt, doct, dllt];
      for (var i = 2; i > -1; --i) {
        var md = (scm >> ((i << 1) + 2)) & 3;
        if (md == 1) {
          var rbuf = new u8([0, 0, dat[bt++]]);
          dts[i] = {
            s: rbuf.subarray(2, 3),
            n: rbuf.subarray(0, 1),
            t: new u16(rbuf.buffer, 0, 1),
            b: 0,
          };
        } else if (md == 2) {
          ((_a = rfse(dat, bt, 9 - (i & 1))), (bt = _a[0]), (dts[i] = _a[1]));
        } else if (md == 3) {
          if (!st.t) err(0);
          dts[i] = st.t[i];
        }
      }
      var _b = (st.t = dts),
        mlt = _b[0],
        oct = _b[1],
        llt = _b[2];
      var lb = dat[ebt - 1];
      if (!lb) err(0);
      var spos = (ebt << 3) - 8 + msb(lb) - llt.b,
        cbt = spos >> 3,
        oubt = 0;
      var lst = ((dat[cbt] | (dat[cbt + 1] << 8)) >> (spos & 7)) & ((1 << llt.b) - 1);
      cbt = (spos -= oct.b) >> 3;
      var ost = ((dat[cbt] | (dat[cbt + 1] << 8)) >> (spos & 7)) & ((1 << oct.b) - 1);
      cbt = (spos -= mlt.b) >> 3;
      var mst = ((dat[cbt] | (dat[cbt + 1] << 8)) >> (spos & 7)) & ((1 << mlt.b) - 1);
      for (++ns; --ns;) {
        var llc = llt.s[lst];
        var lbtr = llt.n[lst];
        var mlc = mlt.s[mst];
        var mbtr = mlt.n[mst];
        var ofc = oct.s[ost];
        var obtr = oct.n[ost];
        cbt = (spos -= ofc) >> 3;
        var ofp = 1 << ofc;
        var off =
          ofp +
          (((dat[cbt] | (dat[cbt + 1] << 8) | (dat[cbt + 2] << 16) | (dat[cbt + 3] << 24)) >>>
            (spos & 7)) &
            (ofp - 1));
        cbt = (spos -= mlb[mlc]) >> 3;
        var ml =
          mlbl[mlc] +
          (((dat[cbt] | (dat[cbt + 1] << 8) | (dat[cbt + 2] << 16)) >> (spos & 7)) &
            ((1 << mlb[mlc]) - 1));
        cbt = (spos -= llb[llc]) >> 3;
        var ll =
          llbl[llc] +
          (((dat[cbt] | (dat[cbt + 1] << 8) | (dat[cbt + 2] << 16)) >> (spos & 7)) &
            ((1 << llb[llc]) - 1));
        cbt = (spos -= lbtr) >> 3;
        lst = llt.t[lst] + (((dat[cbt] | (dat[cbt + 1] << 8)) >> (spos & 7)) & ((1 << lbtr) - 1));
        cbt = (spos -= mbtr) >> 3;
        mst = mlt.t[mst] + (((dat[cbt] | (dat[cbt + 1] << 8)) >> (spos & 7)) & ((1 << mbtr) - 1));
        cbt = (spos -= obtr) >> 3;
        ost = oct.t[ost] + (((dat[cbt] | (dat[cbt + 1] << 8)) >> (spos & 7)) & ((1 << obtr) - 1));
        if (off > 3) {
          st.o[2] = st.o[1];
          st.o[1] = st.o[0];
          st.o[0] = off -= 3;
        } else {
          var idx = off - (ll != 0);
          if (idx) {
            off = idx == 3 ? st.o[0] - 1 : st.o[idx];
            if (idx > 1) st.o[2] = st.o[1];
            st.o[1] = st.o[0];
            st.o[0] = off;
          } else off = st.o[0];
        }
        for (var i = 0; i < ll; ++i) {
          buf[oubt + i] = buf[spl + i];
        }
        ((oubt += ll), (spl += ll));
        var stin = oubt - off;
        if (stin < 0) {
          var len = -stin;
          var bs = st.e + stin;
          if (len > ml) len = ml;
          for (var i = 0; i < len; ++i) {
            buf[oubt + i] = st.w[bs + i];
          }
          ((oubt += len), (ml -= len), (stin = 0));
        }
        for (var i = 0; i < ml; ++i) {
          buf[oubt + i] = buf[stin + i];
        }
        oubt += ml;
      }
      if (oubt != spl) {
        while (spl < buf.length) {
          buf[oubt++] = buf[spl++];
        }
      } else oubt = buf.length;
      if (out) st.y += oubt;
      else buf = slc(buf, 0, oubt);
    } else if (out) {
      st.y += lss;
      if (spl) {
        for (var i = 0; i < lss; ++i) {
          buf[i] = buf[spl + i];
        }
      }
    } else if (spl) buf = slc(buf, spl);
    st.b = ebt;
    return buf;
  }
  err(2);
};
var cct = function (bufs, ol) {
  if (bufs.length == 1) return bufs[0];
  var buf = new u8(ol);
  for (var i = 0, b = 0; i < bufs.length; ++i) {
    var chk = bufs[i];
    buf.set(chk, b);
    b += chk.length;
  }
  return buf;
};
var Decompress = /* @__PURE__ */ (function () {
  function Decompress2(ondata) {
    this.ondata = ondata;
    this.c = [];
    this.l = 0;
    this.z = 0;
  }
  Decompress2.prototype.push = function (chunk, final) {
    if (typeof this.s == "number") {
      var sub = Math.min(chunk.length, this.s);
      chunk = chunk.subarray(sub);
      this.s -= sub;
    }
    var sl = chunk.length;
    var ncs = sl + this.l;
    if (!this.s) {
      if (final) {
        if (!ncs) {
          this.ondata(new u8(0), true);
          return;
        }
        if (ncs < 5) err(5);
      } else if (ncs < 18) {
        this.c.push(chunk);
        this.l = ncs;
        return;
      }
      if (this.l) {
        this.c.push(chunk);
        chunk = cct(this.c, ncs);
        this.c = [];
        this.l = 0;
      }
      if (typeof (this.s = rzfh(chunk)) == "number") return this.push(chunk, final);
    }
    if (typeof this.s != "number") {
      if (ncs < (this.z || 3)) {
        if (final) err(5);
        this.c.push(chunk);
        this.l = ncs;
        return;
      }
      if (this.l) {
        this.c.push(chunk);
        chunk = cct(this.c, ncs);
        this.c = [];
        this.l = 0;
      }
      if (
        !this.z &&
        ncs <
          (this.z =
            chunk[this.s.b] & 2
              ? 4
              : 3 +
                ((chunk[this.s.b] >> 3) | (chunk[this.s.b + 1] << 5) | (chunk[this.s.b + 2] << 13)))
      ) {
        if (final) err(5);
        this.c.push(chunk);
        this.l = ncs;
        return;
      } else this.z = 0;
      for (;;) {
        var blk = rzb(chunk, this.s);
        if (!blk) {
          if (final) err(5);
          var adc = chunk.subarray(this.s.b);
          this.s.b = 0;
          (this.c.push(adc), (this.l += adc.length));
          return;
        } else {
          this.ondata(blk, false);
          cpw(this.s.w, 0, blk.length);
          this.s.w.set(blk, this.s.w.length - blk.length);
        }
        if (this.s.l) {
          var rest = chunk.subarray(this.s.b);
          this.s = this.s.c * 4;
          this.push(rest, final);
          return;
        }
      }
    } else if (final) err(5);
  };
  return Decompress2;
})();

// ../../../src/lib/importer/xxh64.ts
var P1 = [2654435761, 2246822535];
var P2 = [3266489917, 668265295];
var P3 = [374761393, 2654435833];
var P4 = [2246822519, 3266489955];
var P5 = [668265263, 374761413];
var TWO32 = 4294967296;
function mul32(a, b) {
  const a0 = a & 65535;
  const a1 = a >>> 16;
  const b0 = b & 65535;
  const b1 = b >>> 16;
  const mid = a1 * b0 + a0 * b1;
  const low = a0 * b0 + (mid % 65536) * 65536;
  const hi = a1 * b1 + Math.floor(mid / 65536) + Math.floor(low / TWO32);
  return [(hi % TWO32) >>> 0, (low % TWO32) >>> 0];
}
function mul(a, b) {
  const [h, l] = mul32(a[1], b[1]);
  return [(h + Math.imul(a[0], b[1]) + Math.imul(a[1], b[0])) >>> 0, l];
}
function add(a, b) {
  const lo = a[1] + b[1];
  return [(a[0] + b[0] + (lo >= TWO32 ? 1 : 0)) >>> 0, lo >>> 0];
}
function xor(a, b) {
  return [(a[0] ^ b[0]) >>> 0, (a[1] ^ b[1]) >>> 0];
}
function rotl(a, r) {
  let [h, l] = a;
  if (r >= 32) {
    [h, l] = [l, h];
    r -= 32;
  }
  if (r === 0) return [h, l];
  return [((h << r) | (l >>> (32 - r))) >>> 0, ((l << r) | (h >>> (32 - r))) >>> 0];
}
function shr(a, s) {
  if (s >= 32) return [0, a[0] >>> (s - 32)];
  return [a[0] >>> s, ((a[1] >>> s) | (a[0] << (32 - s))) >>> 0];
}
function round(acc, input) {
  return mul(rotl(add(acc, mul(input, P2)), 31), P1);
}
function mergeRound(acc, val) {
  return add(mul(xor(acc, round([0, 0], val)), P1), P4);
}
var u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
var u64 = (b, o) => [u32(b, o + 4), u32(b, o)];
var Xxh64 = class {
  v1 = add(P1, P2);
  v2 = [P2[0], P2[1]];
  v3 = [0, 0];
  v4 = [1640531534, 2048144761];
  // 0 - P1 (mod 2^64)
  buf = new Uint8Array(32);
  bufLen = 0;
  total = 0;
  update(data) {
    this.total += data.length;
    let i = 0;
    if (this.bufLen) {
      const take = Math.min(32 - this.bufLen, data.length);
      this.buf.set(data.subarray(0, take), this.bufLen);
      this.bufLen += take;
      i = take;
      if (this.bufLen < 32) return this;
      this.stripe(this.buf, 0);
      this.bufLen = 0;
    }
    for (; i + 32 <= data.length; i += 32) this.stripe(data, i);
    if (i < data.length) {
      this.buf.set(data.subarray(i), 0);
      this.bufLen = data.length - i;
    }
    return this;
  }
  stripe(b, o) {
    this.v1 = round(this.v1, u64(b, o));
    this.v2 = round(this.v2, u64(b, o + 8));
    this.v3 = round(this.v3, u64(b, o + 16));
    this.v4 = round(this.v4, u64(b, o + 24));
  }
  /** Full 64-bit digest as [hi, lo]. */
  digest() {
    let h;
    if (this.total >= 32) {
      h = add(add(rotl(this.v1, 1), rotl(this.v2, 7)), add(rotl(this.v3, 12), rotl(this.v4, 18)));
      h = mergeRound(h, this.v1);
      h = mergeRound(h, this.v2);
      h = mergeRound(h, this.v3);
      h = mergeRound(h, this.v4);
    } else {
      h = [P5[0], P5[1]];
    }
    h = add(h, [Math.floor(this.total / TWO32) >>> 0, this.total >>> 0]);
    const b = this.buf;
    let i = 0;
    for (; i + 8 <= this.bufLen; i += 8) {
      h = xor(h, round([0, 0], u64(b, i)));
      h = add(mul(rotl(h, 27), P1), P4);
    }
    if (i + 4 <= this.bufLen) {
      h = xor(h, mul([0, u32(b, i)], P1));
      h = add(mul(rotl(h, 23), P2), P3);
      i += 4;
    }
    for (; i < this.bufLen; i += 1) {
      h = xor(h, mul([0, b[i]], P5));
      h = mul(rotl(h, 11), P1);
    }
    h = mul(xor(h, shr(h, 33)), P2);
    h = mul(xor(h, shr(h, 29)), P3);
    return xor(h, shr(h, 32));
  }
  /** Low 32 bits, the value a Zstandard frame stores as its content checksum. */
  low32() {
    return this.digest()[1];
  }
  hex() {
    const [hi, lo] = this.digest();
    return hi.toString(16).padStart(8, "0") + lo.toString(16).padStart(8, "0");
  }
};

// ../../../src/lib/importer/yieldTask.ts
function yieldTask() {
  if (typeof MessageChannel === "undefined") return new Promise((r) => setTimeout(r, 0));
  return new Promise((resolve) => {
    const ch = new MessageChannel();
    ch.port1.onmessage = () => {
      ch.port1.close();
      resolve();
    };
    ch.port2.postMessage(0);
  });
}

// ../../../src/lib/importer/zstdDecode.ts
var ZstdDecodeError = class extends Error {
  constructor(code) {
    super(code);
    this.code = code;
    this.name = "ZstdDecodeError";
  }
  code;
};
var MAGIC = 4247762216;
var BLOCK_MAX = 128 * 1024;
var MAX_ZSTD_FRAMES = 65536;
var SCAN_PAUSE_BLOCKS = 16384;
var PIECE_OUTPUT_BUDGET = 4 * 1024 * 1024;
var MAX_ZSTD_WINDOW = 128 * 1024 * 1024;
var MAX_ZSTD_COPY_WORK = 256 * 1024 ** 3;
var PIECE_COPY_WORK = 4 * 1024 ** 3;
var u322 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
function readBlock(input, p) {
  if (p + 3 > input.length) throw new ZstdDecodeError("UNEXPECTED_INPUT_EOF");
  const h = input[p] | (input[p + 1] << 8) | (input[p + 2] << 16);
  const type = (h >> 1) & 3;
  const size = h >>> 3;
  if (type === 3) throw new ZstdDecodeError("ZSTD_RESERVED_BLOCK");
  if (size > BLOCK_MAX) throw new ZstdDecodeError("ZSTD_BLOCK_TOO_LARGE");
  const end = p + 3 + (type === 1 ? 1 : size);
  if (end > input.length) throw new ZstdDecodeError("UNEXPECTED_INPUT_EOF");
  return { end, type, size, last: (h & 1) === 1 };
}
function* walkFrames(input) {
  const frames = [];
  let p = 0;
  let sincePause = 0;
  let copyWork = 0;
  const need = (n) => {
    if (p + n > input.length) throw new ZstdDecodeError("UNEXPECTED_INPUT_EOF");
  };
  while (p < input.length) {
    if (frames.length >= MAX_ZSTD_FRAMES) throw new ZstdDecodeError("ZSTD_TOO_MANY_FRAMES");
    const start = p;
    need(4);
    const magic = u322(input, p);
    p += 4;
    if ((magic & 4294967280) >>> 0 === 407710288) {
      need(4);
      const size = u322(input, p);
      p += 4;
      need(size);
      p += size;
      frames.push({
        start,
        end: p,
        skippable: true,
        checksumFlag: false,
        checksum: null,
        contentSize: null,
        blocks: { raw: 0, rle: 0, compressed: 0 },
        blocksStart: p,
        minOutput: 0,
        windowSize: 0,
      });
      continue;
    }
    if (magic !== MAGIC) {
      if (frames.length === 0) throw new ZstdDecodeError("NOT_ZSTD_DATA");
      throw new ZstdDecodeError("DECOMPRESSION_FAILED");
    }
    need(1);
    const fhd = input[p++];
    if (fhd & 8) throw new ZstdDecodeError("ZSTD_RESERVED_BIT");
    const fcsFlag = fhd >> 6;
    const single = (fhd >> 5) & 1;
    const checksumFlag = ((fhd >> 2) & 1) === 1;
    const dictBytes = [0, 1, 2, 4][fhd & 3];
    let windowSize = 0;
    if (!single) {
      need(1);
      const wd = input[p++];
      const base = 2 ** (10 + (wd >> 3));
      windowSize = base + (base / 8) * (wd & 7);
    }
    need(dictBytes);
    p += dictBytes;
    const fcsBytes = fcsFlag === 0 ? single : 1 << fcsFlag;
    need(fcsBytes);
    let contentSize = null;
    if (fcsBytes) {
      let v = 0;
      for (let i = fcsBytes - 1; i >= 0; i -= 1) v = v * 256 + input[p + i];
      contentSize = fcsBytes === 2 ? v + 256 : v;
    }
    p += fcsBytes;
    if (single) windowSize = contentSize ?? 0;
    if (windowSize > MAX_ZSTD_WINDOW) throw new ZstdDecodeError("ZSTD_WINDOW_TOO_LARGE");
    const blockMax = Math.min(windowSize, BLOCK_MAX);
    const blocksStart = p;
    const blocks = { raw: 0, rle: 0, compressed: 0 };
    let minOutput = 0;
    for (;;) {
      const b = readBlock(input, p);
      p = b.end;
      if (b.size > blockMax) throw new ZstdDecodeError("ZSTD_BLOCK_TOO_LARGE");
      copyWork += windowSize;
      if (copyWork > MAX_ZSTD_COPY_WORK) throw new ZstdDecodeError("ZSTD_DECODE_WORK_EXCEEDED");
      if (b.type === 0) blocks.raw += 1;
      else if (b.type === 1) blocks.rle += 1;
      else blocks.compressed += 1;
      if (b.type !== 2) minOutput += b.size;
      if (++sincePause >= SCAN_PAUSE_BLOCKS) {
        sincePause = 0;
        yield;
      }
      if (b.last) break;
    }
    let checksum = null;
    if (checksumFlag) {
      need(4);
      checksum = u322(input, p);
      p += 4;
    }
    frames.push({
      start,
      end: p,
      skippable: false,
      checksumFlag,
      checksum,
      contentSize,
      blocks,
      blocksStart,
      minOutput,
      windowSize,
    });
  }
  if (!frames.some((f) => !f.skippable)) throw new ZstdDecodeError("NOT_ZSTD_DATA");
  return frames;
}
function scanZstdFrames(input) {
  const it = walkFrames(input);
  let r = it.next();
  while (!r.done) r = it.next();
  return r.value;
}
async function scanZstdFramesAsync(input, opts = {}) {
  if (opts.signal?.aborted) throw new ZstdDecodeError("DECODE_CANCELLED");
  const late = () => opts.deadline !== void 0 && performance.now() > opts.deadline;
  const it = walkFrames(input);
  let r = it.next();
  while (!r.done) {
    opts.onPause?.();
    await yieldTask();
    if (opts.signal?.aborted) throw new ZstdDecodeError("DECODE_CANCELLED");
    if (late()) throw new ZstdDecodeError("DECODE_TIMEOUT");
    r = it.next();
  }
  return r.value;
}
var ChunkSink = class {
  done = [];
  cur = new Uint8Array(0);
  used = 0;
  write(chunk) {
    let off = 0;
    while (off < chunk.length) {
      if (this.used === this.cur.length) {
        if (this.cur.length) this.done.push(this.cur);
        this.cur = new Uint8Array(Math.max(1 << 20, Math.min(chunk.length - off, 8 << 20)));
        this.used = 0;
      }
      const n = Math.min(chunk.length - off, this.cur.length - this.used);
      this.cur.set(chunk.subarray(off, off + n), this.used);
      this.used += n;
      off += n;
    }
  }
  finish() {
    if (this.used) this.done.push(this.cur.subarray(0, this.used));
    this.cur = new Uint8Array(0);
    this.used = 0;
    return this.done;
  }
};
async function decodeZstd(input, options) {
  const doYield = options.yieldBetweenSlices !== false;
  const deadline = options.budgetMs !== void 0 ? performance.now() + options.budgetMs : void 0;
  const checkDeadline = () => {
    if (deadline !== void 0 && performance.now() > deadline)
      throw new ZstdDecodeError("DECODE_TIMEOUT");
  };
  const frames = doYield
    ? await scanZstdFramesAsync(input, {
        ...(options.signal ? { signal: options.signal } : {}),
        ...(options.onScanPause ? { onPause: options.onScanPause } : {}),
        ...(deadline !== void 0 ? { deadline } : {}),
      })
    : scanZstdFrames(input);
  if (options.signal?.aborted) throw new ZstdDecodeError("DECODE_CANCELLED");
  checkDeadline();
  const cap = options.maxOutputBytes;
  let declared = 0;
  let minimum = 0;
  for (const f of frames) {
    declared += f.contentSize ?? 0;
    minimum += f.minOutput;
  }
  if (declared > cap || minimum > cap) throw new ZstdDecodeError("OUTPUT_TOO_LARGE");
  const SLICE = options.sliceBytes ?? 1 << 20;
  const out = new ChunkSink();
  let total = 0;
  let slices = 0;
  let checksummed = 0;
  let data = 0;
  for (const f of frames) {
    if (f.skippable) continue;
    data += 1;
    const hash = new Xxh64();
    let frameOut = 0;
    let overflow = false;
    const dec = new Decompress((chunk) => {
      if (overflow) return;
      total += chunk.length;
      frameOut += chunk.length;
      if (total > cap) {
        overflow = true;
        return;
      }
      hash.update(chunk);
      out.write(chunk);
    });
    let pieceStart = f.start;
    let pieceBound = 0;
    let pieceExact = 0;
    let pieceWork = 0;
    let p = f.blocksStart;
    let sincePause = 0;
    for (;;) {
      const b = readBlock(input, p);
      p = b.end;
      pieceBound += b.type === 2 ? BLOCK_MAX : b.size;
      if (b.type !== 2) pieceExact += b.size;
      pieceWork += f.windowSize;
      const pieceEnd = b.last ? f.end : b.end;
      if (
        b.last ||
        pieceEnd - pieceStart >= SLICE ||
        pieceBound >= PIECE_OUTPUT_BUDGET ||
        pieceWork >= PIECE_COPY_WORK
      ) {
        if (options.signal?.aborted) throw new ZstdDecodeError("DECODE_CANCELLED");
        checkDeadline();
        if (total + pieceExact > cap) throw new ZstdDecodeError("OUTPUT_TOO_LARGE");
        try {
          dec.push(input.subarray(pieceStart, pieceEnd), b.last);
        } catch {
          throw new ZstdDecodeError("DECOMPRESSION_FAILED");
        }
        slices += 1;
        if (overflow) throw new ZstdDecodeError("OUTPUT_TOO_LARGE");
        options.onProgress?.(pieceEnd / input.length);
        pieceStart = pieceEnd;
        pieceBound = 0;
        pieceExact = 0;
        pieceWork = 0;
        sincePause = 0;
        if (doYield) {
          await yieldTask();
          if (options.signal?.aborted) throw new ZstdDecodeError("DECODE_CANCELLED");
        }
      } else if (++sincePause >= SCAN_PAUSE_BLOCKS && doYield) {
        sincePause = 0;
        await yieldTask();
        if (options.signal?.aborted) throw new ZstdDecodeError("DECODE_CANCELLED");
      }
      if (b.last) break;
    }
    if (f.contentSize !== null && f.contentSize !== frameOut)
      throw new ZstdDecodeError("ZSTD_CONTENT_SIZE_MISMATCH");
    if (f.checksumFlag) {
      if (hash.low32() !== f.checksum) throw new ZstdDecodeError("ZSTD_CHECKSUM_MISMATCH");
      checksummed += 1;
    }
  }
  if (!total) throw new ZstdDecodeError("DECOMPRESSION_FAILED");
  return {
    chunks: out.finish(),
    integrity:
      checksummed === data
        ? "CHECKSUM_VERIFIED"
        : checksummed
          ? "PARTIALLY_VERIFIED"
          : "UNVERIFIED",
    frames: data,
    checksummedFrames: checksummed,
    slicesDecoded: slices,
  };
}

// ../../../src/lib/importer/zstd.worker.ts
self.onmessage = async (event) => {
  self.postMessage({ type: "started" });
  try {
    const out = await decodeZstd(new Uint8Array(event.data.input), {
      maxOutputBytes: event.data.maxOutputBytes,
      // Wall-clock deadline enforced here, independent of the page's (throttleable) timers.
      ...(event.data.budgetMs !== void 0 ? { budgetMs: event.data.budgetMs } : {}),
      // Yield between slices: terminate() only takes effect between tasks (yieldTask.ts).
      onProgress: (fraction) => self.postMessage({ type: "progress", fraction }),
    });
    self.postMessage(
      {
        type: "done",
        chunks: out.chunks,
        meta: {
          integrity: out.integrity,
          frames: out.frames,
          checksummedFrames: out.checksummedFrames,
        },
      },
      out.chunks.map((c) => c.buffer),
    );
  } catch (error) {
    self.postMessage({
      type: "error",
      code: error instanceof ZstdDecodeError ? error.code : "DECOMPRESSION_FAILED",
    });
  }
};
