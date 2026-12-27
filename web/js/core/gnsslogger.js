// Geodazi core — Android raw GNSS measurements (GnssLogger text, or the live events of our own app) to RINEX observations.
// Nanosecond counters are 64-bit integers; they are kept as BigInt until the difference is small, so no digit is lost.
import { C, freqOf } from "./const.js";
import { leapAt } from "./time.js";
import { ObsStore } from "./rtcm3.js";
import { fail } from "./msg.js";
const SYS = { 1: "G", 2: "S", 3: "R", 4: "J", 5: "C", 6: "E", 7: "I" },
  ST = { CODE: 1, TOW: 8, GLO_TOD: 128, E1C2: 2048, TOW_KNOWN: 16384, GLO_KNOWN: 32768 },
  ADR = { VALID: 1, RESET: 2, SLIP: 4, HALF_OK: 8, HALF_REP: 16 };
export const bandOf = (sys, f) => {
  const m = f / 1e6;
  if (sys === "R") return m > 1500 ? 1 : 2;
  if (sys === "C")
    return Math.abs(m - 1561.098) < 3
      ? 2
      : m > 1560
        ? 1
        : Math.abs(m - 1176.45) < 4
          ? 5
          : Math.abs(m - 1207.14) < 4
            ? 7
            : Math.abs(m - 1268.52) < 4
              ? 6
              : 0;
  if (m > 1560) return 1;
  if (Math.abs(m - 1176.45) < 5) return 5;
  if (Math.abs(m - 1207.14) < 5) return 7;
  if (Math.abs(m - 1227.6) < 5) return 2;
  if (Math.abs(m - 1278.75) < 5) return 6;
  return 0;
};
const ATTR = {
    G: { 1: "C", 5: "Q", 2: "L" },
    R: { 1: "C", 2: "C" },
    E: { 1: "C", 5: "Q", 7: "Q", 6: "C" },
    C: { 2: "I", 1: "P", 5: "P", 7: "D", 6: "I" },
    J: { 1: "C", 5: "Q", 2: "L" },
    S: { 1: "C", 5: "I" },
    I: { 5: "A" }
  },
  big = (x) => {
    if (typeof x === "bigint") return x;
    if (x === "" || x === undefined || x === null) return null;
    try {
      return BigInt(typeof x === "string" ? x.trim().split(".")[0] : Math.round(x));
    } catch {
      return null;
    }
  };
const num = (x, d = NaN) => (x === "" || x === undefined || x === null ? d : +x);

export class RawClock {
  // turns events into epochs; one object per receiver session
  constructor(opt = {}) {
    this.o = { minCn0: 15, maxSvUnc: 500, phase: true, ...opt };
    this.b0 = null;
    this.disc = null;
    this.slot = {};
    this.last = {};
    this.stat = { ep: 0, meas: 0, used: 0, noTow: 0, unc: 0, noBias: 0, adr: 0, slips: 0, l5: 0, range: 0 };
  }
  // clk: {TimeNanos, FullBiasNanos, BiasNanos, LeapSecond, HardwareClockDiscontinuityCount}; M: measurement objects with the GnssLogger column names
  epoch(clk, M) {
    const tn = big(clk.TimeNanos),
      fb = big(clk.FullBiasNanos);
    this.stat.ep++;
    this.stat.meas += M.length;
    if (tn === null || fb === null || fb === 0n) {
      this.stat.noBias++;
      return null;
    }
    const bn = num(clk.BiasNanos, 0),
      dc = num(clk.HardwareClockDiscontinuityCount, 0);
    let reset = false;
    if (this.b0 === null || dc !== this.disc) {
      reset = this.b0 !== null;
      this.b0 = { fb, bn };
      this.disc = dc;
    }
    // Epoch tag: the chip's own GPS time. Pseudorange and phase get the same shift, so the three stay consistent (RINEX rule for clock corrections).
    const tInt = tn - fb,
      tag = Number(tInt / 1000000000n) + (Number(tInt % 1000000000n) - bn) * 1e-9,
      dB = Number(fb - this.b0.fb) + (bn - this.b0.bn),
      out = [];
    // The reported pseudorange rate still holds the drift of the phone's oscillator; remove it like in code and phase
    let dr = this.prev && tag - this.prev.t < 5 && !reset ? (dB - this.prev.dB) / (tag - this.prev.t) : NaN;
    if (!Number.isFinite(dr) || Math.abs(dr) > 1e5) dr = num(clk.DriftNanosPerSecond, 0);
    this.prev = { t: tag, dB };
    for (const m of M) {
      const sys = SYS[num(m.ConstellationType)];
      let sv = num(m.Svid);
      if (!sys || sys === "S" || sys === "I") continue;
      const st = num(m.State, 0),
        sTow = (st & (ST.TOW | ST.TOW_KNOWN)) !== 0;
      let f = num(m.CarrierFrequencyHz, 0) || (sys === "R" ? 1602e6 : sys === "C" ? 1561.098e6 : 1575.42e6);
      const b = bandOf(sys, f);
      if (!b) continue;
      let id;
      if (sys === "R") {
        const k = Math.round((f - (b === 1 ? 1602e6 : 1246e6)) / (b === 1 ? 562500 : 437500));
        if (sv > 32) {
          const s = Object.keys(this.slot).find((q) => this.slot[q] === sv - 100);
          if (!s) continue;
          id = s;
        } else {
          id = "R" + String(sv).padStart(2, "0");
          if (Math.abs(k) <= 7 && num(m.CarrierFrequencyHz, 0) > 1) this.slot[id] = k;
        }
      } else {
        if (sys === "J" && sv >= 193) sv -= 192;
        id = sys + String(sv).padStart(2, "0");
      }
      if (num(m.ReceivedSvTimeUncertaintyNanos, 0) > this.o.maxSvUnc) {
        this.stat.unc++;
        continue;
      }
      const sv0 = big(m.ReceivedSvTimeNanos);
      if (sv0 === null || num(m.Cn0DbHz, 0) < this.o.minCn0) continue;
      const rx = tInt + BigInt(Math.floor(num(m.TimeOffsetNanos, 0))),
        frac = num(m.TimeOffsetNanos, 0) - Math.floor(num(m.TimeOffsetNanos, 0)) - bn,
        W = 604800000000000n,
        D = 86400000000000n;
      let per,
        r = rx;
      if (sys === "R") {
        if (!(st & (ST.GLO_TOD | ST.GLO_KNOWN))) {
          this.stat.noTow++;
          continue;
        }
        per = D;
        r =
          rx +
          10800000000000n -
          BigInt(Number.isFinite(num(clk.LeapSecond)) && num(clk.LeapSecond) > 0 ? num(clk.LeapSecond) : leapAt(tag)) *
            1000000000n;
      } else if (sys === "C") {
        if (!sTow) {
          this.stat.noTow++;
          continue;
        }
        per = W;
        r = rx - 14000000000n;
      } else if (sTow) per = W;
      else if (sys === "E" && st & ST.E1C2) per = 100000000n;
      else {
        this.stat.noTow++;
        continue;
      }
      let d = ((r % per) - (sv0 % per)) % per;
      if (d < 0n) d += per;
      if (d > per / 2n && per > 200000000n) d -= per;
      const ns = Number(d) + frac,
        P = ns * 1e-9 * C;
      if (!(P > 1.5e7 && P < 6e7)) {
        this.stat.range++;
        continue;
      } // 50 to 200 ms: nothing else can come from a GNSS satellite
      const at = m.CodeType && /^[A-Z]$/.test(String(m.CodeType).trim()) ? String(m.CodeType).trim() : ATTR[sys][b],
        fn = freqOf(sys, b, sys === "R" ? (this.slot[id] ?? NaN) : 0) || f,
        as = num(m.AccumulatedDeltaRangeState, 0),
        adr = num(m.AccumulatedDeltaRangeMeters, 0);
      let L = 0,
        lli = 0;
      if (this.o.phase && as & ADR.VALID && adr !== 0) {
        L = (adr * fn) / C - dB * 1e-9 * fn;
        if (as & (ADR.RESET | ADR.SLIP) || reset) {
          lli |= 1;
          this.stat.slips++;
        }
        if (as & ADR.HALF_REP && !(as & ADR.HALF_OK)) lli |= 2;
        this.stat.adr++;
      }
      const key = id + b,
        was = this.last[key];
      if (L && (!was || !was.ok || tag - was.t > 5)) lli |= 1;
      this.last[key] = { t: tag, ok: !!L };
      if (b === 5) this.stat.l5++;
      this.stat.used++;
      const dup = out.find((o) => o.sat === id && o.code === b + at);
      if (dup) {
        if (num(m.Cn0DbHz) <= dup.S) continue;
        out.splice(out.indexOf(dup), 1);
      }
      out.push({
        sat: id,
        code: b + (sys === "C" && b === 2 && at === "C" ? "I" : at),
        P,
        L,
        D: Number.isFinite(num(m.PseudorangeRateMetersPerSecond))
          ? (-(num(m.PseudorangeRateMetersPerSecond) - dr * 1e-9 * C) * fn) / C
          : 0,
        S: num(m.Cn0DbHz, 0),
        lli,
        unc: num(m.ReceivedSvTimeUncertaintyNanos, 0)
      });
    }
    return out.length ? { t: tag, list: out } : null;
  }
}
export function parseGnssLog(text, opt = {}) {
  // whole GnssLogger file -> same object as parseObs
  let cols = null,
    cur = null,
    key = null;
  const S = new ObsStore(),
    R = new RawClock(opt),
    fix = [];
  let ver = "",
    model = "",
    man = "";
  const flush = () => {
    if (!cur) return;
    const e = R.epoch(cur[0], cur);
    if (e) S.add(e.t, e.list);
    cur = null;
  };
  let p = 0;
  while (p < text.length) {
    let q = text.indexOf("\n", p);
    if (q < 0) q = text.length;
    const l = text.slice(p, q).trimEnd();
    p = q + 1;
    if (l[0] === "#") {
      if (l.startsWith("# Raw,"))
        cols = l
          .slice(6)
          .split(",")
          .map((s) => s.trim());
      const m = l.match(/Version:\s*([^\s,]+)/i),
        k = l.match(/Model:\s*([^,]+?)(?:\s+Version|,|$)/i),
        n = l.match(/Manufacturer:\s*([^,\s]+)/i);
      if (m) ver = m[1];
      if (k) model = k[1].trim();
      if (n) man = n[1];
      continue;
    }
    if (l.startsWith("Raw,")) {
      if (!cols) continue;
      const w = l.slice(4).split(","),
        o = {};
      for (let i = 0; i < cols.length && i < w.length; i++) o[cols[i]] = w[i];
      if (cur && key !== o.TimeNanos) flush();
      if (!cur) {
        cur = [];
        key = o.TimeNanos;
      }
      cur.push(o);
    } else if (l.startsWith("Fix,") && (l.toLowerCase().includes("gps") || l.toLowerCase().includes("fused"))) {
      const w = l.split(",");
      if (fix.length < 5000) fix.push({ lat: +w[2], lon: +w[3], h: +w[4] });
    }
  }
  flush();
  if (!S.ep.length)
    fail(
      cols
        ? "Bu kayıtta kullanılabilir ham ölçü yok. Konum izni, açık gökyüzü ve “tam GNSS ölçümlerini zorla” ayarını kontrol et."
        : "Bu dosya GnssLogger ham kaydı değil.",
      cols
        ? "This log holds no usable raw measurement. Check the location permission, the open sky and the “Force full GNSS measurements” setting."
        : "This is not a GnssLogger raw log."
    );
  const d = [];
  for (let i = 1; i < Math.min(200, S.ep.length); i++) d.push(S.ep[i].t - S.ep[i - 1].t);
  d.sort((a, b) => a - b);
  Object.assign(S.hdr, {
    ver: 3.05,
    marker: "PHONE",
    recType: [man, model].filter(Boolean).join(" ") || "ANDROID",
    antType: "INTERNAL",
    interval: Math.round((d[d.length >> 1] || 1) * 10) / 10,
    slot: R.slot,
    phone: true,
    dHEN: [0, 0, 0],
    program: ver
  });
  return { hdr: S.hdr, ep: S.ep, types: S.types, stat: R.stat, fix };
}
// What the phone can and cannot do, in words a user can act on
export function phoneReport(o) {
  const s = o.stat,
    n = Math.max(1, s.ep),
    gaps = o.ep.reduce((q, e, i) => q + (i && e.t - o.ep[i - 1].t > 1.8 * o.hdr.interval ? 1 : 0), 0);
  return {
    epochs: o.ep.length,
    interval: o.hdr.interval,
    perEpoch: s.used / n,
    adrShare: s.adr / Math.max(1, s.used),
    slipShare: s.slips / Math.max(1, s.adr),
    l5Share: s.l5 / Math.max(1, s.used),
    l5: s.l5 > 0,
    adr: s.adr > 0,
    gaps,
    systems: Object.keys(o.types)
  };
}
