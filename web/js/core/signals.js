// Geodazi core — which observations to use, and cycle-slip / arc analysis.
import { CODE_PRIO, freqOf, C } from "./const.js";
// Default band pairs. IGS clocks refer to these ionosphere-free pairs, so keep them for precise work.
export const PAIRS = {
  G: [
    [1, 2],
    [1, 5]
  ],
  R: [[1, 2]],
  E: [
    [1, 5],
    [1, 7]
  ],
  C: [
    [2, 6],
    [2, 7],
    [1, 5]
  ],
  J: [
    [1, 2],
    [1, 5]
  ]
};
export class Picker {
  // observation access by satellite and band, with per-type indices prepared once
  constructor(types, slot = {}) {
    this.T = {};
    this.slot = slot;
    this.types = types;
    for (const s in types) {
      const m = (this.T[s] = {});
      const L = types[s];
      for (const t of L) {
        const b = +t[1],
          a = t[2];
        if (!CODE_PRIO[s]) continue;
        const o = ((m[b] ||= {})[a] ||= { P: -1, L: -1, D: -1, S: -1, a });
        const i = L.indexOf(t);
        if (t[0] === "C") o.P = i;
        else if (t[0] === "L") o.L = i;
        else if (t[0] === "D") o.D = i;
        else if (t[0] === "S") o.S = i;
      }
      for (const b in m) {
        const pr = (CODE_PRIO[s] && CODE_PRIO[s][b]) || "";
        m[b] = Object.values(m[b]).sort((x, y) => ((pr.indexOf(x.a) + 99) % 99) - ((pr.indexOf(y.a) + 99) % 99));
      }
    }
  }
  bands(sys) {
    return Object.keys(this.T[sys] || {}).map(Number);
  }
  freq(sat, b) {
    return freqOf(sat[0], b, sat[0] === "R" ? (this.slot[sat] ?? NaN) : 0);
  }
  get(e, sat, b, { needL = false, fix = null, needP = true } = {}) {
    // {P, L (cycles), D, S, lli, a}
    const L = this.T[sat[0]] && this.T[sat[0]][b],
      v = e.sat[sat];
    if (!L || !v) return null;
    const g = e.lli[sat];
    for (const c of L) {
      if (fix && c.a !== fix) continue;
      const P = c.P >= 0 ? v[c.P] : 0,
        ph = c.L >= 0 ? v[c.L] : 0;
      if ((needP && !P) || (needL && !ph) || (!P && !ph)) continue;
      return { P, L: ph, D: c.D >= 0 ? v[c.D] : 0, S: c.S >= 0 ? v[c.S] : 0, lli: c.L >= 0 ? g[c.L] : 0, a: c.a, b };
    }
    return null;
  }
  pair(sys, ep, want = null) {
    // the first default pair that the file really contains
    if (want) return want;
    const L = PAIRS[sys];
    if (!L || !this.T[sys]) return null;
    let best = null,
      bn = 0;
    const step = Math.max(1, Math.floor(ep.length / 40));
    for (const p of L) {
      if (!this.T[sys][p[0]] || !this.T[sys][p[1]]) continue;
      let n = 0;
      for (let i = 0; i < ep.length; i += step)
        for (const s in ep[i].sat)
          if (s[0] === sys && this.get(ep[i], s, p[0], { needL: true }) && this.get(ep[i], s, p[1], { needL: true }))
            n++;
      if (n > bn * 1.15) {
        best = p;
        bn = n;
      }
    }
    return best;
  }
}
export const ifCoef = (f1, f2) => {
  const a = (f1 * f1) / (f1 * f1 - f2 * f2);
  return [a, 1 - a];
};

// Arc analysis: numbers every continuous phase arc per satellite. Uses the full data rate even if the filter runs slower.
export function findArcs(obs, pk, pairs, opt = {}) {
  const dt = obs.hdr.interval || 30,
    gapMax = opt.gap ?? Math.max(5 * dt, 180),
    minLen = opt.minLen ?? Math.max(300, 6 * dt),
    st = {},
    out = { id: {}, slips: {}, arcs: [] };
  const gfBase = opt.gf ?? 0.05,
    n = obs.ep.length;
  for (let i = 0; i < n; i++) {
    const e = obs.ep[i];
    for (const s in e.sat) {
      const p = pairs[s[0]];
      if (!p) continue;
      const f1 = pk.freq(s, p[0]),
        f2 = pk.freq(s, p[1]);
      if (!f1 || !f2) continue;
      const a = pk.get(e, s, p[0], { needL: true }),
        b = pk.get(e, s, p[1], { needL: true });
      if (!a || !b) continue;
      const l1 = C / f1,
        l2 = C / f2,
        gf = a.L * l1 - b.L * l2,
        mw = a.L - b.L - (((f1 * a.P + f2 * b.P) / (f1 + f2)) * (f1 - f2)) / C,
        id = a.a + b.a;
      let q = st[s],
        why = "";
      if (!q) why = "start";
      else {
        const g = e.t - q.t;
        if (g > gapMax) why = "gap";
        else if (id !== q.id) why = "code";
        else if (a.lli & 1 || b.lli & 1) why = "LLI";
        else {
          const young = q.n < 3,
            lim = young ? 0.3 + 0.004 * g : gfBase + 0.0012 * g,
            rate = young ? 0 : q.rate,
            d = gf - q.gf - rate * g;
          if (Math.abs(d) > lim) why = "GF";
          else {
            const sd = Math.max(0.6, 4.5 * Math.sqrt(q.var / Math.max(1, q.n)));
            const lm = q.n > 5 ? Math.max(1.2, 4.5 * Math.sqrt(q.var)) : 6;
            if (Math.abs(mw - q.mw) > lm) {
              q.bad = (q.bad || 0) + 1;
              if (q.bad >= 2 || Math.abs(d) > lim * 0.7) why = "MW";
            } else q.bad = 0;
          }
        }
      }
      if (why) {
        const r = { s, id: out.arcs.length, i0: i, i1: i, n: 1, t0: e.t, t1: e.t, why, code: id };
        out.arcs.push(r);
        if (why !== "start") (out.slips[s] ||= []).push({ t: e.t, why });
        st[s] = { t: e.t, gf, mw, var: 0.25, n: 1, rate: 0, id, arc: r };
      } else {
        const g = e.t - q.t,
          r = (gf - q.gf) / g;
        q.rate = q.n < 2 ? r : q.rate * 0.7 + r * 0.3;
        if (!q.bad) {
          q.n++;
          const d = mw - q.mw;
          q.mw += d / Math.min(q.n, 300);
          q.var += (d * d - q.var) / Math.min(q.n, 300);
        }
        q.gf = gf;
        q.t = e.t;
        q.arc.i1 = i;
        q.arc.t1 = e.t;
        q.arc.n++;
      }
      (out.id[s] ||= new Int32Array(n).fill(-1))[i] = st[s].arc.id;
    }
  }
  out.short = 0;
  for (const a of out.arcs)
    if (a.t1 - a.t0 < minLen) {
      a.drop = true;
      out.short++;
    }
  return out;
}
