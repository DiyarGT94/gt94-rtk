// Geodazi core — least-squares adjustment (Gauss-Markov) of geodetic networks.
// Every observation block is linearised as  l + v = A x  with l = observed - approximate and cofactor matrix Q (a priori, unit variance 1).
// One solver serves GNSS baselines, levelling and terrestrial networks, so the tests and the reliability figures mean the same everywhere.
import { zeros, mul, invSym, inv, eigSym } from "./mat.js";
import { chi2Inv, chi2Cdf, normInv, tauInv } from "./stats.js";
import { ecef2geo, enuMat, covEnu, ecef2enu, errEllipse, tm3 } from "./geo.js";
import { R2CC } from "./const.js";
import { M, fail } from "./msg.js";

const TAU = 2 * Math.PI;
export const wrap = (a) => {
  a %= TAU;
  if (a > Math.PI) a -= TAU;
  else if (a <= -Math.PI) a += TAU;
  return a;
};
export const pos = (a) => ((a % TAU) + TAU) % TAU;

// blocks: [{ix: [unknown numbers], A: rows as arrays, l: [..], Q: Float64Array m*m or sigma array, ...}]
export function lsq(blocks, nu, opt = {}) {
  const alpha = opt.alpha ?? 0.05,
    power = opt.power ?? 0.8,
    N = zeros(nu),
    u = new Float64Array(nu);
  let n = 0;
  for (const b of blocks) {
    const m = b.l.length,
      k = b.ix.length;
    n += m;
    if (!b.P) {
      if (!b.Q || b.Q.length !== m * m) {
        const s = b.s,
          Q = zeros(m);
        for (let i = 0; i < m; i++) Q[i * m + i] = s[i] * s[i];
        b.Q = Q;
      }
      b.P = m === 1 ? Float64Array.of(1 / b.Q[0]) : invSym(b.Q, m);
      if (!b.P)
        fail(
          "Ölçülerin kovaryans matrisi tekil: " + (b.name || ""),
          "Singular covariance matrix of the observations: " + (b.name || "")
        );
    }
    const PA = zeros(m, k),
      Pl = new Float64Array(m);
    for (let i = 0; i < m; i++)
      for (let r = 0; r < m; r++) {
        const p = b.P[i * m + r];
        if (!p) continue;
        Pl[i] += p * b.l[r];
        for (let c = 0; c < k; c++) PA[i * k + c] += p * b.A[r][c];
      }
    for (let i = 0; i < m; i++)
      for (let c = 0; c < k; c++) {
        const a = b.A[i][c];
        if (!a) continue;
        u[b.ix[c]] += a * Pl[i];
        const row = b.ix[c] * nu;
        for (let d = 0; d < k; d++) N[row + b.ix[d]] += a * PA[i * k + d];
      }
  }
  let Qx,
    defect = 0;
  if (opt.G) {
    // free network: minimum norm of the datum points, bordered normal equations
    const g = opt.G.length,
      w = nu + g,
      B = zeros(w);
    let big = 0;
    for (let i = 0; i < nu; i++) big = Math.max(big, N[i * nu + i]);
    defect = g;
    for (let i = 0; i < nu; i++) {
      for (let j = 0; j < nu; j++) B[i * w + j] = N[i * nu + j];
    }
    opt.G.forEach((r, j) => {
      let s = 0;
      for (const v of r) s += v * v;
      s = Math.sqrt(s) || 1;
      for (let i = 0; i < nu; i++) B[i * w + nu + j] = B[(nu + j) * w + i] = (r[i] / s) * Math.sqrt(big);
    });
    const I = inv(B, w);
    if (!I)
      fail(
        "Serbest ağ çözülemedi: ölçüler noktaları birbirine bağlamıyor.",
        "The free network has no solution: the observations do not connect the points."
      );
    Qx = zeros(nu);
    for (let i = 0; i < nu; i++) for (let j = 0; j < nu; j++) Qx[i * nu + j] = I[i * w + j];
  } else {
    Qx = nu ? invSym(N, nu) : zeros(0);
    if (!Qx) {
      const e = eigSym(N, nu);
      let d = 0;
      for (const v of e.w) if (v < 1e-11 * e.w[0]) d++;
      fail(
        `Normal denklemler çözülemedi (datum eksiği ${Math.max(1, d)}). Sabit nokta ekle, ya da ağa bağlı olmayan noktayı çıkar.`,
        `The normal equations are singular (datum defect ${Math.max(1, d)}). Hold a point fixed, or remove points that are not tied to the network.`
      );
    }
  }
  const x = mul(Qx, nu, nu, u, 1),
    dof = n - nu + defect;
  let vtpv = 0;
  const alpha0 = opt.alpha0 ?? 1 - (1 - alpha) ** (1 / Math.max(1, n)),
    d0 = normInv(1 - alpha0 / 2) + normInv(power),
    kN = normInv(1 - alpha0 / 2),
    kT = dof > 1 ? tauInv(1 - alpha0 / 2, dof) : NaN;
  for (const b of blocks) {
    const m = b.l.length,
      k = b.ix.length,
      v = (b.v = new Float64Array(m));
    for (let i = 0; i < m; i++) {
      let s = -b.l[i];
      for (let c = 0; c < k; c++) s += b.A[i][c] * x[b.ix[c]];
      v[i] = s;
    }
    const Pv = new Float64Array(m);
    for (let i = 0; i < m; i++) for (let r = 0; r < m; r++) Pv[i] += b.P[i * m + r] * v[r];
    for (let i = 0; i < m; i++) vtpv += v[i] * Pv[i];
    const QA = zeros(k, m);
    for (let c = 0; c < k; c++)
      for (let i = 0; i < m; i++) {
        let s = 0;
        for (let d = 0; d < k; d++) s += Qx[b.ix[c] * nu + b.ix[d]] * b.A[i][d];
        QA[c * m + i] = s;
      }
    const Ql = zeros(m),
      Qv = zeros(m);
    for (let i = 0; i < m; i++)
      for (let r = 0; r < m; r++) {
        let s = 0;
        for (let c = 0; c < k; c++) s += b.A[i][c] * QA[c * m + r];
        Ql[i * m + r] = s;
        Qv[i * m + r] = b.Q[i * m + r] - s;
      }
    const PQv = mul(b.P, m, m, Qv, m),
      PQP = mul(PQv, m, m, b.P, m);
    b.Ql = Ql;
    b.Qv = Qv;
    b.r = [];
    b.w = [];
    b.mdb = [];
    b.Pv = Pv;
    for (let i = 0; i < m; i++) {
      let r = 0;
      for (let j = 0; j < m; j++) r += Qv[i * m + j] * b.P[j * m + i];
      b.r.push(Math.min(1, Math.max(0, r)));
      const q = PQP[i * m + i];
      const ok = r > 1e-6 && q > 0;
      b.w.push(ok ? Pv[i] / Math.sqrt(q) : 0);
      b.mdb.push(ok ? d0 / Math.sqrt(q) : Infinity);
    }
  }
  const s0 = dof > 0 ? Math.sqrt(vtpv / dof) : NaN,
    lo = dof > 0 ? chi2Inv(alpha / 2, dof) / dof : NaN,
    hi = dof > 0 ? chi2Inv(1 - alpha / 2, dof) / dof : NaN;
  // external reliability: what an error just below the detection limit does to the unknowns
  for (const b of blocks) {
    const m = b.l.length,
      k = b.ix.length;
    b.ext = b.mdb.map((g, i) => {
      if (!Number.isFinite(g)) return Infinity;
      let best = 0;
      const h = new Float64Array(nu);
      for (let c = 0; c < k; c++) {
        let s = 0;
        for (let r = 0; r < m; r++) s += b.A[r][c] * b.P[r * m + i];
        if (s) for (let j = 0; j < nu; j++) h[j] += Qx[j * nu + b.ix[c]] * s;
      }
      for (const grp of opt.groups || []) {
        let q = 0;
        for (const j of grp) q += (h[j] * g) ** 2;
        best = Math.max(best, Math.sqrt(q));
      }
      return best;
    });
    b.tau = b.w.map((w) => (dof > 1 && s0 > 0 ? w / s0 : NaN));
  }
  let worst = null;
  for (const b of blocks)
    b.w.forEach((w, i) => {
      if (b.r[i] < 1e-4) return;
      const t = Math.abs(opt.known === false && s0 > 0 ? w / s0 : w);
      if (!worst || t > worst.t) worst = { t, b, i };
    });
  const lim = opt.known === false ? kT : kN;
  if (worst) worst.bad = worst.t > lim;
  let top = null;
  for (const b of blocks)
    b.w.forEach((w, i) => {
      if (b.r[i] < 1e-4 || !(s0 > 0)) return;
      const t = Math.abs(w / s0);
      if (!top || t > top.t) top = { t, b, i };
    }); /* largest studentised residual, judged with the scatter of this network itself */
  return {
    x,
    Qx,
    N,
    u,
    nu,
    n,
    dof,
    vtpv,
    s0,
    defect,
    blocks,
    test: {
      alpha,
      lo,
      hi,
      value: vtpv / dof,
      pass: dof > 0 ? vtpv / dof >= lo && vtpv / dof <= hi : null,
      high: vtpv / dof > hi,
      p: dof > 0 ? 1 - chi2Cdf(vtpv, dof) : NaN
    },
    alpha0,
    power,
    d0,
    kN,
    kT,
    worst,
    top
  };
}
// scale used for the reported precision: a posteriori unless the user wants the a priori one
const scaleOf = (r, opt) =>
  opt.scale === "prior" || !(r.dof > 0) ? 1 : opt.scale === "max" ? Math.max(1, r.s0) : r.s0;

// ---------------------------------------------------------------- GNSS baselines (3-D, Cartesian)
export const cov6 = (c) => Float64Array.of(c[0], c[1], c[3], c[1], c[2], c[4], c[3], c[4], c[5]); // xx yx yy zx zy zz as printed by the office software
export function gnssNetwork({ points, vectors }, opt = {}) {
  const P = new Map(points.map((p) => [p.name, { ...p }])),
    use = vectors.filter((v) => !v.off);
  if (!use.length) fail("Dengelenecek baz vektörü yok.", "There is no baseline to adjust.");
  for (const v of use) for (const n of [v.from, v.to]) if (!P.has(n)) P.set(n, { name: n });
  const has = (p) => Number.isFinite(p.x);
  let start = [...P.values()].filter((p) => p.fixed && has(p));
  if (!start.length) start = [...P.values()].filter(has).slice(0, 1);
  if (!start.length)
    fail("En az bir noktanın bilinen koordinatı gerekli.", "At least one point needs known coordinates.");
  const free = opt.datum === "free";
  if (!free && !start.some((p) => p.fixed)) start[0].fixed = true;
  for (let go = true; go;) {
    go = false;
    for (const v of use) {
      const a = P.get(v.from),
        b = P.get(v.to);
      if (has(a) && !has(b)) {
        b.x = a.x + v.d[0];
        b.y = a.y + v.d[1];
        b.z = a.z + v.d[2];
        go = true;
      } else if (has(b) && !has(a)) {
        a.x = b.x - v.d[0];
        a.y = b.y - v.d[1];
        a.z = b.z - v.d[2];
        go = true;
      }
    }
  }
  const L = [...P.values()].filter((p) => use.some((v) => v.from === p.name || v.to === p.name)),
    lost = L.filter((p) => !has(p));
  if (lost.length)
    fail(
      "Bu noktalar bilinen bir noktaya bağlı değil: " + lost.map((p) => p.name).join(", "),
      "These points are not tied to a known point: " + lost.map((p) => p.name).join(", ")
    );
  let nu = 0;
  for (const p of L) {
    p.x0 = p.x;
    p.y0 = p.y;
    p.z0 = p.z;
    p.i = p.fixed && !free ? -1 : (nu += 3) - 3;
  }
  const blocks = [],
    f2 = (opt.covScale || 1) ** 2;
  for (const v of use) {
    const a = P.get(v.from),
      b = P.get(v.to),
      ix = [],
      A = [[], [], []];
    for (const [p, s] of [
      [a, -1],
      [b, 1]
    ])
      if (p.i >= 0)
        for (let k = 0; k < 3; k++) {
          ix.push(p.i + k);
          for (let r = 0; r < 3; r++) A[r].push(r === k ? s : 0);
        }
    let Q = v.cov ? (v.cov.length === 6 ? cov6(v.cov) : Float64Array.from(v.cov)) : null;
    const len = Math.hypot(...v.d);
    if (!Q) {
      const s = opt.a ?? 0.005,
        k = opt.b ?? 1e-6,
        g = ecef2geo(a.x, a.y, a.z),
        R = enuMat(g.lat, g.lon),
        sh = s + k * len,
        sv = 2 * sh,
        D = [sh * sh, sh * sh, sv * sv];
      Q = zeros(3);
      for (let i = 0; i < 3; i++)
        for (let j = 0; j < 3; j++) for (let q = 0; q < 3; q++) Q[3 * i + j] += R[3 * q + i] * D[q] * R[3 * q + j];
    }
    Q = Q.map((q) => q * f2 * (v.k || 1) ** 2);
    if (opt.floor) for (let i = 0; i < 3; i++) Q[4 * i] += opt.floor ** 2;
    blocks.push({
      name: v.id || `${v.from}–${v.to}`,
      ix,
      A,
      l: [v.d[0] - (b.x - a.x), v.d[1] - (b.y - a.y), v.d[2] - (b.z - a.z)],
      Q,
      vec: v,
      len
    });
  }
  const groups = L.filter((p) => p.i >= 0).map((p) => [p.i, p.i + 1, p.i + 2]),
    G = free
      ? [0, 1, 2].map((k) => {
          const r = new Float64Array(nu);
          for (const p of L) if (!opt.datumPoints || opt.datumPoints.includes(p.name)) r[p.i + k] = 1;
          return r;
        })
      : null,
    r = lsq(blocks, nu, { ...opt, groups, G }),
    s = scaleOf(r, opt);
  const out = L.map((p) => {
    const X = [p.x0, p.y0, p.z0],
      Q = new Float64Array(9);
    if (p.i >= 0)
      for (let i = 0; i < 3; i++) {
        X[i] += r.x[p.i + i];
        for (let j = 0; j < 3; j++) Q[3 * i + j] = r.Qx[(p.i + i) * nu + p.i + j] * s * s;
      }
    const g = ecef2geo(...X),
      R = enuMat(g.lat, g.lon),
      Qe = covEnu(R, Q),
      e = errEllipse(Qe[4], Qe[0], Qe[1]);
    return {
      name: p.name,
      fixed: p.i < 0,
      X,
      x0: [p.x0, p.y0, p.z0],
      dx: p.i >= 0 ? [r.x[p.i], r.x[p.i + 1], r.x[p.i + 2]] : [0, 0, 0],
      Q,
      geo: g,
      tm: tm3(g.lat, g.lon),
      Qenu: Qe,
      sE: Math.sqrt(Qe[0]),
      sN: Math.sqrt(Qe[4]),
      sU: Math.sqrt(Qe[8]),
      ell: e,
      i: p.i
    };
  });
  const by = new Map(out.map((p) => [p.name, p])),
    vec = blocks.map((b) => {
      const a = by.get(b.vec.from),
        g = a.geo,
        R = enuMat(g.lat, g.lon),
        v = Array.from(b.v),
        e = ecef2enu(R, v);
      let chi = 0;
      for (let i = 0; i < 3; i++) chi += v[i] * b.Pv[i];
      return {
        ...b.vec,
        id: b.name,
        len: b.len,
        v,
        vEnu: e,
        r: b.r,
        w: b.w,
        tau: b.tau,
        mdb: b.mdb,
        ext: b.ext,
        d3: Math.hypot(...v),
        ppm: (Math.hypot(...v) / b.len) * 1e6,
        chi,
        adj: b.vec.d.map((d, i) => d + v[i])
      };
    });
  return { kind: "gnss", points: out, vectors: vec, ...pick(r), scale: s, free, Qx: r.Qx, x: r.x, nu };
}
const pick = (r) => ({
  n: r.n,
  u: r.nu,
  dof: r.dof,
  defect: r.defect,
  vtpv: r.vtpv,
  s0: r.s0,
  test: r.test,
  kN: r.kN,
  kT: r.kT,
  alpha0: r.alpha0,
  d0: r.d0,
  power: r.power,
  worst: r.worst ? { name: r.worst.b.name, i: r.worst.i, t: r.worst.t, bad: r.worst.bad } : null,
  top: r.top ? { name: r.top.b.name, t: r.top.t, bad: r.dof > 1 && r.top.t > r.kT } : null
});

// Independent loops (spanning tree) and every triangle: the misclosure is the first check of a baseline network, before any adjustment
export function vectorLoops(vectors, opt = {}) {
  const V = vectors.filter((v) => !v.off),
    adj = new Map(),
    E = V.map((v, i) => ({ i, a: v.from, b: v.to })),
    add = (n, e) => (adj.get(n) || adj.set(n, []).get(n)).push(e);
  for (const e of E) {
    add(e.a, e);
    add(e.b, e);
  }
  const par = new Map(),
    tree = new Set(),
    loops = [];
  for (const n of adj.keys()) {
    if (par.has(n)) continue;
    par.set(n, null);
    const q = [n];
    while (q.length) {
      const c = q.shift();
      for (const e of adj.get(c)) {
        const d = e.a === c ? e.b : e.a;
        if (!par.has(d)) {
          par.set(d, { p: c, e });
          tree.add(e.i);
          q.push(d);
        }
      }
    }
  }
  const up = (n) => {
    const L = [[n, null]];
    let c = par.get(n);
    while (c) {
      L.push([c.p, c.e]);
      c = par.get(c.p);
    }
    return L;
  };
  const close = (list) => {
    const d = [0, 0, 0],
      C = zeros(3);
    let len = 0;
    for (const [i, s] of list) {
      const v = V[i];
      for (let k = 0; k < 3; k++) d[k] += s * v.d[k];
      len += Math.hypot(...v.d);
      if (v.cov) {
        const q = v.cov.length === 6 ? cov6(v.cov) : v.cov;
        for (let k = 0; k < 9; k++) C[k] += q[k];
      }
    }
    const w = Math.hypot(...d);
    let enu = null;
    if (opt.at) {
      const g = ecef2geo(...opt.at);
      enu = ecef2enu(enuMat(g.lat, g.lon), d);
    }
    const P = C[0] > 0 ? invSym(C, 3) : null;
    let chi = NaN;
    if (P) {
      chi = 0;
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) chi += d[i] * P[3 * i + j] * d[j];
    }
    return {
      legs: list.map(([i, s]) => ({
        id: V[i].id || `${V[i].from}–${V[i].to}`,
        from: s > 0 ? V[i].from : V[i].to,
        to: s > 0 ? V[i].to : V[i].from,
        i,
        s
      })),
      d,
      w,
      enu,
      len,
      ppm: (w / len) * 1e6,
      chi,
      p: Number.isFinite(chi) ? 1 - chi2Cdf(chi, 3) : NaN,
      name: list.map(([i, s]) => (s > 0 ? V[i].from : V[i].to)).join(" → ")
    };
  };
  const key = (L) =>
      L.map(([i]) => i)
        .sort((a, b) => a - b)
        .join(","),
    seen = new Set();
  for (const e of E)
    if (!tree.has(e.i)) {
      const A = up(e.a),
        B = up(e.b),
        inB = new Map(B.map(([n], i) => [n, i]));
      let ka = A.findIndex(([n]) => inB.has(n));
      const kb = inB.get(A[ka][0]),
        path = [[e.i, 1]];
      for (let k = 1; k <= kb; k++) {
        const x = B[k][1];
        path.push([x.i, x.a === B[k - 1][0] ? 1 : -1]);
      }
      for (let k = ka; k >= 1; k--) {
        const x = A[k][1];
        path.push([x.i, x.a === A[k][0] ? 1 : -1]);
      }
      seen.add(key(path));
      loops.push({ ...close(path), independent: true });
    }
  if (opt.triangles !== false && V.length <= 400) {
    const nb = (n) => adj.get(n) || [];
    for (const e1 of E)
      for (const e2 of nb(e1.b)) {
        if (e2.i <= e1.i && e2.i !== e1.i) {
          /* any order is allowed; duplicates are removed by key */
        }
        if (e2 === e1) continue;
        const c = e2.a === e1.b ? e2.b : e2.a;
        if (c === e1.a) {
          const L = [
            [e1.i, 1],
            [e2.i, e2.a === e1.b ? 1 : -1]
          ];
          if (!seen.has(key(L))) {
            seen.add(key(L));
            loops.push({ ...close(L), independent: false });
          }
          continue;
        }
        for (const e3 of nb(c)) {
          if (e3 === e2 || e3 === e1) continue;
          const d = e3.a === c ? e3.b : e3.a;
          if (d !== e1.a) continue;
          const L = [
            [e1.i, 1],
            [e2.i, e2.a === e1.b ? 1 : -1],
            [e3.i, e3.a === c ? 1 : -1]
          ];
          if (seen.has(key(L))) continue;
          seen.add(key(L));
          loops.push({ ...close(L), independent: false });
        }
      }
  }
  return loops;
}

// ---------------------------------------------------------------- levelling
// obs: [{from, to, dh (m), s (km) | n (set-ups) | sigma (mm)}]; points: [{name, H, fixed}]
export function levelNetwork({ points, obs }, opt = {}) {
  const P = new Map(points.map((p) => [p.name, { ...p }])),
    O = obs.filter((o) => !o.off);
  if (!O.length) fail("Yükseklik farkı ölçüsü yok.", "There are no height differences.");
  for (const o of O) for (const n of [o.from, o.to]) if (!P.has(n)) P.set(n, { name: n });
  const has = (p) => Number.isFinite(p.H),
    free = opt.datum === "free";
  if (![...P.values()].some(has)) {
    const p = P.get(O[0].from);
    p.H = 0;
    p.fixed = !free;
  }
  if (!free && ![...P.values()].some((p) => p.fixed && has(p))) [...P.values()].find(has).fixed = true;
  for (let go = true; go;) {
    go = false;
    for (const o of O) {
      const a = P.get(o.from),
        b = P.get(o.to);
      if (has(a) && !has(b)) {
        b.H = a.H + o.dh;
        go = true;
      } else if (has(b) && !has(a)) {
        a.H = b.H - o.dh;
        go = true;
      }
    }
  }
  const L = [...P.values()].filter((p) => O.some((o) => o.from === p.name || o.to === p.name));
  const lost = L.filter((p) => !has(p));
  if (lost.length)
    fail(
      "Bağlantısız noktalar: " + lost.map((p) => p.name).join(", "),
      "Points without a connection: " + lost.map((p) => p.name).join(", ")
    );
  let nu = 0;
  for (const p of L) {
    p.H0 = p.H;
    p.i = p.fixed && !free ? -1 : nu++;
  }
  const a = opt.mmkm ?? 2.5; // a priori standard deviation of 1 km double run, mm
  const blocks = O.map((o) => {
    const p = P.get(o.from),
      q = P.get(o.to),
      ix = [],
      A = [[]];
    if (p.i >= 0) {
      ix.push(p.i);
      A[0].push(-1);
    }
    if (q.i >= 0) {
      ix.push(q.i);
      A[0].push(1);
    }
    const s =
      (o.sigma ? o.sigma : o.s > 0 ? a * Math.sqrt(o.s) : o.n > 0 ? (opt.mmset ?? 0.7) * Math.sqrt(o.n) : a) / 1000;
    return { name: o.id || `${o.from}–${o.to}`, ix, A, l: [o.dh - (q.H - p.H)], s: [s], o };
  });
  const r = lsq(blocks, nu, {
      ...opt,
      groups: L.filter((p) => p.i >= 0).map((p) => [p.i]),
      G: free
        ? [
            Float64Array.from({ length: nu }, (_, i) =>
              opt.datumPoints && !opt.datumPoints.includes(L.find((p) => p.i === i).name) ? 0 : 1
            )
          ]
        : null
    }),
    s = scaleOf(r, opt);
  return {
    kind: "level",
    points: L.map((p) => ({
      name: p.name,
      fixed: p.i < 0,
      H0: p.H0,
      H: p.H0 + (p.i >= 0 ? r.x[p.i] : 0),
      dH: p.i >= 0 ? r.x[p.i] : 0,
      s: p.i >= 0 ? Math.sqrt(r.Qx[p.i * nu + p.i]) * s : 0
    })),
    obs: blocks.map((b) => ({
      ...b.o,
      id: b.name,
      sigma: b.s[0] * 1000,
      v: b.v[0],
      adj: b.o.dh + b.v[0],
      r: b.r[0],
      w: b.w[0],
      tau: b.tau[0],
      mdb: b.mdb[0],
      ext: b.ext[0]
    })),
    ...pick(r),
    scale: s,
    km: s * a,
    free
  };
}
export function levelLoops(obs, limit = 15) {
  // misclosure in mm against limit * sqrt(L km); 15 main and 18 intermediate levelling (BÖHHBÜY art. 39)
  const L = vectorLoops(
      obs.filter((o) => !o.off).map((o) => ({ id: o.id, from: o.from, to: o.to, d: [o.dh, 0, 0] })),
      { triangles: false }
    ),
    O = obs.filter((o) => !o.off);
  return L.map((l) => {
    const km = l.legs.reduce((s, g) => s + (O[g.i].s || 0), 0);
    return {
      name: l.name,
      legs: l.legs,
      w: l.d[0] * 1000,
      km,
      limit: km > 0 ? limit * Math.sqrt(km) : NaN,
      ok: km > 0 ? Math.abs(l.d[0] * 1000) <= limit * Math.sqrt(km) : null
    };
  });
}

// ---------------------------------------------------------------- plane network: directions, angles, distances, azimuths
// points: [{name, e, n, fixed, fixE, fixN}]; obs: {type: "dir"|"dist"|"ang"|"az", at, to, from (ang), set, v, sigma}; angles in radians (dir, ang, az), distances in metres
export const azimuth = (a, b) => pos(Math.atan2(b.e - a.e, b.n - a.n));
export const dist2 = (a, b) => Math.hypot(b.e - a.e, b.n - a.n);
export function planeNetwork({ points, obs }, opt = {}) {
  const P = new Map(points.map((p) => [p.name, { ...p }])),
    O = obs.filter((o) => !o.off);
  for (const o of O) for (const n of [o.at, o.to, o.from]) if (n && !P.has(n)) P.set(n, { name: n });
  const has = (p) => Number.isFinite(p.e) && Number.isFinite(p.n),
    log = [];
  approxPlane(P, O, log);
  const L = [...P.values()].filter((p) => O.some((o) => o.at === p.name || o.to === p.name || o.from === p.name)),
    lost = L.filter((p) => !has(p));
  if (lost.length)
    fail(
      "Yaklaşık koordinatı bulunamayan noktalar: " +
        lost.map((p) => p.name).join(", ") +
        ". Yaklaşık koordinat gir ya da bağlantı ölçüsü ekle.",
      "No approximate coordinates for: " +
        lost.map((p) => p.name).join(", ") +
        ". Enter them, or add an observation that ties the point."
    );
  const free = opt.datum === "free",
    sets = new Map();
  for (const o of O)
    if (o.type === "dir") {
      const k = o.at + "|" + (o.set || "");
      (sets.get(k) || sets.set(k, { at: o.at, set: o.set || "", L: [] }).get(k)).L.push(o);
    }
  let nu = 0;
  for (const p of L) {
    p.e0 = p.e;
    p.n0 = p.n;
    p.i = p.fixed && !free ? -1 : (nu += 2) - 2;
  }
  for (const s of sets.values()) s.i = nu++;
  const ks = opt.scaleDist ? nu++ : -1;
  let r = null,
    it = 0,
    move = 0;
  const Z = (s) => {
    const a = P.get(s.at),
      z0 = azimuth(a, P.get(s.L[0].to)) - s.L[0].v;
    let m = 0;
    for (const o of s.L) m += wrap(azimuth(a, P.get(o.to)) - o.v - z0);
    s.z = pos(z0 + m / s.L.length);
  };
  for (const s of sets.values()) Z(s);
  let K = 0;
  for (it = 1; it <= 30; it++) {
    const blocks = O.map((o) => {
      const a = P.get(o.at),
        b = P.get(o.to),
        ix = [],
        A = [[]],
        put = (i, v) => {
          if (i >= 0) {
            const k = ix.indexOf(i);
            if (k < 0) {
              ix.push(i);
              A[0].push(v);
            } else A[0][k] += v;
          }
        },
        de = b.e - a.e,
        dn = b.n - a.n,
        S = Math.hypot(de, dn),
        t = Math.atan2(de, dn),
        azm = (p, q, sg) => {
          const E = q.e - p.e,
            N = q.n - p.n,
            S2 = E * E + N * N;
          if (q.i >= 0) {
            put(q.i, (sg * N) / S2);
            put(q.i + 1, (-sg * E) / S2);
          }
          if (p.i >= 0) {
            put(p.i, (-sg * N) / S2);
            put(p.i + 1, (sg * E) / S2);
          }
        };
      let l = 0; // unknown order of a point: e, n
      if (o.type === "dist") {
        if (b.i >= 0) {
          put(b.i, de / S);
          put(b.i + 1, dn / S);
        }
        if (a.i >= 0) {
          put(a.i, -de / S);
          put(a.i + 1, -dn / S);
        }
        if (ks >= 0) put(ks, S * 1e-6);
        l = o.v - S * (1 + K * 1e-6);
      } else if (o.type === "dir") {
        const s = sets.get(o.at + "|" + (o.set || ""));
        azm(a, b, 1);
        put(s.i, -1);
        l = wrap(o.v - (t - s.z));
      } else if (o.type === "az") {
        azm(a, b, 1);
        l = wrap(o.v - t);
      } else if (o.type === "ang") {
        const c = P.get(o.from);
        azm(a, b, 1);
        azm(a, c, -1);
        l = wrap(o.v - (t - azimuth(a, c)));
      } else fail("Bilinmeyen ölçü türü: " + o.type, "Unknown observation type: " + o.type);
      return { name: obsName(o), ix, A, l: [l], s: [o.sigma], o, S };
    });
    const G = free ? inner(L, sets, nu, O, opt, P) : null;
    r = lsq(blocks, nu, { ...opt, groups: L.filter((p) => p.i >= 0).map((p) => [p.i, p.i + 1]), G });
    move = 0;
    for (const p of L)
      if (p.i >= 0) {
        p.e += r.x[p.i];
        p.n += r.x[p.i + 1];
        move = Math.max(move, Math.abs(r.x[p.i]), Math.abs(r.x[p.i + 1]));
      }
    for (const s of sets.values()) s.z = pos(s.z + r.x[s.i]);
    if (ks >= 0) K += r.x[ks];
    if (it === 1) r.first = Float64Array.from(r.x);
    if (it === 1 && opt.keepFirst) opt.keepFirst(r);
    if (move < 1e-7) break;
    if (!Number.isFinite(move) || move > 1e7)
      fail(
        "Dengeleme yakınsamadı. Yaklaşık koordinatları ve ölçülerin nokta adlarını kontrol et.",
        "The adjustment did not converge. Check the approximate coordinates and the point names of the observations."
      );
  }
  const s = scaleOf(r, opt),
    out = L.map((p) => {
      const q = (i, j) => (p.i < 0 ? 0 : r.Qx[(p.i + i) * nu + p.i + j] * s * s),
        e = errEllipse(q(1, 1), q(0, 0), q(0, 1));
      return {
        name: p.name,
        fixed: p.i < 0,
        e: p.e,
        n: p.n,
        e0: p.e0,
        n0: p.n0,
        de: p.e - p.e0,
        dn: p.n - p.n0,
        sE: Math.sqrt(q(0, 0)),
        sN: Math.sqrt(q(1, 1)),
        qEN: q(0, 1),
        sP: Math.sqrt(q(0, 0) + q(1, 1)),
        ell: e,
        approx: p.how || null
      };
    });
  return {
    kind: "plane",
    points: out,
    obs: r.blocks.map((b) => {
      const o = b.o,
        ang = o.type !== "dist";
      return {
        ...o,
        id: b.name,
        S: b.S,
        v0: o.v,
        res: b.v[0],
        adj: o.type === "dist" ? o.v + b.v[0] : pos(o.v + b.v[0]),
        r: b.r[0],
        w: b.w[0],
        tau: b.tau[0],
        mdb: b.mdb[0],
        ext: b.ext[0],
        sAdj: Math.sqrt(b.Ql[0]) * s,
        cc: ang ? b.v[0] * R2CC : null
      };
    }),
    sets: [...sets.values()].map((q) => ({ at: q.at, set: q.set, z: q.z, s: Math.sqrt(r.Qx[q.i * nu + q.i]) * s })),
    distScale: ks >= 0 ? { ppm: K, s: Math.sqrt(r.Qx[ks * nu + ks]) * s } : null,
    ...pick(r),
    scale: s,
    iterations: it,
    free,
    log,
    Qx: r.Qx,
    nu
  };
}
const obsName = (o) => (o.type === "ang" ? `${o.from}–${o.at}–${o.to}` : `${o.at}–${o.to}`);
function inner(L, sets, nu, O, opt, P) {
  // datum of a free plane network: two shifts, a rotation when no azimuth is measured, a scale when there is no distance
  const D = L.filter((p) => !opt.datumPoints || opt.datumPoints.includes(p.name)),
    e0 = D.reduce((s, p) => s + p.e, 0) / D.length,
    n0 = D.reduce((s, p) => s + p.n, 0) / D.length,
    g = [new Float64Array(nu), new Float64Array(nu)];
  for (const p of D) {
    g[0][p.i] = 1;
    g[1][p.i + 1] = 1;
  }
  if (!O.some((o) => o.type === "az")) {
    const r = new Float64Array(nu);
    for (const p of D) {
      r[p.i] = p.n - n0;
      r[p.i + 1] = -(p.e - e0);
    }
    g.push(r);
  }
  if (!O.some((o) => o.type === "dist") || opt.scaleDist) {
    const r = new Float64Array(nu);
    for (const p of D) {
      r[p.i] = p.e - e0;
      r[p.i + 1] = p.n - n0;
    }
    g.push(r);
  }
  return g;
}
// Approximate coordinates: oriented rays from known stations are intersected; polar points when a distance exists; resection and arc section when nothing else works
export function approxPlane(P, O, log = []) {
  const has = (p) => p && Number.isFinite(p.e) && Number.isFinite(p.n),
    need = () =>
      [...P.values()].filter((p) => !has(p) && O.some((o) => o.at === p.name || o.to === p.name || o.from === p.name));
  const set = (p, q, how) => {
    p.e = q.e;
    p.n = q.n;
    p.how = how;
    log.push({ name: p.name, how });
  };
  for (let round = 0; round < 60 && need().length; round++) {
    let hit = false;
    const orient = (o) => {
      const a = P.get(o.at);
      if (!has(a)) return null;
      if (o.type === "az") return o.v;
      if (o.type === "ang") {
        const c = P.get(o.from);
        return has(c) ? azimuth(a, c) + o.v : null;
      }
      const L = O.filter(
        (q) => q.type === "dir" && q.at === o.at && (q.set || "") === (o.set || "") && has(P.get(q.to)) && q !== o
      );
      if (!L.length) return null;
      const z0 = azimuth(a, P.get(L[0].to)) - L[0].v;
      let m = 0;
      for (const q of L) m += wrap(azimuth(a, P.get(q.to)) - q.v - z0);
      return z0 + m / L.length + o.v;
    };
    const dist = (a, b) => {
      const o = O.find((q) => q.type === "dist" && ((q.at === a && q.to === b) || (q.at === b && q.to === a)));
      return o ? o.v : NaN;
    };
    for (const p of need()) {
      const rays = O.filter((o) => o.type !== "dist" && o.to === p.name)
        .map((o) => ({ o, a: P.get(o.at), t: orient(o) }))
        .filter((x) => x.t !== null);
      const pol = rays.map((x) => ({ ...x, s: dist(x.o.at, p.name) })).find((x) => x.s > 0);
      if (pol) {
        set(p, { e: pol.a.e + pol.s * Math.sin(pol.t), n: pol.a.n + pol.s * Math.cos(pol.t) }, M("kutupsal", "polar"));
        hit = true;
        continue;
      }
      let best = null;
      for (let i = 0; i < rays.length; i++)
        for (let j = i + 1; j < rays.length; j++) {
          const q = rayCut(rays[i].a, rays[i].t, rays[j].a, rays[j].t);
          if (q && q.s1 > 0 && q.s2 > 0 && (!best || q.sin > best.sin)) best = q;
        }
      if (best && best.sin > 0.03) {
        set(p, best, M("önden kestirme", "intersection"));
        hit = true;
        continue;
      }
      const dirs = new Map();
      for (const o of O)
        if (o.type === "dir" && o.at === p.name && has(P.get(o.to))) {
          const k = o.set || "";
          (dirs.get(k) || dirs.set(k, []).get(k)).push(o);
        }
      for (const L of dirs.values())
        if (L.length >= 3) {
          const q = resection(P.get(L[0].to), P.get(L[1].to), P.get(L[2].to), L[1].v - L[0].v, L[2].v - L[1].v);
          if (q) {
            set(p, q, M("geriden kestirme", "resection"));
            hit = true;
            break;
          }
        }
      if (has(p)) continue;
      const D = O.filter((o) => o.type === "dist" && (o.at === p.name || o.to === p.name))
        .map((o) => ({ a: P.get(o.at === p.name ? o.to : o.at), s: o.v }))
        .filter((x) => has(x.a));
      if (D.length >= 3) {
        const c = arcCut(D[0].a, D[0].s, D[1].a, D[1].s);
        if (c) {
          const q = Math.abs(dist2(c[0], D[2].a) - D[2].s) < Math.abs(dist2(c[1], D[2].a) - D[2].s) ? c[0] : c[1];
          set(p, q, M("yay kestirme", "arc section"));
          hit = true;
          continue;
        }
      }
      const st = [...dirs.values()].find((L) => L.length >= 1);
      if (st) {
        const o = st[0],
          b = P.get(o.to),
          s = dist(p.name, o.to);
        if (s > 0 && st.length >= 2) {
          const o2 = st[1],
            c = P.get(o2.to),
            s2 = dist(p.name, o2.to);
          if (s2 > 0) {
            const cc = arcCut(b, s, c, s2);
            if (cc) {
              const w = (q) => Math.abs(wrap(azimuth(q, c) - azimuth(q, b) - (o2.v - o.v)));
              set(p, w(cc[0]) < w(cc[1]) ? cc[0] : cc[1], M("serbest istasyon", "free station"));
              hit = true;
            }
          }
        }
      }
    }
    if (!hit) break;
  }
  return log;
}

// ---------------------------------------------------------------- basic coordinate tasks
export function rayCut(a, ta, b, tb) {
  const s = Math.sin(tb - ta);
  if (Math.abs(s) < 1e-9) return null;
  const de = b.e - a.e,
    dn = b.n - a.n,
    s1 = (de * Math.cos(tb) - dn * Math.sin(tb)) / Math.sin(ta - tb),
    s2 = (de * Math.cos(ta) - dn * Math.sin(ta)) / Math.sin(ta - tb);
  return { e: a.e + s1 * Math.sin(ta), n: a.n + s1 * Math.cos(ta), s1, s2, sin: Math.abs(s) };
}
export function arcCut(a, ra, b, rb) {
  const d = dist2(a, b),
    x = (ra * ra - rb * rb + d * d) / (2 * d),
    h2 = ra * ra - x * x;
  if (!(d > 0) || h2 < -1e-6 * ra * ra) return null;
  const h = Math.sqrt(Math.max(0, h2)),
    ue = (b.e - a.e) / d,
    un = (b.n - a.n) / d;
  return [1, -1].map((s) => ({ e: a.e + x * ue + s * h * un, n: a.n + x * un - s * h * ue }));
}
export function forwardCut(a, b, alpha, beta) {
  // angles at A (from B) and at B (from A), P to the left of A->B when seen on the map with clockwise angles: alpha measured P->B at A
  const t = azimuth(a, b);
  return rayCut(a, t - alpha, b, t + Math.PI + beta);
}
export function resection(A, B, C, al, be) {
  // P sees A, B, C clockwise with angles al = APB, be = BPC; Tienstra-free solution through two circles
  const lin = (p, q, g) => {
    const ct = 1 / Math.tan(g);
    return { e: 0.5 * (p.e + q.e + ct * (q.n - p.n)), n: 0.5 * (p.n + q.n - ct * (q.e - p.e)) };
  };
  if (Math.abs(Math.sin(al)) < 1e-9 || Math.abs(Math.sin(be)) < 1e-9) return null;
  const best = [];
  for (const s of [1, -1]) {
    const o1 = lin(A, B, s * al),
      o2 = lin(B, C, s * be),
      de = o2.e - o1.e,
      dn = o2.n - o1.n,
      d2 = de * de + dn * dn;
    if (d2 < 1e-6) continue;
    const k = (2 * ((B.e - o1.e) * dn - (B.n - o1.n) * de)) / d2,
      p = { e: B.e - k * dn, n: B.n + k * de };
    const err = Math.abs(wrap(azimuth(p, B) - azimuth(p, A) - al)) + Math.abs(wrap(azimuth(p, C) - azimuth(p, B) - be));
    best.push({ ...p, err });
  }
  best.sort((x, y) => x.err - y.err);
  return best[0] && best[0].err < 1e-3 ? best[0] : null;
}
export const polar = (a, t, s) => ({ e: a.e + s * Math.sin(t), n: a.n + s * Math.cos(t) });

// Traverse by the classical method with the limits of BÖHHBÜY (2018) article 28: start A (oriented to R), break angles, distances, end B (oriented to T)
export function traverse({ A, tA, B, tB, angles, dists, names = [] }) {
  // tA: azimuth R->A (or of the backsight line towards A), tB: azimuth of the closing line leaving B; angles clockwise from backsight to foresight
  const n = angles.length,
    k = dists.length,
    az = [tA];
  for (let i = 0; i < n; i++) az.push(pos(az[i] + angles[i] - Math.PI));
  const fb = Number.isFinite(tB) ? wrap(tB - az[n]) : NaN,
    vb = Number.isFinite(fb) ? fb / n : 0,
    FB = (1.5 * Math.sqrt(n) * Math.PI) / 20000;
  const t = [tA];
  for (let i = 0; i < n; i++) t.push(pos(t[i] + angles[i] + vb - Math.PI));
  const S = dists.reduce((a, b) => a + b, 0),
    dE = dists.map((d, i) => d * Math.sin(t[i + 1])),
    dN = dists.map((d, i) => d * Math.cos(t[i + 1])),
    sE = dE.reduce((a, b) => a + b, 0),
    sN = dN.reduce((a, b) => a + b, 0),
    fe = B ? B.e - A.e - sE : NaN,
    fn = B ? B.n - A.n - sN : NaN,
    D = B ? Math.hypot(B.e - A.e, B.n - A.n) : NaN;
  const fq = B && D > 1e-6 ? (fe * sN - fn * sE) / Math.hypot(sE, sN) : 0,
    fl = B ? (D > 1e-6 ? (fe * sE + fn * sN) / Math.hypot(sE, sN) : Math.hypot(fe, fn)) : NaN;
  const pts = [];
  let c = { ...A };
  for (let i = 0; i < k; i++) {
    c = { e: c.e + dE[i] + (B ? (fe * dists[i]) / S : 0), n: c.n + dN[i] + (B ? (fn * dists[i]) / S : 0) };
    pts.push({
      name: names[i] || (i === k - 1 && B ? B.name || "B" : "P" + (i + 1)),
      ...c,
      t: t[i + 1],
      s: dists[i],
      de: dE[i],
      dn: dN[i]
    });
  }
  const FQ = 0.05 + 0.15 * Math.sqrt(S / 1000),
    FL = 0.05 + 0.04 * Math.sqrt(Math.max(0, n - 1));
  return {
    points: pts,
    fb,
    FB,
    fe,
    fn,
    fs: Math.hypot(fe, fn),
    fq,
    FQ,
    fl,
    FL,
    S,
    rel: S / Math.hypot(fe, fn),
    ok: (Number.isNaN(fb) || Math.abs(fb) <= FB) && (!B || (Math.abs(fq) <= FQ && Math.abs(fl) <= FL)),
    t,
    vb
  };
}

// ---------------------------------------------------------------- station adjustment of direction sets
// sets: [[{to, I, II}]] in radians, two faces; missing sights are allowed (then the general solution is used)
export function stationAdjust(sets) {
  const red = sets.map((S) => {
    const z1 = S[0].I,
      z2 = S[0].II;
    return S.map((o, i) => {
      const a = Number.isFinite(o.I) && Number.isFinite(z1) ? pos(o.I - z1) : NaN,
        b = Number.isFinite(o.II) && Number.isFinite(z2) ? pos(o.II - z2) : NaN,
        d = Number.isFinite(a) && Number.isFinite(b) ? pos(a + wrap(b - a) / 2) : Number.isFinite(a) ? a : b;
      const m =
          Number.isFinite(o.I) && Number.isFinite(o.II)
            ? pos(o.I + wrap(o.II - Math.PI - o.I) / 2)
            : Number.isFinite(o.I)
              ? o.I
              : pos(o.II - Math.PI),
        c2 = Number.isFinite(o.I) && Number.isFinite(o.II) ? wrap(o.II - o.I - Math.PI) : NaN;
      return { to: o.to, I: o.I, II: o.II, a, b, r: i ? d : 0, mean: m, c2 };
    });
  });
  const T = [...new Set(red.flatMap((S) => S.map((o) => o.to)))],
    n = red.length,
    s = T.length,
    full = red.every((S) => S.length === s && S.every((o) => T.includes(o.to))),
    mean = new Map();
  if (full) {
    for (const t of T) {
      const v = red.map((S) => S.find((o) => o.to === t).r),
        v0 = v[0];
      mean.set(t, pos(v0 + v.reduce((q, x) => q + wrap(x - v0), 0) / n));
    }
  } else {
    const nu = s - 1 + n,
      idx = (t) => T.indexOf(t) - 1,
      bl = [];
    const ap = new Map([[T[0], 0]]);
    for (let g = 0; g < s; g++)
      for (const S of red) {
        const k = S.find((o) => ap.has(o.to));
        if (k) for (const o of S) if (!ap.has(o.to)) ap.set(o.to, pos(ap.get(k.to) + o.r - k.r));
      }
    red.forEach((S, i) => {
      const k = S.find((o) => ap.has(o.to)),
        z = ap.get(k.to) - k.r;
      for (const o of S) {
        const ix = [s - 1 + i],
          A = [[-1]];
        if (idx(o.to) >= 0) {
          ix.push(idx(o.to));
          A[0].push(1);
        }
        bl.push({ ix, A, l: [wrap(o.r - (ap.get(o.to) - z))], s: [1], o, S });
      }
    });
    const r = lsq(bl, nu, {});
    T.forEach((t, i) => mean.set(t, pos(ap.get(t) + (i ? r.x[i - 1] : 0))));
  }
  let vv = 0,
    cnt = 0;
  const rows = red.map((S) => {
    const d = S.map((o) => wrap(mean.get(o.to) - o.r)),
      m = d.reduce((a, b) => a + b, 0) / d.length;
    return S.map((o, i) => {
      const v = d[i] - m;
      vv += v * v;
      cnt++;
      return { ...o, d: d[i], v };
    });
  });
  const f = full ? (n - 1) * (s - 1) : cnt - (s - 1) - n,
    m0 = f > 0 ? Math.sqrt(vv / f) : NaN;
  let dd = 0,
    dsum = 0;
  for (const S of rows) {
    let q = 0;
    for (const o of S) {
      dd += o.d * o.d;
      q += o.d;
    }
    dsum += q * q;
  }
  return {
    targets: T,
    mean: T.map((t) => ({ to: t, r: mean.get(t) })),
    sets: rows,
    n,
    s,
    f,
    full,
    vv,
    dd,
    dsum,
    check: dd - dsum / s,
    m0,
    md: m0 / Math.sqrt(n),
    ma: (m0 / Math.sqrt(n)) * Math.SQRT2
  };
}
