// Geodazi core — troposphere models side by side (Saastamoinen, Hopfield, modified Hopfield) and GNSS meteorology:
// zenith total delay -> hydrostatic part from pressure -> wet part -> precipitable water vapour -> a transparent short-range rain index.
import { D2R, R2D } from "./const.js";
import { Troposphere } from "./models.js";
import { cal2gps } from "./time.js";
import { M } from "./msg.js";
const { sin, cos, tan, sqrt, exp, log, PI, abs, min, max } = Math;

// ---------------------------------------------------------------- humidity and pressure helpers (hPa, °C)
export const satVapour = (t) => 6.112 * exp((17.62 * t) / (243.12 + t)); // Magnus formula, WMO guide
export const vapour = (t, rh) => (satVapour(t) * rh) / 100;
export const dewPoint = (t, rh) => {
  const g = log(max(1, rh) / 100) + (17.62 * t) / (243.12 + t);
  return (243.12 * g) / (17.62 - g);
};
export const standardAtm = (h, rh0 = 50) => ({
  P: 1013.25 * (1 - 0.0000226 * h) ** 5.225,
  T: 15 - 0.0065 * h,
  RH: rh0 * exp(-0.0006396 * h)
}); // Berg
export const pressureTo = (P, T, dh, rh = 60) => {
  const e = vapour(T, rh),
    Tv = (T + 273.15) / (1 - (0.378 * e) / P);
  return P * exp((-9.80665 * dh) / (287.053 * (Tv - (0.0065 * dh) / 2)));
}; // carry pressure over a height difference
export const seaLevel = (P, T, H, rh = 60) => pressureTo(P, T + (0.0065 * H) / 1, -H, rh);

// ---------------------------------------------------------------- Saastamoinen
const grav = (lat, H) => 1 - 0.00266 * cos(2 * lat) - 0.28e-6 * H;
export const saasZhd = (P, lat, H) => (0.0022768 * P) / grav(lat, H); // Davis et al. (1985) form of the hydrostatic part
export const saasZwd = (T, rh, lat = PI / 4, H = 0) =>
  (0.0022768 * (1255 / (T + 273.15) + 0.05) * vapour(T, rh)) / grav(lat, H);
const BH = [0, 0.5, 1, 1.5, 2, 2.5, 3, 4, 5],
  BV = [1.156, 1.079, 1.006, 0.938, 0.874, 0.813, 0.757, 0.654, 0.563]; // correction term B, mbar
const RZ = [60, 66, 70, 73, 75, 76, 77, 78, 78.5, 79, 79.5, 79.75, 80],
  RH_ = [0, 0.5, 1, 1.5, 2, 3, 4, 5],
  RV = [
    [3, 3, 2, 2, 2, 2, 1, 1],
    [6, 6, 5, 5, 4, 3, 3, 2],
    [12, 11, 10, 9, 8, 6, 5, 4],
    [20, 18, 17, 15, 13, 11, 9, 7],
    [31, 28, 25, 23, 21, 17, 14, 11],
    [39, 35, 32, 29, 26, 21, 17, 14],
    [50, 45, 41, 37, 33, 27, 22, 18],
    [65, 59, 54, 49, 44, 36, 30, 24],
    [75, 68, 62, 56, 51, 42, 34, 28],
    [87, 79, 72, 65, 59, 49, 40, 33],
    [102, 93, 85, 77, 70, 58, 47, 39],
    [111, 101, 92, 83, 76, 63, 52, 43],
    [121, 110, 100, 91, 83, 68, 56, 47]
  ]; // δR, mm
const itp = (X, V, x) => {
  if (x <= X[0]) return V[0];
  for (let i = 1; i < X.length; i++)
    if (x <= X[i]) return V[i - 1] + ((V[i] - V[i - 1]) * (x - X[i - 1])) / (X[i] - X[i - 1]);
  return V[V.length - 1];
};
export function saasSlant({ P, T, RH }, el, lat, h) {
  // textbook refined model: 0.002277/cos z [P + (1255/T + 0.05) e - B tan² z] + δR
  const z = PI / 2 - el,
    zd = z * R2D,
    e = vapour(T, RH),
    hk = max(0, h) / 1000,
    B = itp(BH, BV, hk),
    dR =
      zd < 60
        ? itp([0, 60], [0, itp(RH_, RV[0], hk)], zd)
        : itp(
            RZ,
            RV.map((r) => itp(RH_, r, hk)),
            min(80, zd)
          );
  return {
    d: (0.002277 / cos(z)) * (P + (1255 / (T + 273.15) + 0.05) * e - B * tan(z) ** 2) + dR / 1000,
    B,
    dR: dR / 1000,
    ok: zd <= 80
  };
}
// ---------------------------------------------------------------- Hopfield (1969) and the Goad-Goodman series for it
export function hopfield({ P, T, RH }, el = PI / 2) {
  const K = T + 273.15,
    e = vapour(T, RH),
    hd = 40136 + 148.72 * (K - 273.16),
    hw = 11000,
    Nd = (77.64 * P) / K,
    Nw = (-12.96 * e) / K + (3.718e5 * e) / (K * K),
    E = el * R2D,
    zd = (1e-6 / 5) * Nd * hd,
    zw = (1e-6 / 5) * Nw * hw;
  return {
    zhd: zd,
    zwd: zw,
    ztd: zd + zw,
    dry: zd / sin(sqrt(E * E + 6.25) * D2R),
    wet: zw / sin(sqrt(E * E + 2.25) * D2R),
    hd,
    hw,
    Nd,
    Nw,
    get d() {
      return this.dry + this.wet;
    }
  };
}
export function hopfieldModified({ P, T, RH }, el, h = 0) {
  const h0 = hopfield({ P, T, RH }),
    RE = 6371000 + h,
    part = (N, H) => {
      const s = sin(el),
        c = cos(el),
        r = sqrt((RE + H) ** 2 - (RE * c) ** 2) - RE * s,
        a = -s / H,
        b = (-c * c) / (2 * H * RE),
        al = [
          1,
          4 * a,
          6 * a * a + 4 * b,
          4 * a * (a * a + 3 * b),
          a ** 4 + 12 * a * a * b + 6 * b * b,
          4 * a * b * (a * a + 3 * b),
          b * b * (6 * a * a + 4 * b),
          4 * a * b ** 3,
          b ** 4
        ];
      let q = 0;
      for (let k = 1; k <= 9; k++) q += (al[k - 1] / k) * r ** k;
      return 1e-6 * N * q;
    };
  const dry = part(h0.Nd, h0.hd),
    wet = part(h0.Nw, h0.hw);
  return { dry, wet, d: dry + wet };
}
// Everything for one place, one set of surface values and one elevation; the last row is what the precise solution itself uses
export function compareModels(met, el, site) {
  const S = saasSlant(met, el, site.lat, site.h),
    H = hopfield(met, el),
    G = hopfieldModified(met, el, site.h),
    T = new Troposphere(site.lat, site.lon, site.h, site.t, { N: site.N || 0 }),
    [mh, mw] = T.map(el),
    zh = saasZhd(met.P, site.lat, site.h - (site.N || 0)),
    zw = Number.isFinite(site.zwd) ? site.zwd : saasZwd(met.T, met.RH, site.lat, site.h);
  return {
    saas: S.d,
    saasOk: S.ok,
    hop: H.d,
    hopMod: G.d,
    gmf: zh * mh + zw * mw,
    zhd: { saas: zh, hop: H.zhd },
    zwd: { saas: saasZwd(met.T, met.RH, site.lat, site.h), hop: H.zwd, est: site.zwd },
    mh,
    mw
  };
}

// ---------------------------------------------------------------- GNSS meteorology
export const meanTemp = (T) => 70.2 + 0.72 * (T + 273.15); // Bevis et al. (1992), K
export const wvFactor = (T) => {
  const Tm = meanTemp(T),
    k2 = 0.221,
    k3 = 3739,
    Rv = 461.522,
    rho = 999.97;
  return 1e6 / (rho * Rv * (k3 / Tm + k2));
}; // PWV = factor * ZWD (about 0.15); k in K/Pa and K²/Pa
export const pwvSurface = (T, RH, H = 2100) => (((216.7 * vapour(T, RH)) / (T + 273.15) / 1000) * H) / 1; // water column when humidity falls off with scale height H (m), mm
export function parseTro(text) {
  // SINEX_TRO from CSRS-PPP or IGS: {ep:[{t, zhd, zwd, ztd, s}]}, metres
  const ep = [];
  let on = false,
    F = [];
  for (const l of text.split(/\r?\n/)) {
    if (l.startsWith("+TROP/SOLUTION")) {
      on = true;
      continue;
    }
    if (l.startsWith("-TROP/SOLUTION")) break;
    if (!on) continue;
    if (l[0] === "*") {
      F = l.slice(1).trim().split(/\s+/).slice(2);
      continue;
    }
    const w = l.trim().split(/\s+/);
    if (w.length < 3) continue;
    const [y, d, s] = w[1].split(":").map(Number),
      Y = y < 80 ? 2000 + y : y < 100 ? 1900 + y : y,
      o = {};
    let k = 0,
      last = "";
    F.forEach((n, i) => {
      const v = parseFloat(w[i + 2]) / 1000;
      if (n === "STDDEV" || n === "STDEV") o["s" + last] = v;
      else {
        o[n] = v;
        last = n;
      }
    });
    const zhd = o.TRODRY,
      zwd = o.TROWET,
      ztd = o.TROTOT ?? (Number.isFinite(zhd) ? zhd + zwd : NaN);
    ep.push({
      t: cal2gps(Y, 1, 1) + (d - 1) * 86400 + s,
      zhd,
      zwd,
      ztd,
      s: o.sTROWET ?? o.sTROTOT,
      gn: o.TGNTOT,
      ge: o.TGETOT
    });
  }
  return { ep };
}
export function metAt(met, t, gap = 1800) {
  const E = met?.ep;
  if (!E || !E.length || t < E[0].t - gap || t > E[E.length - 1].t + gap) return null;
  let lo = 0,
    hi = E.length - 1;
  while (hi - lo > 1) {
    const k = (lo + hi) >> 1;
    E[k].t <= t ? (lo = k) : (hi = k);
  }
  const a = E[lo],
    b = E[hi],
    w = hi > lo ? min(1, max(0, (t - a.t) / (b.t - a.t))) : 0,
    f = (k) => (Number.isFinite(a[k]) && Number.isFinite(b[k]) ? a[k] + (b[k] - a[k]) * w : a[k]);
  return { P: f("PR"), T: f("TD"), RH: f("HR") };
}
// ztd series [{t, ztd, s}] and surface weather -> water vapour series. site: {lat, h (ellipsoidal, antenna), N, sensorH}
export function pwvSeries(ztd, met, site) {
  const H = site.h - (site.N || 0),
    dh = Number.isFinite(site.sensorH) ? site.h - site.sensorH : 0;
  return ztd
    .map((e) => {
      const m = metAt(met, e.t);
      if (!m || !(m.P > 500) || !Number.isFinite(e.ztd)) return null;
      const P = pressureTo(m.P, m.T, dh, m.RH),
        zhd = saasZhd(P, site.lat, H),
        zwd = e.ztd - zhd,
        k = wvFactor(m.T),
        sP = 0.0022768 * 0.3;
      return {
        t: e.t,
        P,
        T: m.T,
        RH: m.RH,
        ztd: e.ztd,
        zhd,
        zwd,
        pwv: 1000 * k * zwd,
        k,
        s: 1000 * k * sqrt((e.s || 0.005) ** 2 + sP * sP)
      };
    })
    .filter(Boolean);
}
const slope = (L, key, from) => {
  const S = L.filter((x) => x.t >= from);
  if (S.length < 3) return NaN;
  const t0 = S[0].t,
    n = S.length,
    mx = S.reduce((s, x) => s + x.t - t0, 0) / n,
    my = S.reduce((s, x) => s + x[key], 0) / n;
  let a = 0,
    b = 0;
  for (const x of S) {
    a += (x.t - t0 - mx) ** 2;
    b += (x.t - t0 - mx) * (x[key] - my);
  }
  return a > 0 && S[n - 1].t - t0 > 0.6 * (L[L.length - 1].t - from) ? (b / a) * 3600 : NaN;
}; // per hour
// Rain index for the next hours. Each clue gives points and is reported, nothing is hidden in a black box. It is an index, not an official forecast.
export function rainIndex(series, { t = null, H = 100 } = {}) {
  const L = series.filter((x) => t === null || x.t <= t);
  if (L.length < 4) return null;
  const now = L[L.length - 1],
    sat = pwvSurface(now.T, 100),
    fill = now.pwv / sat,
    d1 = slope(L, "pwv", now.t - 3600),
    d3 = slope(L, "pwv", now.t - 3 * 3600),
    d6 = slope(L, "pwv", now.t - 6 * 3600),
    p3 = slope(L, "P", now.t - 3 * 3600) * 3,
    clues = [],
    add = (p, m) => clues.push({ p, ...m });
  add(
    fill > 0.95 ? 3 : fill > 0.8 ? 2 : fill > 0.65 ? 1 : 0,
    M(
      `Sütun doygunluğu %${(100 * fill).toFixed(0)} (su buharı ${now.pwv.toFixed(1)} mm, bu sıcaklıkta doygun sütun ${sat.toFixed(1)} mm)`,
      `Column saturation ${(100 * fill).toFixed(0)} % (water vapour ${now.pwv.toFixed(1)} mm, a saturated column at this temperature ${sat.toFixed(1)} mm)`
    )
  );
  if (Number.isFinite(d3))
    add(
      d3 > 1 ? 2 : d3 > 0.4 ? 1 : d3 < -0.8 ? -1 : 0,
      M(
        `Su buharı son 3 saatte saatte ${d3 >= 0 ? "+" : ""}${d3.toFixed(2)} mm değişti`,
        `Water vapour changed by ${d3 >= 0 ? "+" : ""}${d3.toFixed(2)} mm per hour over 3 hours`
      )
    );
  if (Number.isFinite(p3))
    add(
      p3 < -3 ? 2 : p3 < -1.2 ? 1 : p3 > 1.5 ? -1 : 0,
      M(
        `Basınç 3 saatte ${p3 >= 0 ? "+" : ""}${p3.toFixed(1)} hPa değişti`,
        `Pressure changed by ${p3 >= 0 ? "+" : ""}${p3.toFixed(1)} hPa in 3 hours`
      )
    );
  add(
    now.RH > 92 ? 1 : now.RH < 60 ? -1 : 0,
    M(`Yer bağıl nemi %${now.RH.toFixed(0)}`, `Surface relative humidity ${now.RH.toFixed(0)} %`)
  );
  const score = max(
      0,
      clues.reduce((s, c) => s + c.p, 0)
    ),
    level = score >= 5 ? 3 : score >= 3 ? 2 : score >= 2 ? 1 : 0;
  return {
    t: now.t,
    now,
    sat,
    fill,
    d1,
    d3,
    d6,
    p3,
    clues,
    score,
    level,
    name: [M("düşük", "low"), M("hafif", "slight"), M("orta", "moderate"), M("yüksek", "high")][level],
    zam: zambretti(seaLevel(now.P, now.T, H, now.RH), p3, now.t)
  };
}
// Negretti-Zambra pressure rule for the next half day, kept as a second opinion that ignores water vapour
const ZT = [
  M("Güzel, oturmuş", "Settled fine"),
  M("Güzel hava", "Fine weather"),
  M("Güzelleşiyor", "Becoming fine"),
  M("Güzel, giderek bozuyor", "Fine, becoming less settled"),
  M("Güzel, sağanak olabilir", "Fine, possible showers"),
  M("Oldukça güzel, düzeliyor", "Fairly fine, improving"),
  M("Oldukça güzel, başta sağanak olabilir", "Fairly fine, possible showers early"),
  M("Oldukça güzel, sonra sağanak", "Fairly fine, showery later"),
  M("Başta sağanak, düzeliyor", "Showery early, improving"),
  M("Değişken, düzeliyor", "Changeable, mending"),
  M("Oldukça güzel, sağanak bekleniyor", "Fairly fine, showers likely"),
  M("Kararsız, sonra açıyor", "Rather unsettled, clearing later"),
  M("Kararsız, büyük olasılıkla düzeliyor", "Unsettled, probably improving"),
  M("Sağanak, arada güneş", "Showery, bright intervals"),
  M("Sağanak, giderek bozuyor", "Showery, becoming less settled"),
  M("Değişken, biraz yağmur", "Changeable, some rain"),
  M("Kararsız, arada açık", "Unsettled, short fine intervals"),
  M("Kararsız, sonra yağmur", "Unsettled, rain later"),
  M("Kararsız, ara ara yağmur", "Unsettled, some rain"),
  M("Çok kararsız, bazen açık", "Mostly very unsettled"),
  M("Zaman zaman yağmur, sonra artıyor", "Occasional rain, worsening"),
  M("Zaman zaman yağmur, çok kararsız", "Rain at times, very unsettled"),
  M("Sık aralıklarla yağmur", "Rain at frequent intervals"),
  M("Çok kararsız, yağmur", "Rain, very unsettled"),
  M("Fırtınalı, düzelebilir", "Stormy, may improve"),
  M("Fırtınalı, çok yağmur", "Stormy, much rain")
];
export function zambretti(p0, dp3, t, north = true) {
  const F = "ABDHORUXX",
    S = "ABBBEKNPSWXXZ",
    R = "ABBCFGIJLMQTYYYZ";
  const mo = new Date((t + 315964800) * 1000).getUTCMonth(),
    summer = north ? mo >= 3 && mo <= 8 : mo < 3 || mo > 8;
  let s, i;
  const trend = dp3 <= -1.6 ? -1 : dp3 >= 1.6 ? 1 : 0;
  if (trend < 0) {
    i = Math.round((1050 - p0) / 7.7 - (summer ? 0.3 : 0));
    s = F;
  } else if (trend > 0) {
    i = Math.round((1030 - p0) / 5.4 - (summer ? 1 : 0));
    s = R;
  } else {
    i = Math.round((1031 - p0) / 5.4);
    s = S;
  }
  const c = s[min(s.length - 1, max(0, i))];
  return { letter: c, text: ZT[c.charCodeAt(0) - 65], p0, trend };
}
// How well did the index do? Needs the rain record of the weather file (RI, tenths of a millimetre)
export function verifyRain(series, met, { hours = 3, step = 3600, H = 100 } = {}) {
  const R = met.ep.filter((e) => Number.isFinite(e.RI));
  if (!R.length) return null;
  const out = [];
  const t0 = series[0].t + 3 * 3600,
    t1 = series[series.length - 1].t;
  for (let t = Math.ceil(t0 / step) * step; t <= t1; t += step) {
    const x = rainIndex(series, { t, H });
    if (!x) continue;
    const w = R.filter((e) => e.t > t && e.t <= t + hours * 3600);
    if (!w.length || w[w.length - 1].t < t + 0.8 * hours * 3600) continue;
    out.push({ t, level: x.level, score: x.score, rain: w.reduce((s, e) => s + e.RI, 0) / 10 });
  }
  const total = R.reduce((s, e) => s + e.RI, 0) / 10;
  return {
    rows: out,
    total,
    hit: out.filter((o) => o.level >= 2 && o.rain > 0).length,
    miss: out.filter((o) => o.level < 2 && o.rain > 0).length,
    alarm: out.filter((o) => o.level >= 2 && !(o.rain > 0)).length,
    quiet: out.filter((o) => o.level < 2 && !(o.rain > 0)).length
  };
}
