// Geodazi core — small dense linear algebra on row-major Float64Array.
export const zeros = (n, m = n) => new Float64Array(n * m);
export const eye = (n) => {
  const a = zeros(n);
  for (let i = 0; i < n; i++) a[i * n + i] = 1;
  return a;
};
export const from = (rows) => {
  const n = rows.length,
    m = rows[0].length,
    a = zeros(n, m);
  for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) a[i * m + j] = rows[i][j];
  return a;
};
export const toRows = (a, n, m = n) => Array.from({ length: n }, (_, i) => Array.from(a.subarray(i * m, i * m + m)));
export function mul(a, n, k, b, m) {
  // (n x k)(k x m)
  const c = zeros(n, m);
  for (let i = 0; i < n; i++)
    for (let l = 0; l < k; l++) {
      const v = a[i * k + l];
      if (v !== 0) for (let j = 0, p = i * m, q = l * m; j < m; j++) c[p + j] += v * b[q + j];
    }
  return c;
}
export function transpose(a, n, m) {
  const t = zeros(m, n);
  for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) t[j * n + i] = a[i * m + j];
  return t;
}
export function chol(a, n) {
  // lower Cholesky factor or null when not positive definite
  const L = zeros(n);
  for (let j = 0; j < n; j++) {
    let s = a[j * n + j];
    for (let k = 0; k < j; k++) s -= L[j * n + k] * L[j * n + k];
    if (!(s > 0)) return null;
    const d = (L[j * n + j] = Math.sqrt(s));
    for (let i = j + 1; i < n; i++) {
      let v = a[i * n + j];
      for (let k = 0; k < j; k++) v -= L[i * n + k] * L[j * n + k];
      L[i * n + j] = v / d;
    }
  }
  return L;
}
export function cholSolve(L, n, b) {
  const x = Float64Array.from(b);
  for (let i = 0; i < n; i++) {
    let v = x[i];
    for (let k = 0; k < i; k++) v -= L[i * n + k] * x[k];
    x[i] = v / L[i * n + i];
  }
  for (let i = n - 1; i >= 0; i--) {
    let v = x[i];
    for (let k = i + 1; k < n; k++) v -= L[k * n + i] * x[k];
    x[i] = v / L[i * n + i];
  }
  return x;
}
export function cholInv(L, n) {
  // inverse of L L^T
  const X = zeros(n);
  for (let j = 0; j < n; j++) {
    X[j * n + j] = 1 / L[j * n + j];
    for (let i = j + 1; i < n; i++) {
      let v = 0;
      for (let k = j; k < i; k++) v -= L[i * n + k] * X[k * n + j];
      X[i * n + j] = v / L[i * n + i];
    }
  }
  const R = zeros(n);
  for (let i = 0; i < n; i++)
    for (let j = 0; j <= i; j++) {
      let v = 0;
      for (let k = i; k < n; k++) v += X[k * n + i] * X[k * n + j];
      R[i * n + j] = R[j * n + i] = v;
    }
  return R;
}
export function invSym(a, n) {
  // symmetric positive definite inverse with unit scaling for conditioning
  const s = new Float64Array(n),
    b = zeros(n);
  for (let i = 0; i < n; i++) {
    const d = a[i * n + i];
    if (!(d > 0)) return null;
    s[i] = 1 / Math.sqrt(d);
  }
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) b[i * n + j] = a[i * n + j] * s[i] * s[j];
  const L = chol(b, n);
  if (!L) return null;
  const R = cholInv(L, n);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) R[i * n + j] *= s[i] * s[j];
  return R;
}
export function inv(a, n) {
  // general inverse, Gauss-Jordan with partial pivoting; null when singular
  const w = 2 * n,
    m = zeros(n, w);
  let big = 0;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      m[i * w + j] = a[i * n + j];
      big = Math.max(big, Math.abs(a[i * n + j]));
    }
    m[i * w + n + i] = 1;
  }
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r * w + c]) > Math.abs(m[p * w + c])) p = r;
    if (Math.abs(m[p * w + c]) <= big * 1e-14) return null;
    if (p !== c)
      for (let j = 0; j < w; j++) {
        const t = m[c * w + j];
        m[c * w + j] = m[p * w + j];
        m[p * w + j] = t;
      }
    const d = m[c * w + c];
    for (let j = 0; j < w; j++) m[c * w + j] /= d;
    for (let r = 0; r < n; r++)
      if (r !== c) {
        const f = m[r * w + c];
        if (f !== 0) for (let j = 0; j < w; j++) m[r * w + j] -= f * m[c * w + j];
      }
  }
  const R = zeros(n);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) R[i * n + j] = m[i * w + n + j];
  return R;
}
export function eigSym(a, n) {
  // Jacobi eigenvalues/vectors of a symmetric matrix: {w (desc), V (columns)}
  const A = Float64Array.from(a),
    V = eye(n);
  for (let sweep = 0; sweep < 100; sweep++) {
    let off = 0;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) off += A[i * n + j] ** 2;
    if (off < 1e-300) break;
    for (let p = 0; p < n; p++)
      for (let q = p + 1; q < n; q++) {
        const apq = A[p * n + q];
        if (apq === 0) continue;
        const th = (A[q * n + q] - A[p * n + p]) / (2 * apq),
          t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1)),
          c = 1 / Math.sqrt(t * t + 1),
          s = t * c;
        for (let k = 0; k < n; k++) {
          const x = A[k * n + p],
            y = A[k * n + q];
          A[k * n + p] = c * x - s * y;
          A[k * n + q] = s * x + c * y;
        }
        for (let k = 0; k < n; k++) {
          const x = A[p * n + k],
            y = A[q * n + k];
          A[p * n + k] = c * x - s * y;
          A[q * n + k] = s * x + c * y;
        }
        for (let k = 0; k < n; k++) {
          const x = V[k * n + p],
            y = V[k * n + q];
          V[k * n + p] = c * x - s * y;
          V[k * n + q] = s * x + c * y;
        }
      }
  }
  const idx = [...Array(n).keys()].sort((i, j) => A[j * n + j] - A[i * n + i]),
    w = new Float64Array(n),
    U = zeros(n);
  idx.forEach((k, c) => {
    w[c] = A[k * n + k];
    for (let r = 0; r < n; r++) U[r * n + c] = V[r * n + k];
  });
  return { w, V: U };
}
export function pinvSym(a, n, tol = 1e-10) {
  // Moore-Penrose inverse of a symmetric positive semidefinite matrix
  const { w, V } = eigSym(a, n),
    R = zeros(n),
    lim = tol * Math.max(1e-300, w[0]);
  let rank = 0;
  for (let k = 0; k < n; k++)
    if (w[k] > lim) {
      rank++;
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) R[i * n + j] += (V[i * n + k] * V[j * n + k]) / w[k];
    }
  return { inv: R, rank, w };
}
export const dot = (a, b) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
};
export const norm = (a) => Math.sqrt(dot(a, a));
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const unit = (a) => {
  const n = norm(a);
  return [a[0] / n, a[1] / n, a[2] / n];
};
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
