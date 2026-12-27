// Geodazi core — first look at an observation file: tracking, gaps, cycle slips, signal strength, code multipath and the sky plot.
import { Picker, PAIRS } from "./signals.js";
import { C, R2D } from "./const.js";
import { ecef2geo, enuMat } from "./geo.js";
import { azel, solveCode } from "./spp.js";
export function quality(obs, eph = null, opt = {}) {
  const pk = new Picker(obs.types, obs.hdr.slot || {}),
    E = obs.ep,
    dt = obs.hdr.interval || 30,
    sat = {},
    count = [],
    step = Math.max(1, Math.floor(E.length / 360));
  let gaps = 0,
    slips = 0,
    nobs = 0;
  for (let i = 0; i < E.length; i++) {
    const e = E[i];
    if (i && e.t - E[i - 1].t > 1.8 * dt) gaps++;
    const c = {};
    for (const s in e.sat) {
      const bands = pk.bands(s[0]).sort(),
        P = PAIRS[s[0]] && PAIRS[s[0]].find((p) => p.every((b) => bands.includes(b))),
        a = P && pk.get(e, s, P[0], { needL: true }),
        b = P && pk.get(e, s, P[1], { needL: true }),
        any = a || bands.map((x) => pk.get(e, s, x)).find(Boolean);
      if (!any) continue;
      nobs++;
      c[s[0]] = (c[s[0]] || 0) + 1;
      const q = (sat[s] ||= { sat: s, n: 0, arcs: [], slips: 0, snr: [0, 0], mp: [], last: null, gf: null });
      q.n++;
      q.snr[0] += any.S || 0;
      q.snr[1] += any.S ? 1 : 0;
      if (!q.last || e.t - q.last > 1.8 * dt) {
        q.arcs.push([e.t, e.t]);
        q.gf = null;
        q.cur = null;
      } else q.arcs[q.arcs.length - 1][1] = e.t;
      if (a && b) {
        const f1 = pk.freq(s, P[0]),
          f2 = pk.freq(s, P[1]),
          l1 = C / f1,
          l2 = C / f2,
          gf = a.L * l1 - b.L * l2,
          mw = a.L - b.L - ((f1 - f2) / (f1 + f2)) * (a.P / l1 + b.P / l2);
        if (
          (q.gf !== null && (Math.abs(gf - q.gf) > 0.05 + 0.002 * dt || Math.abs(mw - q.mw) > 6)) ||
          a.lli & 1 ||
          b.lli & 1
        ) {
          if (q.gf !== null) {
            q.slips++;
            slips++;
          }
          q.cur = null;
        }
        q.gf = gf;
        q.mw = q.cur ? q.mw + (mw - q.mw) / Math.min(50, ++q.cur.k) : mw;
        const al = (f1 / f2) ** 2,
          mp = a.P - (1 + 2 / (al - 1)) * a.L * l1 + (2 / (al - 1)) * b.L * l2;
        if (!q.cur) {
          q.cur = { k: 1, m: mp, s: 0, n: 1 };
          q.mp.push(q.cur);
        } else {
          const u = q.cur;
          u.n++;
          const d = mp - u.m;
          u.m += d / u.n;
          u.s += d * (mp - u.m);
        }
      }
      q.last = e.t;
    }
    if (i % step === 0) count.push({ t: e.t, ...c });
  }
  const list = Object.values(sat)
    .sort((a, b) => (a.sat < b.sat ? -1 : 1))
    .map((q) => {
      const A = q.mp.filter((u) => u.n > 20),
        n = A.reduce((s, u) => s + u.n, 0);
      return {
        sat: q.sat,
        n: q.n,
        arcs: q.arcs,
        slips: q.slips,
        snr: q.snr[1] ? q.snr[0] / q.snr[1] : null,
        mp: n ? Math.sqrt(A.reduce((s, u) => s + u.s, 0) / n) : null
      };
    });
  let sky = null,
    pos = null;
  if (eph) {
    for (let i = 0; i < E.length && !pos; i += Math.max(1, E.length >> 4)) {
      const r = solveCode(E[i], pk, eph, { mask: 5, iono: opt.iono, phone: obs.hdr.phone });
      if (r && r.df > 0) pos = r.x;
    }
    if (pos) {
      const g = ecef2geo(...pos),
        R = enuMat(g.lat, g.lon);
      sky = {};
      const st = Math.max(1, Math.round(300 / dt));
      for (let i = 0; i < E.length; i += st)
        for (const s in E[i].sat) {
          const q = eph.state(s, E[i].t, -0.075);
          if (!q) continue;
          const d = [q.p[0] - pos[0], q.p[1] - pos[1], q.p[2] - pos[2]],
            r = Math.hypot(...d),
            a = azel(
              d.map((v) => v / r),
              R
            );
          if (a.el > 0) (sky[s] ||= []).push([Math.round(a.az * R2D * 10) / 10, Math.round(a.el * R2D * 10) / 10]);
        }
    }
  }
  const tot = count.map((c) => ({ t: c.t, n: Object.entries(c).reduce((a, [k, v]) => a + (k === "t" ? 0 : v), 0) })),
    med = tot.map((c) => c.n).sort((a, b) => a - b)[tot.length >> 1] || 0,
    drops = [];
  for (const c of tot)
    if (c.n < 0.5 * med) {
      const L = drops[drops.length - 1];
      if (L && c.t - L[1] < 1800) L[1] = c.t;
      else drops.push([c.t, c.t]);
    }
  /* every constellation lost at once: jamming, or a receiver fault */ const span = E[E.length - 1].t - E[0].t,
    expect = Math.round(span / dt) + 1;
  return {
    t0: E[0].t,
    t1: E[E.length - 1].t,
    dt,
    epochs: E.length,
    expect,
    complete: Math.min(1, E.length / expect),
    gaps,
    slips,
    nobs,
    perEpoch: nobs / E.length,
    oPerSlip: slips ? nobs / slips : null,
    sats: list,
    count,
    drops,
    sky,
    pos,
    systems: Object.keys(obs.types).filter((s) => list.some((q) => q.sat[0] === s)),
    dual: Object.keys(obs.types).filter(
      (s) => PAIRS[s] && PAIRS[s].some((p) => p.every((b) => pk.bands(s).includes(b)))
    )
  };
}
