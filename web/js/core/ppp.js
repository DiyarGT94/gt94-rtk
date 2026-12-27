// Geodazi core — precise point positioning (static or kinematic), ionosphere-free, multi-GNSS, float ambiguities.
// Kalman filter; station states: X Y Z, one clock per system, zenith wet delay, two gradients, one ambiguity per arc.
import { C, OMGE, D2R, R2D } from "./const.js";
import { ecef2geo, enuMat, ecef2enu, enu2ecef, covEnu } from "./geo.js";
import { Picker, ifCoef, findArcs } from "./signals.js";
import { Troposphere, gradMap, solidTide, poleTide, oceanLoad, windup, shapiro } from "./models.js";
import { sunMoon, bodyAxes, inShadow, pcv, antFreq } from "./eph.js";
import { solveCode, azel, dopsOf } from "./spp.js";
import { dot, norm } from "./mat.js";

const SW = { G: 1, E: 1, R: 1.5, C: 1.8, J: 1.5 }; // phase sigma factor per system
const CW = { G: 1, E: 1, R: 3, C: 2, J: 1.5 }; // code sigma factor per system

import { M, fail } from "./msg.js";
export class Kalman {
  // compact state container: rows are allocated on demand and freed when an arc ends
  constructor(cap = 96) {
    this.cap = cap;
    this.n = 0;
    this.x = new Float64Array(cap);
    this.P = new Float64Array(cap * cap);
    this.K = new Float64Array(cap);
  }
  grow() {
    const c = this.cap * 2,
      x = new Float64Array(c),
      P = new Float64Array(c * c);
    x.set(this.x);
    for (let i = 0; i < this.n; i++) for (let j = 0; j < this.n; j++) P[i * c + j] = this.P[i * this.cap + j];
    this.cap = c;
    this.x = x;
    this.P = P;
    this.K = new Float64Array(c);
  }
  add(v, q) {
    if (this.n === this.cap) this.grow();
    const i = this.n++,
      c = this.cap;
    this.x[i] = v;
    for (let j = 0; j < this.n; j++) this.P[i * c + j] = this.P[j * c + i] = 0;
    this.P[i * c + i] = q;
    return i;
  }
  reset(i, v, q) {
    const c = this.cap;
    this.x[i] = v;
    for (let j = 0; j < this.n; j++) this.P[i * c + j] = this.P[j * c + i] = 0;
    this.P[i * c + i] = q;
  }
  remove(i) {
    // the last state moves into slot i; returns the index that moved
    const c = this.cap,
      l = --this.n;
    if (i === l) return -1;
    this.x[i] = this.x[l];
    for (let j = 0; j < l; j++) if (j !== i) this.P[i * c + j] = this.P[j * c + i] = this.P[l * c + j];
    this.P[i * c + i] = this.P[l * c + l];
    return l;
  }
  update(idx, val, v, r) {
    // scalar measurement: sparse row (idx, val), innovation v, variance r; returns innovation variance
    const c = this.cap,
      n = this.n,
      P = this.P,
      K = this.K;
    for (let i = 0; i < n; i++) {
      let s = 0;
      const o = i * c;
      for (let k = 0; k < idx.length; k++) s += P[o + idx[k]] * val[k];
      K[i] = s;
    }
    let S = r;
    for (let k = 0; k < idx.length; k++) S += K[idx[k]] * val[k];
    const g = v / S;
    for (let i = 0; i < n; i++) this.x[i] += K[i] * g;
    for (let i = 0; i < n; i++) {
      const a = K[i] / S,
        o = i * c;
      if (a !== 0) for (let j = i; j < n; j++) P[o + j] -= a * K[j];
    }
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) P[j * c + i] = P[i * c + j];
    return S;
  }
  innov(idx, val) {
    const c = this.cap,
      P = this.P;
    let S = 0;
    for (let k = 0; k < idx.length; k++) {
      let s = 0;
      const o = idx[k] * c;
      for (let l = 0; l < idx.length; l++) s += P[o + idx[l]] * val[l];
      S += s * val[k];
    }
    return S;
  }
  save() {
    return { n: this.n, cap: this.cap, x: this.x.slice(0, this.n), P: this.P.slice(0, this.n * this.cap) };
  }
  load(s) {
    this.n = s.n;
    this.x.set(s.x);
    this.P.set(s.P);
  }
}

export function sigIf(el, sys, opt) {
  const se = Math.sin(el),
    k = SW[sys] || 2;
  return {
    L: (opt.sigL * 3 * k * Math.sqrt(1 + 1 / (se * se))) / Math.SQRT2,
    P: (opt.sigP * 3 * (CW[sys] || 2) * Math.sqrt(1 + 1 / (se * se))) / Math.SQRT2
  };
}

// Everything that turns a raw observation into "observed minus computed" for one station
export class Station {
  constructor(o) {
    // {pos, dHEN, antenna, antennas, erp, blq, t, geoid, met, trop}
    Object.assign(this, o);
    const g = (this.g = ecef2geo(...o.pos));
    this.R = enuMat(g.lat, g.lon);
    this.N = o.geoid ? o.geoid.N(g.lat * R2D, g.lon * R2D) : 0;
    this.arp = [o.dHEN[1], o.dHEN[2], o.dHEN[0]]; // E N U
    this.tz = new Troposphere(g.lat, g.lon, g.h, o.t, { N: this.N, met: o.met });
    this.wu = {};
    this.rx = o.antenna && o.antennas ? o.antennas.receiver(o.antenna) : null;
  }
  tide(t, sm) {
    const g = this.g,
      x = this.pos,
      d = solidTide(x, t, sm.sun, sm.moon);
    let e = [0, 0, 0];
    const p = this.erp && this.erp.at(t);
    if (p) {
      const q = poleTide(g.lat, g.lon, t, p.xp, p.yp);
      e = q.slice();
    }
    if (this.blq) {
      const q = oceanLoad(t, this.blq);
      for (let i = 0; i < 3; i++) e[i] += q[i];
    }
    const f = enu2ecef(this.R, e);
    return [d[0] + f[0], d[1] + f[1], d[2] + f[2]];
  }
}
export const DEF = {
  mode: "static",
  sys: "GRE",
  mask: 7.5,
  sigL: 0.002,
  sigP: 0.3,
  zwd0: 0.2,
  qZwd: 5e-5,
  grad0: 0.003,
  qGrad: 1.667e-6,
  posSig: 100,
  qPos: 30,
  tides: true,
  pcv: true,
  gradients: true,
  node: "auto",
  minSat: 4,
  k0: 4.5
};

export function runPpp(obs, eph, ctx = {}, options = {}, progress = null) {
  const opt = { ...DEF, ...options },
    pk = new Picker(obs.types, ctx.slot || obs.hdr.slot),
    log = [],
    pairs = {};
  for (const s of opt.sys) {
    if (!pk.T[s]) continue;
    const has = [...(eph.sats || [])].some((x) => x[0] === s);
    if (!has) continue;
    const p = opt.pairs?.[s] || pk.pair(s, obs.ep);
    if (p) pairs[s] = p;
  }
  if (!Object.keys(pairs).length)
    fail(
      "Çift frekanslı faz ölçüsü bulunamadı. PPP için aynı uyduda iki frekans gerekir (L1+L2 veya L1+L5).",
      "No dual-frequency phase observations. PPP needs two frequencies on the same satellite (L1+L2 or L1+L5)."
    );
  const arcs = findArcs(obs, pk, pairs, opt),
    A = ctx.antennas || null;
  let x0 = ctx.pos || null;
  {
    const cand = [];
    const step = Math.max(1, Math.floor(obs.ep.length / 25));
    for (let i = 0; i < obs.ep.length && cand.length < 15; i += step) {
      const s = solveCode(obs.ep[i], pk, eph, {
        sys: Object.keys(pairs).join(""),
        pairs,
        x0: obs.hdr.pos && norm(obs.hdr.pos) > 6e6 ? obs.hdr.pos : undefined,
        iono: ctx.iono
      });
      if (s && s.df > 0 && s.dop && s.dop.pdop < 6) cand.push(s.x);
    }
    if (cand.length) x0 = [0, 1, 2].map((k) => cand.map((c) => c[k]).sort((a, b) => a - b)[cand.length >> 1]);
    if (!x0 && obs.hdr.pos && norm(obs.hdr.pos) > 6e6) x0 = obs.hdr.pos.slice();
    if (!x0)
      fail(
        "Yaklaşık konum bulunamadı: bu saatler için yörünge verisi yok ya da uydu sayısı yetersiz.",
        "No approximate position: there is no orbit data for these hours, or too few satellites."
      );
  }
  const clkCoarse = eph.kind === "sp3" && eph.clkDt > 301,
    nodeOnly = opt.node === "auto" ? clkCoarse : !!opt.node;
  if (nodeOnly)
    log.push(
      M(
        `Uydu saatleri ${eph.clkDt} s aralıklı: yalnız bu anlardaki epoklar işlendi, araya saat enterpolasyonu yapılmadı.`,
        `The satellite clocks are ${eph.clkDt} s apart: only the epochs at those times were used, clocks were not interpolated.`
      )
    );
  let st = new Station({
    pos: x0,
    dHEN: obs.hdr.dHEN,
    antenna: opt.pcv ? obs.hdr.antType : null,
    antennas: A,
    erp: opt.tides ? ctx.erp : null,
    blq: ctx.blq,
    t: obs.hdr.t0 + 43200 * 0 + (obs.hdr.t1 - obs.hdr.t0) / 2,
    geoid: ctx.geoid,
    met: ctx.met
  });
  if (opt.pcv && A) {
    if (!st.rx)
      log.push(
        M(
          `Alıcı anteni kalibrasyon tablosunda yok (${obs.hdr.antType.trim() || "boş"}); anten faz merkezi düzeltmesi uygulanmadı.`,
          `The receiver antenna is not in the calibration table (${obs.hdr.antType.trim() || "empty"}); no phase centre correction was applied.`
        )
      );
    else if (st.rx.substituted)
      log.push(
        M(
          `Bu kubbe için kalibrasyon yok; yerine ${st.rx.substituted} kullanıldı.`,
          `No calibration with this radome; ${st.rx.substituted} was used instead.`
        )
      );
  }
  const kf = new Kalman(80),
    S = ["X", "Y", "Z"],
    ix = { amb: new Map() };
  for (let i = 0; i < 3; i++) kf.add(x0[i], opt.posSig ** 2);
  const sysL = Object.keys(pairs);
  ix.clk = {};
  for (const s of sysL) ix.clk[s] = kf.add(0, 0);
  ix.zwd = kf.add(st.tz.zwd0(), opt.zwd0 ** 2);
  if (opt.gradients) {
    ix.gn = kf.add(0, opt.grad0 ** 2);
    ix.ge = kf.add(0, opt.grad0 ** 2);
  }
  const series = [],
    resid = [],
    used = {},
    rej = {},
    counts = { ep: 0, obs: 0, rej: 0, skipped: 0 };
  let tl = null,
    last = null,
    sum = { l: 0, p: 0, nl: 0, np: 0 },
    shadowEnd = {};
  const names = {};
  const every = opt.every || 0;
  for (let ie = 0; ie < obs.ep.length; ie++) {
    const e = obs.ep[ie],
      t = e.t;
    if (progress && ie % 60 === 0) progress(ie / obs.ep.length);
    if (e.flag > 1) continue;
    if (nodeOnly && !eph.onNode(t)) continue;
    if (every && Math.abs(t / every - Math.round(t / every)) * every > 0.6) continue;
    const xr0 = [kf.x[0], kf.x[1], kf.x[2]];
    const sm = sunMoon(t, (ctx.erp && ctx.erp.at(t)?.dut) || 0);
    let near = null;
    const sats = [];
    for (const s in e.sat) {
      const p = pairs[s[0]];
      if (!p) continue;
      const aid = arcs.id[s] ? arcs.id[s][ie] : -1;
      if (aid < 0 || arcs.arcs[aid].drop) continue;
      const f1 = pk.freq(s, p[0]),
        f2 = pk.freq(s, p[1]),
        a = pk.get(e, s, p[0], { needL: true }),
        b = pk.get(e, s, p[1], { needL: true });
      if (!a || !b) continue;
      const [c1, c2] = ifCoef(f1, f2);
      const P = c1 * a.P + c2 * b.P,
        L = (c1 * a.L * C) / f1 + (c2 * b.L * C) / f2;
      const s0 = eph.state(s, t, -a.P / C);
      if (!s0) {
        counts.skipped++;
        continue;
      }
      const q = eph.state(s, t, -a.P / C - (s0.clk - s0.rel));
      if (!q) {
        counts.skipped++;
        continue;
      }
      if (nodeOnly && q.off > 1.5) {
        counts.skipped++;
        continue;
      }
      sats.push({ s, sys: s[0], aid, P, L, f1, f2, c1, c2, p, q, S: a.S, code: a.a + b.a });
    }
    if (sats.length < opt.minSat) continue;
    // time update
    const dt = tl === null ? 0 : t - tl;
    tl = t;
    const cap = kf.cap;
    if (dt > 0) {
      kf.P[ix.zwd * cap + ix.zwd] += opt.qZwd ** 2 * dt;
      if (opt.gradients) {
        kf.P[ix.gn * cap + ix.gn] += opt.qGrad ** 2 * dt;
        kf.P[ix.ge * cap + ix.ge] += opt.qGrad ** 2 * dt;
      }
    }
    if (opt.mode === "kinematic") {
      const c = solveCode(e, pk, eph, { sys: sysL.join(""), pairs, x0: xr0, iono: ctx.iono });
      for (let i = 0; i < 3; i++) {
        if (c && dt > 0) {
          kf.reset(i, c.x[i], opt.qPos ** 2);
        }
      }
    }
    const xr = [kf.x[0], kf.x[1], kf.x[2]];
    if (Math.hypot(xr[0] - st.pos[0], xr[1] - st.pos[1], xr[2] - st.pos[2]) > 50)
      st = new Station({ ...st, pos: xr.slice(), t });
    const R = st.R;
    const td = opt.tides ? st.tide(t, sm) : [0, 0, 0],
      ao = enu2ecef(R, st.arp),
      xa = [xr[0] + td[0] + ao[0], xr[1] + td[1] + ao[1], xr[2] + td[2] + ao[2]],
      zhd = st.tz.zhd(t);
    const rows = [];
    for (const q of sats) {
      // geometry and corrections that do not depend on the filter state
      let ps = q.q.p;
      const ax = bodyAxes(ps, sm.sun);
      if (inShadow(ps, sm.sun)) shadowEnd[q.s] = t;
      q.shadow = shadowEnd[q.s] !== undefined && t - shadowEnd[q.s] < 1800;
      let dpcv = 0;
      if (A && opt.pcv) {
        const sa = A.satellite(q.s, t);
        if (sa) {
          const F1 = antFreq(sa, q.sys, q.p[0]),
            F2 = antFreq(sa, q.sys, q.p[1]);
          if (F1 && F2) {
            const o = [0, 1, 2].map((i) => q.c1 * F1.o[i] + q.c2 * F2.o[i]);
            ps = [0, 1, 2].map((i) => ps[i] + ax.ex[i] * o[0] + ax.ey[i] * o[1] + ax.ez[i] * o[2]);
            const lv = [xa[0] - ps[0], xa[1] - ps[1], xa[2] - ps[2]],
              nad = Math.acos(Math.min(1, dot(lv, ax.ez) / norm(lv))) * R2D;
            dpcv += q.c1 * pcv(F1, nad, sa.z0, sa.dz) + q.c2 * pcv(F2, nad, sa.z0, sa.dz);
          }
        }
      }
      const dx = ps[0] - xa[0],
        dy = ps[1] - xa[1],
        dz = ps[2] - xa[2],
        r = Math.sqrt(dx * dx + dy * dy + dz * dz),
        ev = [dx / r, dy / r, dz / r],
        ae = azel(ev, R);
      q.az = ae.az;
      q.el = ae.el;
      if (q.el < opt.mask * D2R) continue;
      q.en = ecef2enu(R, ev);
      if (st.rx) {
        const F1 = antFreq(st.rx, q.sys, q.p[0]),
          F2 = antFreq(st.rx, q.sys, q.p[1]);
        if (F1 && F2) {
          const z = 90 - q.el * R2D,
            u = q.en,
            off = (F) => -(F.o[1] * u[0] + F.o[0] * u[1] + F.o[2] * u[2]) + pcv(F, z, st.rx.z0, st.rx.dz);
          dpcv += q.c1 * off(F1) + q.c2 * off(F2);
        }
      }
      const [mh, mw] = st.tz.map(q.el),
        mg = gradMap(q.el) * 1;
      st.wu[q.s] = windup(ps, xa, ax, R, st.wu[q.s]);
      const lamN = C / (q.f1 + q.f2);
      q.rho = r + (OMGE * (ps[0] * xa[1] - ps[1] * xa[0])) / C + shapiro(ps, xa) - C * q.q.clk + zhd * mh + dpcv;
      q.ev = ev;
      q.mw = mw;
      q.gn = mg * Math.cos(q.az);
      q.ge = mg * Math.sin(q.az);
      q.wu = st.wu[q.s] * lamN;
      q.sg = sigIf(q.el, q.sys, opt);
      if (q.q.span > 31) q.sg.L = Math.hypot(q.sg.L, 0.00025 * Math.sqrt(q.q.off) * 2);
      if (q.shadow) q.sg.L *= 3;
      rows.push(q);
    }
    if (rows.length < opt.minSat) continue;
    const lin = (q) =>
      q.rho -
      (q.ev[0] * (kf.x[0] - xr[0]) + q.ev[1] * (kf.x[1] - xr[1]) + q.ev[2] * (kf.x[2] - xr[2])) +
      kf.x[ix.clk[q.sys]] +
      q.mw * kf.x[ix.zwd] +
      (opt.gradients ? q.gn * kf.x[ix.gn] + q.ge * kf.x[ix.ge] : 0);
    for (const s of sysL) {
      const L = rows
        .filter((q) => q.sys === s)
        .map((q) => q.P - (lin(q) - kf.x[ix.clk[s]]))
        .sort((a, b) => a - b);
      kf.reset(ix.clk[s], L.length ? L[L.length >> 1] : 0, L.length ? 1e4 : 1e-4);
    }
    const live = new Set();
    for (const q of rows) live.add(q.s); // ambiguities: new arc -> new state; dead arcs are dropped
    for (const [s, a] of [...ix.amb]) {
      const now = arcs.id[s] ? arcs.id[s][ie] : -1;
      if ((now >= 0 && now !== a.aid) || t - a.t > 3600) {
        const mv = kf.remove(a.i);
        if (mv >= 0) for (const b of ix.amb.values()) if (b.i === mv) b.i = a.i;
        ix.amb.delete(s);
      }
    }
    for (const q of rows) {
      let a = ix.amb.get(q.s);
      if (!a) {
        a = { i: kf.add(q.L - q.wu - lin(q), 3600), aid: q.aid, t };
        ix.amb.set(q.s, a);
        counts.amb = (counts.amb || 0) + 1;
      }
      a.t = t;
      q.amb = a;
    }
    // measurement update with a rejection loop
    let bad = new Set(),
      badP = new Set(),
      snap = kf.save(),
      n = 0,
      ok = false;
    const idxOf = (q, ph) => {
      const i = [0, 1, 2, ix.clk[q.sys], ix.zwd],
        v = [-q.ev[0], -q.ev[1], -q.ev[2], 1, q.mw];
      if (opt.gradients) {
        i.push(ix.gn, ix.ge);
        v.push(q.gn, q.ge);
      }
      if (ph) {
        i.push(q.amb.i);
        v.push(1);
      }
      return [i, v];
    };
    for (let it = 0; it < 8; it++) {
      if (it) kf.load(snap);
      n = 0;
      for (const q of rows)
        if (!bad.has(q.s)) {
          if (!badP.has(q.s)) {
            const [i, v] = idxOf(q, false);
            kf.update(i, v, q.P - lin(q), q.sg.P ** 2);
          }
          const [i, v] = idxOf(q, true);
          kf.update(i, v, q.L - q.wu - lin(q) - kf.x[q.amb.i], q.sg.L ** 2);
          n++;
        }
      let w = null,
        wp = null;
      for (const q of rows)
        if (!bad.has(q.s)) {
          q.vL = q.L - q.wu - lin(q) - kf.x[q.amb.i];
          q.vP = q.P - lin(q);
          const a = Math.abs(q.vL / q.sg.L),
            b = Math.abs(q.vP / q.sg.P);
          if (!w || a > w.a) w = { a, q };
          if (!badP.has(q.s) && (!wp || b > wp.b)) wp = { b, q };
        }
      if (w && w.a > opt.k0 && rows.length - bad.size > opt.minSat) {
        bad.add(w.q.s);
        continue;
      }
      if (wp && wp.b > opt.k0) {
        badP.add(wp.q.s);
        continue;
      }
      ok = n >= opt.minSat;
      break;
    }
    for (const s of bad) {
      counts.rej++;
      rej[s] = (rej[s] || 0) + 1;
      const a = ix.amb.get(s);
      a.rj = (a.rj || 0) + 1;
      if (a.rj >= 3) {
        const q = rows.find((r) => r.s === s);
        kf.reset(a.i, q.L - q.wu - lin(q), 3600);
        a.rj = 0;
      }
    }
    for (const q of rows) if (!bad.has(q.s)) q.amb.rj = 0;
    if (!ok) continue;
    counts.ep++;
    counts.obs += n;
    const c = kf.cap,
      Q = new Float64Array(9);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) Q[3 * i + j] = kf.P[i * c + j];
    for (const q of rows)
      if (!bad.has(q.s)) {
        used[q.s] = (used[q.s] || 0) + 1;
        names[q.s] = q.code;
        sum.l += q.vL ** 2;
        sum.nl++;
        if (!badP.has(q.s)) {
          sum.p += q.vP ** 2;
          sum.np++;
        }
        sum.w = (sum.w || 0) + (q.vL / q.sg.L) ** 2;
        resid.push([t, q.s, q.az, q.el, q.vL, badP.has(q.s) ? NaN : q.vP]);
      }
    const D = dopsOf(rows.filter((q) => !bad.has(q.s)).map((q) => q.en));
    last = { t, x: [kf.x[0], kf.x[1], kf.x[2]], Q };
    series.push({
      t,
      x: last.x,
      Q,
      n,
      pdop: D ? D.pdop : NaN,
      gdop: D ? D.gdop : NaN,
      clk: kf.x[ix.clk[sysL[0]]] / C,
      zhd,
      zwd: kf.x[ix.zwd],
      szwd: Math.sqrt(kf.P[ix.zwd * c + ix.zwd]),
      gn: opt.gradients ? kf.x[ix.gn] : 0,
      ge: opt.gradients ? kf.x[ix.ge] : 0
    });
  }
  if (!last)
    fail(
      "Hiçbir epok işlenemedi. Gözlem ve yörünge dosyaları aynı günü kapsıyor mu?",
      "No epoch could be processed. Do the observation and orbit files cover the same day?"
    );
  const step = series.length > 1 ? (series[series.length - 1].t - series[0].t) / (series.length - 1) : 30,
    m0 = Math.sqrt(sum.w / Math.max(1, sum.nl)),
    scale = Math.sqrt(Math.max(1, 300 / step)) * Math.max(1, m0),
    Qs = last.Q.map((v) => v * scale * scale),
    g = ecef2geo(...last.x),
    Re = enuMat(g.lat, g.lon);
  if (A && A.missing.size)
    log.push(
      M(
        `Anten tablosunda henüz olmayan uydular için blok ortalaması kullanıldı: ${[...A.missing].join(", ")}`,
        `Block mean offsets were used for satellites that are not in the antenna table yet: ${[...A.missing].join(", ")}`
      )
    );
  return {
    kind: "ppp",
    mode: opt.mode,
    x: last.x,
    Q: Qs,
    Qenu: covEnu(Re, Qs),
    scale,
    m0,
    geo: g,
    t0: series[0].t,
    t1: series[series.length - 1].t,
    tMean: (series[0].t + series[series.length - 1].t) / 2,
    step,
    series,
    resid,
    used,
    rej,
    counts,
    arcs: { n: arcs.arcs.length, short: arcs.short, slips: arcs.slips, list: arcs.arcs },
    pairs,
    codes: names,
    rms: { L: Math.sqrt(sum.l / Math.max(1, sum.nl)), P: Math.sqrt(sum.p / Math.max(1, sum.np)) },
    frame: eph.frame,
    clkSrc: eph.clkSrc,
    clkDt: eph.clkDt,
    orbit: eph.agency,
    log,
    opt,
    antenna: st.rx ? st.rx.name : null,
    trop: st.tz.src,
    x0,
    nodeOnly
  };
}
