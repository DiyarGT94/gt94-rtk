// Geodazi core — datum work: 2-D similarity and affine, 3-D similarity, ITRF realisations, epoch shifts, TUREF, reductions to the projection plane.
import { zeros, invSym, eigSym, inv } from "./mat.js";
import { ELL, ecef2geo, geo2ecef, tmInv, tm3, gaussR } from "./geo.js";
import { D2R, AS2R } from "./const.js";
import { fInv } from "./stats.js";
import { fail } from "./msg.js";

// ------------------------------------------------------------ 2-D similarity (Helmert) with the regulation's checks
// pairs: [{name, e1, n1, e2, n2, off, w}] from system 1 to system 2, metres. Everything is computed from the centre of gravity:
// with raw coordinates (4 552 000 m) the normal matrix loses about 14 digits, which is the whole precision of a spreadsheet.
export function helmert2D(pairs, opt = {}) {
  const U = pairs.filter((p) => !p.off),
    n = U.length;
  if (n < 2) fail("En az iki ortak nokta gerekli.", "At least two common points are needed.");
  const W = U.reduce((s, p) => s + (p.w || 1), 0),
    mean = (k) => U.reduce((s, p) => s + (p.w || 1) * p[k], 0) / W,
    e1 = mean("e1"),
    n1 = mean("n1"),
    e2 = mean("e2"),
    n2 = mean("n2");
  let S = 0,
    a = 0,
    b = 0;
  for (const p of U) {
    const w = p.w || 1,
      x = p.n1 - n1,
      y = p.e1 - e1,
      X = p.n2 - n2,
      Y = p.e2 - e2;
    S += w * (x * x + y * y);
    a += w * (x * X + y * Y);
    b += w * (x * Y - y * X);
  }
  if (!(S > 0)) fail("Ortak noktalar aynı yerde.", "The common points coincide.");
  if (opt.scale === false) {
    const q = Math.hypot(a, b);
    a = (a / q) * S;
    b = (b / q) * S;
  }
  a /= S;
  b /= S; // X = tx + a x - b y ; Y = ty + b x + a y (x north, y east)
  const fwd = (e, nn) => {
      const x = nn - n1,
        y = e - e1;
      return { e: e2 + b * x + a * y, n: n2 + a * x - b * y };
    },
    row = pairs.map((p) => {
      const q = fwd(p.e1, p.n1),
        vE = q.e - p.e2,
        vN = q.n - p.n2;
      return { ...p, vE, vN, v: Math.hypot(vE, vN), e: q.e, n: q.n };
    });
  const u = opt.scale === false ? 3 : 4,
    f = 2 * n - u;
  let vv = 0;
  for (const r of row) if (!r.off) vv += (r.w || 1) * (r.vE ** 2 + r.vN ** 2);
  const m0 = f > 0 ? Math.sqrt(vv / f) : NaN,
    k = Math.hypot(a, b),
    rot = Math.atan2(b, a),
    mk = m0 / Math.sqrt(S),
    alpha = opt.alpha ?? 0.05;
  // outlier test of every common point: both residual components together, a posteriori variance of the other points (F test)
  for (const r of row) {
    const w = r.w || 1,
      h = r.off ? 0 : (1 / W) * w + (w * ((r.n1 - n1) ** 2 + (r.e1 - e1) ** 2)) / S,
      red = 1 - h;
    r.red = red;
    if (r.off || f <= 2 || red < 1e-9) {
      r.F = NaN;
      r.bad = null;
      continue;
    }
    const q = (w * (r.vE ** 2 + r.vN ** 2)) / red,
      m2 = Math.max(0, vv - q) / (f - 2);
    r.F = m2 > 0 ? q / 2 / m2 : NaN;
    r.Flim = fInv(1 - alpha / n, 2, f - 2);
    r.bad = r.F > r.Flim;
  }
  const apply = (e, nn) => {
      const q = fwd(e, nn),
        s = m0 * Math.sqrt(1 / W + ((nn - n1) ** 2 + (e - e1) ** 2) / S);
      return { ...q, s, sP: s * Math.SQRT2 };
    },
    inverse = (E, N) => {
      const X = N - n2,
        Y = E - e2,
        d = a * a + b * b;
      return { e: e1 + (a * Y - b * X) / d, n: n1 + (a * X + b * Y) / d };
    };
  const max = Math.max(...row.filter((r) => !r.off).map((r) => Math.max(Math.abs(r.vE), Math.abs(r.vN))));
  return {
    kind: "helmert2",
    n,
    f,
    a,
    b,
    k,
    ppm: (k - 1) * 1e6,
    rot,
    tN: n2 - a * n1 + b * e1,
    tE: e2 - b * n1 - a * e1,
    c1: { e: e1, n: n1 },
    c2: { e: e2, n: n2 },
    S,
    vv,
    m0,
    mk,
    mrot: mk / k,
    mt: m0 / Math.sqrt(W),
    rows: row,
    apply,
    inverse,
    max,
    sumE: row.reduce((s, r) => s + (r.off ? 0 : (r.w || 1) * r.vE), 0),
    sumN: row.reduce((s, r) => s + (r.off ? 0 : (r.w || 1) * r.vN), 0),
    limits: { count: n >= 4, m0: m0 <= 0.09, max: max <= 0.14 },
    scaleFree: opt.scale !== false
  };
}
export function affine2D(pairs) {
  // six parameters, about the centre of gravity
  const U = pairs.filter((p) => !p.off),
    n = U.length;
  if (n < 3)
    fail(
      "Afin dönüşüm için en az üç ortak nokta gerekli.",
      "An affine transformation needs at least three common points."
    );
  const m = (k) => U.reduce((s, p) => s + p[k], 0) / n,
    e1 = m("e1"),
    n1 = m("n1"),
    e2 = m("e2"),
    n2 = m("n2"),
    N = zeros(2),
    g = [0, 0, 0, 0];
  for (const p of U) {
    const x = p.n1 - n1,
      y = p.e1 - e1,
      X = p.n2 - n2,
      Y = p.e2 - e2;
    N[0] += x * x;
    N[1] += x * y;
    N[2] += x * y;
    N[3] += y * y;
    g[0] += x * X;
    g[1] += y * X;
    g[2] += x * Y;
    g[3] += y * Y;
  }
  const Q = inv(N, 2);
  if (!Q) fail("Ortak noktalar bir doğru üzerinde.", "The common points lie on one line.");
  const c = [
    Q[0] * g[0] + Q[1] * g[1],
    Q[2] * g[0] + Q[3] * g[1],
    Q[0] * g[2] + Q[1] * g[3],
    Q[2] * g[2] + Q[3] * g[3]
  ];
  const fwd = (e, nn) => {
      const x = nn - n1,
        y = e - e1;
      return { n: n2 + c[0] * x + c[1] * y, e: e2 + c[2] * x + c[3] * y };
    },
    rows = pairs.map((p) => {
      const q = fwd(p.e1, p.n1);
      return { ...p, vE: q.e - p.e2, vN: q.n - p.n2, e: q.e, n: q.n };
    }),
    f = 2 * n - 6;
  let vv = 0;
  for (const r of rows) if (!r.off) vv += r.vE ** 2 + r.vN ** 2;
  const m0 = f > 0 ? Math.sqrt(vv / f) : NaN;
  return {
    kind: "affine",
    n,
    f,
    m0,
    rows,
    kx: Math.hypot(c[0], c[2]),
    ky: Math.hypot(c[1], c[3]),
    rx: Math.atan2(c[2], c[0]),
    ry: Math.atan2(-c[1], c[3]),
    c,
    apply: (e, nn) => {
      const q = fwd(e, nn),
        x = nn - n1,
        y = e - e1;
      return { ...q, s: m0 * Math.sqrt(1 / n + x * x * Q[0] + 2 * x * y * Q[1] + y * y * Q[3]) };
    }
  };
}
// ------------------------------------------------------------ 3-D similarity; any rotation (quaternion start), covariance about the centre of gravity (Molodensky-Badekas form)
export function helmert3D(pairs, opt = {}) {
  // pairs: [{name, a:[x,y,z], b:[x,y,z], off}]
  const U = pairs.filter((p) => !p.off),
    n = U.length;
  if (n < 3)
    fail(
      "Üç boyutlu dönüşüm için en az üç ortak nokta gerekli.",
      "A 3-D transformation needs at least three common points."
    );
  const c = (k) => [0, 1, 2].map((i) => U.reduce((s, p) => s + p[k][i], 0) / n),
    A0 = c("a"),
    B0 = c("b"),
    H = zeros(3);
  let Saa = 0;
  for (const p of U)
    for (let i = 0; i < 3; i++) {
      Saa += (p.a[i] - A0[i]) ** 2;
      for (let j = 0; j < 3; j++) H[3 * i + j] += (p.a[i] - A0[i]) * (p.b[j] - B0[j]);
    }
  const [xx, xy, xz, yx, yy, yz, zx, zy, zz] = H,
    K = Float64Array.of(
      xx + yy + zz,
      yz - zy,
      zx - xz,
      xy - yx,
      yz - zy,
      xx - yy - zz,
      xy + yx,
      zx + xz,
      zx - xz,
      xy + yx,
      -xx + yy - zz,
      yz + zy,
      xy - yx,
      zx + xz,
      yz + zy,
      -xx - yy + zz
    ),
    E = eigSym(K, 4),
    q = [0, 1, 2, 3].map((i) => E.V[4 * i]),
    [w, x, y, z] = q,
    R = [
      w * w + x * x - y * y - z * z,
      2 * (x * y - w * z),
      2 * (x * z + w * y),
      2 * (x * y + w * z),
      w * w - x * x + y * y - z * z,
      2 * (y * z - w * x),
      2 * (x * z - w * y),
      2 * (y * z + w * x),
      w * w - x * x - y * y + z * z
    ];
  let sn = 0;
  for (const p of U)
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) sn += (p.b[i] - B0[i]) * R[3 * i + j] * (p.a[j] - A0[j]);
  const k = opt.scale === false ? 1 : sn / Saa;
  const fwd = (v) =>
      [0, 1, 2].map(
        (i) => B0[i] + k * (R[3 * i] * (v[0] - A0[0]) + R[3 * i + 1] * (v[1] - A0[1]) + R[3 * i + 2] * (v[2] - A0[2]))
      ),
    rows = pairs.map((p) => {
      const s = fwd(p.a);
      return { ...p, s, v: s.map((t, i) => t - p.b[i]) };
    }),
    u = opt.scale === false ? 6 : 7,
    f = 3 * n - u;
  let vv = 0;
  for (const r of rows) if (!r.off) vv += r.v[0] ** 2 + r.v[1] ** 2 + r.v[2] ** 2;
  const m0 = f > 0 ? Math.sqrt(vv / f) : NaN;
  const N = zeros(7);
  for (const p of U) {
    const d = p.a.map((t, i) => t - A0[i]),
      J = [
        [1, 0, 0, 0, d[2], -d[1], d[0]],
        [0, 1, 0, -d[2], 0, d[0], d[1]],
        [0, 0, 1, d[1], -d[0], 0, d[2]]
      ];
    for (const r of J) for (let i = 0; i < 7; i++) for (let j = 0; j < 7; j++) N[7 * i + j] += r[i] * r[j];
  }
  const Q = invSym(N, 7);
  const T = [0, 1, 2].map((i) => B0[i] - k * (R[3 * i] * A0[0] + R[3 * i + 1] * A0[1] + R[3 * i + 2] * A0[2])); // position vector rotation: R ~ [1 -rz ry; rz 1 -rx; -ry rx 1]
  return {
    kind: "helmert3",
    n,
    f,
    m0,
    k,
    ppm: (k - 1) * 1e6,
    R,
    r: [(R[7] - R[5]) / 2, (R[2] - R[6]) / 2, (R[3] - R[1]) / 2],
    T,
    A0,
    B0,
    rows,
    s: Q ? Array.from({ length: 7 }, (_, i) => m0 * Math.sqrt(Q[8 * i])) : null,
    apply: fwd,
    small: Math.abs(R[7] - R[5]) + Math.abs(R[2] - R[6]) + Math.abs(R[3] - R[1]) < 1e-3
  };
}
// ------------------------------------------------------------ ITRF realisations. Source: IGN, "Transformation parameters from ITRF2020 to past ITRFs" (epoch 2015.0)
// mm, mm, mm, ppb, mas, mas, mas and their yearly rates; position vector convention
const P20 = {
  ITRF2020: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  ITRF2014: [-1.4, -0.9, 1.4, -0.42, 0, 0, 0, 0, -0.1, 0.2, 0, 0, 0, 0],
  ITRF2008: [0.2, 1.0, 3.3, -0.29, 0, 0, 0, 0, -0.1, 0.1, 0.03, 0, 0, 0],
  ITRF2005: [2.7, 0.1, -1.4, 0.65, 0, 0, 0, 0.3, -0.1, 0.1, 0.03, 0, 0, 0],
  ITRF2000: [-0.2, 0.8, -34.2, 2.25, 0, 0, 0, 0.1, 0, -1.7, 0.11, 0, 0, 0],
  ITRF97: [6.5, -3.9, -77.9, 3.98, 0, 0, 0.36, 0.1, -0.6, -3.1, 0.12, 0, 0, 0.02],
  ITRF96: [6.5, -3.9, -77.9, 3.98, 0, 0, 0.36, 0.1, -0.6, -3.1, 0.12, 0, 0, 0.02],
  ITRF94: [6.5, -3.9, -77.9, 3.98, 0, 0, 0.36, 0.1, -0.6, -3.1, 0.12, 0, 0, 0.02],
  ITRF93: [-65.8, 1.9, -71.3, 4.47, -3.36, -4.33, 0.75, -2.8, -0.2, -2.3, 0.12, -0.11, -0.19, 0.07]
};
export const FRAMES = Object.keys(P20);
const par = (f, t) => {
  const p = P20[f];
  if (!p) fail("Bilinmeyen referans çerçevesi: " + f, "Unknown reference frame: " + f);
  const d = t - 2015,
    v = (i) => p[i] + p[i + 7] * d;
  return {
    T: [v(0) / 1e3, v(1) / 1e3, v(2) / 1e3],
    D: v(3) * 1e-9,
    r: [v(4), v(5), v(6)].map((m) => (m / 1000) * AS2R),
    dT: [p[7] / 1e3, p[8] / 1e3, p[9] / 1e3],
    dD: p[10] * 1e-9,
    dr: [p[11], p[12], p[13]].map((m) => (m / 1000) * AS2R)
  };
};
const ap = (x, T, D, r, sg) => [
  x[0] + sg * (T[0] + D * x[0] - r[2] * x[1] + r[1] * x[2]),
  x[1] + sg * (T[1] + r[2] * x[0] + D * x[1] - r[0] * x[2]),
  x[2] + sg * (T[2] - r[1] * x[0] + r[0] * x[1] + D * x[2])
];
export function itrf(x, from, to, epoch, v = null) {
  // position (and velocity) at the same epoch in another realisation
  if (from === to) return { x: x.slice(), v: v && v.slice() };
  const a = par(from, epoch),
    b = par(to, epoch),
    x20 = ap(x, a.T, a.D, a.r, -1),
    out = ap(x20, b.T, b.D, b.r, 1);
  let w = null;
  if (v) {
    const v20 = v.map((q, i) => q - (ap(x20, a.dT, a.dD, a.dr, 1)[i] - x20[i]));
    w = v20.map((q, i) => q + (ap(x20, b.dT, b.dD, b.dr, 1)[i] - x20[i]));
  }
  return { x: out, v: w };
}
export const shift = (x, v, t0, t1) => x.map((q, i) => q + v[i] * (t1 - t0));
// ITRF2020 plate rotation poles, mas/yr (Altamimi et al. 2023, as in PROJ)
// ANAT = EURA + the Anatolia–Eurasia pole of McClusky et al. (2000): 30.7° N, 32.6° E, 1.2°/Myr
export const PLATES = {
  EURA: [-0.085, -0.519, 0.753],
  ANAT: [3.045, 1.482, 2.959],
  ARAB: [1.129, -0.146, 1.438],
  NUBI: [0.09, -0.585, 0.717],
  ANTA: [-0.269, -0.312, 0.678]
};
export const plateVelocity = (x, plate = "EURA") => {
  const w = (PLATES[plate] || PLATES.EURA).map((m) => (m / 1000) * AS2R);
  return [w[1] * x[2] - w[2] * x[1], w[2] * x[0] - w[0] * x[2], w[0] * x[1] - w[1] * x[0]];
};
// TUREF = ITRF96 at epoch 2005.0 on GRS80 (BÖHHBÜY 2018, article 4 l). Uses the station's own velocity; the plate model is only a fallback and is off by centimetres in Anatolia.
export function toTuref(x, frame, epoch, v, vFrame = frame) {
  const w = v ? (vFrame === frame ? v : itrf(x, vFrame, frame, epoch, v).v) : plateVelocity(x),
    a = itrf(x, frame, "ITRF96", epoch, w),
    y = shift(a.x, a.v, epoch, 2005),
    g = ecef2geo(...y);
  return { x: y, v: a.v, geo: g, tm: tm3(g.lat, g.lon), own: !!v };
}
export function fromTuref(x, frame, epoch, v96) {
  const y = shift(x, v96, 2005, epoch);
  return itrf(y, "ITRF96", frame, epoch, v96);
}
// ED50 (Hayford) to WGS84, Türkiye: EPSG:1784, seven parameters, about 2 m. For maps only; for survey work a local 2-D transformation with common points is required.
const ED = { T: [-84.1, -101.8, -129.7], D: 1.05e-6, r: [0, 0, 0.468 * AS2R] };
export function ed50ToWgs(lat, lon, h = 0) {
  const y = ap(geo2ecef(lat, lon, h, ELL.INT24), ED.T, ED.D, ED.r, 1);
  return ecef2geo(y[0], y[1], y[2], ELL.WGS84);
}
export function wgsToEd50(lat, lon, h = 0) {
  const x = geo2ecef(lat, lon, h, ELL.WGS84);
  let y = x.slice();
  for (let i = 0; i < 6; i++) {
    const z = ap(y, ED.T, ED.D, ED.r, 1);
    y = y.map((q, k) => q + x[k] - z[k]);
  }
  return ecef2geo(y[0], y[1], y[2], ELL.INT24);
}
// ------------------------------------------------------------ reductions of terrestrial observations to the TM plane
export const arcToChord = (e1, n1, e2, n2, lat, fe = 500000, E = ELL.GRS80) => {
  const R = gaussR(lat, E),
    ym = (e1 + e2) / 2 - fe;
  return ((n2 - n1) * ym) / (2 * R * R);
}; // rad, added to the observed direction 1->2 (mid-ordinate form of the course sheet)
export function planeDistance(s, { h1 = 0, h2 = 0, e1, e2, lat, k0 = 1, fe = 500000, slope = false, E = ELL.GRS80 }) {
  // slope or horizontal distance to the ellipsoid and to the plane
  const R = gaussR(lat, E);
  let S = s;
  if (slope) {
    const dh = h2 - h1;
    S = Math.sqrt(Math.max(0, (s * s - dh * dh) / ((1 + h1 / R) * (1 + h2 / R))));
    S = 2 * R * Math.asin(S / 2 / R);
  } else S = s * (1 - (h1 + h2) / 2 / R);
  const y1 = e1 - fe,
    y2 = e2 - fe,
    k = k0 * (1 + (y1 * y1 + y1 * y2 + y2 * y2) / (6 * R * R));
  return { ellipsoid: S, plane: S * k, k, height: S - s, total: S * k - s };
}
// geodetic coordinates from plane coordinates and back for the systems used in Türkiye
export const SYSTEMS = {
  TUREF: { E: ELL.GRS80, k0: 1 },
  ED50: { E: ELL.INT24, k0: 1 },
  WGS84: { E: ELL.WGS84, k0: 1 }
};
export const fromPlane = (e, n, cm, sys = "TUREF", k0 = 1) => tmInv(n, e, cm * D2R, SYSTEMS[sys].E, k0, 500000, 0);
