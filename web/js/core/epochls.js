// Geodazi core — code least squares for chosen epochs with every matrix kept, the way it is worked out by hand in a GNSS course:
// one common position, one receiver clock per epoch and system, satellite position at transmission time, Earth rotation, clock, relativity, troposphere, ionosphere.
import { C, R2D } from "./const.js";
import { zeros, inv } from "./mat.js";
import { ecef2geo, enuMat, ecef2enu, covEnu } from "./geo.js";
import { Picker, PAIRS } from "./signals.js";
import { codeObs, sagnacRange, azel, dopsOf } from "./spp.js";
import { klobuchar } from "./models.js";
import { saasSlant, hopfield, hopfieldModified, standardAtm } from "./tropo.js";
import { Broadcast } from "./eph.js";
import { fail } from "./msg.js";
export function epochLS(obs, times, eph, o = {}) {
  const pk = new Picker(obs.types, obs.hdr.slot || {}),
    mask = (o.mask ?? 10) / R2D,
    sysOk = o.sys || "G",
    mode = o.mode || "if",
    pairs = {};
  for (const k in PAIRS) pairs[k] = (o.pairs && o.pairs[k]) || PAIRS[k][0];
  const E = times.map((t) => obs.ep.reduce((b, e) => (Math.abs(e.t - t) < Math.abs(b.t - t) ? e : b), obs.ep[0])),
    uniq = [...new Set(E)];
  const S = [],
    brdc = eph.kind === "brdc",
    one = /^C(\d)(\w)$/.exec(o.code || ""),
    tgd = one && o.nav && !brdc && !o.simple ? new Broadcast(o.nav) : null; // o.code: one code of GPS (C1C, C2W); o.simple: the satellite position printed for the epoch itself, no travel time, no relativity, no atmosphere
  uniq.forEach((e, k) => {
    for (const sat in e.sat) {
      if (!sysOk.includes(sat[0]) || (o.exclude || []).includes(sat)) continue;
      const T = obs.types[sat[0]],
        v = e.sat[sat];
      let P0 = 0;
      for (let i = 0; i < v.length; i++)
        if (T[i][0] === "C" && v[i] > 1e6) {
          P0 = v[i];
          break;
        }
      if (!P0) continue;
      const s0 = eph.state(sat, e.t, -P0 / C);
      if (!s0 || s0.hlth) continue;
      let st = o.simple ? eph.state(sat, e.t, 0) : eph.state(sat, e.t, -P0 / C - (s0.clk - s0.rel), { eph: s0.e });
      if (st && o.simple) st = { ...st, clk: st.clk - st.rel, rel: 0 };
      if (one && sat[0] !== "G") continue;
      const be = tgd && tgd.select(sat, e.t),
        ob =
          st &&
          codeObs(
            e,
            sat,
            pk,
            be ? { ...st, e: be } : st,
            one
              ? { brdc: (brdc && !o.simple) || !!be, mode: "single", only: +one[1], code: { ["G" + one[1]]: one[2] } }
              : { brdc, pairs, mode: mode === "single" ? "single" : "if" }
          );
      if (ob && ob.P > 1e6) S.push({ k, t: e.t, sat, st, ob });
    }
  });
  let x = (o.x0 || [0, 0, 0]).slice();
  const it = [];
  let R = null,
    sys = [],
    clk = null,
    rows = [],
    Q = null,
    N = null,
    u = null,
    nu = 0;
  for (let n = 1; n <= 20; n++) {
    const near = Math.hypot(...x) > 6e6,
      g = near ? ecef2geo(...x) : null;
    R = g && enuMat(g.lat, g.lon);
    rows = [];
    const use = [];
    for (const q of S) {
      const { r, e: ev } = sagnacRange(q.st.p, x),
        a = R ? azel(ev, R) : { az: 0, el: Math.PI / 2 };
      if (R && n > 2 && a.el < mask) continue;
      use.push({ ...q, r, ev, ...a });
    }
    sys = [...new Set(use.map((q) => q.sat[0] + q.k))];
    nu = 3 + sys.length;
    if (use.length < nu)
      fail(
        `Seçilen epoklarda yeterli uydu yok (${use.length} ölçü, ${nu} bilinmeyen).`,
        `Not enough satellites in the chosen epochs (${use.length} observations, ${nu} unknowns).`
      );
    if (!clk || clk.length !== sys.length) clk = new Float64Array(sys.length);
    const met = o.met || (g ? standardAtm(Math.max(0, g.h)) : null);
    N = zeros(nu);
    u = new Float64Array(nu);
    for (const q of use) {
      let trop = 0,
        ion = 0;
      if (R && Math.abs(g.h) < 1e4 && o.trop !== "none" && !o.simple) {
        const el = Math.max(q.el, 0.05);
        trop =
          o.trop === "hopfield"
            ? hopfield(met, el).d
            : o.trop === "hopmod"
              ? hopfieldModified(met, el, Math.max(0, g.h)).d
              : saasSlant(met, el, g.lat, Math.max(0, g.h)).d;
      }
      if (R && (mode === "single" || one) && o.iono && !o.simple)
        ion =
          o.iono.GPSA && o.iono.GPSB
            ? klobuchar(g.lat, g.lon, q.az, q.el, q.t, o.iono.GPSA, o.iono.GPSB) * q.ob.iono
            : 0;
      const c = sys.indexOf(q.sat[0] + q.k),
        P0 = q.r - C * q.st.clk + trop + ion + clk[c],
        l = q.ob.P - P0,
        w = o.weight === "el" ? Math.sin(Math.max(q.el, 0.05)) ** 2 : 1,
        h = new Array(nu).fill(0);
      h[0] = -q.ev[0];
      h[1] = -q.ev[1];
      h[2] = -q.ev[2];
      h[3 + c] = 1;
      rows.push({ ...q, h, l, w, trop, ion, P0 });
      for (let i = 0; i < nu; i++)
        if (h[i]) {
          u[i] += h[i] * w * l;
          for (let j = 0; j < nu; j++) N[i * nu + j] += h[i] * w * h[j];
        }
    }
    Q = inv(N, nu);
    if (!Q) fail("Normal denklemler çözülemedi.", "The normal equations are singular.");
    const d = new Float64Array(nu);
    for (let i = 0; i < nu; i++) for (let j = 0; j < nu; j++) d[i] += Q[i * nu + j] * u[j];
    for (let i = 0; i < 3; i++) x[i] += d[i];
    for (let i = 3; i < nu; i++) clk[i - 3] += d[i];
    const move = Math.hypot(d[0], d[1], d[2]);
    it.push({ n, move, x: x.slice(), dx: Array.from(d.slice(0, 3)) });
    if (move < 1e-4 && n > 3) break;
  }
  let vv = 0;
  for (const q of rows) {
    const c = sys.indexOf(q.sat[0] + q.k),
      { r } = sagnacRange(q.st.p, x);
    q.v = r - C * q.st.clk + q.trop + q.ion + clk[c] - q.ob.P;
    vv += q.w * q.v * q.v;
  }
  const f = rows.length - nu,
    s0 = f > 0 ? Math.sqrt(vv / f) : NaN,
    g = ecef2geo(...x),
    M = enuMat(g.lat, g.lon),
    Qx = new Float64Array(9);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) Qx[3 * i + j] = Q[i * nu + j];
  const Qe = covEnu(M, Qx);
  return {
    x,
    geo: g,
    clk: Array.from(clk),
    clkName: sys,
    epochs: uniq.map((e) => e.t),
    rows: rows.map((q) => ({
      sat: q.sat,
      t: q.t,
      k: q.k,
      P: q.ob.P,
      code: q.ob.a,
      xs: q.st.p,
      dts: q.st.clk,
      rel: q.st.rel,
      r: q.r,
      trop: q.trop,
      ion: q.ion,
      az: q.az,
      el: q.el,
      h: q.h,
      l: q.l,
      w: q.w,
      v: q.v
    })),
    N,
    u: Array.from(u),
    Q,
    nu,
    n: rows.length,
    f,
    vv,
    s0,
    sxyz: [0, 1, 2].map((i) => s0 * Math.sqrt(Q[i * nu + i])),
    senu: [0, 4, 8].map((i) => s0 * Math.sqrt(Qe[i])),
    dop: uniq.length === 1 ? dopsOf(rows.map((q) => ecef2enu(M, q.ev))) : null,
    iterations: it,
    mode,
    code: o.code || null,
    simple: !!o.simple,
    weight: o.weight || "unit",
    pdop: Math.sqrt(Q[0] + Q[nu + 1] + Q[2 * nu + 2]),
    s3: s0 * Math.sqrt(Q[0] + Q[nu + 1] + Q[2 * nu + 2])
  };
}
// the layout of the term project: every epoch by itself and all epochs together, once for each code
export function seriesLS(obs, times, eph, o = {}) {
  const out = [];
  for (const code of o.codes || ["C1C", "C2W"]) {
    for (const t of times.concat(times.length > 1 ? [null] : [])) {
      try {
        const r = epochLS(obs, t === null ? times : [t], eph, { ...o, code });
        out.push({ code, t, r });
      } catch (e) {
        if (!e.msg) throw e;
        out.push({ code, t, err: e.msg });
      }
    }
  }
  return out;
}
