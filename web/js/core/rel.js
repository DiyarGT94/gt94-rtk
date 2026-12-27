// Geodazi core — relative positioning between two receivers: static baseline, RTK and moving base.
// Observations are differenced between receivers; one clock per system, band and type is estimated every epoch as white
// noise. That is algebraically the double difference, and keeps the observations uncorrelated for scalar updates.
import { C, OMGE, D2R, R2D, freqOf } from "./const.js";
import { ecef2geo, enuMat, ecef2enu, enu2ecef, covEnu } from "./geo.js";
import { zeros, invSym, mul } from "./mat.js";
import { Picker, ifCoef } from "./signals.js";
import { saastamoinen } from "./models.js";
import { solveCode, solveDoppler, azel, dopsOf } from "./spp.js";
import { Kalman } from "./ppp.js";
import { lambda } from "./lambda.js";
import { pcv, antFreq } from "./eph.js";

import { M, fail } from "./msg.js";
export const RDEF = {
  mode: "kinematic",
  sys: "GREC",
  nf: 2,
  mask: 15,
  sigL: 0.003,
  ratioP: 150,
  phone: false,
  phoneBase: false,
  accH: 1.0,
  accV: 0.5,
  dynamics: true,
  vmax: 60,
  ar: "continuous",
  ratio: 3,
  minLock: 5,
  minFix: 10,
  arMask: 15,
  minAr: 5,
  fixSigma: 0.05,
  fixPdop: 6,
  maxAge: 30,
  iono: "off",
  trop: "model",
  k0: 4.0,
  minCn0: 0,
  armode: "GEC",
  doppler: true,
  holdVar: 0.01
};
const lamOf = (sat, b, slot) => {
  const f = freqOf(sat[0], b, sat[0] === "R" ? (slot[sat] ?? NaN) : 0);
  return f ? C / f : 0;
};
export function commonBands(pa, pb, sys, nf, epA, epB) {
  // bands tracked with phase by both receivers, best populated first
  const cnt = (pk, ep) => {
    const m = {};
    const st = Math.max(1, Math.floor(ep.length / 30));
    for (let i = 0; i < ep.length; i += st)
      for (const s in ep[i].sat)
        if (s[0] === sys)
          for (const b of pk.bands(sys)) if (pk.get(ep[i], s, b, { needL: true })) m[b] = (m[b] || 0) + 1;
    return m;
  };
  const a = cnt(pa, epA),
    b = cnt(pb, epB),
    pref = { G: [1, 2, 5], E: [1, 5, 7, 8], C: [2, 1, 6, 7, 5], R: [1, 2], J: [1, 2, 5] }[sys] || [1];
  return pref
    .filter((x) => a[x] && b[x])
    .sort((x, y) =>
      Math.min(a[y], b[y]) > 1.6 * Math.min(a[x], b[x])
        ? 1
        : Math.min(a[x], b[x]) > 1.6 * Math.min(a[y], b[y])
          ? -1
          : pref.indexOf(x) - pref.indexOf(y)
    )
    .slice(0, nf)
    .sort((x, y) => pref.indexOf(x) - pref.indexOf(y));
}
// Undifferenced residuals of one receiver at a given position. rows: {sat: {az, el, ev, b: {band: {P, L, S, lli, lam}}}}
export function undiff(e, x, pk, eph, o) {
  const g = ecef2geo(...x),
    R = enuMat(g.lat, g.lon),
    out = {};
  for (const sat in e.sat) {
    if (!o.sys.includes(sat[0])) continue;
    const bands = o.bands[sat[0]];
    if (!bands || !bands.length) continue;
    const obs = {};
    let P0 = 0;
    for (const b of bands) {
      const q = pk.get(e, sat, b, { needP: true });
      if (q) {
        obs[b] = q;
        P0 ||= q.P;
      }
    }
    if (!P0) continue;
    const sel = o.eph ? o.eph(sat) : undefined;
    if (o.eph && !sel) continue;
    const s0 = eph.state(sat, e.t, -P0 / C, sel ? { eph: sel } : {});
    if (!s0 || (s0.hlth && sat[0] !== "J")) continue;
    const st = eph.state(sat, e.t, -P0 / C - (s0.clk - s0.rel), { eph: s0.e });
    if (!st) continue;
    const dx = st.p[0] - x[0],
      dy = st.p[1] - x[1],
      dz = st.p[2] - x[2],
      r = Math.sqrt(dx * dx + dy * dy + dz * dz),
      ev = [dx / r, dy / r, dz / r],
      a = azel(ev, R);
    if (a.el < o.mask * D2R * 0.9) continue;
    const rho = r + (OMGE * (st.p[0] * x[1] - st.p[1] * x[0])) / C - C * st.clk + saastamoinen(g.lat, g.h, a.el, 0.5),
      row = { az: a.az, el: a.el, ev, b: {}, eph: st.e, v: st.v };
    for (const b of bands) {
      const q = obs[b];
      if (!q) continue;
      const lam = lamOf(sat, b, pk.slot);
      if (!lam) continue;
      let dp = 0;
      if (o.ant) {
        const F = antFreq(o.ant, sat[0], b);
        if (F) {
          const u = ecef2enu(R, ev);
          dp = -(F.o[1] * u[0] + F.o[0] * u[1] + F.o[2] * u[2]) + pcv(F, 90 - a.el * R2D, o.ant.z0, o.ant.dz);
        }
      }
      row.b[b] = { P: q.P - rho - dp, L: q.L ? q.L * lam - rho - dp : NaN, S: q.S, D: q.D, lli: q.lli, lam, a: q.a };
    }
    if (o.ifc) {
      const [b1, b2] = bands,
        p = row.b[b1],
        q = row.b[b2];
      row.b = {};
      if (p && q) {
        const [c1, c2] = ifCoef(C / p.lam, C / q.lam);
        row.b[9] = {
          P: c1 * p.P + c2 * q.P,
          L: c1 * p.L + c2 * q.L,
          S: p.S,
          D: 0,
          lli: p.lli | q.lli,
          lam: 1,
          a: p.a + q.a,
          gf: p.L - q.L
        };
      }
    }
    out[sat] = row;
  }
  return out;
}
export class RelEngine {
  // base position must be known (marker + antenna height applied by the caller)
  constructor(base, opt = {}) {
    this.o = { ...RDEF, ...opt };
    this.xb = base.slice();
    this.kf = new Kalman(64);
    this.amb = new Map();
    this.clk = new Map();
    this.t = null;
    this.nfix = 0;
    this.hist = { r: {}, b: {} };
    this.stat = { fix: 0, float: 0, code: 0, single: 0 };
    this.ix = null;
  }
  sigma(el, S, sys, phone, band) {
    const o = this.o,
      se = Math.max(0.1, Math.sin(el)),
      k = sys === "R" ? 1.5 : 1;
    if (phone) {
      const c = 10 ** (Math.max(0, 45 - (S || 25)) / 20),
        m = band === 5 || band === 7 ? 0.35 : 1;
      return { L: 0.005 * c * k + 0.003, P: (0.9 * c * k + 0.6) * m };
    }
    /* L5/E5a chips are ten times shorter: far less code noise */ const s =
        (o.sigL * k * Math.sqrt(1 + 1 / (se * se))) / Math.SQRT2,
      w = S > 0 ? Math.max(1, 10 ** ((40 - S) / 20)) : 1;
    return { L: s * Math.sqrt(w), P: s * o.ratioP * w * (sys === "R" ? 2 : 1) };
  }
  init(x, t) {
    const k = (this.kf = new Kalman(64)),
      o = this.o;
    this.amb.clear();
    this.clk.clear();
    this.ix = { p: 0 };
    for (let i = 0; i < 3; i++) k.add(x[i], 900);
    if (o.dynamics && o.mode !== "static") {
      this.ix.v = 3;
      for (let i = 0; i < 3; i++) k.add(0, 100);
    }
    if (o.trop === "est") this.ix.z = k.add(0, 0.01);
    this.t = t;
    this.nfix = 0;
  }
  slip(who, sat, b, q, t, gf) {
    // receiver-level slip check; true when the phase is not continuous since the last use
    const k = sat + b,
      h = this.hist[who][k],
      phone = who === "r" ? this.o.phone : this.o.phoneBase;
    let s = !h;
    if (h) {
      const dt = t - h.t;
      if (dt > (this.o.gap || 30) || dt < 0) s = true;
      else if (q.lli & 1) s = true;
      else if (q.a !== h.a) s = true;
      if (!s && gf !== undefined && h.gf !== undefined && Math.abs(gf - h.gf) > (phone ? 0.1 : 0.05) + 0.001 * dt)
        s = true;
    }
    this.hist[who][k] = { t, gf, a: q.a };
    return s;
  }
  dopplerSlips(e, pk, ur = {}) {
    // phase change against the mean Doppler; the common part (receiver clock) is removed with the median
    const o = this.o,
      H = (this.dh ||= {}),
      now = {},
      L = [];
    for (const sat in e.sat) {
      const bl = o.bands[sat[0]];
      if (!bl) continue;
      for (const b of bl) {
        const q = pk.get(e, sat, b, { needL: true });
        if (!q || !q.D) continue;
        const k = sat + b,
          h = H[k],
          lam = lamOf(sat, b, pk.slot);
        now[k] = { t: e.t, L: q.L, D: q.D };
        if (h && e.t - h.t > 0 && e.t - h.t < 3.1)
          L.push({ k, sat, d: (q.L - h.L + ((q.D + h.D) / 2) * (e.t - h.t)) * lam, dt: e.t - h.t });
      }
    }
    this.dh = now;
    const out = new Set();
    if (L.length < 5) return out;
    const m = L.map((x) => x.d).sort((a, b) => a - b)[L.length >> 1],
      lim = (x) => (o.phone ? 0.6 : 0.25) + 0.15 * x.dt,
      off = L.filter((x) => Math.abs(x.d - m) > lim(x));
    if (!off.length) return out;
    // A machine that brakes, starts or turns within the second makes the mean Doppler wrong for every satellite at once. One displacement then explains all of them; real slips never do.
    const V = L.filter((x) => ur[x.sat]),
      dt = Math.max(...L.map((x) => x.dt));
    if (
      new Set(off.filter((x) => ur[x.sat]).map((x) => x.sat)).size > 1 &&
      new Set(V.map((x) => x.sat)).size >= 6
    ) /* satellites below the mask are not used and not asked */ {
      const N = zeros(4),
        b = [0, 0, 0, 0],
        row = (x) => [...ur[x.sat].ev.map((v) => -v), 1],
        rms = (f) => Math.sqrt(V.reduce((a, x) => a + f(x) ** 2, 0) / V.length);
      for (const x of V) {
        const a = row(x);
        for (let i = 0; i < 4; i++) {
          b[i] += a[i] * x.d;
          for (let k = 0; k < 4; k++) N[i * 4 + k] += a[i] * a[k];
        }
      }
      const Q = invSym(N, 4),
        p =
          Q &&
          [0, 1, 2, 3].map((i) => Q[i * 4] * b[0] + Q[i * 4 + 1] * b[1] + Q[i * 4 + 2] * b[2] + Q[i * 4 + 3] * b[3]);
      if (p && Math.hypot(p[0], p[1], p[2]) < 8 * dt * dt) {
        const res = (x) => row(x).reduce((a, v, i) => a - v * p[i], x.d);
        if (
          Math.max(...V.map((x) => Math.abs(res(x)))) < (o.phone ? 0.35 : 0.1) + 0.05 * dt &&
          rms(res) < 0.35 * rms((x) => x.d - m)
        )
          return out;
      }
    }
    for (const x of off) out.add(x.k);
    return out;
  }
  step(e, pk, eph, base, info = {}) {
    // base: {rows: undifferenced residuals, t}, info: {iono, x}
    const o = this.o,
      kf0 = this.kf,
      t = e.t,
      spp = solveCode(e, pk, eph, {
        sys: o.sys,
        mask: Math.min(o.mask, 12),
        phone: o.phone,
        iono: info.iono,
        mode: o.phone ? "single" : "auto",
        reject: o.phone ? 5 : 4.5
      });
    if (this.ix === null || t - this.t > 120 || t < this.t) {
      const x = info.x || (spp && spp.x);
      if (!x) return null;
      this.init(x, t);
    }
    const kf = this.kf,
      ix = this.ix,
      dt = t - this.t;
    this.t = t;
    const single = (why) =>
      spp
        ? (this.stat.single++,
          {
            t,
            x: spp.x,
            Q: spp.Q,
            Qenu: spp.Qenu,
            q: 5,
            n: spp.sats.length,
            ratio: 0,
            age: NaN,
            pdop: spp.dop?.pdop,
            why
          })
        : null;
    if (!base || !base.rows || t - base.t > o.maxAge)
      return single(M("Baz verisi yok ya da eski", "Base data are missing or too old"));
    // prediction
    const cap = () => kf.cap;
    if (dt > 0) {
      if (ix.v !== undefined) {
        const F = dt,
          c = cap(),
          n = kf.n,
          P = kf.P;
        for (let i = 0; i < 3; i++) kf.x[i] += F * kf.x[i + 3];
        for (let i = 0; i < 3; i++) for (let j = 0; j < n; j++) P[i * c + j] += F * P[(i + 3) * c + j];
        for (let i = 0; i < 3; i++) for (let j = 0; j < n; j++) P[j * c + i] += F * P[j * c + i + 3];
        const g = ecef2geo(kf.x[0], kf.x[1], kf.x[2]),
          R = enuMat(g.lat, g.lon),
          q = [o.accH ** 2, o.accH ** 2, o.accV ** 2];
        for (let i = 0; i < 3; i++)
          for (let j = 0; j < 3; j++) {
            let s = 0;
            for (let k = 0; k < 3; k++) s += R[3 * k + i] * q[k] * R[3 * k + j];
            P[i * c + j] += (s * dt ** 3) / 3;
            P[i * c + j + 3] += (s * dt * dt) / 2;
            P[(i + 3) * c + j] += (s * dt * dt) / 2;
            P[(i + 3) * c + j + 3] += s * dt;
          }
      } else if (o.mode !== "static") {
        const x = spp ? spp.x : [kf.x[0], kf.x[1], kf.x[2]];
        for (let i = 0; i < 3; i++) kf.reset(i, x[i], 900);
      }
      if (ix.z !== undefined) kf.P[ix.z * cap() + ix.z] += 1e-4 ** 2 * dt;
    }
    if (spp && spp.df > 1) {
      const d = Math.hypot(kf.x[0] - spp.x[0], kf.x[1] - spp.x[1], kf.x[2] - spp.x[2]),
        s =
          Math.sqrt(kf.P[0] + kf.P[cap() + 1] + kf.P[2 * cap() + 2]) +
          (o.phone ? 40 : 15) +
          3 * Math.sqrt(spp.Q[0] + spp.Q[4] + spp.Q[8]);
      if (d > 3 * s) {
        this.init(spp.x, t);
        return this.step(e, pk, eph, base, info);
      }
    }
    const xr = [kf.x[0], kf.x[1], kf.x[2]],
      ur = undiff(e, xr, pk, eph, {
        sys: o.sys,
        bands: o.bands,
        mask: o.mask,
        ant: o.antR,
        ifc: o.iono === "if",
        eph: (s) => (base.rows[s] && (base.rows[s].eph || true) === true ? undefined : base.rows[s] && base.rows[s].eph)
      }),
      rows = [];
    for (const sat in ur) {
      const r = ur[sat],
        b = base.rows[sat];
      if (!b || r.el < o.mask * D2R) continue;
      const bb = Object.keys(r.b).map(Number),
        gr = bb.length > 1 && r.b[bb[0]].L && r.b[bb[1]].L ? r.b[bb[0]].L - r.b[bb[1]].L : r.b[bb[0]]?.gf;
      for (const k of bb) {
        const p = r.b[k],
          q = b.b[k];
        if (!q) continue;
        if (o.minCn0 && p.S && p.S < o.minCn0) continue;
        const s = this.sigma(r.el, p.S, sat[0], o.phone, k),
          sb = this.sigma(r.el, q.S, sat[0], o.phoneBase, k),
          key = sat + k;
        let sl = false;
        if (Number.isFinite(p.L)) sl = this.slip("r", sat, k, p, t, gr);
        const usL = !o.noPhase && Number.isFinite(p.L) && Number.isFinite(q.L);
        rows.push({
          sat,
          k,
          key,
          el: r.el,
          az: r.az,
          ev: r.ev,
          lam: p.lam,
          P: p.P - q.P,
          L: usL ? p.L - q.L : NaN,
          sL: Math.hypot(s.L, sb.L) * (o.iono === "if" ? 3 : 1),
          sP: Math.hypot(s.P, sb.P) * (o.iono === "if" ? 3 : 1),
          slip: sl || q.slip,
          half: ((p.lli | q.lli) & 2) !== 0,
          S: p.S
        });
      }
    }
    const ds = o.doppler ? this.dopplerSlips(e, pk, ur) : new Set();
    for (const r of rows) if (ds.has(r.key)) r.slip = true;
    const nsat = new Set(rows.map((r) => r.sat)).size;
    if (nsat < 4) return single("Ortak uydu az");
    const lin = (r) =>
      -(r.ev[0] * (kf.x[0] - xr[0]) + r.ev[1] * (kf.x[1] - xr[1]) + r.ev[2] * (kf.x[2] - xr[2])) +
      (ix.z !== undefined ? kf.x[ix.z] / Math.sin(r.el) : 0);
    // epoch clocks: created once, reset to white noise every epoch
    const groups = new Map();
    for (const r of rows) {
      const g = r.sat[0] + r.k;
      (groups.get(g) || groups.set(g, []).get(g)).push(r);
    }
    for (const [g, c] of [...this.clk])
      if (!groups.has(g)) {
        for (const w of ["P", "L"]) kf.reset(c[w], 0, 1e-6);
      }
    for (const [g, L] of groups) {
      let c = this.clk.get(g);
      if (!c) this.clk.set(g, (c = { P: kf.add(0, 1), L: kf.add(0, 1) }));
      const m = L.map((r) => r.P - lin(r)).sort((a, b) => a - b)[L.length >> 1];
      kf.reset(c.P, m, 1e4);
      kf.reset(c.L, m, 1e4);
      for (const r of L) r.c = c;
    }
    for (const [k, a] of [...this.amb]) if (t - a.t > (o.gap || 30) + 1) this.drop(k);
    if (dt > 0) {
      const q = o.ambQ ?? (o.phone ? 0.1 : 0);
      if (q) for (const a of this.amb.values()) kf.P[a.i * (kf.cap + 1)] += (q * q * dt) / (a.lam * a.lam);
    } // phones: small undetected slips and drifting phase biases
    for (const r of rows) {
      if (!Number.isFinite(r.L)) continue;
      let a = this.amb.get(r.key);
      const v = () => (r.L - lin(r) - kf.x[r.c.P]) / r.lam;
      if (!a) this.amb.set(r.key, (a = { i: kf.add(v(), (30 / r.lam) ** 2), lock: 0, t, half: r.half }));
      else if (r.slip || a.half !== r.half) {
        kf.reset(a.i, v(), (30 / r.lam) ** 2);
        a.lock = 0;
        a.half = r.half;
        a.held = false;
      }
      a.t = t;
      a.lam = r.lam;
      a.el = r.el;
      a.sat = r.sat;
      a.k = r.k;
      r.a = a;
    }
    // Measurement update. Continuous phases go first: they pin the state, so a bad code cannot drag it and make good phases look wrong.
    const snap = kf.save(),
      badL = new Set(),
      badP = new Set(),
      H = (r, ph) => {
        const i = [0, 1, 2, ph ? r.c.L : r.c.P],
          v = [-r.ev[0], -r.ev[1], -r.ev[2], 1];
        if (ix.z !== undefined) {
          i.push(ix.z);
          v.push(1 / Math.sin(r.el));
        }
        if (ph) {
          i.push(r.a.i);
          v.push(r.lam);
        }
        return [i, v];
      };
    let nL = 0,
      nP = 0;
    const resL = (r) => r.L - lin(r) - kf.x[r.c.L] - r.lam * kf.x[r.a.i],
      resP = (r) => r.P - lin(r) - kf.x[r.c.P],
      putL = (r) => {
        const [i, v] = H(r, true);
        kf.update(i, v, resL(r), r.sL ** 2);
        nL++;
      };
    const old = rows.filter((r) => r.a && r.a.lock > 0),
      young = rows.filter((r) => r.a && r.a.lock === 0),
      codes = rows.slice().sort((x, y) => x.sP - y.sP);
    const leaveOut = () => {
      // the slipped satellite is the one whose removal makes the rest agree best
      const L = old.filter((r) => !badL.has(r));
      let best = null;
      for (const j of L) {
        kf.load(snap);
        let c2 = 0;
        for (const r of L)
          if (r !== j) {
            const [i, v] = H(r, true),
              d = resL(r),
              S = kf.innov(i, v) + r.sL ** 2;
            c2 += (d * d) / S;
            kf.update(i, v, d, r.sL ** 2);
          }
        if (!best || c2 < best.c2) best = { c2, j };
      }
      return best.j;
    };
    const dop = o.doppler && ix.v !== undefined ? solveDoppler(e, pk, eph, xr, { phone: o.phone, sys: o.sys }) : null;
    for (let it = 0; it < 14; it++) {
      if (it) kf.load(snap);
      nL = nP = 0;
      const gated = new Set();
      for (const r of old)
        if (!badL.has(r)) {
          const [i, v] = H(r, true);
          if (o.phone && Math.abs(resL(r)) > 5 * Math.sqrt(kf.innov(i, v) + r.sL ** 2)) {
            badL.add(r);
            r.a.rj = 9;
            continue;
          }
          putL(r);
        }
      let w = null;
      for (const r of old)
        if (!badL.has(r)) {
          const q = Math.abs(resL(r) / r.sL);
          if (!w || q > w.q) w = { q, r };
        }
      if (w && w.q > o.k0) {
        badL.add(old.filter((r) => !badL.has(r)).length > 4 ? leaveOut() : w.r);
        continue;
      }
      for (const r of codes)
        if (!badP.has(r)) {
          const [i, v] = H(r, false),
            d = resP(r);
          if (Math.abs(d) > 4.5 * Math.sqrt(kf.innov(i, v) + r.sP ** 2)) {
            gated.add(r);
            continue;
          }
          kf.update(i, v, d, r.sP ** 2);
          nP++;
        }
      if (o.phone && gated.size > codes.length * 0.5 && codes.length > 5 && !this.widened) {
        this.widened = true;
        for (const r of old) {
          badL.add(r);
          r.a.rj = 9;
        }
        kf.load(snap);
        for (let i = 0; i < 3; i++) kf.P[i * kf.cap + i] += 2500;
        const s2 = kf.save();
        snap.P = s2.P;
        snap.x = s2.x;
        continue;
      } // the phases, not the codes, were wrong
      for (const r of young) if (!badL.has(r)) putL(r);
      w = null;
      for (const r of rows) {
        if (!badP.has(r) && !gated.has(r)) {
          r.vP = resP(r);
          const q = Math.abs(r.vP / r.sP);
          if (!w || q > w.q) w = { q, r, s: badP };
        }
        if (r.a && !badL.has(r)) {
          r.vL = resL(r);
          const q = Math.abs(r.vL / r.sL);
          if (!w || q > w.q) w = { q, r, s: badL };
        }
      }
      if (w && w.q > o.k0 && it < 13) {
        w.s.add(w.r);
        continue;
      }
      for (const r of gated) badP.add(r);
      break;
    }
    this.widened = false;
    if (dop && dop.n >= 5)
      for (let i = 0; i < 3; i++) {
        kf.update([3 + i], [1], dop.v[i] - kf.x[3 + i], Math.max(dop.Q[5 * i], o.phone ? 0.04 : 0.0025));
      }
    for (const r of rows)
      if (r.a) {
        if (badL.has(r)) {
          r.a.rj = (r.a.rj || 0) + 1;
          r.a.lock = 0;
          if (r.a.rj >= 3) {
            kf.reset(r.a.i, (r.L - lin(r) - kf.x[r.c.P]) / r.lam, (30 / r.lam) ** 2);
            r.a.rj = 0;
          }
        } else {
          r.a.rj = 0;
          r.a.lock++;
        }
      }
    const c = kf.cap,
      Q = new Float64Array(9);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) Q[3 * i + j] = kf.P[i * c + j];
    const xf = [kf.x[0], kf.x[1], kf.x[2]];
    let sol = { t, x: xf, Q, q: nL >= 4 ? 2 : 4, ratio: 0, ps: 0, nfix: 0 };
    if (o.ar !== "off" && o.iono !== "if" && nL >= 5) {
      const f = this.resolve(
        rows.filter((r) => r.a && !badL.has(r)),
        xr
      );
      if (f) {
        sol.ratio = f.ratio;
        sol.ps = f.ps;
        sol.namb = f.n;
        if (f.ok && Math.sqrt(Math.max(f.Q[0], f.Q[4], f.Q[8])) > o.fixSigma) f.ok = false;
        if (f.ok) {
          this.nfix++;
          sol = { ...sol, x: f.x, Q: f.Q, q: 1, nfix: f.n };
          if (o.ar === "hold" && this.nfix >= o.minFix) this.hold(f);
        } else this.nfix = 0;
      } else this.nfix = 0;
    }
    const g = ecef2geo(...sol.x),
      R = enuMat(g.lat, g.lon),
      us = new Set(rows.filter((r) => !badP.has(r) || (r.a && !badL.has(r))).map((r) => r.sat)),
      D = dopsOf([...us].map((s) => ecef2enu(R, ur[s].ev)));
    if (sol.q === 1 && D && D.pdop > o.fixPdop) {
      sol.q = 2;
      sol.x = xf;
      sol.Q = Q;
    }
    this.stat[sol.q === 1 ? "fix" : sol.q === 2 ? "float" : "code"]++;
    const V = ix.v !== undefined ? [kf.x[3], kf.x[4], kf.x[5]] : dop ? dop.v : null;
    return {
      ...sol,
      float: xf,
      Qenu: covEnu(R, sol.Q),
      n: us.size,
      age: t - base.t,
      pdop: D ? D.pdop : NaN,
      v: V ? ecef2enu(R, V) : null,
      b: [sol.x[0] - this.xb[0], sol.x[1] - this.xb[1], sol.x[2] - this.xb[2]],
      nL,
      nP,
      rej: badL.size + badP.size,
      sats: rows.map((r) => ({
        sat: r.sat,
        k: r.k,
        el: r.el,
        az: r.az,
        vP: r.vP,
        vL: r.vL,
        S: r.S,
        lock: r.a ? r.a.lock : 0,
        ok: r.a ? !badL.has(r) : !badP.has(r)
      })),
      spp: spp ? spp.x : null
    };
  }
  drop(k) {
    const a = this.amb.get(k);
    if (!a) return;
    const mv = this.kf.remove(a.i);
    if (mv >= 0) {
      for (const b of this.amb.values()) if (b.i === mv) b.i = a.i;
      for (const c of this.clk.values()) {
        if (c.P === mv) c.P = a.i;
        if (c.L === mv) c.L = a.i;
      }
    }
    this.amb.delete(k);
  }
  resolve(rows, xr) {
    // LAMBDA on double differences, with partial fixing by removing weak satellites
    const o = this.o,
      kf = this.kf,
      c = kf.cap;
    let cand = rows.filter(
      (r) => o.armode.includes(r.sat[0]) && r.a.lock >= o.minLock && !r.a.half && r.el >= o.arMask * D2R
    );
    let best = null;
    for (let round = 0; round < 8; round++) {
      const G = new Map();
      for (const r of cand) {
        const g = r.sat[0] + r.k;
        (G.get(g) || G.set(g, []).get(g)).push(r);
      }
      const dd = [];
      for (const L of G.values()) {
        if (L.length < 2) continue;
        const ref = L.reduce((a, b) => (b.el > a.el ? b : a));
        for (const r of L) if (r !== ref) dd.push([r, ref]);
      }
      const n = dd.length;
      if (n < o.minAr) break;
      const a = new Float64Array(n),
        Qa = zeros(n),
        Qb = zeros(3, n);
      for (let i = 0; i < n; i++) {
        const [p, q] = dd[i];
        a[i] = kf.x[p.a.i] - kf.x[q.a.i];
        for (let j = 0; j <= i; j++) {
          const [u, v] = dd[j];
          Qa[i * n + j] = Qa[j * n + i] =
            kf.P[p.a.i * c + u.a.i] - kf.P[p.a.i * c + v.a.i] - kf.P[q.a.i * c + u.a.i] + kf.P[q.a.i * c + v.a.i];
        }
        for (let k = 0; k < 3; k++) Qb[k * n + i] = kf.P[k * c + p.a.i] - kf.P[k * c + q.a.i];
      }
      const l = lambda(a, Qa, n, 2);
      if (l) {
        const ratio = l.s[0] > 0 ? Math.min(999.9, l.s[1] / l.s[0]) : 999.9,
          W = ratio >= o.ratio ? invSym(Qa, n) : null;
        if (!best || ratio > best.ratio) best = { ratio, ps: l.ps, n, ok: false };
        if (W && l.ps > 0.9) {
          const d = new Float64Array(n);
          for (let i = 0; i < n; i++) d[i] = a[i] - l.F[0][i];
          const K = mul(Qb, 3, n, W, n),
            x = [0, 1, 2].map((k) => {
              let s = kf.x[k];
              for (let i = 0; i < n; i++) s -= K[k * n + i] * d[i];
              return s;
            }),
            Q = new Float64Array(9);
          for (let i = 0; i < 3; i++)
            for (let j = 0; j < 3; j++) {
              let s = kf.P[i * c + j];
              for (let k = 0; k < n; k++) s -= K[i * n + k] * Qb[j * n + k];
              Q[3 * i + j] = s;
            }
          let ss = 0,
            cnt = 0;
          for (let i = 0; i < n; i++) {
            const [p, q] = dd[i],
              f = (r) => r.L + (r.ev[0] * (x[0] - xr[0]) + r.ev[1] * (x[1] - xr[1]) + r.ev[2] * (x[2] - xr[2])),
              v = f(p) - f(q) - p.lam * l.F[0][i];
            ss += (v * v) / (p.sL ** 2 + q.sL ** 2);
            cnt++;
          }
          const chi = Math.sqrt(ss / cnt);
          if (chi < 3.2) return { ok: true, ratio, ps: l.ps, n, x, Q, dd, F: l.F[0], chi };
        }
      }
      const sats = [...new Set(cand.map((r) => r.sat))];
      if (sats.length <= 5) break;
      const weak = sats
        .map((s) => {
          const L = cand.filter((r) => r.sat === s);
          return { s, w: Math.min(...L.map((r) => r.el * R2D)) + Math.min(60, Math.min(...L.map((r) => r.a.lock))) };
        })
        .sort((p, q) => p.w - q.w)[0].s;
      cand = cand.filter((r) => r.sat !== weak);
    }
    return best;
  }
  hold(f) {
    for (let i = 0; i < f.dd.length; i++) {
      const [p, q] = f.dd[i];
      this.kf.update([p.a.i, q.a.i], [1, -1], f.F[i] - (this.kf.x[p.a.i] - this.kf.x[q.a.i]), this.o.holdVar);
      p.a.held = q.a.held = true;
    }
  }
}
export const antennaXyz = (x, dHEN) => {
  const g = ecef2geo(...x),
    R = enuMat(g.lat, g.lon),
    d = enu2ecef(R, [dHEN[1], dHEN[2], dHEN[0]]);
  return [x[0] + d[0], x[1] + d[1], x[2] + d[2]];
};
// Post-processing over whole files. baseX is the marker position of the base.
export function runRelative(rover, base, baseX, eph, ctx = {}, options = {}, progress = null) {
  const opt = { ...RDEF, ...options },
    pr = new Picker(rover.types, ctx.slot || rover.hdr.slot),
    pb = new Picker(base.types, { ...(ctx.slot || {}), ...base.hdr.slot }),
    bands = {};
  for (const s of opt.sys)
    if (pr.T[s] && pb.T[s]) {
      const b = opt.pairs?.[s] || commonBands(pr, pb, s, opt.iono === "if" ? 2 : opt.nf, rover.ep, base.ep);
      if (b.length && (opt.iono !== "if" || b.length > 1)) bands[s] = b;
    }
  if (!Object.keys(bands).length)
    fail("İki alıcının ortak izlediği faz sinyali yok.", "The two receivers have no phase signal in common.");
  opt.sys = Object.keys(bands).join("");
  opt.bands = bands;
  opt.gap = Math.max(30, 4 * Math.max(rover.hdr.interval, base.hdr.interval));
  if (opt.antennas) {
    opt.antR = opt.antennas.receiver(rover.hdr.antType);
    opt.antB = opt.antennas.receiver(base.hdr.antType);
    if (!opt.antR || !opt.antB) {
      opt.antR = opt.antB = null;
    }
  }
  const xb = antennaXyz(baseX, base.hdr.dHEN),
    eng = new RelEngine(xb, opt),
    Bt = base.ep.map((e) => e.t),
    out = [],
    cache = new Map(),
    bslip = {};
  const ub = (i, sel) => {
    const k = i;
    let c = cache.get(k);
    if (!c) {
      c = undiff(base.ep[i], xb, pb, eph, {
        sys: opt.sys,
        bands,
        mask: opt.mask,
        ant: opt.antB,
        ifc: opt.iono === "if",
        eph: sel
      });
      cache.set(k, c);
      if (cache.size > 6) cache.delete(cache.keys().next().value);
    }
    return c;
  };
  // base slips are collected over every base epoch, also those between two rover epochs
  const seen = {},
    slipAt = {};
  base.ep.forEach((e, i) => {
    for (const s in e.sat) {
      const bl = bands[s[0]];
      if (!bl) continue;
      let gf;
      const q = bl.map((b) => pb.get(e, s, b, { needL: true }));
      if (q[0] && q[1]) gf = q[0].L * lamOf(s, bl[0], pb.slot) - q[1].L * lamOf(s, bl[1], pb.slot);
      bl.forEach((b, k) => {
        const w = q[k];
        if (!w) return;
        const key = s + (opt.iono === "if" ? 9 : b),
          h = seen[key];
        let sl =
          !h ||
          w.lli & 1 ||
          e.t - h.t > opt.gap ||
          h.a !== w.a ||
          (gf !== undefined && h.gf !== undefined && Math.abs(gf - h.gf) > 0.05 + 0.0015 * (e.t - h.t));
        if (sl) (slipAt[key] ||= []).push(e.t);
        seen[key] = { t: e.t, a: w.a, gf };
      });
    }
  });
  const lastUse = {},
    every = opt.every || 0;
  let j = 0;
  for (let i = 0; i < rover.ep.length; i++) {
    const e = rover.ep[i];
    if (progress && i % 50 === 0) progress(i / rover.ep.length);
    if (e.flag > 1) continue;
    if (every && Math.abs(e.t / every - Math.round(e.t / every)) * every > 0.6) continue;
    while (j < Bt.length - 1 && Bt[j + 1] <= e.t + 0.005) j++;
    if (Bt[j] > e.t + 0.6) continue;
    const sel = eph.kind === "brdc" ? (s) => eph.select(s, e.t) : undefined,
      k0 = j,
      d0 = e.t - Bt[k0];
    cache.clear();
    let A = ub(k0, sel),
      tb = Bt[k0];
    if (d0 > 0.01 && k0 + 1 < Bt.length && Bt[k0 + 1] - Bt[k0] <= opt.gap) {
      const B2 = ub(k0 + 1, sel),
        w = d0 / (Bt[k0 + 1] - Bt[k0]),
        M = {};
      for (const s in A) {
        const p = A[s],
          q = B2[s];
        if (!q) continue;
        const r = { ...p, b: {} };
        for (const b in p.b) {
          const u = p.b[b],
            v = q.b[b];
          if (!v || (slipAt[s + b] || []).some((x) => x > Bt[k0] && x <= Bt[k0 + 1])) continue;
          r.b[b] = { ...u, P: u.P + (v.P - u.P) * w, L: u.L + (v.L - u.L) * w };
        }
        M[s] = r;
      }
      if (Object.keys(M).length >= 4) {
        A = M;
        tb = e.t;
      }
    }
    for (const s in A)
      for (const b in A[s].b) {
        const key = s + b,
          q = A[s].b[b],
          L = slipAt[key] || [];
        q.slip = L.some((x) => x > (lastUse[key] ?? -Infinity) && x <= e.t + 0.01) && lastUse[key] !== undefined;
        lastUse[key] = e.t;
      }
    const r = eng.step(e, pr, eph, { rows: A, t: tb }, { iono: ctx.iono, x: i === 0 ? ctx.x0 : undefined });
    if (r) out.push(r);
  }
  if (!out.length)
    fail(
      "Ortak epok yok: iki dosya aynı zaman aralığını kapsamıyor.",
      "No common epochs: the two files do not cover the same time."
    );
  const rel = out.filter((r) => r.q <= 2),
    last = [...out].reverse().find((r) => r.q === 1) || rel[rel.length - 1] || out[out.length - 1],
    fx = out.filter((r) => r.q === 1).length;
  let fin = null;
  if (opt.mode === "static") {
    const m = enu2ecef(enuMat(ecef2geo(...last.x).lat, ecef2geo(...last.x).lon), [
        rover.hdr.dHEN[1],
        rover.hdr.dHEN[2],
        rover.hdr.dHEN[0]
      ]),
      x = last.x.map((v, i) => v - m[i]),
      step = out.length > 1 ? (out[out.length - 1].t - out[0].t) / (out.length - 1) : 1,
      sc = Math.sqrt(Math.max(1, 60 / step)),
      Q = last.Q.map((v) => v * sc * sc + 0),
      g = ecef2geo(...x),
      R = enuMat(g.lat, g.lon),
      L = Math.hypot(...x.map((v, i) => v - baseX[i]));
    for (const i of [0, 4, 8]) Q[i] += (0.002 + 0.5e-6 * L) ** 2;
    fin = {
      x,
      Q,
      Qenu: covEnu(R, Q),
      geo: g,
      b: x.map((v, i) => v - baseX[i]),
      len: L,
      q: last.q,
      ratio: last.ratio,
      ps: last.ps,
      pdop: last.pdop,
      enu: ecef2enu(
        enuMat(ecef2geo(...baseX).lat, ecef2geo(...baseX).lon),
        x.map((v, i) => v - baseX[i])
      )
    };
  }
  return {
    kind: "rel",
    mode: opt.mode,
    series: out,
    final: fin,
    fixRate: fx / out.length,
    stat: eng.stat,
    bands,
    base: baseX,
    opt,
    t0: out[0].t,
    t1: out[out.length - 1].t
  };
}
// Fixed positions of a kinematic run count only where a second pass over the same data (started from nothing, without Doppler and movement model) arrives at the same place.
export function confirmFixed(r, z, tol = 0.06) {
  const M2 = new Map(z.series.map((s) => [Math.round(s.t * 100), s])),
    a = { ok: 0, clash: 0, alone: 0 };
  for (const s of r.series) {
    if (s.q !== 1) continue;
    const c = M2.get(Math.round(s.t * 100));
    if (!c || c.q !== 1) {
      a.alone++;
      continue;
    }
    if (Math.hypot(...c.x.map((v, i) => v - s.x[i])) < tol) a.ok++;
    else {
      a.clash++;
      s.q = 2;
      s.x = s.float;
    }
  }
  r.fixRate = r.series.filter((s) => s.q === 1).length / r.series.length;
  return a;
}
