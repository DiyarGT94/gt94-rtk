// Geodazi core — integer least squares: LAMBDA decorrelation (Teunissen 1995) with the MLAMBDA search (Chang, Yang, Zhou 2005).
// Adapted from lambda.c of RTKLIB, Copyright (c) 2007-2020 T. Takasu, BSD 2-Clause (licences/RTKLIB.txt). Added here: both best
// candidates mapped back through the rounded inverse of Z, and the bootstrapped success rate.
import { zeros, eye } from "./mat.js";
import { normCdf } from "./stats.js";
function ltdl(Q, n) {
  // Q = L' D L, L unit lower triangular
  const A = Float64Array.from(Q),
    L = zeros(n),
    D = new Float64Array(n);
  for (let i = n - 1; i >= 0; i--) {
    if (!((D[i] = A[i * n + i]) > 0)) return null;
    const a = Math.sqrt(D[i]);
    for (let j = 0; j <= i; j++) L[i * n + j] = A[i * n + j] / a;
    for (let j = 0; j < i; j++) for (let k = 0; k <= j; k++) A[j * n + k] -= L[i * n + k] * L[i * n + j];
    for (let j = 0; j <= i; j++) L[i * n + j] /= L[i * n + i];
    if (false) break;
  }
  return { L, D };
}
export function decorrelate(Q, n) {
  // returns Z (columns), L, D of the transformed problem
  const f = ltdl(Q, n);
  if (!f) return null;
  const { L, D } = f,
    Z = eye(n);
  const gauss = (i, j) => {
    const m = Math.round(L[i * n + j]);
    if (m !== 0) {
      for (let k = i; k < n; k++) L[k * n + j] -= m * L[k * n + i];
      for (let k = 0; k < n; k++) Z[k * n + j] -= m * Z[k * n + i];
    }
  };
  const perm = (j, del) => {
    const eta = D[j] / del,
      lam = (D[j + 1] * L[(j + 1) * n + j]) / del;
    D[j] = eta * D[j + 1];
    D[j + 1] = del;
    for (let k = 0; k < j; k++) {
      const a0 = L[j * n + k],
        a1 = L[(j + 1) * n + k];
      L[j * n + k] = -L[(j + 1) * n + j] * a0 + a1;
      L[(j + 1) * n + k] = eta * a0 + lam * a1;
    }
    L[(j + 1) * n + j] = lam;
    for (let k = j + 2; k < n; k++) {
      const t = L[k * n + j];
      L[k * n + j] = L[k * n + j + 1];
      L[k * n + j + 1] = t;
    }
    for (let k = 0; k < n; k++) {
      const t = Z[k * n + j];
      Z[k * n + j] = Z[k * n + j + 1];
      Z[k * n + j + 1] = t;
    }
  };
  let j = n - 2,
    k = n - 2;
  while (j >= 0) {
    if (j <= k) for (let i = j + 1; i < n; i++) gauss(i, j);
    const del = D[j] + L[(j + 1) * n + j] ** 2 * D[j + 1];
    if (del + 1e-6 < D[j + 1]) {
      perm(j, del);
      k = j;
      j = n - 2;
    } else j--;
  }
  return { Z, L, D };
}
export function lambda(a, Q, n, m = 2) {
  // {F: m integer vectors, s: squared norms, ps: bootstrapped success rate}
  if (n < 1) return null;
  const d = decorrelate(Q, n);
  if (!d) return null;
  const { Z, L, D } = d,
    z = new Float64Array(n);
  for (let i = 0; i < n; i++) for (let k = 0; k < n; k++) z[i] += Z[k * n + i] * a[k];
  const sgn = (x) => (x <= 0 ? -1 : 1),
    S = zeros(n),
    dist = new Float64Array(n),
    zb = new Float64Array(n),
    zz = new Float64Array(n),
    st = new Float64Array(n),
    E = [],
    s = [];
  let maxd = 1e99,
    imax = 0,
    k = n - 1,
    it = 0;
  zb[k] = z[k];
  zz[k] = Math.round(zb[k]);
  let y = zb[k] - zz[k];
  st[k] = sgn(y);
  for (; it < 2000000; it++) {
    const nd = dist[k] + (y * y) / D[k];
    if (nd < maxd) {
      if (k !== 0) {
        dist[--k] = nd;
        for (let i = 0; i <= k; i++) S[k * n + i] = S[(k + 1) * n + i] + (zz[k + 1] - zb[k + 1]) * L[(k + 1) * n + i];
        zb[k] = z[k] + S[k * n + k];
        zz[k] = Math.round(zb[k]);
        y = zb[k] - zz[k];
        st[k] = sgn(y);
      } else {
        if (E.length < m) {
          if (!E.length || nd > s[imax]) imax = E.length;
          E.push(zz.slice());
          s.push(nd);
          if (E.length === m) maxd = s[imax];
        } else {
          if (nd < s[imax]) {
            E[imax] = zz.slice();
            s[imax] = nd;
            imax = 0;
            for (let i = 1; i < m; i++) if (s[imax] < s[i]) imax = i;
          }
          maxd = s[imax];
        }
        zz[0] += st[0];
        y = zb[0] - zz[0];
        st[0] = -st[0] - sgn(st[0]);
      }
    } else {
      if (k === n - 1) break;
      k++;
      zz[k] += st[k];
      y = zb[k] - zz[k];
      st[k] = -st[k] - sgn(st[k]);
    }
  }
  if (E.length < m) return null;
  const o = s.map((v, i) => i).sort((p, q) => s[p] - s[q]),
    iZ = solveInt(Z, n),
    F = o.map((q) => {
      const r = new Float64Array(n);
      for (let i = 0; i < n; i++) {
        let v = 0;
        for (let j = 0; j < n; j++) v += iZ[j * n + i] * E[q][j];
        r[i] = Math.round(v);
      }
      return r;
    });
  let ps = 1;
  for (let i = 0; i < n; i++) ps *= 2 * normCdf(0.5 / Math.sqrt(D[i])) - 1;
  return { F, s: o.map((q) => s[q]), ps, iterations: it };
}
function solveInt(Z, n) {
  // inverse of a unimodular matrix, rounded to integers
  const A = zeros(n, 2 * n),
    w = 2 * n;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) A[i * w + j] = Z[i * n + j];
    A[i * w + n + i] = 1;
  }
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r * w + c]) > Math.abs(A[p * w + c])) p = r;
    if (p !== c)
      for (let j = 0; j < w; j++) {
        const t = A[c * w + j];
        A[c * w + j] = A[p * w + j];
        A[p * w + j] = t;
      }
    const d = A[c * w + c];
    for (let j = 0; j < w; j++) A[c * w + j] /= d;
    for (let r = 0; r < n; r++)
      if (r !== c) {
        const f = A[r * w + c];
        if (f) for (let j = 0; j < w; j++) A[r * w + j] -= f * A[c * w + j];
      }
  }
  const R = zeros(n);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) R[i * n + j] = Math.round(A[i * w + n + j]);
  return R;
}
