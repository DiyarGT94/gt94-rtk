// Geodazi core — distributions used in adjustment tests (normal, chi-square, Student t, Fisher F, Pope tau).
export function erf(x) {
  // W. J. Cody style series / continued fraction, |error| < 1e-15
  const a = Math.abs(x);
  if (a < 2.5) {
    let s = a,
      t = a;
    for (let n = 1; n < 200; n++) {
      t *= (-a * a) / n;
      const d = t / (2 * n + 1);
      s += d;
      if (Math.abs(d) < 1e-17 * Math.abs(s)) break;
    }
    return (Math.sign(x) * s * 2) / Math.sqrt(Math.PI);
  }
  if (a > 27) return Math.sign(x);
  let f = 0;
  for (let k = 120; k >= 1; k--) f = k / 2 / (a + f);
  return Math.sign(x) * (1 - Math.exp(-a * a) / Math.sqrt(Math.PI) / (a + f));
}
export const normCdf = (x) => 0.5 * (1 + erf(x / Math.SQRT2));
export function lgamma(x) {
  const g = [
    676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905,
    -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7
  ];
  if (x < 0.5) return Math.log(Math.PI / Math.abs(Math.sin(Math.PI * x))) - lgamma(1 - x);
  x -= 1;
  let a = 0.99999999999980993;
  const t = x + 7.5;
  g.forEach((v, i) => {
    a += v / (x + i + 1);
  });
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
}
export function gammaP(a, x) {
  // regularized lower incomplete gamma
  if (x <= 0) return 0;
  if (x < a + 1) {
    let s = 1 / a,
      d = s;
    for (let n = 1; n < 2000; n++) {
      d *= x / (a + n);
      s += d;
      if (d < s * 1e-16) break;
    }
    return s * Math.exp(-x + a * Math.log(x) - lgamma(a));
  }
  let b = x + 1 - a,
    c = 1e300,
    d = 1 / b,
    h = d;
  for (let i = 1; i < 2000; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < 1e-300) d = 1e-300;
    c = b + an / c;
    if (Math.abs(c) < 1e-300) c = 1e-300;
    d = 1 / d;
    const e = d * c;
    h *= e;
    if (Math.abs(e - 1) < 1e-16) break;
  }
  return 1 - Math.exp(-x + a * Math.log(x) - lgamma(a)) * h;
}
export function betaI(x, a, b) {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  const cf = (x, a, b) => {
    let c = 1,
      d = 1 - ((a + b) * x) / (a + 1);
    if (Math.abs(d) < 1e-300) d = 1e-300;
    d = 1 / d;
    let h = d;
    for (let m = 1; m < 1000; m++) {
      const m2 = 2 * m;
      let aa = (m * (b - m) * x) / ((a + m2 - 1) * (a + m2));
      d = 1 + aa * d;
      if (Math.abs(d) < 1e-300) d = 1e-300;
      c = 1 + aa / c;
      if (Math.abs(c) < 1e-300) c = 1e-300;
      d = 1 / d;
      h *= d * c;
      aa = (-(a + m) * (a + b + m) * x) / ((a + m2) * (a + m2 + 1));
      d = 1 + aa * d;
      if (Math.abs(d) < 1e-300) d = 1e-300;
      c = 1 + aa / c;
      if (Math.abs(c) < 1e-300) c = 1e-300;
      d = 1 / d;
      const e = d * c;
      h *= e;
      if (Math.abs(e - 1) < 1e-16) break;
    }
    return h;
  };
  return x < (a + 1) / (a + b + 2) ? (bt * cf(x, a, b)) / a : 1 - (bt * cf(1 - x, b, a)) / b;
}
const root = (f, lo, hi) => {
  let a = lo,
    b = hi;
  for (let i = 0; i < 300; i++) {
    const m = (a + b) / 2;
    if (f(m) < 0) a = m;
    else b = m;
    if (b - a < 1e-13 * Math.max(1, Math.abs(m))) break;
  }
  return (a + b) / 2;
};
export const chi2Cdf = (x, k) => gammaP(k / 2, x / 2);
export const chi2Inv = (p, k) => root((x) => chi2Cdf(x, k) - p, 0, Math.max(50, k * 10 + 200));
export const normInv = (p) => root((x) => normCdf(x) - p, -12, 12);
export const tCdf = (t, v) => {
  const x = v / (v + t * t),
    p = 0.5 * betaI(x, v / 2, 0.5);
  return t > 0 ? 1 - p : p;
};
export const tInv = (p, v) => root((t) => tCdf(t, v) - p, -1e4, 1e4);
export const fCdf = (f, a, b) => (f <= 0 ? 0 : betaI((a * f) / (a * f + b), a / 2, b / 2));
export const fInv = (p, a, b) => root((f) => fCdf(f, a, b) - p, 0, 1e5);
export function tauInv(p, f) {
  if (f < 2) return Math.sqrt(f);
  const t = tInv(p, f - 1);
  return (t * Math.sqrt(f)) / Math.sqrt(f - 1 + t * t);
} // Pope (1976)
