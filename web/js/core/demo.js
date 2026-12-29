// Geodazi core — a rehearsal without going to the field: real satellites and real station data of the example day, a base on the ITU pillar and a machine that is moved by calculation.
// Observations between the 30-second epochs are interpolated after removing the satellite geometry; the machine's movement is added to range and phase, with its own clock, cycles and noise.
import { ObsStore, RtcmWriter } from "./rtcm3.js";
import { Broadcast } from "./eph.js";
import { sagnacRange } from "./spp.js";
import { freqOf, C } from "./const.js";
import { ecef2geo, enuMat, enu2ecef, geo2ecef, tmInv, tm3, ELL } from "./geo.js";
import { rtcmObs, ephMsg, packRaw } from "./live.js";
import { leapAt } from "./time.js";
const F = { 1: 1575.42e6, 2: 1227.6e6, 5: 1176.45e6, 7: 1207.14e6, 6: 1268.52e6 },
  freq = (s, b, slot) => (s[0] === "C" && b === 2 ? 1561.098e6 : s[0] === "R" ? freqOf("R", b, slot[s] ?? NaN) : F[b]);
let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647,
  gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
export class Rehearsal {
  constructor(
    obs,
    nav,
    {
      from = 43200,
      base = [4208829.9194, 2334850.6586, 4171267.4444],
      h = 0.061,
      path = null,
      speed = 1.2,
      sys = "GE",
      noiseP = 0.25,
      noiseL = 0.003,
      badDoppler = false,
      slipEvery = 0,
      more = [],
      second = null,
      push = null
    } = {}
  ) {
    this.push = push;
    /* push: {at: seconds after the start, d: [east, north, up]}, somebody knocks the tripod of the base */ this.more =
      more.map((m, i) => ({
        speed: 1,
        s: 0,
        lever: null,
        ...m,
        amb: {},
        d0: null,
        w: new RtcmWriter(4 + i),
        clk: 3.7e-6 + i * 1.3e-6
      }));
    /* further machines; lever: a second antenna on the first machine, [forward, right] in metres */ this.b2 =
      second && { amb: {}, w: new RtcmWriter(3), clk: -4.4e-6 };
    this.second = second;
    this.bad = badDoppler;
    this.slips = slipEvery;
    /* two faults that can be switched on to test the safety logic */ this.o = obs;
    this.nav = nav;
    this.eph = new Broadcast(nav);
    this.slot = obs.hdr.slot || {};
    this.X = base;
    this.h = h;
    this.sys = sys;
    this.nP = noiseP;
    this.nL = noiseL;
    const d0 = Math.floor(obs.ep[0].t / 86400) * 86400;
    this.k = obs.ep.findIndex((e) => e.t >= d0 + from);
    this.t = this.t0 = Math.ceil(obs.ep[this.k].t);
    this.w = [new RtcmWriter(1), new RtcmWriter(2)];
    this.amb = {};
    const g = ecef2geo(...base);
    this.R = enuMat(g.lat, g.lon);
    this.g = g;
    this.path = path;
    this.speed = speed;
    this.s = 0;
    const G = enu2ecef(this.R, [0, 0, h]);
    this.A = base.map((v, i) => v + G[i]);
    this.z = tm3(g.lat, g.lon);
  }
  // observations of the pillar at any second
  at(t) {
    const E = this.o.ep;
    while (this.k < E.length - 2 && E[this.k + 1].t < t) this.k++;
    const a = E[this.k],
      b = E[this.k + 1];
    if (!b || b.t - a.t > 31 || t > b.t) return null;
    const w = (t - a.t) / (b.t - a.t),
      key = this.k;
    if (this.key !== key) {
      this.key = key;
      this.La = ObsStore.list(a, this.o.types);
      this.Lb = new Map(ObsStore.list(b, this.o.types).map((o) => [o.sat + o.code, o]));
    }
    const geo = {},
      // one set of orbit elements for the whole interval: where a new one takes over in between, its small step would look like a movement of the pillar
      rho = (s, tt, P) => {
        const eph = this.eph.select(s, a.t),
          q = eph && this.eph.state(s, tt, -P / C, { eph });
        if (!q || q.hlth) return null;
        const { r, e } = sagnacRange(q.p, this.A);
        return { r: r - C * q.clk, e };
      },
      out = [];
    for (const p of this.La) {
      if (!this.sys.includes(p.sat[0]) || !p.P || !p.L) continue;
      const q = this.Lb.get(p.sat + p.code);
      if (!q || !q.P || !q.L || q.lli & 1) continue;
      const f = freq(p.sat, +p.code[0], this.slot);
      if (!f) continue;
      const lam = C / f,
        m = (geo[p.sat] ||= [rho(p.sat, a.t, p.P), rho(p.sat, b.t, q.P), rho(p.sat, t, p.P + (q.P - p.P) * w)]);
      if (m.some((x) => !x)) continue;
      const ip = (x, y) => x - m[0].r + (y - m[1].r - (x - m[0].r)) * w + m[2].r;
      out.push({
        sat: p.sat,
        code: p.code,
        f,
        e: m[2].e,
        P: ip(p.P, q.P),
        L: ip(p.L * lam, q.L * lam) / lam,
        D: this.bad ? p.D || 0 : (p.D || 0) + ((q.D || 0) - (p.D || 0)) * w,
        S: p.S || 40,
        lli: 0
      });
    }
    return out;
  }
  place(m = this) {
    if (!m.path) return null;
    let s = m.s;
    for (const l of m.path)
      for (let i = 1; i < l.pts.length; i++) {
        const a = l.pts[i - 1],
          b = l.pts[i],
          d = Math.hypot(b.e - a.e, b.n - a.n);
        if (s <= d)
          return {
            e: a.e + ((b.e - a.e) * s) / (d || 1),
            n: a.n + ((b.n - a.n) * s) / (d || 1),
            type: l.type,
            az: Math.atan2(b.e - a.e, b.n - a.n)
          };
        s -= d;
      }
    m.s = 0;
    return { ...m.path[0].pts[0], type: "work", az: 0 };
  }
  // one second: {t, base: bytes, rover: bytes, truth}
  step(wander = 0.03) {
    const t = this.t++,
      L = this.at(t);
    if (!L) return t < this.o.ep[this.o.ep.length - 1].t - 60 ? this.step(wander) : null;
    if (this.slips && t % this.slips === 0) {
      const v = Object.keys(this.amb);
      if (v.length) this.amb[v[Math.floor(rnd() * v.length)]] += Math.round(rnd() * 8 - 4) || 1;
    }
    /* cycle slip that the receiver does not report */ if (!this.hold) this.wt = (this.wt ?? t - 1) + 1;
    /* hold: every machine stands still */ const wt = this.wt ?? t,
      off = wander * Math.sin(wt / 9) + wander * 0.5 * Math.sin(wt / 3.1),
      at = (e, n, h) => {
        const g = tmInv(n, e, (this.z.cm * Math.PI) / 180, ELL.GRS80, 1, 500000, 0);
        return geo2ecef(g.lat, g.lon, h);
      },
      p = this.place(),
      P = p && { e: p.e + off, n: p.n + off * 0.3 },
      X = p ? at(P.e, P.n, this.g.h - 1.2) : this.X;
    if (p && !this.hold) this.s += this.speed;
    // observations of an antenna at X, made from those of the pillar: geometry, own clock, own cycles, noise, Doppler of the movement
    const make = (m, X, clk) => {
        const d = X.map((v, i) => v - this.X[i]),
          v = m.d0 ? d.map((q, i) => q - m.d0[i]) : [0, 0, 0];
        m.d0 = d;
        if (Math.hypot(...v) > 8) v.fill(0);
        return L.map((o) => {
          const k = o.e[0] * d[0] + o.e[1] * d[1] + o.e[2] * d[2],
            dr = -k + (0.5 * (d[0] ** 2 + d[1] ** 2 + d[2] ** 2 - k ** 2)) / 2.2e7 + C * clk,
            a = (m.amb[o.sat + o.code] ??= Math.round(rnd() * 2000 - 1000));
          return {
            sat: o.sat,
            code: o.code,
            P: o.P + dr + this.nP * gauss(),
            L: o.L + (dr + this.nL * gauss()) / (C / o.f) + a,
            D: o.D + (o.e[0] * v[0] + o.e[1] * v[1] + o.e[2] * v[2] - C * 1e-9) / (C / o.f),
            S: o.S,
            lli: 0
          };
        });
      },
      enc = (w, list) => {
        const m = w.msm(t, list, this.slot, 7);
        let n = 0;
        for (const f of m) n += f.length;
        const u = new Uint8Array(n);
        let i = 0;
        for (const f of m) {
          u.set(f, i);
          i += f.length;
        }
        return rtcmObs(u);
      },
      drift = 1e-9 * (t % 1000);
    const kick = this.push && t - this.t0 >= this.push.at ? enu2ecef(this.R, this.push.d) : [0, 0, 0],
      kr = (o) => -(o.e[0] * kick[0] + o.e[1] * kick[1] + o.e[2] * kick[2]),
      base = L.map((o) => ({
        sat: o.sat,
        code: o.code,
        P: o.P + kr(o) + this.nP * gauss(),
        L: o.L + (kr(o) + this.nL * gauss()) / (C / o.f),
        D: o.D,
        S: o.S,
        lli: 0
      })),
      out = {
        t,
        base: enc(this.w[0], base),
        rover: enc(this.w[1], make(this, X, 2.1e-6 + drift)),
        truth: { X, e: P?.e ?? null, n: P?.n ?? null, az: p?.az },
        sats: [...new Set(L.map((o) => o.sat))]
      };
    if (this.b2) {
      const G = enu2ecef(this.R, this.second);
      this.X2 = this.X.map((v, i) => v + G[i]);
      out.base2 = enc(this.b2.w, make(this.b2, this.X2, this.b2.clk + drift));
    }
    out.more = this.more.map((m) => {
      let q;
      if (m.lever && p)
        q = {
          e: P.e + m.lever[0] * Math.sin(p.az) + m.lever[1] * Math.cos(p.az),
          n: P.n + m.lever[0] * Math.cos(p.az) - m.lever[1] * Math.sin(p.az),
          az: p.az
        };
      else {
        q = this.place(m);
        if (!this.hold) m.s += m.speed;
      }
      const Y = at(q.e, q.n, this.g.h - 1.2 + (m.up || 0));
      return { bytes: enc(m.w, make(m, Y, m.clk + drift)), truth: { X: Y, e: q.e, n: q.n, az: q.az } };
    });
    return out;
  }
  eph1(sats) {
    return ephMsg(this.nav, sats, this.t);
  }
  station2() {
    const g = ecef2geo(...this.X2);
    return {
      name: "2. istasyon",
      x: this.X2,
      h: this.h,
      known: true,
      frame: "ITRF2020",
      geo: [(g.lat * 180) / Math.PI, (g.lon * 180) / Math.PI, g.h]
    };
  }
  station() {
    return {
      name: "İTÜ pilye",
      x: this.X,
      h: this.h,
      known: true,
      frame: "ITRF2020",
      geo: [(this.g.lat * 180) / Math.PI, (this.g.lon * 180) / Math.PI, this.g.h]
    };
  }
}
// the same observations as a phone would report them, to rehearse the app's own path from raw counters
export function asPhone(t, list, slot, n) {
  const TN = BigInt(n) * 1000000000n + 5000000000n,
    now = BigInt(Math.round(t * 1e9)),
    FB = TN - now,
    W = 604800000000000n,
    D = 86400000000000n,
    mod = (a, m) => ((a % m) + m) % m;
  return packRaw(
    {
      TimeNanos: String(TN),
      FullBiasNanos: String(FB),
      BiasNanos: 0,
      HardwareClockDiscontinuityCount: 1,
      LeapSecond: leapAt(t),
      DriftNanosPerSecond: 0
    },
    list.map((o) => {
      const f = freq(o.sat, +o.code[0], slot),
        tx = now - BigInt(Math.round((o.P / C) * 1e9)),
        s = o.sat[0],
        sv = +o.sat.slice(1);
      return {
        ConstellationType: { G: 1, R: 3, J: 4, C: 5, E: 6 }[s],
        Svid: sv,
        State: s === "R" ? 32896 : 16431,
        ReceivedSvTimeNanos: String(
          s === "R"
            ? mod(tx + 10800000000000n - BigInt(leapAt(t)) * 1000000000n, D)
            : s === "C"
              ? mod(tx - 14000000000n, W)
              : mod(tx, W)
        ),
        ReceivedSvTimeUncertaintyNanos: 10,
        Cn0DbHz: o.S || 40,
        PseudorangeRateMetersPerSecond: (-(o.D || 0) * C) / f,
        AccumulatedDeltaRangeState: 1,
        AccumulatedDeltaRangeMeters: (o.L * C) / f,
        CarrierFrequencyHz: f,
        CodeType: o.code[1],
        TimeOffsetNanos: 0
      };
    })
  );
}
