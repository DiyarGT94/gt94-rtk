// Geodazi core — Compact RINEX (Hatanaka) to RINEX. Implements CRINEX 1.0 (RINEX 2) and 3.x (RINEX 3/4),
import { fail } from "./msg.js";
// after Y. Hatanaka (2008), "A Compression Format and Tools for GNSS Observation Data", Bull. GSI 55.
export const isCrinex = (text) => /CRINEX VERS\s+\/ TYPE/.test(text.slice(0, 200));
function patch(prev, d) {
  // text difference: blank keeps, '&' writes a blank
  const n = Math.max(prev.length, d.length);
  let o = "";
  for (let i = 0; i < n; i++) {
    const c = d.charCodeAt(i);
    o += i >= d.length || c === 32 ? (i < prev.length ? prev[i] : " ") : c === 38 ? " " : d[i];
  }
  return o;
}
class Arc {
  // n-th order differences of an integer series, exact for |value| < 2^53
  constructor(order, v) {
    this.max = order;
    this.d = [v];
  }
  next(x) {
    // d[k] is the k-th difference at the latest epoch; each record carries the highest one
    const d = this.d;
    if (d.length <= this.max) d.push(x);
    else d[d.length - 1] = x;
    for (let i = d.length - 2; i >= 0; i--) d[i] += d[i + 1];
    return d[0];
  }
}
const fmt = (v, dec) => {
  if (v === null) return dec === 3 ? "              " : "";
  const neg = v < 0,
    a = Math.abs(v),
    q = 10 ** dec,
    i = Math.floor(a / q),
    f = String(a - i * q).padStart(dec, "0");
  let s = (neg ? "-" : "") + (i === 0 ? (neg ? "" : "") : String(i)) + "." + f;
  if (i === 0) s = (neg ? "-" : "") + "." + f;
  return s;
};
export function crx2rnx(text) {
  const L = text.split(/\r?\n/),
    out = [];
  let p = 0;
  const cv = parseFloat(L[0].slice(0, 9)),
    v3 = cv >= 3;
  p = 2;
  const nobs = {};
  let n2 = 0,
    sys = "",
    ver = 0;
  for (; p < L.length; p++) {
    const l = L[p],
      lab = l.slice(60).trim();
    out.push(l);
    if (lab === "RINEX VERSION / TYPE") ver = parseFloat(l);
    else if (lab === "# / TYPES OF OBSERV" && l.slice(0, 6).trim()) n2 = parseInt(l);
    else if (lab === "SYS / # / OBS TYPES" && l[0] !== " ") nobs[l[0]] = parseInt(l.slice(3, 6));
    else if (lab === "END OF HEADER") {
      p++;
      break;
    }
  }
  let ep = "",
    clk = null;
  const st = new Map();
  const maxObs = v3 ? 0 : n2;
  while (p < L.length) {
    let l = L[p++];
    if (l === undefined) break;
    if (l === "" && p >= L.length) break;
    if (v3 ? l[0] === ">" : l[0] === "&") {
      ep = v3 ? l : " " + l.slice(1);
      clk = null;
      st.clear();
    } else ep = patch(ep, l);
    const flag = +ep[v3 ? 31 : 28] || 0,
      ns = parseInt(ep.slice(v3 ? 32 : 29, v3 ? 35 : 32)) || 0;
    if (flag > 1) {
      // event records follow uncompressed
      out.push(ep.replace(/\s+$/, ""));
      for (let i = 0; i < ns; i++) out.push(L[p++] ?? "");
      if (v3) ep = "";
      continue;
    }
    const cl = L[p++] ?? "";
    let co = null;
    if (cl.trim() !== "") {
      const m = /^(\d)&(-?\d+)/.exec(cl);
      if (m) {
        clk = new Arc(+m[1], +m[2]);
        co = +m[2];
      } else if (clk) co = clk.next(+cl);
    } else clk = null;
    const list = [];
    for (let i = 0, q = v3 ? 41 : 32; i < ns; i++, q += 3) list.push(ep.slice(q, q + 3));
    if (v3) out.push(ep.slice(0, 35).replace(/\s+$/, "") + (co === null ? "" : "      " + fmt(co, 12).padStart(15)));
    else {
      for (let i = 0; i < ns || i === 0; i += 12) {
        let s = i === 0 ? ep.slice(0, 32) : " ".repeat(32);
        s += list.slice(i, i + 12).join("");
        if (i === 0 && co !== null) s = s.padEnd(68) + fmt(co, 9).padStart(12);
        out.push(s.replace(/\s+$/, ""));
      }
    }
    const seen = new Set();
    for (const sat of list) {
      const n = v3 ? nobs[sat[0]] || 0 : maxObs,
        dl = L[p++] ?? "";
      let s = st.get(sat);
      if (!s) {
        s = { a: new Array(n).fill(null), f: "" };
        st.set(sat, s);
      }
      seen.add(sat);
      let q = 0;
      const val = new Array(n).fill(null);
      for (let k = 0; k < n; k++) {
        if (q >= dl.length) {
          s.a[k] = null;
          q = dl.length + 1;
          continue;
        }
        let e = dl.indexOf(" ", q);
        if (e < 0) e = dl.length;
        const w = dl.slice(q, e);
        q = e + 1;
        if (w === "") {
          s.a[k] = null;
          continue;
        }
        if (w[1] === "&") {
          val[k] = +w.slice(2);
          s.a[k] = new Arc(+w[0], val[k]);
        } else if (s.a[k]) val[k] = s.a[k].next(+w);
        else
          fail(
            `CRINEX: ${sat} için başlangıç değeri yok (satır ${p})`,
            `CRINEX: ${sat} has no start value; the file is damaged.`
          );
      }
      s.f = patch(s.f, q <= dl.length ? dl.slice(q) : "");
      let r = v3 ? sat.replace(/^ /, "G") : "";
      for (let k = 0; k < n; k++) {
        r += val[k] === null ? " ".repeat(14) : fmt(val[k], 3).padStart(14);
        r += val[k] === null ? "  " : (s.f[2 * k] || " ") + (s.f[2 * k + 1] || " ");
        if (!v3 && (k % 5 === 4 || k === n - 1)) {
          out.push(r.replace(/\s+$/, ""));
          r = "";
        }
      }
      if (v3) out.push(r.replace(/\s+$/, ""));
    }
    for (const k of st.keys()) if (!seen.has(k)) st.delete(k);
  }
  return out.join("\n") + "\n";
}
