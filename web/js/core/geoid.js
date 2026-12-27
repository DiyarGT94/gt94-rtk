// Geodazi core — local GNSS/levelling geoid (N = h - H): polynomial surface with coefficient tests, multiquadric, inverse distance, kriging;
// optional remove-restore with a global model; leave-one-out check for every method, so methods are compared on points they have not seen.
import { zeros, mul, invSym, inv } from "./mat.js";
import { tInv } from "./stats.js";
import { fail } from "./msg.js";
const TERMS = [
    [0, 0],
    [1, 0],
    [0, 1],
    [2, 0],
    [1, 1],
    [0, 2],
    [3, 0],
    [2, 1],
    [1, 2],
    [0, 3]
  ],
  COUNT = { 0: 1, 1: 3, 2: 6, 3: 10 }; // powers of dY (east) and dX (north), km; order of the regulation: A0, A1 Y, A2 X, A3 Y², A4 YX, A5 X²
export const termName = (t) => {
  const p = ([a, b]) => (a ? "ΔY" + (a > 1 ? "²³"[a - 2] : "") : "") + (b ? "ΔX" + (b > 1 ? "²³"[b - 2] : "") : "");
  return p(TERMS[t]) || "1";
};
const centre = (P) => ({ e: P.reduce((s, p) => s + p.e, 0) / P.length, n: P.reduce((s, p) => s + p.n, 0) / P.length }),
  row = (T, c, e, n) => {
    const y = (e - c.e) / 1000,
      x = (n - c.n) / 1000;
    return T.map((t) => y ** TERMS[t][0] * x ** TERMS[t][1]);
  };
function fitTerms(P, T, c) {
  const u = T.length,
    n = P.length,
    N = zeros(u),
    b = new Float64Array(u),
    A = P.map((p) => row(T, c, p.e, p.n));
  P.forEach((p, k) => {
    const w = p.w || 1;
    for (let i = 0; i < u; i++) {
      b[i] += w * A[k][i] * p.y;
      for (let j = 0; j < u; j++) N[i * u + j] += w * A[k][i] * A[k][j];
    }
  });
  const Q = invSym(N, u);
  if (!Q) return null;
  const a = mul(Q, u, u, b, 1),
    v = P.map((p, k) => A[k].reduce((s, q, i) => s + q * a[i], 0) - p.y),
    f = n - u,
    vv = v.reduce((s, q, k) => s + (P[k].w || 1) * q * q, 0),
    m0 = f > 0 ? Math.sqrt(vv / f) : NaN;
  return { T, a, Q, v, f, vv, m0, A, N, b };
}
// Polynomial: all terms first, then the least significant term is dropped while its |t| is below the limit (the constant always stays)
export function polynomial(P, { degree = 2, alpha = 0.05, prune = true, c = centre(P) } = {}) {
  let T = TERMS.map((_, i) => i).slice(0, COUNT[degree]);
  while (T.length >= P.length) {
    const d = Math.max(...T.map((t) => TERMS[t][0] + TERMS[t][1]));
    T = T.filter((t) => TERMS[t][0] + TERMS[t][1] < d);
  }
  const full = fitTerms(P, T, c);
  if (!full)
    fail(
      "Dayanak noktaları bu yüzey için uygun dağılmamış (bir doğru üzerinde).",
      "The benchmarks do not support this surface (they lie on a line)."
    );
  let S = full;
  const dropped = [],
    steps = [];
  const test = (F) =>
    F.T.map((t, i) => ({
      t,
      name: termName(t),
      a: F.a[i],
      s: F.m0 * Math.sqrt(F.Q[i * F.T.length + i]),
      q: Math.abs(F.a[i]) / (F.m0 * Math.sqrt(F.Q[i * F.T.length + i]))
    }));
  const table = test(full),
    lim0 = full.f > 0 ? tInv(1 - alpha / 2, full.f) : NaN;
  if (prune)
    while (S.f > 0 && S.T.length > 1) {
      const q = test(S),
        lim = tInv(1 - alpha / 2, S.f),
        w = q.filter((x) => x.t !== 0).sort((x, y) => x.q - y.q)[0];
      if (!w || w.q >= lim) break;
      dropped.push({ ...w, lim });
      steps.push(S.m0);
      const F = fitTerms(
        P,
        S.T.filter((t) => t !== w.t),
        c
      );
      if (!F) break;
      S = F;
    }
  const u = S.T.length,
    at = (e, n) => {
      const r = row(S.T, c, e, n);
      let z = 0,
        q = 0;
      for (let i = 0; i < u; i++) {
        z += r[i] * S.a[i];
        for (let j = 0; j < u; j++) q += r[i] * S.Q[i * u + j] * r[j];
      }
      return { N: z, s: S.m0 * Math.sqrt(q) };
    };
  return {
    method: "poly",
    degree,
    c,
    terms: test(S),
    full: {
      terms: table,
      m0: full.m0,
      f: full.f,
      lim: lim0,
      A: full.A,
      N: full.N,
      Q: full.Q,
      b: full.b,
      u: full.T.length
    },
    dropped,
    v: S.v,
    m0: S.m0,
    f: S.f,
    vv: S.vv,
    lim: S.f > 0 ? tInv(1 - alpha / 2, S.f) : NaN,
    at,
    u
  };
}
// Multiquadric (Hardy) on the residuals of a trend, passes through every benchmark as article 43 (1) g asks
export function multiquadric(P, { trend = 1, delta = 0, c = centre(P) } = {}) {
  const T = polynomial(P, { degree: P.length > 3 ? trend : 0, prune: false, c }),
    n = P.length,
    K = zeros(n);
  let d2 = delta * delta;
  if (!delta) {
    let s = 0,
      k = 0;
    for (let i = 0; i < n; i++) {
      let m = Infinity;
      for (let j = 0; j < n; j++) if (j !== i) m = Math.min(m, Math.hypot(P[i].e - P[j].e, P[i].n - P[j].n));
      s += m;
      k++;
    }
    d2 = ((0.6 * s) / k) ** 2;
  }
  const kf = (a, b) => Math.sqrt((a.e - b.e) ** 2 + (a.n - b.n) ** 2 + d2);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) K[i * n + j] = kf(P[i], P[j]);
  const I = inv(K, n);
  if (!I) fail("Aynı koordinatta iki dayanak noktası var.", "Two benchmarks have the same coordinates.");
  const w = mul(
    I,
    n,
    n,
    Float64Array.from(P, (p) => p.y - T.at(p.e, p.n).N),
    1
  );
  return {
    method: "mq",
    delta: Math.sqrt(d2),
    trend: T,
    at: (e, nn) => {
      let z = T.at(e, nn).N;
      const q = { e, n: nn };
      for (let i = 0; i < n; i++) z += w[i] * kf(q, P[i]);
      return { N: z, s: NaN };
    }
  };
}
export function idw(P, { power = 2, trend = 0, c = centre(P) } = {}) {
  const T = polynomial(P, { degree: P.length > 3 ? trend : 0, prune: false, c }),
    r = P.map((p) => p.y - T.at(p.e, p.n).N);
  return {
    method: "idw",
    power,
    trend: T,
    at: (e, n) => {
      let s = 0,
        w = 0;
      for (let i = 0; i < P.length; i++) {
        const d = Math.hypot(P[i].e - e, P[i].n - n);
        if (d < 1e-3) return { N: T.at(e, n).N + r[i], s: NaN };
        const q = d ** -power;
        s += q * r[i];
        w += q;
      }
      return { N: T.at(e, n).N + s / w, s: NaN };
    }
  };
}
// Ordinary kriging of the detrended values, exponential covariance; range from the point spacing, sill and nugget from the leave-one-out error
export function kriging(P, { trend = 1, range = 0, nugget = 0.1, c = centre(P) } = {}) {
  const T = polynomial(P, { degree: P.length > 4 ? trend : 0, prune: true, c }),
    n = P.length,
    r = P.map((p) => p.y - T.at(p.e, p.n).N),
    v0 = Math.max(1e-10, r.reduce((s, q) => s + q * q, 0) / Math.max(1, n - T.u));
  let L = range;
  if (!L) {
    let s = 0;
    for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) s += Math.hypot(P[i].e - P[j].e, P[i].n - P[j].n);
    L = s / ((n * (n - 1)) / 2) / 2;
  }
  const cov = (d) => v0 * (1 - nugget) * Math.exp(-d / L),
    w = n + 1,
    K = zeros(w);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) K[i * w + j] = (i === j ? v0 : cov(Math.hypot(P[i].e - P[j].e, P[i].n - P[j].n))) / v0;
    K[i * w + n] = K[n * w + i] = 1;
  }
  const I = inv(K, w);
  if (!I) fail("Kriging sistemi çözülemedi.", "The kriging system has no solution.");
  return {
    method: "krig",
    range: L,
    nugget,
    sill: v0,
    trend: T,
    at: (e, nn) => {
      const k = new Float64Array(w);
      for (let i = 0; i < n; i++) k[i] = cov(Math.hypot(P[i].e - e, P[i].n - nn)) / v0;
      k[n] = 1;
      const l = mul(I, w, w, k, 1);
      let z = 0,
        s = 1;
      for (let i = 0; i < n; i++) {
        z += l[i] * r[i];
        s -= l[i] * k[i];
      }
      s -= l[n];
      return { N: T.at(e, nn).N + z, s: Math.sqrt(Math.max(0, s) * v0) };
    }
  };
}
const BUILD = { poly: polynomial, mq: multiquadric, idw, krig: kriging };
// points: [{name, e, n, h, H | N, use: "ctrl"|"test"|"off"}]; global: (point) => N of a global model, removed before and restored after
export function geoidModel(points, opt = {}) {
  const val = points.map((p) => ({ ...p, N: Number.isFinite(p.h) && Number.isFinite(p.H) ? p.h - p.H : p.N })),
    g = opt.global ? (p) => opt.global(p) : () => 0,
    C = val.filter((p) => (p.use || "ctrl") === "ctrl" && Number.isFinite(p.N)).map((p) => ({ ...p, y: p.N - g(p) }));
  if (C.length < 3) fail("En az üç dayanak noktası gerekli.", "At least three benchmarks are needed.");
  const method = opt.method || "poly",
    make = (L) => BUILD[method](L, opt),
    m = make(C),
    at = (e, n) => {
      const q = m.at(e, n);
      return { N: q.N + g({ e, n }), s: q.s };
    };
  const ctrl = C.map((p) => {
      const q = at(p.e, p.n);
      return { name: p.name, e: p.e, n: p.n, h: p.h, H: p.H, N: p.N, model: q.N, v: q.N - p.N, s: q.s };
    }),
    loo =
      C.length > 4
        ? C.map((p, i) => {
            try {
              const k = make(C.filter((_, j) => j !== i));
              return { name: p.name, d: k.at(p.e, p.n).N + g(p) - p.N };
            } catch {
              return { name: p.name, d: NaN };
            }
          })
        : [],
    tests = val
      .filter((p) => p.use === "test" && Number.isFinite(p.N))
      .map((p) => {
        const q = at(p.e, p.n);
        return { name: p.name, e: p.e, n: p.n, h: p.h, H: p.H, N: p.N, model: q.N, d: q.N - p.N, s: q.s };
      }),
    rms = (L) => {
      const q = L.filter((x) => Number.isFinite(x));
      return q.length ? Math.sqrt(q.reduce((s, x) => s + x * x, 0) / q.length) : NaN;
    };
  // compatibility of the benchmarks (article 43 f): studentised residual of a plane or of the chosen surface
  const base = method === "poly" ? m : polynomial(C, { degree: C.length > 11 ? 2 : 1 }),
    tst = polynomial(C, { degree: C.length > 11 ? Math.max(1, opt.degree ?? 2) : 1, prune: false }),
    nC = C.length; // a gross error inflates m0 and would make every slope look insignificant, so the test uses the unpruned surface
  if (tst.f > 1)
    ctrl.forEach((p, i) => {
      const s = tst.at(p.e, p.n).s / tst.m0,
        red = Math.max(1e-9, 1 - s * s),
        v = tst.v[i],
        m2 = Math.max(0, tst.vv - (v * v) / red) / (tst.f - 1);
      p.t = Math.abs(v) / Math.sqrt(m2 * red);
      p.lim = tInv(1 - 0.025 / nC, tst.f - 1);
      p.bad = p.t > p.lim;
    });
  const hull = convexHull(C),
    area = Math.abs(polyArea(hull)) / 1e6,
    need = area <= 20 ? 6 : 6 + Math.ceil((area - 20) / 15);
  return {
    kind: "geoid",
    method,
    model: m,
    at,
    ctrl,
    loo,
    tests,
    rmsLoo: rms(loo.map((x) => x.d)),
    rmsTest: rms(tests.map((x) => x.d)),
    m0: base.m0,
    area,
    need,
    hull,
    limits: { density: C.length >= need, m0: !(base.m0 > 0.05) },
    inside: (e, n) => inPoly(hull, e, n)
  };
}
export const compareMethods = (points, opt = {}) =>
  ["poly", "mq", "krig", "idw"].map((method) => {
    try {
      const r = geoidModel(points, { ...opt, method });
      return { method, loo: r.rmsLoo, test: r.rmsTest, r };
    } catch (e) {
      return { method, error: e.msg || { tr: e.message, en: e.message } };
    }
  });
export function geoidGrid(r, { step, pad = 0.05, clip = false } = {}) {
  const E = r.hull.map((p) => p.e),
    N = r.hull.map((p) => p.n),
    e0 = Math.min(...E),
    e1 = Math.max(...E),
    n0 = Math.min(...N),
    n1 = Math.max(...N),
    px = (e1 - e0) * pad,
    py = (n1 - n0) * pad,
    s = step || Math.max(e1 - e0, n1 - n0) / 40,
    nx = Math.max(2, Math.ceil((e1 - e0 + 2 * px) / s) + 1),
    ny = Math.max(2, Math.ceil((n1 - n0 + 2 * py) / s) + 1),
    z = new Float64Array(nx * ny);
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const e = e0 - px + i * s,
        n = n0 - py + j * s;
      z[j * nx + i] = clip && !r.inside(e, n) ? NaN : r.at(e, n).N;
    }
  return { e0: e0 - px, n0: n0 - py, step: s, nx, ny, z };
}
export function convexHull(P) {
  const L = P.map((p) => ({ e: p.e, n: p.n })).sort((a, b) => a.e - b.e || a.n - b.n),
    x = (o, a, b) => (a.e - o.e) * (b.n - o.n) - (a.n - o.n) * (b.e - o.e),
    half = (Q) => {
      const H = [];
      for (const p of Q) {
        while (H.length > 1 && x(H[H.length - 2], H[H.length - 1], p) <= 0) H.pop();
        H.push(p);
      }
      H.pop();
      return H;
    };
  return half(L).concat(half(L.slice().reverse()));
}
export const polyArea = (P) =>
  P.reduce((s, p, i) => {
    const q = P[(i + 1) % P.length];
    return s + p.e * q.n - q.e * p.n;
  }, 0) / 2;
export const inPoly = (P, e, n) => {
  let c = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++)
    if (P[i].n > n !== P[j].n > n && e < ((P[j].e - P[i].e) * (n - P[i].n)) / (P[j].n - P[i].n) + P[i].e) c = !c;
  return c;
};
