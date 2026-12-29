// Geodazi core — live side: raw phone epochs on the wire, the rover's solution second by second, safety checks, NMEA and line guidance.
import { RelEngine, undiff, commonBands, antennaXyz } from "./rel.js";
import { Broadcast } from "./eph.js";
import { Picker } from "./signals.js";
import { solveCode } from "./spp.js";
import { RawClock } from "./gnsslogger.js";
import { ObsStore, RtcmReader, encEph } from "./rtcm3.js";
import { TYPE } from "./link.js";
import { ecef2geo, enuMat, tm3 } from "./geo.js";
import { gps2utc, gps2cal, fmtGps } from "./time.js";
import { M } from "./msg.js";
import { Watch } from "./watch.js";
export const OBSKIND = { RAW: 1, RTCM: 2 };
const REC = 49,
  HEAD = 43,
  dec = new TextDecoder(),
  te = new TextEncoder();
// ---- one Android measurement event as bytes; the Java side writes exactly the same layout (big endian)
export function packRaw(clk, L) {
  const b = new Uint8Array(HEAD + REC * L.length),
    d = new DataView(b.buffer);
  d.setUint8(0, OBSKIND.RAW);
  d.setUint8(1, 1);
  d.setBigInt64(2, BigInt(clk.TimeNanos));
  d.setBigInt64(10, BigInt(clk.FullBiasNanos));
  d.setFloat64(18, +clk.BiasNanos || 0);
  d.setInt32(26, +clk.HardwareClockDiscontinuityCount || 0);
  d.setInt32(30, +clk.LeapSecond || 0);
  d.setFloat64(34, +clk.DriftNanosPerSecond || 0);
  d.setUint8(42, L.length);
  L.forEach((m, i) => {
    const o = HEAD + REC * i;
    d.setUint8(o, +m.ConstellationType);
    d.setInt16(o + 1, +m.Svid);
    d.setInt32(o + 3, +m.State || 0);
    d.setBigInt64(o + 7, BigInt(m.ReceivedSvTimeNanos));
    d.setInt32(o + 15, Math.min(2147483647, +m.ReceivedSvTimeUncertaintyNanos || 0));
    d.setFloat32(o + 19, +m.Cn0DbHz || 0);
    d.setFloat32(o + 23, +m.PseudorangeRateMetersPerSecond || 0);
    d.setInt32(o + 27, +m.AccumulatedDeltaRangeState || 0);
    d.setFloat64(o + 31, +m.AccumulatedDeltaRangeMeters || 0);
    d.setFloat32(o + 39, +m.CarrierFrequencyHz || 0);
    d.setUint8(o + 43, m.CodeType ? String(m.CodeType).charCodeAt(0) : 0);
    d.setUint8(o + 44, +m.MultipathIndicator || 0);
    d.setFloat32(o + 45, +m.TimeOffsetNanos || 0);
  });
  return b;
}
export function unpackRaw(b) {
  const d = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b.length < HEAD || b[0] !== OBSKIND.RAW || b[1] !== 1) return null;
  const n = b[42];
  if (b.length !== HEAD + REC * n) return null;
  const clk = {
      TimeNanos: d.getBigInt64(2).toString(),
      FullBiasNanos: d.getBigInt64(10).toString(),
      BiasNanos: d.getFloat64(18),
      HardwareClockDiscontinuityCount: d.getInt32(26),
      LeapSecond: d.getInt32(30),
      DriftNanosPerSecond: d.getFloat64(34)
    },
    L = [];
  for (let i = 0; i < n; i++) {
    const o = HEAD + REC * i,
      c = b[o + 43];
    L.push({
      ConstellationType: b[o],
      Svid: d.getInt16(o + 1),
      State: d.getInt32(o + 3),
      ReceivedSvTimeNanos: d.getBigInt64(o + 7).toString(),
      ReceivedSvTimeUncertaintyNanos: d.getInt32(o + 15),
      Cn0DbHz: d.getFloat32(o + 19),
      PseudorangeRateMetersPerSecond: d.getFloat32(o + 23),
      AccumulatedDeltaRangeState: d.getInt32(o + 27),
      AccumulatedDeltaRangeMeters: d.getFloat64(o + 31),
      CarrierFrequencyHz: d.getFloat32(o + 39),
      CodeType: c ? String.fromCharCode(c) : "",
      MultipathIndicator: b[o + 44],
      TimeOffsetNanos: d.getFloat32(o + 45)
    });
  }
  return { clk, list: L };
}
// ---- a receiver as a stream of epochs, from a phone or from an RTCM receiver (LC29H, u-blox, Leica)
export class Stream {
  constructor(keep = 40) {
    this.S = new ObsStore();
    this.raw = new RawClock();
    this.rtcm = null;
    this.keep = keep;
    this.sig = "";
    this.pk = null;
    this.phone = false;
    this.eph = [];
  }
  push(t, list) {
    if (this.S.ep.length && t <= this.S.ep[this.S.ep.length - 1].t) return null;
    const e = this.S.add(t, list);
    if (this.S.ep.length > this.keep) this.S.ep.splice(0, this.S.ep.length - this.keep);
    return e;
  }
  bytes(b, now = Date.now()) {
    if (b[0] === OBSKIND.RAW) {
      const u = unpackRaw(b);
      if (!u) return [];
      this.phone = true;
      const e = this.raw.epoch(u.clk, u.list);
      this.S.hdr.slot = this.raw.slot;
      return e ? [this.push(e.t, e.list)].filter(Boolean) : [];
    }
    if (b[0] === OBSKIND.RTCM) {
      this.rtcm ||= new RtcmReader(now / 1000 - 315964800 + 18);
      const o = [];
      for (const m of this.rtcm.push(b.subarray(1))) {
        if (m.type === "obs") {
          const e = this.push(m.t, m.list);
          if (e) o.push(e);
        } else if (m.type === "eph") this.eph.push(m.eph);
        else if (m.type === "station") this.station = m;
      }
      this.S.hdr.slot = this.rtcm.slot;
      return o;
    }
    return [];
  }
  get picker() {
    const s = JSON.stringify(this.S.types) + JSON.stringify(this.S.hdr.slot);
    if (s !== this.sig) {
      this.sig = s;
      this.pk = new Picker(this.S.types, this.S.hdr.slot);
    }
    return this.pk;
  }
}
// ---- rover: joins its own epochs with those of the base and says how far the result may be trusted
export class LiveRover {
  constructor(o = {}) {
    this.o = { mask: 10, maxAge: 10, limit: 0.05, ...o };
    this.nav = { eph: {}, iono: {}, leap: 0 };
    this.eph = new Broadcast(this.nav);
    this.base = new Stream();
    this.rov = new Stream();
    this.eng = null;
    this.info = null;
    this.key = "";
    this.last = null;
    this.alarm = null;
    this.stat = { base: 0, rover: 0, sol: 0 };
  }
  addNav(n) {
    let k = 0;
    for (const s in n.eph) {
      const L = (this.nav.eph[s] ||= []);
      let N = n.eph[s];
      if (N.length > 24) {
        // a file of a whole day: Galileo renews its elements every ten minutes, one set per half hour is enough
        const last = {};
        N = N.filter((e) => {
          const t = last[!!e.fnav];
          return t === undefined || Math.abs(e.toe - t) >= 1800 ? ((last[!!e.fnav] = e.toe), true) : false;
        });
      }
      for (const e of N)
        if (!L.some((q) => q.toe === e.toe && q.iode === e.iode && q.fnav === e.fnav)) {
          L.push(e);
          k++;
        }
      if (L.length > 120) L.splice(0, L.length - 120);
    }
    if (n.iono && Object.keys(n.iono).length) this.nav.iono = n.iono;
    return k;
  }
  addEph(L) {
    for (const e of L) this.addNav({ eph: { [e.sat]: [e] } });
  }
  setBase(s) {
    if (!Array.isArray(s.x) || !s.x.every(Number.isFinite) || Math.hypot(...s.x) < 6.2e6) return false;
    if (!this.info || s.x.some((v, i) => Math.abs(v - this.info.x[i]) > 1e-4) || s.h !== this.info.h) {
      this.eng = null;
      this.still = null;
    }
    /* the base was set up anew: its watch starts again */ if (this.info && s.since !== this.info.since)
      this.still = null;
    this.info = {
      name: s.name || "BASE",
      x: s.x.slice(),
      h: +s.h || 0,
      frame: s.frame || "",
      known: s.known !== false,
      moved: +s.moved || 0,
      since: s.since
    };
    return true;
  }
  frame(type, payload, now) {
    try {
      if (type === TYPE.STATION) return this.setBase(JSON.parse(dec.decode(payload))) ? "station" : null;
      if (type === TYPE.EPH) {
        const r = new RtcmReader((now ?? Date.now()) / 1000 - 315964800 + 18);
        for (const m of r.push(payload)) if (m.type === "eph") this.addEph([m.eph]);
        return "eph";
      }
      if (type === TYPE.OBS) {
        const L = this.base.bytes(payload, now);
        this.addEph(this.base.eph.splice(0));
        if (!this.info && this.base.station)
          this.setBase({ x: this.base.station.X, name: "BASE", h: this.base.station.h || 0 });
        this.stat.base += L.length;
        for (const e of L) this.guard(e);
        return "obs";
      }
    } catch {
      return null;
    }
    return null;
  }
  guard(e) {
    // the base does not move: if its own code position leaves the known point, the sky is being faked or the coordinate is wrong
    if (!this.info || !this.info.known) return;
    const s = solveCode(e, this.base.picker, this.eph, { mask: 10, phone: this.base.phone, iono: this.nav.iono });
    if (!s || !(s.df > 1) || !s.dop || s.dop.pdop > 5) return;
    const d = Math.hypot(...s.x.map((v, i) => v - this.info.x[i])),
      lim = this.base.phone ? 60 : 25;
    this.off = this.off === undefined ? d : 0.9 * this.off + 0.1 * d;
    // nor may it be pushed: its carrier phase shows a shift of centimetres at once
    this.still ||= new Watch({ x: this.info.x, h: this.info.h });
    this.still.phone = this.base.phone;
    this.still.step(e, this.base.picker, this.eph, this.still.ref());
    const mv = this.still.moved?.len || this.info.moved;
    this.alarm = mv
      ? M(
          `Sabit istasyon yerinden oynadı (${(mv * 100).toFixed(0)} cm). Yeniden kurulana kadar çözüm kullanıma kapalı.`,
          `The base was moved (${(mv * 100).toFixed(0)} cm). The solution stays blocked until it is set up again.`
        )
      : this.off > lim
        ? M(
            `Sabit istasyonun ölçtüğü konum bilinen koordinatından ${this.off.toFixed(0)} m uzakta. Koordinat yanlış girilmiş olabilir ya da uydu sinyali taklit ediliyor (spoofing). Çözüm kullanıma kapatıldı.`,
            `The position measured by the base is ${this.off.toFixed(0)} m away from its known coordinate. The coordinate may be wrong or the satellite signal is being faked (spoofing). The solution is blocked.`
          )
        : null;
  }
  roverBytes(b, now) {
    const L = this.rov.bytes(b, now);
    this.addEph(this.rov.eph.splice(0));
    let r = null;
    for (const e of L) r = this.solve(e) || r;
    return r;
  }
  roverEpoch(t, list) {
    const e = this.rov.push(t, list);
    return e ? this.solve(e) : null;
  }
  solve(e) {
    this.stat.rover++;
    const R = this.rov.picker,
      phone = this.rov.phone || this.base.phone,
      B = this.base.S.ep,
      b = B.length ? B.reduce((a, q) => (Math.abs(q.t - e.t) < Math.abs(a.t - e.t) ? q : a)) : null;
    let r = null;
    if (b && this.info && Math.abs(e.t - b.t) <= this.o.maxAge) {
      const P = this.base.picker,
        bands = {};
      for (const s of phone ? "GECJ" : "GREC")
        if (R.T[s] && P.T[s]) {
          const q = commonBands(R, P, s, 2, this.rov.S.ep, B);
          if (q.length) bands[s] = q;
        }
      const sys = Object.keys(bands).join(""),
        key = JSON.stringify(bands);
      if (sys) {
        if (!this.eng || key !== this.key) {
          this.key = key;
          this.chk = null;
          this.conf = null;
          const ob = (this.ob = {
            mode: this.o.mode || "kinematic",
            mask: phone ? 12 : this.o.mask,
            ar: phone ? "off" : "continuous",
            phone,
            sys,
            bands,
            maxAge: this.o.maxAge
          });
          this.eng = new RelEngine(antennaXyz(this.info.x, [this.info.h, 0, 0]), ob);
        }
        this.eng.o.gap = Math.max(5, 4 * this.dt());
        const rows = undiff(b, this.eng.xb, P, this.eph, {
          sys,
          bands,
          mask: this.eng.o.mask,
          eph: (s) => this.eph.select(s, e.t)
        });
        r = this.eng.step(e, R, this.eph, { rows, t: b.t }, { iono: this.nav.iono });
        if (r && !phone) this.verify(e, R, { rows, t: b.t }, r);
      }
    }
    if (!r) {
      const s = solveCode(e, R, this.eph, { mask: 10, phone: this.rov.phone, iono: this.nav.iono });
      if (s) r = { t: e.t, x: s.x, Q: s.Q, Qenu: s.Qenu, q: 5, n: s.sats.length, pdop: s.dop?.pdop, age: NaN };
    }
    if (!r) return null;
    return (this.last = this.finish(r));
  }
  // A fixed solution counts only after a second engine arrives at the same position. It starts later and from nothing, does without Doppler and without any assumption about the movement, and is restarted every minute.
  verify(e, R, base, r) {
    const w = Math.max(100, 8 * this.dt()),
      renew = Math.max(60, 5 * this.dt());
    if (r.q !== 1) this.conf = null;
    // How far the rover moved since the last epoch also follows from the change of its own carrier phase, without ambiguities and without Doppler.
    // A fixed position that does not move along with it has jumped to other whole numbers: it waits for a new confirmation.
    const g = ecef2geo(...r.x);
    this.track ||= new Watch({ phone: true });
    this.track.last = null;
    this.track.step(e, R, this.eph, { x: r.x, R: enuMat(g.lat, g.lon), g });
    const z = this.track.last;
    if (z && r.q === 1 && this.last?.q === 1 && Math.hypot(z.d[0], z.d[1]) > Math.max(0.08, 5 * z.s)) this.conf = null;
    if (!this.chk ? e.t - (this.t1 ??= e.t) >= 8 : e.t - this.chk.t0 > renew)
      this.chk = { eng: new RelEngine(this.eng.xb, { ...this.ob, doppler: false, dynamics: false }), t0: e.t, no: 0 };
    if (this.chk) {
      this.chk.eng.o.gap = this.eng.o.gap;
      const c = this.chk.eng.step(e, R, this.eph, base, { iono: this.nav.iono });
      if (c && c.q === 1 && r.q === 1) {
        const d = Math.hypot(...c.x.map((v, i) => v - r.x[i]));
        if (d < 0.045) {
          this.conf = e.t;
          this.chk.no = 0;
        } else {
          this.conf = null;
          this.stat.clash = (this.stat.clash || 0) + 1;
          if (++this.chk.no >= 3) {
            this.eng = new RelEngine(this.eng.xb, this.ob);
            this.chk = null;
            this.t1 = e.t;
          }
        }
      }
    }
    const f = r.q === 1 ? Math.hypot(...r.x.map((v, i) => v - r.float[i])) : 0,
      jump =
        this.last && this.last.q === 1 && r.q === 1 && e.t - this.last.t < 3 && this.last.v && r.v
          ? Math.hypot(...r.x.map((v, i) => v - this.last.x[i])) - Math.hypot(...this.last.v) * (e.t - this.last.t)
          : 0;
    if (jump > 0.5) this.conf = null;
    r.verified = this.conf !== null && e.t - this.conf <= w && f < 1.2;
  }
  dt() {
    const f = (E) => (E.length > 1 ? E[E.length - 1].t - E[E.length - 2].t : 1);
    return Math.max(f(this.base.S.ep), f(this.rov.S.ep));
  }
  finish(r) {
    const h = this.o.height || 0,
      g = ecef2geo(...r.x),
      s = [0, 4, 8].map((i) => Math.sqrt(Math.max(0, r.Qenu?.[i] ?? 1e4))),
      h95 = 2.45 * Math.max(s[0], s[1]),
      z = tm3(g.lat, g.lon),
      v = r.v || null,
      sp = v ? Math.hypot(v[0], v[1]) : NaN;
    let grade = r.q === 1 ? "cm" : r.q === 2 ? (h95 < 0.6 ? "dm" : "m") : "m";
    if (r.q === 1 && h95 > 0.2) grade = "dm";
    const why = [];
    if (this.alarm) why.push(this.alarm);
    if (r.q !== 1) why.push(M("Belirsizlikler sabit değil", "Ambiguities are not fixed"));
    else if (!r.verified)
      why.push(
        M(
          "Çözüm ikinci bağımsız başlatmayla henüz doğrulanmadı",
          "The solution is not yet confirmed by a second independent start"
        )
      );
    if (Number.isFinite(r.age) && Math.abs(r.age) > 5)
      why.push(
        M(`Baz verisi ${Math.abs(r.age).toFixed(0)} s eski`, `Base data are ${Math.abs(r.age).toFixed(0)} s old`)
      );
    if (r.n < 6) why.push(M("Uydu sayısı az", "Too few satellites"));
    if (h95 > this.o.limit)
      why.push(
        M(
          `Tahmini yatay hata ${h95.toFixed(2)} m, sınır ${this.o.limit} m`,
          `Estimated horizontal error ${h95.toFixed(2)} m, limit ${this.o.limit} m`
        )
      );
    if (this.info && !this.info.known)
      why.push(M("Sabit istasyonun koordinatı bilinmiyor", "The coordinate of the base is not known"));
    this.stat.sol++;
    const mb = this.info ? Math.hypot(...r.x.map((q, i) => q - this.info.x[i])) : NaN;
    return {
      t: r.t,
      x: r.x,
      geo: { lat: g.lat, lon: g.lon, h: g.h - h },
      tm: { e: z.e, n: z.n, cm: z.cm },
      s,
      h95,
      q: r.q,
      n: r.n,
      pdop: r.pdop,
      age: r.age,
      ratio: r.ratio,
      v,
      speed: sp,
      course: sp > 0.25 ? (Math.atan2(v[0], v[1]) + 2 * Math.PI) % (2 * Math.PI) : null,
      grade,
      verified: !!r.verified,
      drive: why.length === 0,
      why,
      base: mb
    };
  }
}
// ---- what the base sends besides its observations
export const stationMsg = (o) => te.encode(JSON.stringify(o));
export function ephMsg(nav, sats, t) {
  const B = new Broadcast(nav),
    P = [];
  let n = 0;
  for (const s of sats) {
    const e = B.select(s, t),
      f = e && encEph(e);
    if (f) {
      P.push(f);
      n += f.length;
    }
  }
  const u = new Uint8Array(n);
  let i = 0;
  for (const f of P) {
    u.set(f, i);
    i += f.length;
  }
  return u;
}
export const rtcmObs = (b) => {
  const u = new Uint8Array(b.length + 1);
  u[0] = OBSKIND.RTCM;
  u.set(b, 1);
  return u;
};
// ---- NMEA for tractor or drone software
const nm = (s) => {
    let c = 0;
    for (let i = 0; i < s.length; i++) c ^= s.charCodeAt(i);
    return `$${s}*${c.toString(16).toUpperCase().padStart(2, "0")}\r\n`;
  },
  dm = (r, w) => {
    const d = (Math.abs(r) * 180) / Math.PI,
      D = Math.floor(d);
    return String(D).padStart(w, "0") + ((d - D) * 60).toFixed(7).padStart(10, "0");
  };
export function nmea(s, N = 0) {
  const c = gps2cal(gps2utc(s.t)),
    p2 = (v) => String(v).padStart(2, "0"),
    hh = `${p2(c.h)}${p2(c.mi)}${c.s.toFixed(2).padStart(5, "0")}`,
    la = `${dm(s.geo.lat, 2)},${s.geo.lat < 0 ? "S" : "N"}`,
    lo = `${dm(s.geo.lon, 3)},${s.geo.lon < 0 ? "W" : "E"}`,
    q = { 1: 4, 2: 5, 4: 2, 5: 1 }[s.q] || 0;
  return (
    nm(
      `GNGGA,${hh},${la},${lo},${q},${p2(Math.min(99, s.n || 0))},${Number.isFinite(s.pdop) ? s.pdop.toFixed(1) : ""},${(s.geo.h - N).toFixed(3)},M,${N.toFixed(3)},M,${Number.isFinite(s.age) && s.q < 5 ? Math.abs(s.age).toFixed(1) : ""},0001`
    ) +
    nm(
      `GNRMC,${hh},A,${la},${lo},${Number.isFinite(s.speed) ? (s.speed / 0.514444).toFixed(2) : ""},${s.course !== null && s.course !== undefined ? ((s.course * 180) / Math.PI).toFixed(1) : ""},${p2(c.d)}${p2(c.mo)}${p2(c.y % 100)},,,${{ 4: "R", 5: "F", 2: "D", 1: "A" }[q] || "N"}`
    ) +
    nm(
      `PGDZ,${hh},${s.drive ? 1 : 0},${Number.isFinite(s.h95) ? s.h95.toFixed(3) : ""},${s.q},${Number.isFinite(s.age) ? Math.abs(s.age).toFixed(1) : ""}`
    )
  );
} // PGDZ: Geodazi's own line. 1 = position confirmed twice and safe to drive on; GGA quality alone is not enough
// ---- distance and direction to the planned line, for the steering loop
export function guide(plan, p, course = null, hint = null) {
  let best = null;
  plan.legs.forEach((l, k) => {
    if (hint !== null && Math.abs(k - hint) > 2) return;
    for (let i = 1; i < l.pts.length; i++) {
      const a = l.pts[i - 1],
        b = l.pts[i],
        de = b.e - a.e,
        dn = b.n - a.n,
        L2 = de * de + dn * dn;
      if (!L2) continue;
      const u = Math.max(0, Math.min(1, ((p.e - a.e) * de + (p.n - a.n) * dn) / L2)),
        q = { e: a.e + u * de, n: a.n + u * dn },
        d = Math.hypot(p.e - q.e, p.n - q.n),
        az = Math.atan2(de, dn),
        x = ((p.e - a.e) * dn - (p.n - a.n) * de) / Math.sqrt(L2);
      if (!best || d < best.d - 1e-9)
        best = {
          d,
          leg: k,
          seg: i,
          xte: x,
          az,
          type: l.type,
          left:
            (1 - u) * Math.sqrt(L2) +
            l.pts.slice(i).reduce((s, z, j, A) => (j ? s + Math.hypot(z.e - A[j - 1].e, z.n - A[j - 1].n) : s), 0),
          near: q
        };
    }
  });
  if (!best) return hint === null ? null : guide(plan, p, course, null);
  best.heading = course === null ? null : Math.atan2(Math.sin(course - best.az), Math.cos(course - best.az));
  return best;
} // xte: positive = machine is to the right of the line
export { TYPE, fmtGps };
