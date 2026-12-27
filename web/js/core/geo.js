// Geodazi core — ellipsoids, coordinate conversion, map projection, local frames.
import { D2R, R2D } from "./const.js";
const mk = (name, a, f, epsg) => {
  const b = a * (1 - f),
    e2 = f * (2 - f),
    n = f / (2 - f);
  return { name, a, f, b, e2, ep2: e2 / (1 - e2), n, epsg };
};
export const ELL = {
  GRS80: mk("GRS 1980", 6378137.0, 1 / 298.257222101, 7019),
  WGS84: mk("WGS 84", 6378137.0, 1 / 298.257223563, 7030),
  INT24: mk("International 1924 (Hayford)", 6378388.0, 1 / 297.0, 7022),
  PZ90: mk("PZ-90", 6378136.0, 1 / 298.257839303, 7054),
  BESSEL: mk("Bessel 1841", 6377397.155, 1 / 299.1528128, 7004)
};
export function ecef2geo(x, y, z, E = ELL.GRS80) {
  // {lat, lon} rad, h m
  const p = Math.hypot(x, y),
    lon = Math.atan2(y, x);
  if (p < 1e-9) return { lat: z >= 0 ? Math.PI / 2 : -Math.PI / 2, lon: 0, h: Math.abs(z) - E.b };
  let lat = Math.atan2(z, p * (1 - E.e2)),
    N = E.a,
    h = 0;
  for (let i = 0; i < 12; i++) {
    const s = Math.sin(lat);
    N = E.a / Math.sqrt(1 - E.e2 * s * s);
    const l2 = Math.atan2(z + E.e2 * N * s, p);
    const d = Math.abs(l2 - lat);
    lat = l2;
    if (d < 1e-15) break;
  }
  const s = Math.sin(lat),
    c = Math.cos(lat);
  N = E.a / Math.sqrt(1 - E.e2 * s * s);
  h = p * c + z * s - E.a * Math.sqrt(1 - E.e2 * s * s); // stable everywhere, also near the poles
  return { lat, lon, h };
}
export function geo2ecef(lat, lon, h, E = ELL.GRS80) {
  const s = Math.sin(lat),
    c = Math.cos(lat),
    N = E.a / Math.sqrt(1 - E.e2 * s * s);
  return [(N + h) * c * Math.cos(lon), (N + h) * c * Math.sin(lon), (N * (1 - E.e2) + h) * s];
}
export function enuMat(lat, lon) {
  // rows: east, north, up
  const sl = Math.sin(lon),
    cl = Math.cos(lon),
    sp = Math.sin(lat),
    cp = Math.cos(lat);
  return [-sl, cl, 0, -sp * cl, -sp * sl, cp, cp * cl, cp * sl, sp];
}
export const ecef2enu = (R, d) => [
  R[0] * d[0] + R[1] * d[1] + R[2] * d[2],
  R[3] * d[0] + R[4] * d[1] + R[5] * d[2],
  R[6] * d[0] + R[7] * d[1] + R[8] * d[2]
];
export const enu2ecef = (R, e) => [
  R[0] * e[0] + R[3] * e[1] + R[6] * e[2],
  R[1] * e[0] + R[4] * e[1] + R[7] * e[2],
  R[2] * e[0] + R[5] * e[1] + R[8] * e[2]
];
export function covEnu(R, Q) {
  // 3x3 ECEF covariance (flat 9) to ENU
  const o = new Float64Array(9);
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++) {
      let s = 0;
      for (let k = 0; k < 3; k++) for (let l = 0; l < 3; l++) s += R[3 * i + k] * Q[3 * k + l] * R[3 * j + l];
      o[3 * i + j] = s;
    }
  return o;
}
export const radiusN = (lat, E = ELL.GRS80) => E.a / Math.sqrt(1 - E.e2 * Math.sin(lat) ** 2);
export const radiusM = (lat, E = ELL.GRS80) => (E.a * (1 - E.e2)) / Math.pow(1 - E.e2 * Math.sin(lat) ** 2, 1.5);
export const gaussR = (lat, E = ELL.GRS80) => Math.sqrt(radiusN(lat, E) * radiusM(lat, E));

// ---- Transverse Mercator, Krüger series to n^6 (Karney 2011): sub-nanometre within 35 degrees of the meridian
const series = new Map();
function kruger(E) {
  let s = series.get(E);
  if (s) return s;
  const n = E.n,
    n2 = n * n,
    n3 = n2 * n,
    n4 = n3 * n,
    n5 = n4 * n,
    n6 = n5 * n;
  const A = (E.a / (1 + n)) * (1 + n2 / 4 + n4 / 64 + n6 / 256);
  const al = [
    n / 2 - (2 * n2) / 3 + (5 * n3) / 16 + (41 * n4) / 180 - (127 * n5) / 288 + (7891 * n6) / 37800,
    (13 * n2) / 48 - (3 * n3) / 5 + (557 * n4) / 1440 + (281 * n5) / 630 - (1983433 * n6) / 1935360,
    (61 * n3) / 240 - (103 * n4) / 140 + (15061 * n5) / 26880 + (167603 * n6) / 181440,
    (49561 * n4) / 161280 - (179 * n5) / 168 + (6601661 * n6) / 7257600,
    (34729 * n5) / 80640 - (3418889 * n6) / 1995840,
    (212378941 * n6) / 319334400
  ];
  const be = [
    n / 2 - (2 * n2) / 3 + (37 * n3) / 96 - n4 / 360 - (81 * n5) / 512 + (96199 * n6) / 604800,
    n2 / 48 + n3 / 15 - (437 * n4) / 1440 + (46 * n5) / 105 - (1118711 * n6) / 3870720,
    (17 * n3) / 480 - (37 * n4) / 840 - (209 * n5) / 4480 + (5569 * n6) / 90720,
    (4397 * n4) / 161280 - (11 * n5) / 504 - (830251 * n6) / 7257600,
    (4583 * n5) / 161280 - (108847 * n6) / 3991680,
    (20648693 * n6) / 638668800
  ];
  s = { A, al, be, e: Math.sqrt(E.e2) };
  series.set(E, s);
  return s;
}
const asinh = Math.asinh,
  atanh = Math.atanh;
export function tmFwd(lat, lon, lon0, E = ELL.GRS80, k0 = 1, fe = 500000, fn = 0) {
  // {n (up), e (right), gamma (rad), k}
  const S = kruger(E),
    dl = lon - lon0,
    t = Math.tan(lat),
    sg = Math.sinh(S.e * atanh((S.e * t) / Math.sqrt(1 + t * t)));
  const tp = t * Math.sqrt(1 + sg * sg) - sg * Math.sqrt(1 + t * t);
  const xi1 = Math.atan2(tp, Math.cos(dl)),
    eta1 = asinh(Math.sin(dl) / Math.hypot(tp, Math.cos(dl)));
  let xi = xi1,
    eta = eta1,
    p = 1,
    q = 0;
  for (let j = 1; j <= 6; j++) {
    const a = S.al[j - 1],
      s = Math.sin(2 * j * xi1),
      c = Math.cos(2 * j * xi1),
      sh = Math.sinh(2 * j * eta1),
      ch = Math.cosh(2 * j * eta1);
    xi += a * s * ch;
    eta += a * c * sh;
    p += 2 * j * a * c * ch;
    q += 2 * j * a * s * sh;
  }
  const gp = Math.atan2(tp * Math.sin(dl), Math.sqrt(1 + tp * tp) * Math.cos(dl)),
    gamma = gp + Math.atan2(q, p);
  const sl = Math.sin(lat),
    k =
      ((k0 * (S.A / E.a) * Math.sqrt(1 - E.e2 * sl * sl) * Math.sqrt(1 + t * t)) / Math.hypot(tp, Math.cos(dl))) *
      Math.hypot(p, q);
  return { n: fn + k0 * S.A * xi, e: fe + k0 * S.A * eta, gamma, k };
}
export function tmInv(n, e, lon0, E = ELL.GRS80, k0 = 1, fe = 500000, fn = 0) {
  const S = kruger(E),
    xi = (n - fn) / (k0 * S.A),
    eta = (e - fe) / (k0 * S.A);
  let x1 = xi,
    e1 = eta;
  for (let j = 1; j <= 6; j++) {
    const b = S.be[j - 1];
    x1 -= b * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta);
    e1 -= b * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta);
  }
  const sh = Math.sinh(e1),
    cx = Math.cos(x1),
    tp = Math.sin(x1) / Math.hypot(sh, cx),
    lon = lon0 + Math.atan2(sh, cx);
  let t = tp;
  for (let i = 0; i < 10; i++) {
    const sg = Math.sinh(S.e * atanh((S.e * t) / Math.sqrt(1 + t * t))),
      ti = t * Math.sqrt(1 + sg * sg) - sg * Math.sqrt(1 + t * t);
    const d = (((tp - ti) / Math.sqrt(1 + ti * ti)) * (1 + (1 - E.e2) * t * t)) / ((1 - E.e2) * Math.sqrt(1 + t * t));
    t += d;
    if (Math.abs(d) < 1e-15) break;
  }
  return { lat: Math.atan(t), lon };
}
export const tm3Zone = (lonDeg) => Math.round(lonDeg / 3) * 3; // central meridian of the 3-degree zone
export const utmZone = (lonDeg) => Math.floor((lonDeg + 180) / 6) + 1;
export const tm3 = (lat, lon, E = ELL.GRS80, cm = tm3Zone(lon * R2D)) => ({
  ...tmFwd(lat, lon, cm * D2R, E, 1, 500000, 0),
  cm,
  name: `TM${cm}`
});
export const utm = (lat, lon, E = ELL.GRS80, zone = utmZone(lon * R2D)) => ({
  ...tmFwd(lat, lon, (zone * 6 - 183) * D2R, E, 0.9996, 500000, lat < 0 ? 1e7 : 0),
  zone,
  name: `UTM ${zone}${lat < 0 ? "S" : "N"}`
});

export function dms(rad, dec = 5, pos = "", neg = "-") {
  // 41°06'16.01937"
  const s = rad < 0 ? neg : pos,
    q = Math.pow(10, dec),
    tot = Math.round(Math.abs(rad) * R2D * 3600 * q) / q;
  const d = Math.floor(tot / 3600),
    m = Math.floor((tot - d * 3600) / 60),
    x = tot - d * 3600 - m * 60;
  return `${s}${d}° ${String(m).padStart(2, "0")}' ${(x < 9.9999999995 ? "0" : "") + x.toFixed(dec)}"`;
}
export function parseAngle(str) {
  // decimal degrees or d m s, returns radians
  if (typeof str === "number") return str * D2R;
  const t = String(str).trim().replace(/,/g, "."),
    sgn = /^-|[SsWw]\s*$/.test(t) ? -1 : 1,
    v = (t.match(/\d+(\.\d+)?/g) || []).map(Number);
  if (!v.length) return NaN;
  return sgn * (v[0] + (v[1] || 0) / 60 + (v[2] || 0) / 3600) * D2R;
}
// Vincenty inverse geodesic with fallback on antipodal failure; m and radians
export function vincenty(lat1, lon1, lat2, lon2, E = ELL.GRS80) {
  const U1 = Math.atan((1 - E.f) * Math.tan(lat1)),
    U2 = Math.atan((1 - E.f) * Math.tan(lat2)),
    L = lon2 - lon1;
  const s1 = Math.sin(U1),
    c1 = Math.cos(U1),
    s2 = Math.sin(U2),
    c2 = Math.cos(U2);
  let lam = L,
    ss,
    cs,
    sig,
    ca2,
    c2m,
    it = 0,
    prev;
  do {
    const sl = Math.sin(lam),
      cl = Math.cos(lam);
    ss = Math.hypot(c2 * sl, c1 * s2 - s1 * c2 * cl);
    if (ss === 0) return { s: 0, a12: 0, a21: 0 };
    cs = s1 * s2 + c1 * c2 * cl;
    sig = Math.atan2(ss, cs);
    const sa = (c1 * c2 * sl) / ss;
    ca2 = 1 - sa * sa;
    c2m = ca2 ? cs - (2 * s1 * s2) / ca2 : 0;
    const K = (E.f / 16) * ca2 * (4 + E.f * (4 - 3 * ca2));
    prev = lam;
    lam = L + (1 - K) * E.f * sa * (sig + K * ss * (c2m + K * cs * (-1 + 2 * c2m * c2m)));
  } while (Math.abs(lam - prev) > 1e-13 && ++it < 200);
  const u2 = ca2 * E.ep2,
    A = 1 + (u2 / 16384) * (4096 + u2 * (-768 + u2 * (320 - 175 * u2))),
    B = (u2 / 1024) * (256 + u2 * (-128 + u2 * (74 - 47 * u2)));
  const ds =
    B * ss * (c2m + (B / 4) * (cs * (-1 + 2 * c2m * c2m) - (B / 6) * c2m * (-3 + 4 * ss * ss) * (-3 + 4 * c2m * c2m)));
  const tp = 2 * Math.PI,
    sl = Math.sin(lam),
    cl = Math.cos(lam);
  return {
    s: E.b * A * (sig - ds),
    a12: (Math.atan2(c2 * sl, c1 * s2 - s1 * c2 * cl) + tp) % tp,
    a21: (Math.atan2(c1 * sl, -s1 * c2 + c1 * s2 * cl) + tp) % tp
  };
}
export function errEllipse(qxx, qyy, qxy, k = 1) {
  // x north, y east: semi axes and azimuth of the major axis (rad)
  const d = Math.sqrt((qxx - qyy) ** 2 + 4 * qxy * qxy),
    a = k * Math.sqrt(Math.max(0, (qxx + qyy + d) / 2)),
    b = k * Math.sqrt(Math.max(0, (qxx + qyy - d) / 2));
  let th = 0.5 * Math.atan2(2 * qxy, qxx - qyy);
  if (th < 0) th += Math.PI;
  return { a, b, th };
}
