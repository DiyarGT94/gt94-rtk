// Geodazi core — propagation and site-displacement models.
// Troposphere: Saastamoinen + GMF/GPT (Boehm et al. 2006, 2007). Solid Earth tide: port of the IERS Conventions (2010)
// routine DEHANTTIDEINEL; this is a modified JavaScript version and not the official IERS software (licences/IERS-Conventions.txt).
import { GMF, GPT, TIDE_DIU, TIDE_LON } from "./tables.js";
import { D2R } from "./const.js";
import { gps2utc, leapAt, mjdOfGps, DAY } from "./time.js";
import { cross, dot, unit, norm } from "./mat.js";
const { sin, cos, sqrt, PI, atan2, exp } = Math;

function harmonics(lat, lon) {
  // solid harmonics to degree 9 (Montenbruck recursion)
  const x = cos(lat) * cos(lon),
    y = cos(lat) * sin(lon),
    z = sin(lat),
    V = Array.from({ length: 11 }, () => new Float64Array(11)),
    W = Array.from({ length: 11 }, () => new Float64Array(11));
  V[1][1] = 1;
  V[2][1] = z;
  for (let n = 2; n <= 9; n++) V[n + 1][1] = ((2 * n - 1) * z * V[n][1] - (n - 1) * V[n - 1][1]) / n;
  for (let m = 1; m <= 9; m++) {
    V[m + 1][m + 1] = (2 * m - 1) * (x * V[m][m] - y * W[m][m]);
    W[m + 1][m + 1] = (2 * m - 1) * (x * W[m][m] + y * V[m][m]);
    if (m < 9) {
      V[m + 2] &&
        ((V[m + 2][m + 1] = (2 * m + 1) * z * V[m + 1][m + 1]), (W[m + 2][m + 1] = (2 * m + 1) * z * W[m + 1][m + 1]));
    }
    for (let n = m + 2; n <= 9; n++) {
      V[n + 1][m + 1] = ((2 * n - 1) * z * V[n][m + 1] - (n + m - 1) * V[n - 1][m + 1]) / (n - m);
      W[n + 1][m + 1] = ((2 * n - 1) * z * W[n][m + 1] - (n + m - 1) * W[n - 1][m + 1]) / (n - m);
    }
  }
  const v = [],
    w = [];
  for (let n = 0; n <= 9; n++)
    for (let m = 0; m <= n; m++) {
      v.push(V[n + 1][m + 1]);
      w.push(W[n + 1][m + 1]);
    }
  return { v, w };
}
const sh = (H, a, b) => {
  let s = 0;
  for (let i = 0; i < 55; i++) s += a[i] * H.v[i] + b[i] * H.w[i];
  return s;
};
const cf = (a, b, c, s) => (1 + a / (1 + b / (1 + c))) / (s + a / (s + b / (s + c)));
export class Troposphere {
  // one object per site and day
  constructor(lat, lon, h, t, { N = 0, met = null } = {}) {
    this.lat = lat;
    this.lon = lon;
    this.h = h;
    this.H = h - N;
    const Y = harmonics(lat, lon),
      mjd = mjdOfGps(t),
      doy = mjd - 44239 + 1 - 28,
      ca = cos((doy / 365.25) * 2 * PI),
      P = lat < 0 ? PI : 0,
      c11 = lat < 0 ? 0.007 : 0.005,
      c10 = lat < 0 ? 0.002 : 0.001;
    this.ah = (sh(Y, GMF.ah_mean, GMF.bh_mean) + sh(Y, GMF.ah_amp, GMF.bh_amp) * ca) * 1e-5;
    this.ch = 0.062 + (((cos((doy / 365.25) * 2 * PI + P) + 1) * c11) / 2 + c10) * (1 - cos(lat));
    this.aw = (sh(Y, GMF.aw_mean, GMF.bw_mean) + sh(Y, GMF.aw_amp, GMF.bw_amp) * ca) * 1e-5;
    this.P = (sh(Y, GPT.ap_mean, GPT.bp_mean) + sh(Y, GPT.ap_amp, GPT.bp_amp) * ca) * (1 - 0.0000226 * this.H) ** 5.225;
    this.T = sh(Y, GPT.at_mean, GPT.bt_mean) + sh(Y, GPT.at_amp, GPT.bt_amp) * ca - 0.0065 * this.H;
    this.met = met;
    this.src = met ? "MET" : "GPT";
  }
  pressure(t) {
    // measured pressure when a meteo file covers the epoch, otherwise GPT
    const m = this.met;
    if (!m || !m.ep.length) return this.P;
    const E = m.ep;
    if (t < E[0].t - 1800 || t > E[E.length - 1].t + 1800) return this.P;
    let lo = 0,
      hi = E.length - 1;
    while (hi - lo > 1) {
      const k = (lo + hi) >> 1;
      E[k].t <= t ? (lo = k) : (hi = k);
    }
    const a = E[lo],
      b = E[hi],
      w = hi > lo ? Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t))) : 0,
      p = a.PR + ((b.PR ?? a.PR) - a.PR) * w;
    return p > 500 && p < 1100 ? p : this.P;
  }
  zhd(t) {
    return (0.0022768 * this.pressure(t)) / (1 - 0.00266 * cos(2 * this.lat) - 0.28e-6 * this.H);
  }
  zwd0() {
    const e = 0.5 * 6.108 * exp((17.15 * (this.T + 273.15) - 4684) / (this.T + 273.15 - 38.45));
    return 0.002277 * (1255 / (this.T + 273.15) + 0.05) * e;
  }
  map(el) {
    const s = sin(el),
      a = 2.53e-5,
      b = 5.49e-3,
      c = 1.14e-3;
    return [
      cf(this.ah, 0.0029, this.ch, s) + ((1 / s - cf(a, b, c, s)) * this.h) / 1000,
      cf(this.aw, 0.00146, 0.04391, s)
    ];
  }
}
export const gradMap = (el) => 1 / (sin(el) * Math.tan(el) + 0.0032); // Chen & Herring (1997)
export function saastamoinen(lat, h, el, rh = 0.5) {
  // standard atmosphere, for code positioning
  if (h < -100 || h > 1e4 || el <= 0) return 0;
  const H = Math.max(0, h),
    P = 1013.25 * (1 - 2.2557e-5 * H) ** 5.2568,
    T = 15 - 6.5e-3 * H + 273.16,
    e = 6.108 * rh * exp((17.15 * T - 4684) / (T - 38.45)),
    z = PI / 2 - el;
  return (
    ((0.0022768 * P) / (1 - 0.00266 * cos(2 * lat) - (0.00028 * H) / 1e3) + 0.002277 * (1255 / T + 0.05) * e) / cos(z)
  );
}
export function klobuchar(lat, lon, az, el, t, a, b) {
  // slant delay on L1, metres
  if (!a || !b || a.every((x) => !x)) {
    a = [0.1118e-7, -0.7451e-8, -0.5961e-7, 0.1192e-6];
    b = [0.1167e6, -0.2294e6, -0.1311e6, 0.1049e7];
  }
  const E = el / PI,
    psi = 0.0137 / (E + 0.11) - 0.022;
  let phi = lat / PI + psi * cos(az);
  phi = Math.max(-0.416, Math.min(0.416, phi));
  const lam = lon / PI + (psi * sin(az)) / cos(phi * PI);
  phi += 0.064 * cos((lam - 1.617) * PI);
  let tt = 43200 * lam + (t % 86400);
  tt -= Math.floor(tt / 86400) * 86400;
  const f = 1 + 16 * (0.53 - E) ** 3,
    amp = Math.max(0, a[0] + phi * (a[1] + phi * (a[2] + phi * a[3]))),
    per = Math.max(72000, b[0] + phi * (b[1] + phi * (b[2] + phi * b[3]))),
    x = (2 * PI * (tt - 50400)) / per;
  return 299792458 * f * (Math.abs(x) < 1.57 ? 5e-9 + amp * (1 + x * x * (-0.5 + (x * x) / 24)) : 5e-9);
}

// ---------------------------------------------------------------- solid Earth tide, IERS 2010
function st1(x, S, M, fs, fm) {
  // out-of-phase and latitude-dependent parts of step 1
  const r = norm(x),
    sp = x[2] / r,
    cp = sqrt(x[0] * x[0] + x[1] * x[1]) / r,
    sl = x[1] / cp / r,
    cl = x[0] / cp / r,
    c2 = cp * cp - sp * sp,
    c2l = cl * cl - sl * sl,
    s2l = 2 * cl * sl;
  let R = 0,
    N = 0,
    E = 0;
  for (const [b, f] of [
    [S, fs],
    [M, fm]
  ]) {
    const r2 = dot(b, b),
      a = b[0] * sl - b[1] * cl,
      q = b[0] * cl + b[1] * sl,
      d = b[0] * b[0] - b[1] * b[1],
      p = 2 * b[0] * b[1],
      u = d * s2l - p * c2l,
      v = d * c2l + p * s2l;
    R += (-3 * -0.0025 * sp * cp * f * b[2] * a) / r2;
    N += (-3 * -0.0007 * c2 * f * b[2] * a) / r2;
    E += (-3 * -0.0007 * sp * f * b[2] * q) / r2; // ST1IDIU
    R += (-0.75 * -0.0022 * cp * cp * f * u) / r2;
    N += (1.5 * -0.0007 * sp * cp * f * u) / r2;
    E += (-1.5 * -0.0007 * cp * f * v) / r2; // ST1ISEM
    N += (3 * -0.0012 * sp * sp * f * b[2] * q) / r2;
    E += (3 * 0.0012 * sp * (cp * cp - sp * sp) * f * b[2] * a) / r2;
    N += (3 * -0.0012 * sp * cp * f * v) / r2;
    E += (3 * -0.0012 * sp * sp * cp * f * u) / r2; // ST1L1
  }
  return [R * cl * cp - E * sl - N * sp * cl, R * sl * cp + E * cl - N * sp * sl, R * sp + N * cp];
}
export function solidTide(x, t, sun, moon) {
  // displacement (m, ECEF), conventional tide-free system
  const rs = norm(x),
    rS = norm(sun),
    rM = norm(moon),
    cS = dot(x, sun) / rs / rS,
    cM = dot(x, moon) / rs / rM,
    cp = sqrt(x[0] * x[0] + x[1] * x[1]) / rs,
    h2 = 0.6078 - 0.0006 * (1 - 1.5 * cp * cp),
    l2 = 0.0847 + 0.0002 * (1 - 1.5 * cp * cp),
    h3 = 0.292,
    l3 = 0.015,
    RE = 6378136.6;
  const f2 = (m, r) => m * RE * (RE / r) ** 3,
    fs = f2(332946.0482, rS),
    fm = f2(0.0123000371, rM),
    P2 = (c) => 3 * (h2 / 2 - l2) * c * c - h2 / 2,
    P3 = (c) => 2.5 * (h3 - 3 * l3) * c ** 3 + 1.5 * (l3 - h3) * c,
    X2 = (c) => 3 * l2 * c,
    X3 = (c) => 1.5 * l3 * (5 * c * c - 1),
    d = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    const u = x[i] / rs,
      s = sun[i] / rS,
      m = moon[i] / rM;
    d[i] =
      fs * (X2(cS) * s + P2(cS) * u) +
      fm * (X2(cM) * m + P2(cM) * u) +
      ((fs * RE) / rS) * (X3(cS) * s + P3(cS) * u) +
      ((fm * RE) / rM) * (X3(cM) * m + P3(cM) * u);
  }
  const a = st1(x, sun, moon, fs, fm),
    utc = gps2utc(t),
    T = (utc / DAY + 44244 - 51544.5 + (leapAt(t) + 19 + 32.184) / DAY) / 36525,
    fhr = (utc - Math.floor(utc / DAY) * DAY) / 3600;
  const pr = (((7e-9 * T + 2.1e-8) * T + 0.000308889) * T + 1.396971278) * T,
    s0 = 218.31664563 + (481267.88194 + (-0.0014663889 + 0.00000185139 * T) * T) * T,
    tau = fhr * 15 + 280.4606184 + (36000.7700536 + (0.00038793 - 0.0000000258 * T) * T) * T - s0,
    s = s0 + pr;
  const h = 280.46645 + (36000.7697489 + (0.00030322222 + (0.00000002 - 0.00000000654 * T) * T) * T) * T,
    p = 83.35324312 + (4069.01363525 + (-0.01032172222 + (-0.0000124991 + 0.00000005263 * T) * T) * T) * T,
    z = 234.95544499 + (1934.13626197 + (-0.00207561111 + (-0.00000213944 + 0.0000000165 * T) * T) * T) * T,
    ps = 282.93734098 + (1.71945766667 + (0.00045688889 + (-0.00000001778 - 0.00000000334 * T) * T) * T) * T;
  const sp = x[2] / rs,
    cl = x[0] / cp / rs,
    sl = x[1] / cp / rs,
    la = atan2(x[1], x[0]);
  let R = 0,
    N = 0,
    E = 0;
  const m3 = (a) => a % 360,
    S = m3(s),
    H = m3(h),
    PP = m3(p),
    Z = m3(z),
    PS = m3(ps),
    TA = m3(tau);
  for (const q of TIDE_DIU) {
    const th = (TA + q[0] * S + q[1] * H + q[2] * PP + q[3] * Z + q[4] * PS) * D2R + la,
      si = sin(th),
      co = cos(th);
    R += 2 * sp * cp * (q[5] * si + q[6] * co);
    N += (cp * cp - sp * sp) * (q[7] * si + q[8] * co);
    E += sp * (q[7] * co - q[8] * si);
  }
  for (const q of TIDE_LON) {
    const th = (q[0] * S + q[1] * H + q[2] * PP + q[3] * Z + q[4] * PS) * D2R,
      k = (3 * sp * sp - 1) / 2;
    R += k * (q[5] * cos(th) + q[7] * sin(th));
    N += 2 * cp * sp * (q[6] * cos(th) + q[8] * sin(th));
  }
  R /= 1e3;
  N /= 1e3;
  E /= 1e3;
  return [
    d[0] + a[0] + R * cl * cp - E * sl - N * sp * cl,
    d[1] + a[1] + R * sl * cp + E * cl - N * sp * sl,
    d[2] + a[2] + R * sp + N * cp
  ];
}
export function poleTide(lat, lon, t, xp, yp) {
  // ENU metres; secular pole of the 2018 IERS update; xp, yp in arcsec
  const y = (mjdOfGps(t) - 51544.5) / 365.25,
    m1 = xp - (55.0 + 1.677 * y) * 1e-3,
    m2 = -(yp - (320.5 + 3.46 * y) * 1e-3),
    c = cos(lon),
    s = sin(lon);
  return [
    9e-3 * sin(lat) * (m1 * s - m2 * c),
    -9e-3 * cos(2 * lat) * (m1 * c + m2 * s),
    -33e-3 * sin(2 * lat) * (m1 * c + m2 * s)
  ];
}
const OA = [
  [1.40519e-4, 2, -2, 0, 0],
  [1.45444e-4, 0, 0, 0, 0],
  [1.3788e-4, 2, -3, 1, 0],
  [1.45842e-4, 2, 0, 0, 0],
  [0.72921e-4, 1, 0, 0, 0.25],
  [0.67598e-4, 1, -2, 0, -0.25],
  [0.72523e-4, -1, 0, 0, -0.25],
  [0.64959e-4, 1, -3, 1, -0.25],
  [0.53234e-5, 0, 2, 0, 0],
  [0.26392e-5, 0, 1, -1, 0],
  [0.03982e-5, 2, 0, 0, 0]
];
export function oceanLoad(t, blq) {
  // ENU metres; blq: 6 rows x 11 constituents (radial, west, south amplitudes m; phases deg)
  const u = gps2utc(t),
    day = Math.floor(u / DAY),
    fd = u - day * DAY,
    n = day + 44244 - 42413 + 1,
    T = (27392.500528 + 1.000000035 * n) / 36525,
    A = [
      fd,
      (279.69668 + 36000.768930485 * T + 3.03e-4 * T * T) * D2R,
      (270.434358 + 481267.88314137 * T - 0.001133 * T * T + 1.9e-6 * T ** 3) * D2R,
      (334.329653 + 4069.0340329577 * T - 0.010325 * T * T - 1.2e-5 * T ** 3) * D2R,
      2 * PI
    ],
    d = [0, 0, 0];
  OA.forEach((a, i) => {
    let g = 0;
    for (let j = 0; j < 5; j++) g += A[j] * a[j];
    for (let k = 0; k < 3; k++) d[k] += blq[k][i] * cos(g - blq[k + 3][i] * D2R);
  });
  return [-d[1], -d[2], d[0]];
}
export function parseBlq(text, name) {
  const L = text.split("\n");
  for (let i = 0; i < L.length; i++) {
    if (L[i].startsWith("$$") || !L[i].trim()) continue;
    if (L[i].trim().toUpperCase().startsWith(name.toUpperCase())) {
      const r = [];
      for (let j = i + 1; j < L.length && r.length < 6; j++)
        if (!L[j].startsWith("$$")) r.push(L[j].trim().split(/\s+/).map(Number));
      if (r.length === 6 && r.every((a) => a.length >= 11)) return r;
    }
  }
  return null;
}

// Carrier phase wind-up (Wu et al. 1993), cycles; prev keeps continuity
export function windup(ps, pr, ax, R, prev) {
  const k = unit([pr[0] - ps[0], pr[1] - ps[1], pr[2] - ps[2]]),
    xr = [R[3], R[4], R[5]],
    yr = [-R[0], -R[1], -R[2]],
    ks = cross(k, ax.ey),
    kr = cross(k, yr),
    a = dot(k, ax.ex),
    b = dot(k, xr);
  const Ds = [0, 1, 2].map((i) => ax.ex[i] - k[i] * a - ks[i]),
    Dr = [0, 1, 2].map((i) => xr[i] - k[i] * b + kr[i]);
  let c = dot(Ds, Dr) / norm(Ds) / norm(Dr);
  c = Math.max(-1, Math.min(1, c));
  let ph = Math.acos(c) / 2 / PI;
  if (dot(k, cross(Ds, Dr)) < 0) ph = -ph;
  return prev === undefined ? ph : ph + Math.floor(prev - ph + 0.5);
}
export function shapiro(ps, pr) {
  const a = norm(ps),
    b = norm(pr),
    r = Math.hypot(ps[0] - pr[0], ps[1] - pr[1], ps[2] - pr[2]);
  return ((2 * 3.986004418e14) / 299792458 ** 2) * Math.log((a + b + r) / (a + b - r));
}

// ---------------------------------------------------------------- global geoid (EGM96), from the compact asset
export class Geoid96 {
  // j: {glob:{r0,c0,dr,dc,nr,nc,v}, reg:[{...}]}, values in cm
  constructor(j) {
    this.j = j;
  }
  static at(g, la, lo) {
    const y = (g.r0 - la) / g.dr,
      x = (lo - g.c0) / g.dc,
      r = Math.min(g.nr - 2, Math.max(0, Math.floor(y))),
      c = Math.min(g.nc - 2, Math.max(0, Math.floor(x))),
      p = y - r,
      q = x - c,
      v = (i, k) => g.v[(r + i) * g.nc + c + k] / 100;
    return (1 - p) * ((1 - q) * v(0, 0) + q * v(0, 1)) + p * ((1 - q) * v(1, 0) + q * v(1, 1));
  }
  N(latDeg, lonDeg) {
    const lo = ((lonDeg % 360) + 360) % 360;
    for (const g of this.j.reg)
      if (latDeg <= g.r0 && latDeg >= g.r0 - g.dr * (g.nr - 1) && lo >= g.c0 && lo <= g.c0 + g.dc * (g.nc - 1))
        return Geoid96.at(g, latDeg, lo);
    return Geoid96.at(this.j.glob, latDeg, lo);
  }
}
