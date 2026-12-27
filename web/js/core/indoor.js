// Geodazi core — closed spaces: coordinates carried from GNSS points into a building with whatever is at hand (total station, theodolite, tape or laser, phone compass and clinometer), in plan and in height.
import { planeNetwork, levelNetwork, arcCut, azimuth, dist2, wrap, pos } from "./adjust.js";
import { fail } from "./msg.js";
const G = Math.PI / 200,
  D = Math.PI / 180,
  CC = Math.PI / 2e6,
  R0 = 6373394,
  fin = Number.isFinite; // R0: mean Earth radius used for Türkiye
// what each instrument can do: directions and zenith angles in rad, distances a + b·S (m), height of instrument and target (m)
export const TOOLS = {
  total: { hz: 10 * CC, z: 10 * CC, a: 0.003, b: 2e-6, h: 0.002 },
  theo: { hz: 30 * CC, z: 40 * CC, a: 0.005, b: 1e-4, h: 0.003 },
  tape: { a: 0.005, b: 5e-4, h: 0.005 },
  rough: { az: 3 * D, z: 0.5 * D, a: 0.02, b: 2e-3, h: 0.02 }
};
export const gridScale = (e, H) =>
  e > 1e5 && e < 9e5 ? (1 - (H || 0) / R0) * (1 + (e - 500000) ** 2 / (2 * R0 * R0)) : 1; // ground distance to the TM plane (3° zone, scale 1 on the central meridian)
const curve = (d, k = 0.13) => ((1 - k) * d * d) / (2 * R0);
// rows: {at, to, hz, z, s, i, t, set, flat} angles in rad; known: [{name, e, n, H}]
export function indoor({ known, rows, tool = "total", sigma = {} }, o = {}) {
  const S = { ...TOOLS[tool], ...sigma },
    K = known.filter((p) => p.name && fin(p.e) && fin(p.n));
  if (!K.length) fail("En az bir bilinen nokta gerekir.", "At least one known point is needed.");
  const e0 = K.reduce((s, p) => s + p.e, 0) / K.length,
    H = K.filter((p) => fin(p.H)),
    H0 = H.length ? H.reduce((s, p) => s + p.H, 0) / H.length : 0,
    m = o.scale === false ? 1 : gridScale(e0, H0),
    obs = [],
    red = [];
  if (!rows.length) fail("Henüz ölçü yok.", "There are no observations yet.");
  rows.forEach((r, k) => {
    if (!r.at || !r.to)
      fail(`${k + 1}. satırda durulan ya da bakılan nokta eksik.`, `Row ${k + 1}: station or target is missing.`);
    if (r.at === r.to)
      fail(`${k + 1}. satırda durulan ve bakılan nokta aynı.`, `Row ${k + 1}: station and target are the same.`);
    if (fin(r.z) && (r.z <= 0.02 || r.z >= Math.PI - 0.02))
      fail(
        `${k + 1}. satırda düşey açı başucuna çok yakın. Başucu açısı yatayda 100 grad (90°) olmalı.`,
        `Row ${k + 1}: the vertical angle is too close to the zenith. A zenith angle is 100 gon (90°) for a horizontal sight.`
      );
    const flat = fin(r.s) ? (fin(r.z) && !r.flat ? r.s * Math.sin(r.z) : r.s) : NaN,
      d = flat * m,
      q = { k, at: r.at, to: r.to, flat, d, s: r.s, z: r.z, hz: r.hz, i: r.i, t: r.t };
    red.push(q);
    if (fin(r.hz))
      obs.push(
        tool === "rough"
          ? { type: "az", at: r.at, to: r.to, v: pos(r.hz + (o.decl || 0) - (o.conv || 0)), sigma: S.az, k }
          : {
              type: "dir",
              at: r.at,
              to: r.to,
              set: r.set || "1",
              v: pos(r.hz),
              sigma: Math.hypot(S.hz, fin(flat) ? 0.001 / Math.max(1, flat) : 0),
              k
            }
      );
    if (fin(d)) obs.push({ type: "dist", at: r.at, to: r.to, v: d, sigma: S.a + S.b * r.s, k });
  });
  const P = K.map((p) => ({ name: p.name, e: p.e, n: p.n, fixed: true }));
  for (const h of o.approx || []) if (!P.some((q) => q.name === h.name)) P.push({ ...h });
  const names = [...new Set(obs.flatMap((q) => [q.at, q.to]))],
    fresh = names.filter((n) => !P.some((p) => p.name === n && p.fixed));
  if (!fresh.length)
    fail("Yeni nokta yok: bütün noktalar zaten biliniyor.", "There is no new point: all points are known already.");
  const one = K.filter((p) => names.includes(p.name)).length;
  if (!one)
    fail(
      "Ölçülerin hiçbiri bilinen bir noktaya bağlanmıyor. Nokta adlarını kontrol et.",
      "None of the observations is tied to a known point. Check the point names."
    );
  // a direction set that sees a single point carries no information; count what is really left over
  const net = planeNetwork({ points: P, obs }, { alpha: o.alpha || 0.01, scale: "max" }),
    at = new Map(net.points.map((p) => [p.name, p])),
    hs = [];
  for (const q of red) {
    if (!fin(q.z)) continue;
    const a = at.get(q.at),
      b = at.get(q.to);
    if (!a || !b) continue;
    const D2 = dist2(a, b) / m,
      use = fin(q.flat) ? q.flat : D2,
      i = q.i || 0,
      t = q.t || 0,
      dh = use / Math.tan(q.z) + i - t + curve(use),
      sz = Math.sin(q.z),
      sd = fin(q.s)
        ? (S.a + S.b * q.s) * Math.abs(Math.cos(q.z))
        : Math.hypot(a.sP || 0, b.sP || 0) / Math.abs(Math.tan(q.z)),
      s = Math.hypot(sd, (use * S.z) / (sz * sz), S.h, S.h);
    q.dh = dh;
    q.sh = s;
    hs.push({ from: q.at, to: q.to, dh, sigma: s * 1000, id: `${q.at}–${q.to}` });
  }
  for (const e of o.heights || [])
    hs.push({ from: e.from, to: e.to, dh: e.dh, sigma: (e.sigma || 0.005) * 1000, id: `${e.from}–${e.to}` });
  let lev = null;
  if (hs.length && H.length) {
    const use = hs.filter((x) => x.from && x.to);
    try {
      lev = levelNetwork(
        { points: H.map((p) => ({ name: p.name, H: p.H, fixed: true })), obs: use },
        { alpha: o.alpha || 0.01, scale: "max" }
      );
    } catch {
      /* heights that hang on nothing known are left out below */ const link = new Set(H.map((p) => p.name));
      for (let go = true; go;) {
        go = false;
        for (const x of use)
          if (link.has(x.from) !== link.has(x.to)) {
            link.add(x.from);
            link.add(x.to);
            go = true;
          }
      }
      const L = use.filter((x) => link.has(x.from));
      if (L.length)
        lev = levelNetwork(
          { points: H.map((p) => ({ name: p.name, H: p.H, fixed: true })), obs: L },
          { alpha: o.alpha || 0.01, scale: "max" }
        );
    }
  }
  const hz = new Map((lev?.points || []).map((p) => [p.name, p])),
    cnt = (n) => obs.filter((q) => q.at === n || q.to === n),
    pts = net.points.map((p) => {
      const h = hz.get(p.name),
        L = net.obs.filter((q) => q.at === p.name || q.to === p.name),
        red2 = L.reduce((s, q) => s + q.r, 0);
      return {
        name: p.name,
        known: p.fixed,
        e: p.e,
        n: p.n,
        H: h ? h.H : (K.find((x) => x.name === p.name)?.H ?? NaN),
        sE: p.sE,
        sN: p.sN,
        sP: p.sP,
        sH: h ? h.s : NaN,
        ell: p.ell,
        how: p.approx,
        checked: p.fixed || (red2 > 0.3 && cnt(p.name).length > 2)
      };
    });
  return { tool, S, scale: m, red, net, lev, points: pts, f: net.f ?? 0, decl: o.decl || 0, conv: o.conv || 0 };
}
// ---- tape or laser only: every new point from two or three distances; the side says which of the two crossings is meant
export function tapeRows(L, known) {
  const K = new Map(known.map((p) => [p.name, p])),
    rows = [],
    approx = [],
    heights = [];
  for (const r of L) {
    if (!r.to) continue;
    const a = K.get(r.a),
      b = K.get(r.b);
    if (!a || !b)
      fail(
        `${r.to}: iki ölçünün başladığı noktalar bilinmeli (${r.a || "?"}, ${r.b || "?"}).`,
        `${r.to}: both distances must start at known points (${r.a || "?"}, ${r.b || "?"}).`
      );
    const m = gridScale(a.e, a.H),
      c = arcCut(a, r.da * m, b, r.db * m);
    if (!c)
      fail(
        `${r.to}: ${r.a} ve ${r.b} noktalarından ölçülen uzunluklar birbirine yetişmiyor. Bir ölçü hatalı ya da üç nokta neredeyse aynı doğrultuda; yandan gören bir nokta seç.`,
        `${r.to}: the distances from ${r.a} and ${r.b} do not meet. One of them is wrong, or the three points lie almost on one line; choose a point that sees it from the side.`
      );
    const t = azimuth(a, b),
      left = c.find((q) => Math.sin(azimuth(a, q) - t) < 0) || c[0],
      right = c.find((q) => q !== left) || left,
      p = r.side === "R" ? right : left;
    rows.push({ at: r.a, to: r.to, s: r.da, flat: true }, { at: r.b, to: r.to, s: r.db, flat: true });
    if (r.c && fin(r.dc)) rows.push({ at: r.c, to: r.to, s: r.dc, flat: true });
    if (r.d && fin(r.dd)) rows.push({ at: r.d, to: r.to, s: r.dd, flat: true });
    approx.push({ name: r.to, e: p.e, n: p.n });
    if (fin(r.dh)) heights.push({ from: r.a, to: r.to, dh: r.dh, sigma: 0.005 });
    K.set(r.to, { name: r.to, e: p.e, n: p.n, H: fin(r.dh) && fin(a.H) ? a.H + r.dh : NaN });
  }
  return { rows, approx, heights };
}
// ---- the robot's own frame: x from the origin towards the axis point, y to the left, z up
export function localFrame(points, origin, axis) {
  const o = points.find((p) => p.name === origin),
    a = points.find((p) => p.name === axis);
  if (!o || !a || o === a) return null;
  const t = azimuth(o, a),
    s = Math.sin(t),
    c = Math.cos(t);
  return {
    origin,
    axis,
    az: t,
    points: points.map((p) => {
      const e = p.e - o.e,
        n = p.n - o.n;
      return { name: p.name, x: e * s + n * c, y: -e * c + n * s, z: p.H - o.H };
    })
  };
}
// ---- marker boards measured at their left and right edge (names M7L and M7R): centre, width and the direction the board faces
export function markers(points) {
  const L = [],
    by = new Map(points.map((p) => [p.name.toUpperCase(), p]));
  for (const p of points) {
    const m = p.name.match(/^(.*?)[-_ ]?(L|SOL)$/i);
    if (!m || !m[1]) continue;
    const r =
      by.get((m[1] + "R").toUpperCase()) ||
      by.get((m[1] + "-R").toUpperCase()) ||
      by.get((m[1] + "_R").toUpperCase()) ||
      by.get((m[1] + " SAĞ").toUpperCase()) ||
      by.get((m[1] + "SAĞ").toUpperCase());
    if (!r) continue;
    const w = dist2(p, r);
    L.push({
      id: m[1],
      e: (p.e + r.e) / 2,
      n: (p.n + r.n) / 2,
      H: (p.H + r.H) / 2,
      width: w,
      face: pos(azimuth(p, r) + Math.PI / 2),
      sFace: Math.hypot(p.sP || 0, r.sP || 0) / Math.SQRT2 / Math.max(0.02, w)
    });
  }
  return L;
}
// ---- small tasks by hand
export const trigHeight = ({ s, d, z, i = 0, t = 0, k = 0.13 }) => {
  const D2 = fin(d) ? d : s * Math.sin(z);
  return { d: D2, dh: D2 / Math.tan(z) + i - t + curve(D2, k), curve: curve(D2, k) };
};
export const reciprocal = ({ s, zAB, zBA, iA = 0, tB = 0, iB = 0, tA = 0 }) => {
  const f = (s * (Math.cos(zAB) - Math.cos(zBA))) / 2 + (iA - tB - (iB - tA)) / 2,
    dA = s * Math.cos(zAB) + iA - tB,
    dB = s * Math.cos(zBA) + iB - tA,
    d = s * Math.sin((zAB + Math.PI - zBA) / 2),
    rad = Math.PI - (zAB + zBA);
  return { dh: f, dA, dB, w: dA + dB, k: d > 0 ? 1 + (rad * R0) / d : NaN };
}; // refraction coefficient only means something over long sights
export function tower({ b, zFoot1, z1, z2, i1 = 0, i2 = 0 }) {
  /* a point that cannot be reached, from two stations in one vertical plane with it; b: distance between them, station 2 nearer */ const c1 =
      1 / Math.tan(z1),
    c2 = 1 / Math.tan(z2);
  if (Math.abs(c2 - c1) < 1e-6) return null;
  const d2 = (b * c1 + (i1 - i2)) / (c2 - c1),
    H = d2 * c2 + i2;
  void zFoot1;
  return { d1: d2 + b, d2, H };
}
export const sineRule = ({ b, al, be }) => {
  const g = Math.PI - al - be;
  return g > 0.01 ? { g, a: (b * Math.sin(al)) / Math.sin(g), c: (b * Math.sin(be)) / Math.sin(g) } : null;
}; // base b between A and B, angles there: distances BP and AP
export const units = { G, D, CC };
export { wrap };
