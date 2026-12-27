// Geodazi core — satellite positions and clocks: broadcast ephemerides, SP3, RINEX CLK, ERP, ANTEX, IONEX.
import { C, OMGE, OMGE_BDS, OMGE_GLO, GM_GPS, GM_GAL, GM_BDS, GM_GLO, J2_GLO, RE_GLO, AS2R, D2R, AU } from "./const.js";
import { cal2gps, gps2utc, gmst, DAY, leapAt } from "./time.js";
import { cross, unit, dot } from "./mat.js";
import { fail } from "./msg.js";
const numD = (s) => {
  const v = Number(s.trim().replace(/[Dd]/, "e"));
  return Number.isFinite(v) ? v : NaN;
};

// ---------------------------------------------------------------- broadcast
function kepler(e, dtk) {
  // dtk: seconds from toe
  const s = e.sat[0],
    mu = s === "E" ? GM_GAL : s === "C" ? GM_BDS : GM_GPS,
    om = s === "C" ? OMGE_BDS : OMGE,
    A = e.sqrtA * e.sqrtA;
  const M = e.M0 + (Math.sqrt(mu / (A * A * A)) + e.dn) * dtk;
  let E = M,
    i = 0,
    d;
  do {
    d = (E - e.e * Math.sin(E) - M) / (1 - e.e * Math.cos(E));
    E -= d;
  } while (Math.abs(d) > 1e-14 && ++i < 30);
  const sE = Math.sin(E),
    cE = Math.cos(E);
  let u = Math.atan2(Math.sqrt(1 - e.e * e.e) * sE, cE - e.e) + e.om,
    r = A * (1 - e.e * cE),
    inc = e.i0 + e.idot * dtk;
  const s2 = Math.sin(2 * u),
    c2 = Math.cos(2 * u);
  u += e.cus * s2 + e.cuc * c2;
  r += e.crs * s2 + e.crc * c2;
  inc += e.cis * s2 + e.cic * c2;
  const x = r * Math.cos(u),
    y = r * Math.sin(u),
    ci = Math.cos(inc),
    prn = +e.sat.slice(1);
  let p;
  if (s === "C" && e.i0 < 0.35) {
    // geostationary BeiDou satellites (known by their small inclination, PRNs were reassigned in April 2026): inertial-like frame tilted by -5 degrees
    const O = e.OM0 + e.OMd * dtk - om * e.toes,
      sO = Math.sin(O),
      cO = Math.cos(O),
      xg = x * cO - y * ci * sO,
      yg = x * sO + y * ci * cO,
      zg = y * Math.sin(inc),
      so = Math.sin(om * dtk),
      co = Math.cos(om * dtk),
      c5 = Math.cos(-5 * D2R),
      s5 = Math.sin(-5 * D2R);
    p = [xg * co + yg * so * c5 + zg * so * s5, -xg * so + yg * co * c5 + zg * co * s5, -yg * s5 + zg * c5];
  } else {
    const O = e.OM0 + (e.OMd - om) * dtk - om * e.toes,
      sO = Math.sin(O),
      cO = Math.cos(O);
    p = [x * cO - y * ci * sO, x * sO + y * ci * cO, y * Math.sin(inc)];
  }
  return { p, E, rel: (-2 * Math.sqrt(mu * A) * e.e * sE) / (C * C) };
}
function gloDeriv(x, a) {
  const r2 = x[0] * x[0] + x[1] * x[1] + x[2] * x[2],
    r3 = r2 * Math.sqrt(r2),
    o2 = OMGE_GLO * OMGE_GLO,
    k = (1.5 * J2_GLO * GM_GLO * RE_GLO * RE_GLO) / r2 / r3,
    b = (5 * x[2] * x[2]) / r2,
    c = -GM_GLO / r3 - k * (1 - b);
  return [
    x[3],
    x[4],
    x[5],
    (c + o2) * x[0] + 2 * OMGE_GLO * x[4] + a[0],
    (c + o2) * x[1] - 2 * OMGE_GLO * x[3] + a[1],
    (c - 2 * k) * x[2] + a[2]
  ];
}
function gloOrbit(e, dt) {
  // Runge-Kutta 4, 60 s steps, PZ-90.11 (coincides with ITRF at the centimetre level)
  let x = [...e.pos, ...e.vel],
    t = dt;
  const st = t < 0 ? -60 : 60,
    ax = (k, w) => x.map((v, i) => v + k[i] * w);
  while (Math.abs(t) > 1e-9) {
    const h = Math.abs(t) < 60 ? t : st,
      k1 = gloDeriv(x, e.acc),
      k2 = gloDeriv(ax(k1, h / 2), e.acc),
      k3 = gloDeriv(ax(k2, h / 2), e.acc),
      k4 = gloDeriv(ax(k3, h), e.acc);
    x = x.map((v, i) => v + (h / 6) * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]));
    t -= h;
  }
  return x;
}
const MAXAGE = { G: 7200 + 60, E: 14400, C: 21600, J: 7200 + 60, R: 1800 + 60, S: 360, I: 7200 };
export class Broadcast {
  constructor(nav) {
    this.nav = nav;
    this.kind = "brdc";
  }
  select(sat, t, opt = {}) {
    const L = this.nav.eph[sat];
    if (!L) return null;
    let best = null,
      bd = (MAXAGE[sat[0]] || 7200) + (opt.slack || 0);
    for (const e of L) {
      if (sat[0] === "E" && opt.gal !== undefined && e.fnav !== (opt.gal === "f")) continue;
      const d = Math.abs(t - e.toe);
      if (d <= bd && (d < bd || !best || (e.ttx || 0) > (best.ttx || 0))) {
        best = e;
        bd = d;
      }
    }
    return best;
  }
  // position (m) at t+dt, clock (s, relativity included), dt small
  state(sat, t, dt = 0, opt = {}) {
    const e = opt.eph || this.select(sat, t, opt);
    if (!e) return null;
    const s = sat[0];
    if (s === "R") {
      const d = t - e.toe + dt,
        x = gloOrbit(e, d);
      return { p: x.slice(0, 3), v: x.slice(3), clk: -e.taun + e.gamn * d, rel: 0, e, hlth: e.hlth, var: 25 };
    }
    if (s === "S") {
      const d = t - e.toe + dt,
        p = [0, 1, 2].map((i) => e.pos[i] + e.vel[i] * d + (e.acc[i] * d * d) / 2);
      return { p, v: e.vel, clk: e.af0 + e.af1 * d, rel: 0, e, hlth: e.hlth, var: 100 };
    }
    const k = kepler(e, t - e.toe + dt),
      k2 = kepler(e, t - e.toe + dt + 0.001),
      d = t - e.toc + dt;
    return {
      p: k.p,
      v: [0, 1, 2].map((i) => (k2.p[i] - k.p[i]) / 0.001),
      clk: e.af0 + e.af1 * d + e.af2 * d * d + k.rel,
      rel: k.rel,
      e,
      hlth: e.hlth,
      var: s === "C" ? 9 : 4
    };
  }
}

// ---------------------------------------------------------------- SP3
export function parseSp3(text) {
  const L = text.split("\n"),
    v = L[0];
  if (v[0] !== "#" || !/[a-d]/.test(v[1])) fail("Bu dosya SP3 değil.", "This is not an SP3 file.");
  const o = {
    type: v[2],
    frame: v.slice(46, 51).trim(),
    agency: v.slice(56, 60).trim(),
    t: [],
    pos: {},
    clk: {},
    sats: [],
    interval: +L[1].slice(24, 38),
    timeSys: "GPS"
  };
  let i = 2,
    n = -1;
  for (; i < L.length; i++) {
    const l = L[i];
    if (l[0] === "*") break;
    if (l.startsWith("%c") && o.ts === undefined) {
      o.ts = l.slice(9, 12).trim();
      o.timeSys = o.ts;
    }
  }
  for (; i < L.length; i++) {
    const l = L[i],
      c = l[0];
    if (c === "*") {
      n++;
      o.t.push(
        cal2gps(+l.slice(3, 7), +l.slice(8, 10), +l.slice(11, 13), +l.slice(14, 16), +l.slice(17, 19), +l.slice(20, 31))
      );
    } else if (c === "P") {
      const s = (l[1] === " " ? "G" : l[1]) + l.slice(2, 4).replace(" ", "0");
      const x = +l.slice(4, 18),
        y = +l.slice(18, 32),
        z = +l.slice(32, 46),
        k = +l.slice(46, 60);
      if (!o.pos[s]) {
        o.pos[s] = [];
        o.clk[s] = [];
        o.sats.push(s);
      }
      if (x || y || z) o.pos[s][n] = [x * 1e3, y * 1e3, z * 1e3];
      if (Math.abs(k) < 999999 && l.slice(46, 60).trim()) o.clk[s][n] = k * 1e-6;
    } else if (l.startsWith("EOF")) break;
  }
  if (!o.t.length) fail("SP3 dosyasında epok yok.", "The SP3 file has no epochs.");
  if (o.timeSys === "UTC") o.t = o.t.map((t) => t + leapAt(t));
  return o;
}
export function parseClk(text) {
  // satellite clocks only: {sat:{t:[], c:[]}}
  const o = { sat: {}, frame: "", interval: 0, agency: "" };
  let p = 0;
  const n = text.length;
  let head = true,
    w = null;
  while (p < n) {
    let e = text.indexOf("\n", p);
    if (e < 0) e = n;
    const c0 = text.charCodeAt(p),
      c1 = text.charCodeAt(p + 1);
    if (head) {
      const l = text.slice(p, e);
      if (/ANALYSIS CENTER/.test(l)) o.agency = l.slice(0, 3);
      if (/END OF HEADER/.test(l)) head = false;
    } else if (c0 === 65 && c1 === 83) {
      const a = text.slice(p, e).trim().split(/\s+/),
        s = a[1],
        t = cal2gps(+a[2], +a[3], +a[4], +a[5], +a[6], +a[7]),
        k = numD(a[9]);
      w = o.sat[s] ||= { t: [], c: [] };
      w.t.push(t);
      w.c.push(k);
    }
    p = e + 1;
  }
  for (const s in o.sat) {
    const t = o.sat[s].t;
    if (t.length > 1) {
      o.interval = t[1] - t[0];
      break;
    }
  }
  if (!Object.keys(o.sat).length) fail("CLK dosyasında uydu saati yok.", "The CLK file has no satellite clocks.");
  return o;
}
export function parseErp(text) {
  const r = [];
  for (const l of text.split("\n")) {
    const a = l.trim().split(/\s+/).map(Number);
    if (a.length >= 5 && a[0] > 40000 && a[0] < 90000)
      r.push({ t: (a[0] - 44244) * DAY, xp: a[1] * 1e-6, yp: a[2] * 1e-6, dut: a[3] * 1e-7, lod: a[4] * 1e-7 });
  }
  return r.sort((a, b) => a.t - b.t);
} // arcsec, s
export class Erp {
  constructor(list) {
    this.L = list.slice().sort((a, b) => a.t - b.t);
  }
  at(t) {
    const L = this.L;
    if (!L.length || t < L[0].t - 40 * DAY || t > L[L.length - 1].t + 40 * DAY) return null;
    if (L.length === 1 || t <= L[0].t) return { ...L[0] };
    let i = 1;
    while (i < L.length - 1 && L[i].t < t) i++;
    const a = L[i - 1],
      b = L[i],
      w = Math.min(1, (t - a.t) / (b.t - a.t)),
      g = (k) => a[k] + (b[k] - a[k]) * w;
    return { t, xp: g("xp"), yp: g("yp"), dut: Math.abs(b.dut - a.dut) > 0.5 ? a.dut : g("dut"), lod: g("lod") };
  }
}

export class Precise {
  constructor(sp3s, clks = []) {
    // consecutive days are joined
    this.kind = "sp3";
    const m = new Map();
    this.sats = new Set();
    for (const s of sp3s.slice().sort((a, b) => a.t[0] - b.t[0]))
      s.t.forEach((t, i) => {
        const k = Math.round(t);
        let r = m.get(k);
        if (!r) m.set(k, (r = { t: k, p: {}, c: {} }));
        for (const id of s.sats) {
          if (s.pos[id][i] && !r.p[id]) {
            r.p[id] = s.pos[id][i];
            this.sats.add(id);
          }
          if (s.clk[id][i] !== undefined && r.c[id] === undefined) r.c[id] = s.clk[id][i];
        }
      });
    const R = [...m.values()].sort((a, b) => a.t - b.t);
    this.t = R.map((r) => r.t);
    this.R = R;
    this.dt = sp3s[0].interval || this.t[1] - this.t[0];
    this.frame = sp3s[0].frame;
    this.agency = sp3s[0].agency;
    this.clk = {};
    this.clkDt = this.dt;
    this.clkSrc = "SP3";
    if (clks.length) {
      this.clkSrc = "CLK";
      this.clkDt = clks[0].interval;
      for (const c of clks.slice().sort((a, b) => Object.values(a.sat)[0].t[0] - Object.values(b.sat)[0].t[0]))
        for (const s in c.sat) {
          const d = (this.clk[s] ||= { t: [], c: [] }),
            last = d.t.length ? d.t[d.t.length - 1] : -Infinity;
          c.sat[s].t.forEach((t, i) => {
            if (t > last) {
              d.t.push(t);
              d.c.push(c.sat[s].c[i]);
            }
          });
        }
    } else
      for (const s of this.sats) {
        const d = (this.clk[s] = { t: [], c: [] });
        for (const r of R)
          if (r.c[s] !== undefined) {
            d.t.push(r.t);
            d.c.push(r.c[s]);
          }
      }
    this.t0 = this.t[0];
    this.t1 = this.t[this.t.length - 1];
  }
  orbit(sat, t, dt = 0) {
    // 11-point Neville interpolation in a frame that follows Earth rotation
    const T = this.t,
      n = T.length,
      N = 11;
    if (t + dt < T[0] - 1 || t + dt > T[n - 1] + this.dt * 0.02 + 1) return null;
    let i = Math.round((t - T[0]) / this.dt);
    if (!(T[i] && Math.abs(T[i] - t) <= this.dt)) {
      i = 0;
      while (i < n - 1 && T[i + 1] <= t) i++;
    }
    let a = i - 5;
    if (a < 0) a = 0;
    if (a + N > n) a = n - N;
    if (a < 0) return null;
    const x = [],
      y = [],
      z = [],
      h = [];
    for (let k = a; k < a + N; k++) {
      const p = this.R[k].p[sat];
      if (!p) return null;
      const d = T[k] - t - dt,
        s = Math.sin(OMGE * d),
        c = Math.cos(OMGE * d);
      h.push(d);
      x.push(c * p[0] - s * p[1]);
      y.push(s * p[0] + c * p[1]);
      z.push(p[2]);
    }
    const f = (v) => {
      for (let j = 1; j < N; j++)
        for (let k = 0; k < N - j; k++) v[k] = (h[k + j] * v[k] - h[k] * v[k + 1]) / (h[k + j] - h[k]);
      return v[0];
    };
    return [f(x), f(y), f(z)];
  }
  clock(sat, t, dt = 0) {
    // linear between neighbours; never across a gap
    const d = this.clk[sat];
    if (!d || !d.t.length) return null;
    const T = d.t;
    let lo = 0,
      hi = T.length - 1;
    const q = t + dt;
    if (q < T[0] - 1 || q > T[hi] + 1) return null;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (T[m] <= q) lo = m;
      else hi = m;
    }
    if (lo === hi) return { c: d.c[lo], off: 0 };
    const span = T[hi] - T[lo];
    if (Math.abs(q - T[lo]) < 0.2 && span > this.clkDt * 1.5) {
      return { c: d.c[lo], off: Math.abs(q - T[lo]) };
    }
    if (Math.abs(q - T[hi]) < 0.2 && span > this.clkDt * 1.5) return { c: d.c[hi], off: Math.abs(q - T[hi]) };
    if (span > this.clkDt * 1.5) return null;
    const w = (q - T[lo]) / span;
    return { c: d.c[lo] + (d.c[hi] - d.c[lo]) * w, off: Math.min(Math.abs(q - T[lo]), Math.abs(T[hi] - q)), span };
  }
  onNode(t, tol = 1.5) {
    const k = Math.round((t - this.t[0]) / this.clkDt);
    return Math.abs(t - this.t[0] - k * this.clkDt) <= tol;
  }
  state(sat, t, dt = 0) {
    const p = this.orbit(sat, t, dt);
    if (!p) return null;
    const q = this.orbit(sat, t, dt + 0.001) || this.orbit(sat, t, dt - 0.001),
      sg = this.orbit(sat, t, dt + 0.001) ? 1 : -1;
    if (!q) return null;
    const v = [0, 1, 2].map((i) => (sg * (q[i] - p[i])) / 0.001),
      k = this.clock(sat, t, dt);
    if (!k) return null;
    const rel = (-2 * dot(p, v)) / (C * C);
    return { p, v, clk: k.c + rel, rel, off: k.off, span: k.span || 0, var: 0.0025, hlth: 0 };
  }
}

// ---------------------------------------------------------------- Sun and Moon (ECEF, m), about 0.01 degree
const FC = [
  [134.96340251, 1717915923.2178, 31.8792, 0.051635, -0.0002447],
  [357.52910918, 129596581.0481, -0.5532, 0.000136, -0.00001149],
  [93.27209062, 1739527262.8478, -12.7512, -0.001037, 0.00000417],
  [297.85019547, 1602961601.209, -6.3706, 0.006593, -0.00003169],
  [125.04455501, -6962890.2665, 7.4722, 0.007702, -0.00005939]
];
export function sunMoon(t, dut = 0) {
  const u = gps2utc(t) + dut,
    T = (u / DAY + 44244 - 51544.5) / 36525,
    f = FC.map((c) => ((c[0] * 3600 + (((c[4] * T + c[3]) * T + c[2]) * T + c[1]) * T) * AS2R) % (2 * Math.PI)),
    s = Math.sin,
    c = Math.cos;
  const eps = (23.439291 - 0.0130042 * T) * D2R,
    se = s(eps),
    ce = c(eps),
    Ms = (357.5277233 + 35999.05034 * T) * D2R,
    ls = (280.46 + 36000.77 * T + 1.914666471 * s(Ms) + 0.019994643 * s(2 * Ms)) * D2R,
    rs = AU * (1.000140612 - 0.016708617 * c(Ms) - 0.000139589 * c(2 * Ms));
  const lm =
      (218.32 +
        481267.883 * T +
        6.29 * s(f[0]) -
        1.27 * s(f[0] - 2 * f[3]) +
        0.66 * s(2 * f[3]) +
        0.21 * s(2 * f[0]) -
        0.19 * s(f[1]) -
        0.11 * s(2 * f[2])) *
      D2R,
    pm = (5.13 * s(f[2]) + 0.28 * s(f[0] + f[2]) - 0.28 * s(f[2] - f[0]) - 0.17 * s(f[2] - 2 * f[3])) * D2R,
    rm =
      6378137 /
      s((0.9508 + 0.0518 * c(f[0]) + 0.0095 * c(f[0] - 2 * f[3]) + 0.0078 * c(2 * f[3]) + 0.0028 * c(2 * f[0])) * D2R);
  const S = [rs * c(ls), rs * ce * s(ls), rs * se * s(ls)],
    M = [rm * c(pm) * c(lm), rm * (ce * c(pm) * s(lm) - se * s(pm)), rm * (se * c(pm) * s(lm) + ce * s(pm))],
    g = gmst(u),
    sg = s(g),
    cg = c(g),
    rot = (a) => [cg * a[0] + sg * a[1], -sg * a[0] + cg * a[1], a[2]];
  return { sun: rot(S), moon: rot(M), gmst: g, ut1: u };
}
export function bodyAxes(p, sun) {
  const ez = unit([-p[0], -p[1], -p[2]]),
    es = unit([sun[0] - p[0], sun[1] - p[1], sun[2] - p[2]]),
    ey = unit(cross(ez, es)),
    ex = cross(ey, ez);
  return { ex, ey, ez };
}
export function inShadow(p, sun) {
  const us = unit(sun),
    d = dot(p, us);
  if (d > 0) return false;
  return Math.sqrt(Math.max(0, dot(p, p) - d * d)) < 6378137;
}

// ---------------------------------------------------------------- ANTEX
const FB = {
  G01: "G1",
  G02: "G2",
  G05: "G5",
  R01: "R1",
  R02: "R2",
  R03: "R3",
  E01: "E1",
  E05: "E5",
  E06: "E6",
  E07: "E7",
  E08: "E8",
  C01: "C1",
  C02: "C2",
  C05: "C5",
  C06: "C6",
  C07: "C7",
  C08: "C8",
  J01: "J1",
  J02: "J2",
  J05: "J5",
  J06: "J6"
};
export function parseAntex(text) {
  // {sat:[{sat, svn, type, from, to, f:{G1:{o:[x,y,z] m, v:[m], }}, z0, dz}], rec:{name:{...}}}
  const out = { sat: [], rec: {} };
  let p = 0;
  const n = text.length;
  let a = null,
    fr = null;
  while (p < n) {
    let e = text.indexOf("\n", p);
    if (e < 0) e = n;
    const l = text.slice(p, e);
    p = e + 1;
    const k = l.slice(60).trim();
    if (k === "START OF ANTENNA") a = { name: "", ser: "", from: -Infinity, to: Infinity, f: {}, z0: 0, dz: 5 };
    else if (!a) continue;
    else if (k === "TYPE / SERIAL NO") {
      a.name = l.slice(0, 20).trimEnd();
      a.ser = l.slice(20, 40).trim();
      a.svn = l.slice(40, 50).trim();
    } else if (k === "ZEN1 / ZEN2 / DZEN") {
      a.z0 = +l.slice(2, 8);
      a.dz = +l.slice(14, 20);
    } else if (k === "VALID FROM")
      a.from = cal2gps(
        +l.slice(0, 6),
        +l.slice(6, 12),
        +l.slice(12, 18),
        +l.slice(18, 24),
        +l.slice(24, 30),
        +l.slice(30, 43)
      );
    else if (k === "VALID UNTIL")
      a.to = cal2gps(
        +l.slice(0, 6),
        +l.slice(6, 12),
        +l.slice(12, 18),
        +l.slice(18, 24),
        +l.slice(24, 30),
        +l.slice(30, 43)
      );
    else if (k === "START OF FREQUENCY") {
      const c = l.slice(3, 6);
      fr = FB[c] ? (a.f[FB[c]] = { o: [0, 0, 0], v: [], az: null }) : null;
    } else if (k === "END OF FREQUENCY") fr = null;
    else if (fr && k === "NORTH / EAST / UP")
      fr.o = [+l.slice(0, 10) / 1e3, +l.slice(10, 20) / 1e3, +l.slice(20, 30) / 1e3];
    else if (fr && l.startsWith("   NOAZI"))
      fr.v = l
        .slice(8)
        .trim()
        .split(/\s+/)
        .map((x) => +x / 1e3);
    else if (k === "END OF ANTENNA") {
      if (/^[GRECJI]\d\d$/.test(a.ser)) {
        a.sat = a.ser;
        a.type = a.name;
        out.sat.push(a);
      } else out.rec[a.name] = a;
      a = null;
    }
  }
  return out;
}
export class Antennas {
  constructor(db) {
    this.db = db;
    this.bySat = {};
    for (const a of db.sat) (this.bySat[a.sat] ||= []).push(a);
    this.missing = new Set();
  }
  satellite(sat, t) {
    const L = this.bySat[sat];
    const a = L && L.find((x) => t >= x.from && t <= x.to);
    if (a) return a;
    const g = this.fallback(sat, t);
    if (g) this.missing.add(sat);
    return g;
  }
  fallback(sat, t) {
    // new satellite not in the table yet: mean of its newest block
    const key = sat[0];
    this.fb ||= {};
    if (this.fb[key] !== undefined) return this.fb[key];
    const cand = this.db.sat.filter((a) => a.sat[0] === key && a.to > 2e9 * 0 + t);
    if (!cand.length) return (this.fb[key] = null);
    const newest = cand.reduce((x, y) => (y.from > x.from ? y : x)).type,
      L = cand.filter((a) => a.type === newest),
      f = {};
    for (const b in L[0].f) {
      const M = L.filter((a) => a.f[b]),
        v = M[0].f[b].v.map(
          (_, i) => M.reduce((s, a) => s + (a.f[b].v[i] ?? a.f[b].v[a.f[b].v.length - 1]), 0) / M.length
        );
      f[b] = { o: [0, 1, 2].map((i) => M.reduce((s, a) => s + a.f[b].o[i], 0) / M.length), v };
    }
    return (this.fb[key] = { ...L[0], sat, f, mean: true });
  }
  receiver(type) {
    if (!type) return null;
    const t = type.padEnd(20).slice(0, 20).trimEnd(),
      R = this.db.rec;
    if (R[t]) return R[t];
    const base = t.slice(0, 16).trim();
    if (!base) return null;
    const k = Object.keys(R).find((x) => x.slice(0, 16).trim() === base && x.slice(16).trim() === "NONE");
    return k ? { ...R[k], substituted: k } : null;
  }
}
export function pcv(fr, ang, z0 = 0, dz = 5) {
  const v = fr.v;
  if (!v || !v.length) return 0;
  const x = (ang - z0) / dz;
  if (x <= 0) return v[0];
  if (x >= v.length - 1) return v[v.length - 1];
  const i = Math.floor(x);
  return v[i] + (v[i + 1] - v[i]) * (x - i);
}
export function antFreq(a, sys, band) {
  // calibration for a band, with the usual IGS substitutions when a band is missing
  const f = a.f;
  if (f[sys + band]) return f[sys + band];
  const lowBand = band !== 1 && !(sys === "C" && band === 2);
  return lowBand ? f[sys + (sys === "E" ? 5 : 2)] || f.G5 || f.G2 : f.G1 || f[sys + 1] || null;
}

// ---------------------------------------------------------------- IONEX
export function parseIonex(text) {
  const L = text.split("\n"),
    o = { maps: [], h: 450, R: 6371, exp: -1 };
  let m = null,
    lat = 0,
    buf = null,
    isTec = false;
  for (const l of L) {
    const k = l.slice(60).trim();
    if (k === "EXPONENT") o.exp = parseInt(l);
    else if (k === "HGT1 / HGT2 / DHGT") o.h = +l.slice(2, 8);
    else if (k === "BASE RADIUS") o.R = +l.slice(0, 8);
    else if (k === "LAT1 / LAT2 / DLAT") o.lat = [+l.slice(2, 8), +l.slice(8, 14), +l.slice(14, 20)];
    else if (k === "LON1 / LON2 / DLON") o.lon = [+l.slice(2, 8), +l.slice(8, 14), +l.slice(14, 20)];
    else if (k === "START OF TEC MAP") {
      m = { t: 0, v: [] };
      isTec = true;
    } else if (k === "EPOCH OF CURRENT MAP" && isTec)
      m.t = cal2gps(
        +l.slice(0, 6),
        +l.slice(6, 12),
        +l.slice(12, 18),
        +l.slice(18, 24),
        +l.slice(24, 30),
        +l.slice(30, 36)
      );
    else if (k === "LAT/LON1/LON2/DLON/H" && isTec) {
      buf = [];
      m.v.push(buf);
    } else if (k === "END OF TEC MAP") {
      o.maps.push(m);
      isTec = false;
      buf = null;
    } else if (isTec && buf)
      for (let q = 0; q + 5 <= l.length; q += 5) {
        const s = l.slice(q, q + 5).trim();
        if (s) buf.push(+s === 9999 ? NaN : +s * 10 ** o.exp);
      }
  }
  return o;
}
export function tecAt(ix, t, lat, lonDeg) {
  // vertical TEC (TECU), rotating the maps with the Sun
  const M = ix.maps;
  if (!M.length || t < M[0].t - 1 || t > M[M.length - 1].t + 1) return NaN;
  let i = 0;
  while (i < M.length - 2 && M[i + 1].t <= t) i++;
  const a = M[i],
    b = M[i + 1] || a;
  const g = (m) => {
    let lo = lonDeg + (t - m.t) / 240;
    lo = ((((lo + 180) % 360) + 360) % 360) - 180;
    const x = (lo - ix.lon[0]) / ix.lon[2],
      y = (lat - ix.lat[0]) / ix.lat[2],
      x0 = Math.floor(x),
      y0 = Math.min(m.v.length - 2, Math.max(0, Math.floor(y))),
      p = x - x0,
      q = y - y0,
      V = (r, c) => m.v[r][Math.min(m.v[r].length - 1, Math.max(0, c))];
    return (
      (1 - p) * (1 - q) * V(y0, x0) +
      p * (1 - q) * V(y0, x0 + 1) +
      (1 - p) * q * V(y0 + 1, x0) +
      p * q * V(y0 + 1, x0 + 1)
    );
  };
  if (a === b) return g(a);
  const w = (t - a.t) / (b.t - a.t);
  return (1 - w) * g(a) + w * g(b);
}
export function unpackAntennas(j) {
  const un = (f) => {
    const o = {};
    for (const b in f) o[b] = { o: f[b][0], v: f[b][1] };
    return o;
  };
  const rec = {};
  for (const [name, z0, dz, f] of j.rec) rec[name] = { name, z0, dz, f: un(f) };
  return {
    source: j.source,
    sat: j.sat.map(([sat, type, svn, from, to, z0, dz, f]) => ({
      sat,
      type,
      svn,
      from: from ?? -Infinity,
      to: to ?? Infinity,
      z0,
      dz,
      f: un(f)
    })),
    rec
  };
}
