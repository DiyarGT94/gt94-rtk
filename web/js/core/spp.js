// Geodazi core — code positioning by least squares (single epoch, or several epochs with common coordinates).
import { C, OMGE, R2D } from "./const.js";
import { zeros, invSym, inv } from "./mat.js";
import { ecef2geo, enuMat, ecef2enu, covEnu } from "./geo.js";
import { saastamoinen, klobuchar } from "./models.js";
import { PAIRS, ifCoef } from "./signals.js";
import { tecAt } from "./eph.js";
export function sagnacRange(ps, pr) {
  const dx = ps[0] - pr[0],
    dy = ps[1] - pr[1],
    dz = ps[2] - pr[2],
    r = Math.sqrt(dx * dx + dy * dy + dz * dz);
  return { r: r + (OMGE * (ps[0] * pr[1] - ps[1] * pr[0])) / C, e: [dx / r, dy / r, dz / r] };
}
export function azel(e, R) {
  const u = ecef2enu(R, e);
  let az = Math.atan2(u[0], u[1]);
  if (az < 0) az += 2 * Math.PI;
  return { az, el: Math.asin(Math.max(-1, Math.min(1, u[2]))) };
}
export function dopsOf(E) {
  // from unit vectors in ENU
  if (E.length < 4) return null;
  const N = zeros(4);
  for (const u of E) {
    const h = [u[0], u[1], u[2], 1];
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) N[4 * i + j] += h[i] * h[j];
  }
  const Q = invSym(N, 4);
  if (!Q) return null;
  const q = (i) => Q[5 * i];
  return {
    gdop: Math.sqrt(q(0) + q(1) + q(2) + q(3)),
    pdop: Math.sqrt(q(0) + q(1) + q(2)),
    hdop: Math.sqrt(q(0) + q(1)),
    vdop: Math.sqrt(q(2)),
    tdop: Math.sqrt(q(3))
  };
}
// Corrected code observation for one satellite, or null
export function codeObs(e, sat, pk, st, opt) {
  const s = sat[0],
    P = opt.pairs && opt.pairs[s],
    c = C,
    want = opt.mode || "auto",
    g = st.e || {},
    brd = opt.brdc;
  const one = (b) => {
    const o = pk.get(e, sat, b, { fix: opt.code && opt.code[s + b] });
    if (!o) return null;
    let cor = 0;
    if (brd) {
      if (s === "G" || s === "J")
        cor =
          b === 1
            ? g.tgd
            : b === 2
              ? g.tgd * (pk.freq(sat, 1) / pk.freq(sat, 2)) ** 2
              : b === 5
                ? g.tgd * (pk.freq(sat, 1) / pk.freq(sat, 5)) ** 2
                : 0;
      else if (s === "E") {
        const bg = g.fnav ? g.bgdA : g.bgdB || g.bgdA;
        cor =
          b === 1
            ? bg
            : b === 5
              ? g.bgdA * (pk.freq(sat, 1) / pk.freq(sat, 5)) ** 2
              : b === 7
                ? g.bgdB * (pk.freq(sat, 1) / pk.freq(sat, 7)) ** 2
                : 0;
      } else if (s === "C") cor = b === 2 ? g.tgd : b === 7 ? g.tgd2 : 0;
    }
    return { ...o, cor: (cor || 0) * c };
  };
  if (want !== "single" && P) {
    const a = one(P[0]),
      b = one(P[1]);
    if (a && b) {
      const [k1, k2] = ifCoef(pk.freq(sat, P[0]), pk.freq(sat, P[1]));
      const corr = s === "C" ? k1 * a.cor + k2 * b.cor : 0;
      return {
        P: k1 * a.P + k2 * b.P - corr,
        iono: 0,
        S: a.S,
        amp: Math.hypot(k1, k2),
        raw: a.P,
        D: a.D,
        f: pk.freq(sat, P[0]),
        a: a.a + "/" + b.a
      };
    }
    if (want === "if") return null;
  }
  const L = opt.only
    ? [opt.only]
    : opt.band && opt.band[s]
      ? [opt.band[s]]
      : s === "C"
        ? [2, 1, 6, 7, 5]
        : [1, 2, 5, 7];
  for (const b of L) {
    const a = one(b);
    if (a) {
      const f = pk.freq(sat, b);
      if (!f) continue;
      return { P: a.P - a.cor, iono: (1575.42e6 / f) ** 2, S: a.S, amp: 1, raw: a.P, D: a.D, f, a: a.a, b };
    }
  }
  return null;
}
const SF = { G: 1, E: 1, C: 1.5, J: 1.5, R: 2.5, S: 5, I: 3 };
export const sigCode = (el, S, opt, band) => {
  const se = Math.max(0.1, Math.sin(el));
  if (opt.phone) return (0.9 * 10 ** (Math.max(0, 45 - (S || 30)) / 20) + 0.6 / se) * (band === 5 ? 0.45 : 1);
  return (opt.sigP || 0.5) * (0.5 + 0.5 / se);
};

export function solveCode(e, pk, eph, opt = {}) {
  // one epoch
  if (opt.phone && opt.multi === undefined && opt.mode !== "if") opt = { ...opt, multi: true };
  const mask = (opt.mask ?? 10) / R2D,
    sysOk = opt.sys || "GERCJ",
    o = { brdc: eph.kind === "brdc", ...opt },
    S = [];
  if (!o.pairs) {
    o.pairs = {};
    for (const k in PAIRS) o.pairs[k] = PAIRS[k][0];
  }
  for (const sat in e.sat) {
    if (!sysOk.includes(sat[0]) || (opt.exclude && opt.exclude.includes(sat))) continue;
    const v = e.sat[sat];
    let P0 = 0;
    const T = pk.types[sat[0]];
    for (let i = 0; i < v.length; i++)
      if (T[i][0] === "C" && v[i] > 1e6) {
        P0 = v[i];
        break;
      }
    if (!P0) continue;
    const s0 = eph.state(sat, e.t, -P0 / C);
    if (!s0 || (s0.hlth && !opt.unhealthy && sat[0] !== "J")) continue;
    const st = eph.state(sat, e.t, -P0 / C - (s0.clk - s0.rel), { eph: s0.e });
    if (!st) continue;
    if (opt.nodeOnly && st.off > 1.5) continue; // Phones: L1 and L5 have their own clock offset (kilometres apart on some chips), so every band is its own clock group.
    for (const b of opt.multi
      ? opt.band && opt.band[sat[0]]
        ? [opt.band[sat[0]]]
        : sat[0] === "C"
          ? [1, 2, 5, 6, 7]
          : [1, 5, 7, 2]
      : [0]) {
      const ob = codeObs(e, sat, pk, st, b ? { ...o, only: b, mode: "single" } : o);
      if (!ob || !(ob.P > 1e6)) continue;
      S.push({ sat, st, ob, key: b ? sat[0] + b : sat[0] });
    }
  }
  if (opt.nominal === "homework")
    for (const q of S) {
      q.st = { ...q.st, ...opt.hw(q.sat, e.t) };
    }
  let x = (opt.x0 || [0, 0, 0]).slice(),
    use = S.slice(),
    res = null;
  const out = [];
  for (let tries = 0; tries < (opt.multi ? 16 : 8); tries++) {
    const sys = [...new Set(use.map((q) => q.key))],
      nu = 3 + sys.length;
    if (use.length < nu) return null;
    let clk = new Float64Array(sys.length),
      Q = null,
      rows = [],
      ok = false,
      near = Math.hypot(...x) > 6e6;
    for (let it = 0; it < 15; it++) {
      const g = near ? ecef2geo(...x) : null,
        R = g ? enuMat(g.lat, g.lon) : null,
        N = zeros(nu),
        u = new Float64Array(nu);
      rows = [];
      for (const q of use) {
        const { r, e: ev } = sagnacRange(q.st.p, x);
        let az = 0,
          el = Math.PI / 2,
          trop = 0,
          ion = 0;
        if (R) {
          const a = azel(ev, R);
          az = a.az;
          el = a.el;
          if (near && it > 1 && el < mask) continue;
          if (!opt.noAtm) {
            trop = opt.trop ? opt.trop(el) : saastamoinen(g.lat, g.h, el);
            if (q.ob.iono) {
              const vt = opt.ionex ? tecAt(opt.ionex, e.t, g.lat * R2D, g.lon * R2D) : NaN;
              if (Number.isFinite(vt)) {
                const zz = Math.asin((6371 / (6371 + 450)) * Math.cos(el));
                ion = ((40.3e16 * vt) / 1575.42e6 ** 2 / Math.cos(zz)) * q.ob.iono;
              } else ion = klobuchar(g.lat, g.lon, az, el, e.t, opt.iono?.GPSA, opt.iono?.GPSB) * q.ob.iono;
            }
          }
        }
        const k = sys.indexOf(q.key),
          v = q.ob.P - (r - C * q.st.clk + trop + ion + clk[k]),
          sg = opt.unit
            ? 1
            : Math.hypot(
                sigCode(el, q.ob.S, opt, q.ob.b) * q.ob.amp * (SF[q.sat[0]] || 2),
                Math.sqrt(q.st.var || 0) * 0.4,
                q.ob.iono && !opt.ionex ? 0.4 * ion : 0.05
              ),
          w = 1 / (sg * sg);
        const h = new Float64Array(nu);
        h[0] = -ev[0];
        h[1] = -ev[1];
        h[2] = -ev[2];
        h[3 + k] = 1;
        rows.push({ q, h, v, w, sg, az, el, ev, r, trop, ion });
        for (let i = 0; i < nu; i++)
          if (h[i]) {
            u[i] += h[i] * w * v;
            for (let j = 0; j < nu; j++) N[i * nu + j] += h[i] * w * h[j];
          }
      }
      if (rows.length < nu) break;
      for (let i = 3; i < nu; i++)
        if (!N[i * nu + i]) {
          N[i * nu + i] = 1;
        }
      Q = inv(N, nu);
      if (!Q) break;
      const d = new Float64Array(nu);
      for (let i = 0; i < nu; i++) for (let j = 0; j < nu; j++) d[i] += Q[i * nu + j] * u[j];
      for (let i = 0; i < 3; i++) x[i] += d[i];
      for (let i = 3; i < nu; i++) clk[i - 3] += d[i];
      const m = Math.hypot(d[0], d[1], d[2]);
      near = Math.hypot(...x) > 6e6;
      if (m < 1e-4 && it > 2) {
        ok = true;
        break;
      }
    }
    if (!ok || !Q) {
      if (use.length > nu + 1 && rows.length) {
        rows.sort((a, b) => Math.abs(b.v) - Math.abs(a.v));
        out.push(rows[0].q.sat);
        use = use.filter((q) => q !== rows[0].q);
        x = (opt.x0 || [0, 0, 0]).slice();
        continue;
      }
      return null;
    }
    // residuals after the last update
    let vv = 0;
    for (const r of rows) {
      const k = sys.indexOf(r.q.key),
        g = sagnacRange(r.q.st.p, x);
      r.v = r.q.ob.P - (g.r - C * r.q.st.clk + r.trop + r.ion + clk[k]);
      vv += r.w * r.v * r.v;
    }
    const df = rows.length - 3 - new Set(rows.map((r) => r.q.key)).size,
      s0 = df > 0 ? Math.sqrt(vv / df) : NaN;
    const worst = rows.slice().sort((a, b) => Math.abs(b.v / b.sg) - Math.abs(a.v / a.sg))[0];
    res = { rows, x: x.slice(), clk, sys, Q, nu, df, s0 };
    if (!opt.keepAll && df > 0 && Math.abs(worst.v / worst.sg) > (opt.reject || 4.5) && rows.length > nu + 1) {
      out.push(worst.q.sat);
      use = use.filter((q) => q !== worst.q);
      continue;
    }
    break;
  }
  if (!res) return null;
  const g = ecef2geo(...res.x),
    R = enuMat(g.lat, g.lon),
    Qx = new Float64Array(9);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) Qx[3 * i + j] = res.Q[i * res.nu + j];
  return {
    t: e.t,
    x: res.x,
    clk: res.clk,
    clkSys: res.sys,
    geo: g,
    Q: Qx,
    Qfull: res.Q,
    nu: res.nu,
    Qenu: covEnu(R, Qx),
    s0: res.s0,
    df: res.df,
    dop: dopsOf([...new Map(res.rows.map((r) => [r.q.sat, r.ev])).values()].map((ev) => ecef2enu(R, ev))),
    rejected: out,
    sats: res.rows.map((r) => ({
      sat: r.q.sat,
      b: r.q.ob.b || 0,
      az: r.az,
      el: r.el,
      v: r.v,
      sg: r.sg,
      P: r.q.ob.P,
      a: r.q.ob.a,
      r: r.r,
      trop: r.trop,
      ion: r.ion,
      S: r.q.ob.S,
      xs: r.q.st.p,
      dts: r.q.st.clk,
      h: Array.from(r.h),
      w: r.w
    }))
  };
}
// Velocity from Doppler (m/s); needs a position
export function solveDoppler(e, pk, eph, x, opt = {}) {
  const rows = [];
  const g = ecef2geo(...x),
    R = enuMat(g.lat, g.lon);
  for (const sat in e.sat) {
    if (opt.sys && !opt.sys.includes(sat[0])) continue;
    let o = null,
      f = 0;
    for (const b of [1, 2, 5, 7]) {
      const q = pk.get(e, sat, b, { needP: true });
      if (q && q.D) {
        o = q;
        f = pk.freq(sat, b);
        break;
      }
    }
    if (!o || !f) continue;
    const st = eph.state(sat, e.t, -o.P / C);
    if (!st) continue;
    const { e: ev } = sagnacRange(st.p, x),
      a = azel(ev, R);
    if (a.el < 0.17) continue;
    const rate = ev[0] * st.v[0] + ev[1] * st.v[1] + ev[2] * st.v[2] + (OMGE / C) * (st.v[1] * x[0] - st.v[0] * x[1]);
    const af1 = st.e?.af1 || 0;
    const sg = opt.phone ? 0.15 * 10 ** (Math.max(0, 40 - (o.S || 30)) / 20) : 0.1 / Math.sin(a.el);
    rows.push({ sat, h: [-ev[0], -ev[1], -ev[2], 1], y: (-o.D * C) / f - rate + C * af1, w: 1 / sg ** 2, sg });
  }
  let use = rows,
    sol = null;
  for (let k = 0; k < 6 && use.length >= 5; k++) {
    const N = zeros(4),
      u = new Float64Array(4);
    for (const r of use)
      for (let i = 0; i < 4; i++) {
        u[i] += r.h[i] * r.w * r.y;
        for (let j = 0; j < 4; j++) N[4 * i + j] += r.h[i] * r.w * r.h[j];
      }
    const Q = inv(N, 4);
    if (!Q) return null;
    const v = [0, 0, 0, 0];
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) v[i] += Q[4 * i + j] * u[j];
    let w = null;
    for (const r of use) {
      r.v = r.y - r.h[0] * v[0] - r.h[1] * v[1] - r.h[2] * v[2] - v[3];
      if (!w || Math.abs(r.v / r.sg) > Math.abs(w.v / w.sg)) w = r;
    }
    sol = { v: v.slice(0, 3), drift: v[3], Q, n: use.length };
    if (Math.abs(w.v / w.sg) > 4 && use.length > 6) use = use.filter((r) => r !== w);
    else break;
  }
  if (sol) sol.enu = ecef2enu(R, sol.v);
  return sol;
}
