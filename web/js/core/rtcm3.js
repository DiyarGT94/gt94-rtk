// Geodazi core — RTCM 3 messages: station (1005/1006), descriptors (1007/1008/1033), MSM4-7 observations and broadcast ephemerides,
// in both directions. This is the language that survey receivers, NTRIP casters and RTK software share.
import { C, freqOf } from "./const.js";
import { gps2utc, utc2gps, WEEK, DAY, weekOf, sowOf, gps2cal } from "./time.js";

const CRC24 = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i << 16;
    for (let k = 0; k < 8; k++) {
      c <<= 1;
      if (c & 0x1000000) c ^= 0x1864cfb;
    }
    t[i] = c & 0xffffff;
  }
  return t;
})();
export const crc24q = (b, n = b.length) => {
  let c = 0;
  for (let i = 0; i < n; i++) c = ((c << 8) & 0xffffff) ^ CRC24[((c >>> 16) ^ b[i]) & 255];
  return c;
};
export class BitR {
  constructor(b, i = 0) {
    this.b = b;
    this.i = i;
  }
  u(n) {
    let v = 0,
      i = this.i;
    const b = this.b;
    for (let k = n; k > 0;) {
      const o = i & 7,
        t = Math.min(8 - o, k),
        x = (b[i >> 3] >> (8 - o - t)) & ((1 << t) - 1);
      v = v * (1 << t) + x;
      i += t;
      k -= t;
    }
    this.i = i;
    return v;
  }
  s(n) {
    const v = this.u(n),
      h = 2 ** (n - 1);
    return v >= h ? v - 2 * h : v;
  }
  g(n) {
    const h = 2 ** (n - 1),
      v = this.u(n);
    return v >= h ? -(v - h) : v;
  }
}
export class BitW {
  constructor(n = 1023) {
    this.b = new Uint8Array(n);
    this.i = 0;
  }
  u(v, n) {
    v = Math.max(0, Math.round(v));
    for (let k = n; k > 0;) {
      const o = this.i & 7,
        t = Math.min(8 - o, k),
        x = Math.floor(v / 2 ** (k - t)) % (1 << t);
      this.b[this.i >> 3] |= x << (8 - o - t);
      this.i += t;
      k -= t;
    }
    return this;
  }
  s(v, n) {
    v = Math.round(v);
    return this.u(v < 0 ? v + 2 ** n : v, n);
  }
  g(v, n) {
    v = Math.round(v);
    return this.u(v < 0 ? 2 ** (n - 1) - v : v, n);
  }
  bytes() {
    return this.b.slice(0, (this.i + 7) >> 3);
  }
}
export function frame(body) {
  const n = body.length,
    f = new Uint8Array(n + 6);
  f[0] = 0xd3;
  f[1] = (n >> 8) & 3;
  f[2] = n & 255;
  f.set(body, 3);
  const c = crc24q(f, n + 3);
  f[n + 3] = c >> 16;
  f[n + 4] = (c >> 8) & 255;
  f[n + 5] = c & 255;
  return f;
}

// ------------------------------------------------------------------ MSM signal numbers -> band + attribute
const SIG = {
  G: {
    2: "1C",
    3: "1P",
    4: "1W",
    8: "2C",
    9: "2P",
    10: "2W",
    15: "2S",
    16: "2L",
    17: "2X",
    22: "5I",
    23: "5Q",
    24: "5X",
    30: "1S",
    31: "1L",
    32: "1X"
  },
  R: { 2: "1C", 3: "1P", 8: "2C", 9: "2P" },
  E: {
    2: "1C",
    3: "1A",
    4: "1B",
    5: "1X",
    6: "1Z",
    8: "6C",
    9: "6A",
    10: "6B",
    11: "6X",
    12: "6Z",
    14: "7I",
    15: "7Q",
    16: "7X",
    18: "8I",
    19: "8Q",
    20: "8X",
    22: "5I",
    23: "5Q",
    24: "5X"
  },
  J: {
    2: "1C",
    9: "6S",
    10: "6L",
    11: "6X",
    15: "2S",
    16: "2L",
    17: "2X",
    22: "5I",
    23: "5Q",
    24: "5X",
    30: "1S",
    31: "1L",
    32: "1X"
  },
  C: {
    2: "2I",
    3: "2Q",
    4: "2X",
    8: "6I",
    9: "6Q",
    10: "6X",
    14: "7I",
    15: "7Q",
    16: "7X",
    22: "5D",
    23: "5P",
    24: "5X",
    25: "7D",
    30: "1D",
    31: "1P",
    32: "1X"
  }
};
const SIGN = Object.fromEntries(
    Object.entries(SIG).map(([s, m]) => [s, Object.fromEntries(Object.entries(m).map(([k, v]) => [v, +k]))])
  ),
  BASE = { G: 1070, R: 1080, E: 1090, J: 1110, C: 1120 },
  SYSOF = Object.fromEntries(Object.entries(BASE).map(([s, b]) => [b, s])),
  RMS = C / 1000;
const lockMs4 = (i) => (i === 0 ? 0 : 2 ** (i + 4));
const lock7 = (i) => {
  if (i < 64) return i;
  if (i >= 704) return 67108864;
  const k = Math.floor((i - 64) / 32) + 1;
  return 2 ** k * (i - 32 * k);
};
const toLock7 = (ms) => {
  if (ms < 64) return Math.floor(ms);
  for (let k = 1; k <= 20; k++) {
    const i = Math.floor(ms / 2 ** k) + 32 * k;
    if (i < 64 + 32 * k) return i;
  }
  return 704;
};
const toLock4 = (ms) => {
  let i = 0;
  while (i < 15 && ms >= lockMs4(i + 1)) i++;
  return i;
};
// epoch field of each system <-> GPS time; near: any GPS time within half a week
const msmTime = (sys, v, near) => {
  if (sys === "R") {
    const dow = Math.floor(v / 2 ** 27),
      tod = (v % 2 ** 27) / 1000 - 10800,
      u = gps2utc(near),
      d0 = Math.floor(u / DAY) * DAY;
    let t = d0 + tod;
    if (t < u - DAY / 2) t += DAY;
    if (t > u + DAY / 2) t -= DAY;
    return utc2gps(t);
  }
  const s = v / 1000 + (sys === "C" ? 14 : 0),
    w = Math.floor(near / WEEK) * WEEK;
  let t = w + s;
  if (t < near - WEEK / 2) t += WEEK;
  if (t > near + WEEK / 2) t -= WEEK;
  return t;
};
const msmField = (sys, t) => {
  if (sys === "R") {
    const u = Math.round((gps2utc(t) + 10800) * 1000),
      d = DAY * 1000;
    return (Math.floor(u / d) % 7) * 2 ** 27 + (u % d);
  }
  return Math.round(((((t - (sys === "C" ? 14 : 0)) % WEEK) + WEEK) % WEEK) * 1000);
};

// ------------------------------------------------------------------ streaming decoder
export class RtcmReader {
  // push(bytes) -> list of {type, ...}; observation epochs are completed by the "more messages follow" bit
  constructor(t0 = null) {
    this.buf = new Uint8Array(0);
    this.t = t0;
    this.obs = null;
    this.slot = {};
    this.lock = {};
    this.sta = { id: 0 };
    this.bad = 0;
    this.count = {};
  }
  push(u8) {
    const b = new Uint8Array(this.buf.length + u8.length);
    b.set(this.buf);
    b.set(u8, this.buf.length);
    const out = [];
    let i = 0;
    while (i + 6 <= b.length) {
      if (b[i] !== 0xd3 || b[i + 1] & 0xfc) {
        i++;
        continue;
      }
      const n = ((b[i + 1] & 3) << 8) | b[i + 2];
      if (i + n + 6 > b.length) break;
      const f = b.subarray(i, i + n + 6),
        c = (f[n + 3] << 16) | (f[n + 4] << 8) | f[n + 5];
      if (crc24q(f, n + 3) !== c) {
        this.bad++;
        i++;
        continue;
      }
      if (n >= 2) {
        const m = this.message(f.subarray(3, n + 3));
        if (m) out.push(...(Array.isArray(m) ? m : [m]));
      }
      i += n + 6;
    }
    this.buf = b.slice(i);
    return out;
  }
  message(d) {
    const r = new BitR(d),
      ty = r.u(12);
    this.count[ty] = (this.count[ty] || 0) + 1;
    if (ty === 1005 || ty === 1006) {
      const id = r.u(12);
      r.u(6 + 4);
      const X = r.s(38) / 1e4;
      r.u(2);
      const Y = r.s(38) / 1e4;
      r.u(2);
      const Z = r.s(38) / 1e4,
        h = ty === 1006 ? r.u(16) / 1e4 : 0;
      Object.assign(this.sta, { id, X: [X, Y, Z], h });
      return { type: "station", id, X: [X, Y, Z], h };
    }
    const str = () => {
      const n = r.u(8);
      let s = "";
      for (let i = 0; i < n; i++) s += String.fromCharCode(r.u(8));
      return s;
    };
    if (ty === 1007 || ty === 1008 || ty === 1033) {
      const id = r.u(12),
        ant = str();
      r.u(8);
      const m = { type: "antenna", id, ant };
      if (ty !== 1007) m.antSn = str();
      if (ty === 1033) {
        m.rec = str();
        m.fw = str();
        m.recSn = str();
      }
      Object.assign(this.sta, m);
      return m;
    }
    if (ty >= 1071 && ty <= 1127 && SYSOF[Math.floor(ty / 10) * 10])
      return this.msm(r, SYSOF[Math.floor(ty / 10) * 10], ty % 10);
    const e = readEph(r, ty, this.t);
    if (e) {
      if (e.sat[0] === "R") this.slot[e.sat] = e.frq;
      return { type: "eph", eph: e };
    }
    return null;
  }
  msm(r, sys, m) {
    if (m < 4) return null;
    r.u(12);
    const tv = r.u(30);
    if (this.t === null) {
      if (sys === "R") return null;
      return { type: "needtime" };
    }
    const t = msmTime(sys, tv, this.t),
      more = r.u(1);
    r.u(3 + 7 + 2 + 2 + 1 + 3);
    const sat = [],
      sig = [];
    for (let i = 1; i <= 64; i++) if (r.u(1)) sat.push(i);
    for (let i = 1; i <= 32; i++) if (r.u(1)) sig.push(i);
    const ns = sat.length,
      ng = sig.length,
      cell = [];
    for (let i = 0; i < ns; i++) for (let j = 0; j < ng; j++) if (r.u(1)) cell.push([i, j]);
    const nc = cell.length,
      hi = m === 7 || m === 5,
      fine = m >= 6;
    const R = new Float64Array(ns),
      rr = new Float64Array(ns).fill(NaN),
      ex = new Int32Array(ns).fill(-1);
    for (let i = 0; i < ns; i++) {
      const v = r.u(8);
      R[i] = v === 255 ? NaN : v;
    }
    if (hi) for (let i = 0; i < ns; i++) ex[i] = r.u(4);
    for (let i = 0; i < ns; i++) R[i] += r.u(10) / 1024;
    if (hi)
      for (let i = 0; i < ns; i++) {
        const v = r.s(14);
        rr[i] = v === -8192 ? NaN : v;
      }
    const get = (n, sc) =>
        cell.map(() => {
          const v = r.s(n);
          return v === -(2 ** (n - 1)) ? NaN : v * sc;
        }),
      P = fine ? get(20, 2 ** -29) : get(15, 2 ** -24),
      L = fine ? get(24, 2 ** -31) : get(22, 2 ** -29),
      K = cell.map(() => (fine ? lock7(r.u(10)) : lockMs4(r.u(4)))),
      H = cell.map(() => r.u(1)),
      N = cell.map(() => (fine ? r.u(10) / 16 : r.u(6))),
      D = hi ? get(15, 1e-4) : cell.map(() => NaN);
    if (Math.abs(this.t - t) < WEEK) this.t = t;
    const out = [];
    if (this.obs && Math.abs(this.obs.t - t) > 1e-3) {
      out.push(this.obs);
      this.obs = null;
    }
    this.obs ||= { type: "obs", t, list: [] };
    cell.forEach(([i, j], k) => {
      const code = SIG[sys][sig[j]];
      if (!code || !Number.isFinite(R[i])) return;
      const id = sys + String(sat[i]).padStart(2, "0");
      if (sys === "R" && ex[i] >= 0 && ex[i] < 14) this.slot[id] = ex[i] - 7;
      const f = freqOf(sys, +code[0], sys === "R" ? (this.slot[id] ?? NaN) : 0),
        key = id + code,
        h = this.lock[key];
      let lli = H[k] ? 2 : 0;
      if (h && (K[k] < h.k || (K[k] === h.k && K[k] < 1000 && t - h.t > K[k] / 1000 + 0.1))) lli |= 1;
      this.lock[key] = { k: K[k], t };
      this.obs.list.push({
        sat: id,
        code,
        P: Number.isFinite(P[k]) ? (R[i] + P[k]) * RMS : 0,
        L: Number.isFinite(L[k]) && f ? ((R[i] + L[k]) * RMS * f) / C : 0,
        D: Number.isFinite(D[k]) && Number.isFinite(rr[i]) && f ? (-(rr[i] + D[k]) * f) / C : 0,
        S: N[k],
        lli
      });
    });
    if (!more) {
      out.push(this.obs);
      this.obs = null;
    }
    return out;
  }
}
// ------------------------------------------------------------------ encoder
export const enc1006 = (id, X, h = 0) => {
  const w = new BitW();
  w.u(1006, 12)
    .u(id, 12)
    .u(0, 6)
    .u(1, 1)
    .u(1, 1)
    .u(1, 1)
    .u(0, 1)
    .s(X[0] * 1e4, 38)
    .u(0, 1)
    .u(0, 1)
    .s(X[1] * 1e4, 38)
    .u(0, 2)
    .s(X[2] * 1e4, 38)
    .u(Math.max(0, h) * 1e4, 16);
  return frame(w.bytes());
};
export const enc1033 = (id, { ant = "", antSn = "", rec = "GEODAZI", fw = "1", recSn = "" } = {}) => {
  const w = new BitW();
  w.u(1033, 12).u(id, 12);
  const s = (q) => {
    q = q.slice(0, 31);
    w.u(q.length, 8);
    for (const c of q) w.u(c.charCodeAt(0) & 127, 8);
  };
  s(ant);
  w.u(0, 8);
  s(antSn);
  s(rec);
  s(fw);
  s(recSn);
  return frame(w.bytes());
};
export class RtcmWriter {
  // keeps the integer offsets that bring the phase close to the code, and the lock times
  constructor(id = 0) {
    this.id = id;
    this.off = {};
  }
  msm(t, list, slot = {}, kind = 7) {
    const by = {};
    for (const o of list) if (SIGN[o.sat[0]]?.[o.code] && o.P > 1e6) (by[o.sat[0]] ||= []).push(o);
    const S = ["G", "R", "E", "J", "C"].filter((s) => by[s]),
      out = [],
      parts = [];
    for (const s of S) {
      let cur = [],
        sat = new Set(),
        sig = new Set();
      for (const o of by[s].sort((a, b) => (a.sat < b.sat ? -1 : 1))) {
        const A = new Set(sat).add(o.sat),
          B = new Set(sig).add(o.code);
        if (A.size * B.size > 64) {
          parts.push([s, cur]);
          cur = [];
          sat = new Set();
          sig = new Set();
        }
        cur.push(o);
        sat.add(o.sat);
        sig.add(o.code);
      }
      if (cur.length) parts.push([s, cur]);
    }
    parts.forEach(([s, L], pi) => {
      const w = new BitW(),
        sats = [...new Set(L.map((o) => +o.sat.slice(1)))].sort((a, b) => a - b),
        sigs = [...new Set(L.map((o) => SIGN[s][o.code]))].sort((a, b) => a - b),
        fine = kind >= 6,
        hi = kind === 7 || kind === 5;
      w.u(BASE[s] + kind, 12)
        .u(this.id, 12)
        .u(msmField(s, t), 30)
        .u(pi < parts.length - 1 ? 1 : 0, 1)
        .u(0, 3 + 7 + 2 + 2 + 1 + 3);
      for (let i = 1; i <= 64; i++) w.u(sats.includes(i) ? 1 : 0, 1);
      for (let i = 1; i <= 32; i++) w.u(sigs.includes(i) ? 1 : 0, 1);
      const cell = [];
      for (const a of sats)
        for (const g of sigs) {
          const o = L.find((x) => +x.sat.slice(1) === a && SIGN[s][x.code] === g);
          w.u(o ? 1 : 0, 1);
          if (o) cell.push(o);
        }
      const R = {},
        V = {};
      for (const a of sats) {
        const o = cell.find((x) => +x.sat.slice(1) === a),
          id = o.sat,
          f = freqOf(s, +o.code[0], s === "R" ? (slot[id] ?? NaN) : 0);
        R[id] = Math.round((o.P / RMS) * 1024) / 1024;
        V[id] = o.D && f ? Math.round((-o.D * C) / f) : NaN;
      }
      const ids = [...new Set(cell.map((o) => o.sat))];
      for (const i of ids) w.u(Math.floor(R[i]), 8);
      if (hi) for (const i of ids) w.u(s === "R" ? (Number.isFinite(slot[i]) ? slot[i] + 7 : 15) : 0, 4);
      for (const i of ids) w.u(Math.round((R[i] % 1) * 1024), 10);
      if (hi) for (const i of ids) w.s(Number.isFinite(V[i]) ? V[i] : -8192, 14);
      const nP = fine ? 20 : 15,
        sP = fine ? 2 ** 29 : 2 ** 24,
        nL = fine ? 24 : 22,
        sL = fine ? 2 ** 31 : 2 ** 29,
        inv = (n) => -(2 ** (n - 1));
      for (const o of cell) {
        const v = Math.round((o.P / RMS - R[o.sat]) * sP);
        w.s(Math.abs(v) < 2 ** (nP - 1) ? v : inv(nP), nP);
      }
      const lk = [];
      for (const o of cell) {
        const f = freqOf(s, +o.code[0], s === "R" ? (slot[o.sat] ?? NaN) : 0),
          key = o.sat + o.code;
        let k = this.off[key];
        if (!o.L || !f) {
          w.s(inv(nL), nL);
          lk.push(0);
          delete this.off[key];
          continue;
        }
        const lam = C / f;
        if (!k || o.lli & 1 || t - k.last > 30) k = this.off[key] = { n: Math.round(o.L - o.P / lam), t0: t };
        let q = Math.round((((o.L - k.n) * lam) / RMS - R[o.sat]) * sL);
        if (Math.abs(q) >= 2 ** (nL - 1) - 1) {
          k = this.off[key] = { n: Math.round(o.L - o.P / lam), t0: t };
          q = Math.round((((o.L - k.n) * lam) / RMS - R[o.sat]) * sL);
        }
        k.last = t;
        w.s(q, nL);
        lk.push(Math.max(0, t - k.t0) * 1000);
      }
      for (const ms of lk) w.u(fine ? toLock7(ms) : toLock4(ms), fine ? 10 : 4);
      for (const o of cell) w.u(o.lli & 2 ? 1 : 0, 1);
      for (const o of cell) w.u(Math.min(fine ? 1023 : 63, Math.round((o.S || 0) * (fine ? 16 : 1))), fine ? 10 : 6);
      if (hi)
        for (const o of cell) {
          const f = freqOf(s, +o.code[0], s === "R" ? (slot[o.sat] ?? NaN) : 0),
            v = o.D && f && Number.isFinite(V[o.sat]) ? Math.round(((-o.D * C) / f - V[o.sat]) * 1e4) : NaN;
          w.s(Math.abs(v) < 16384 ? v : -16384, 15);
        }
      out.push(frame(w.bytes()));
    });
    return out;
  }
}
// ------------------------------------------------------------------ broadcast ephemerides
const P2 = (n) => 2 ** -n,
  SC = Math.PI,
  URA = [2, 2.8, 4, 5.7, 8, 11.3, 16, 32, 64, 128, 256, 512, 1024, 2048, 4096],
  ura = (i) => URA[i] ?? 8192,
  uraI = (a) => {
    const i = URA.findIndex((x) => a <= x * 1.01);
    return i < 0 ? 15 : i;
  },
  sisa = (i) =>
    i < 50
      ? i * 0.01
      : i < 75
        ? 0.5 + (i - 50) * 0.02
        : i < 100
          ? 1 + (i - 75) * 0.04
          : i <= 125
            ? 2 + (i - 100) * 0.16
            : 6000,
  sisaI = (a) => {
    for (let i = 0; i <= 125; i++) if (sisa(i) >= a - 1e-6) return i;
    return 255;
  };
// field lists: [name, bits, kind, scale]; kind u unsigned, s signed; π marks semicircles
const F = {
  1019: [
    ["prn", 6, "u", 1],
    ["week", 10, "u", 1],
    ["sva", 4, "u", 1],
    ["code", 2, "u", 1],
    ["idot", 14, "s", P2(43) * SC],
    ["iode", 8, "u", 1],
    ["tocs", 16, "u", 16],
    ["af2", 8, "s", P2(55)],
    ["af1", 16, "s", P2(43)],
    ["af0", 22, "s", P2(31)],
    ["iodc", 10, "u", 1],
    ["crs", 16, "s", P2(5)],
    ["dn", 16, "s", P2(43) * SC],
    ["M0", 32, "s", P2(31) * SC],
    ["cuc", 16, "s", P2(29)],
    ["e", 32, "u", P2(33)],
    ["cus", 16, "s", P2(29)],
    ["sqrtA", 32, "u", P2(19)],
    ["toes", 16, "u", 16],
    ["cic", 16, "s", P2(29)],
    ["OM0", 32, "s", P2(31) * SC],
    ["cis", 16, "s", P2(29)],
    ["i0", 32, "s", P2(31) * SC],
    ["crc", 16, "s", P2(5)],
    ["om", 32, "s", P2(31) * SC],
    ["OMd", 24, "s", P2(43) * SC],
    ["tgd", 8, "s", P2(31)],
    ["hlth", 6, "u", 1],
    ["l2p", 1, "u", 1],
    ["fitf", 1, "u", 1]
  ],
  1042: [
    ["prn", 6, "u", 1],
    ["week", 13, "u", 1],
    ["sva", 4, "u", 1],
    ["idot", 14, "s", P2(43) * SC],
    ["iode", 5, "u", 1],
    ["tocs", 17, "u", 8],
    ["af2", 11, "s", P2(66)],
    ["af1", 22, "s", P2(50)],
    ["af0", 24, "s", P2(33)],
    ["iodc", 5, "u", 1],
    ["crs", 18, "s", P2(6)],
    ["dn", 16, "s", P2(43) * SC],
    ["M0", 32, "s", P2(31) * SC],
    ["cuc", 18, "s", P2(31)],
    ["e", 32, "u", P2(33)],
    ["cus", 18, "s", P2(31)],
    ["sqrtA", 32, "u", P2(19)],
    ["toes", 17, "u", 8],
    ["cic", 18, "s", P2(31)],
    ["OM0", 32, "s", P2(31) * SC],
    ["cis", 18, "s", P2(31)],
    ["i0", 32, "s", P2(31) * SC],
    ["crc", 18, "s", P2(6)],
    ["om", 32, "s", P2(31) * SC],
    ["OMd", 24, "s", P2(43) * SC],
    ["tgd", 10, "s", 1e-10],
    ["tgd2", 10, "s", 1e-10],
    ["hlth", 1, "u", 1]
  ],
  1045: [
    ["prn", 6, "u", 1],
    ["week", 12, "u", 1],
    ["iode", 10, "u", 1],
    ["sva", 8, "u", 1],
    ["idot", 14, "s", P2(43) * SC],
    ["tocs", 14, "u", 60],
    ["af2", 6, "s", P2(59)],
    ["af1", 21, "s", P2(46)],
    ["af0", 31, "s", P2(34)],
    ["crs", 16, "s", P2(5)],
    ["dn", 16, "s", P2(43) * SC],
    ["M0", 32, "s", P2(31) * SC],
    ["cuc", 16, "s", P2(29)],
    ["e", 32, "u", P2(33)],
    ["cus", 16, "s", P2(29)],
    ["sqrtA", 32, "u", P2(19)],
    ["toes", 14, "u", 60],
    ["cic", 16, "s", P2(29)],
    ["OM0", 32, "s", P2(31) * SC],
    ["cis", 16, "s", P2(29)],
    ["i0", 32, "s", P2(31) * SC],
    ["crc", 16, "s", P2(5)],
    ["om", 32, "s", P2(31) * SC],
    ["OMd", 24, "s", P2(43) * SC],
    ["bgdA", 10, "s", P2(32)]
  ]
};
F[1046] = F[1045].concat([["bgdB", 10, "s", P2(32)]]);
const near10 = (w, wnow, mod) => {
  let k = w + Math.round((wnow - w) / mod) * mod;
  return k;
};
export function readEph(r, ty, now) {
  const wn = weekOf(now ?? 0) || 2400;
  if (ty === 1020) {
    const prn = r.u(6),
      frq = r.u(5) - 7;
    r.u(1 + 1 + 2);
    const tkh = r.u(5),
      tkm = r.u(6),
      tks = r.u(1) * 30,
      bn = r.u(1);
    r.u(1);
    const tb = r.u(7),
      pos = [],
      vel = [],
      acc = [];
    for (let i = 0; i < 3; i++) {
      vel.push(r.g(24) * P2(20) * 1e3);
      pos.push(r.g(27) * P2(11) * 1e3);
      acc.push(r.g(5) * P2(30) * 1e3);
    }
    r.u(1);
    const gamn = r.g(11) * P2(40);
    r.u(3);
    const taun = r.g(22) * P2(30);
    r.g(5);
    const age = r.u(5),
      u = now === null || now === undefined ? null : gps2utc(now) + 10800;
    if (u === null) return null;
    let t = Math.floor(u / DAY) * DAY + tb * 900;
    if (t < u - DAY / 2) t += DAY;
    if (t > u + DAY / 2) t -= DAY;
    const toe = utc2gps(t - 10800);
    return {
      sat: "R" + String(prn).padStart(2, "0"),
      toc: toe,
      toe,
      taun,
      gamn,
      tk: tkh * 3600 + tkm * 60 + tks,
      pos,
      vel,
      acc,
      hlth: bn,
      frq,
      age
    };
  }
  const f = F[ty];
  if (!f) return null;
  const e = {};
  for (const [k, n, kind, s] of f) e[k] = (kind === "u" ? r.u(n) : r.s(n)) * s;
  const sys = ty === 1019 ? "G" : ty === 1042 ? "C" : "E";
  e.sat = sys + String(e.prn).padStart(2, "0");
  delete e.prn;
  const off = sys === "C" ? 14 : 0;
  let wk;
  if (sys === "G") {
    wk = near10(e.week, wn, 1024);
    e.fit = e.fitf ? 6 : 4;
    e.acc = ura(e.sva);
  } else if (sys === "C") {
    wk = e.week + 1356;
    e.acc = ura(e.sva);
  } else {
    wk = e.week + 1024;
    e.acc = sisa(e.sva);
    if (ty === 1045) {
      e.hlth = r.u(2) ? 1 : 0;
      e.fnav = true;
      e.src = 258;
      e.bgdB = 0;
    } else {
      const a = r.u(2);
      r.u(1);
      const b = r.u(2);
      e.hlth = a || b ? 1 : 0;
      e.fnav = false;
      e.src = 517;
    }
    e.code = e.src;
    e.tgd = e.bgdA;
  }
  e.toe = wk * WEEK + e.toes + off;
  e.toc = wk * WEEK + e.tocs + off;
  if (sys !== "C") e.week = wk;
  e.ttx = e.toes;
  return e;
}
export function encEph(e) {
  // broadcast ephemeris -> RTCM message (null for systems without a message here)
  const s = e.sat[0],
    prn = +e.sat.slice(1),
    w = new BitW();
  if (s === "R") {
    const m = Math.round(((gps2utc(e.toe) + 10800) % DAY) / 900);
    w.u(1020, 12)
      .u(prn, 6)
      .u((e.frq ?? 0) + 7, 5)
      .u(0, 4)
      .u(Math.floor(((e.tk || 0) % DAY) / 3600), 5)
      .u(Math.floor(((e.tk || 0) % 3600) / 60), 6)
      .u((e.tk || 0) % 60 >= 30 ? 1 : 0, 1)
      .u(e.hlth ? 1 : 0, 1)
      .u(0, 1)
      .u(m, 7);
    for (let i = 0; i < 3; i++)
      w.g(e.vel[i] / 1e3 / P2(20), 24)
        .g(e.pos[i] / 1e3 / P2(11), 27)
        .g(e.acc[i] / 1e3 / P2(30), 5);
    const c = gps2cal(gps2utc(e.toe) + 10800);
    w.u(0, 1)
      .g(e.gamn / P2(40), 11)
      .u(0, 3)
      .g(e.taun / P2(30), 22)
      .g(0, 5)
      .u(e.age || 0, 5)
      .u(0, 1)
      .u(0, 4)
      .u(0, 11)
      .u(1, 2)
      .u(0, 1)
      .u(0, 11)
      .g(0, 32)
      .u(0, 5)
      .g(0, 22)
      .u(0, 1)
      .u(0, 7);
    return frame(w.bytes());
  }
  const ty = s === "G" ? 1019 : s === "C" ? 1042 : s === "E" ? (e.fnav ? 1045 : 1046) : 0;
  if (!ty) return null;
  const off = s === "C" ? 14 : 0,
    wk = weekOf(e.toe - off),
    v = {
      ...e,
      prn,
      week: s === "G" ? wk % 1024 : s === "C" ? wk - 1356 : wk - 1024,
      tocs: sowOf(e.toc - off),
      toes: sowOf(e.toe - off),
      sva: s === "E" ? sisaI(e.acc ?? 3.12) : uraI(e.acc ?? 2),
      code: s === "G" ? e.code || 0 : 0,
      l2p: e.l2p || 0,
      fitf: (e.fit || 4) > 4 ? 1 : 0,
      iodc: s === "C" ? Math.round(e.aodc ?? 0) % 32 : (e.iodc ?? e.iode)
    };
  if (s === "C") v.iode = (e.iode || 0) % 32;
  w.u(ty, 12);
  for (const [k, n, kind, sc] of F[ty]) {
    const q = (v[k] || 0) / sc;
    kind === "u" ? w.u(q, n) : w.s(q, n);
  }
  if (ty === 1045)
    w.u(e.hlth ? 1 : 0, 2)
      .u(0, 1)
      .u(0, 7);
  if (ty === 1046)
    w.u(e.hlth ? 1 : 0, 2)
      .u(0, 1)
      .u(e.hlth ? 1 : 0, 2)
      .u(0, 1)
      .u(0, 2);
  return frame(w.bytes());
}

// ------------------------------------------------------------------ live observations in the same shape as a RINEX file
export class ObsStore {
  // types grow when a new signal appears; every epoch keeps the order that was valid when it was written
  constructor() {
    this.types = {};
    this.ep = [];
    this.hdr = { marker: "", dHEN: [0, 0, 0], antType: "", slot: {}, interval: 1, pos: null };
  }
  add(t, list) {
    const e = { t, flag: 0, clk: 0, sat: {}, lli: {} };
    for (const o of list) {
      const T = (this.types[o.sat[0]] ||= []);
      for (const k of "CLDS") if (!T.includes(k + o.code)) T.push(k + o.code);
      const v = (e.sat[o.sat] ||= []),
        g = (e.lli[o.sat] ||= []);
      [
        ["C", o.P],
        ["L", o.L],
        ["D", o.D],
        ["S", o.S]
      ].forEach(([k, x]) => {
        v[T.indexOf(k + o.code)] = x || 0;
      });
      g[T.indexOf("L" + o.code)] = o.lli || 0;
    }
    for (const s in e.sat) {
      const n = this.types[s[0]].length;
      for (let i = 0; i < n; i++) {
        e.sat[s][i] ??= 0;
        e.lli[s][i] ??= 0;
      }
    }
    this.ep.push(e);
    return e;
  }
  static list(e, types) {
    const L = [];
    for (const s in e.sat) {
      const T = types[s[0]],
        v = e.sat[s],
        g = e.lli[s] || [],
        by = {};
      T.forEach((k, i) => {
        if (!v[i]) return;
        const o = (by[k.slice(1)] ||= { sat: s, code: k.slice(1), P: 0, L: 0, D: 0, S: 0, lli: 0 });
        if (k[0] === "C") o.P = v[i];
        else if (k[0] === "L") {
          o.L = v[i];
          o.lli = g[i] || 0;
        } else if (k[0] === "D") o.D = v[i];
        else if (k[0] === "S") o.S = v[i];
      });
      L.push(...Object.values(by).filter((o) => o.P || o.L));
    }
    return L;
  }
}
