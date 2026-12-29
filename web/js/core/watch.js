// Geodazi core — a receiver that is meant to stand still, watched second by second: what it hears, where it is, and whether somebody moved it.
// The memory stays bounded however long the session lasts: when the history is full, neighbouring cells are merged and the cells become twice as long.
import { C } from "./const.js";
import { zeros, invSym } from "./mat.js";
import { ecef2geo, enuMat, ecef2enu } from "./geo.js";
import { sagnacRange, azel, solveCode } from "./spp.js";
import { M } from "./msg.js";
const sat5 = (s) => s.padEnd(3),
  hyp = Math.hypot,
  // delay of the air towards a satellite, enough for its change within seconds
  air = (el) => 2.4 / (Math.sin(el) + 0.00143 / (Math.tan(el) + 0.0445));
export class Watch {
  constructor({ x = null, h = 0, phone = false, cells = 480, name = "" } = {}) {
    Object.assign(this, { x, h, phone, cells, name });
    this.sat = new Map();
    this.cell = 0;
    this.hist = [];
    this.w = 1;
    this.t0 = null;
    this.t = null;
    this.n = 0;
    this.P = { n: 0, m: [0, 0, 0], v: [0, 0, 0], ref: null, dots: [], step: 1 };
    this.prev = null;
    this.win = [];
    this.moved = null;
    this.gap = { n: 0, s: 0 };
    this.weak = null;
  }
  // antenna position to compare with: known mark plus antenna height, else the first own position
  ref() {
    if (this.x) {
      const g = ecef2geo(...this.x),
        R = enuMat(g.lat, g.lon);
      return { x: this.x.map((v, i) => v + R[6 + i] * this.h), R, g };
    }
    if (this.P.ref) return this.P.ref;
    return null;
  }
  // directions known from elsewhere (Android tells azimuth and elevation of every satellite it sees)
  sky(list, t) {
    const seen = new Map();
    for (const q of list)
      seen.set(q.sat, { ...q, S: Math.max(q.S || 0, seen.get(q.sat)?.S || 0), used: q.used || seen.get(q.sat)?.used });
    for (const q of seen.values()) {
      const s = this.sat.get(q.sat) || { sat: q.sat, n: 0 };
      Object.assign(s, { az: q.az, el: q.el, vis: t, used: q.used });
      if (q.S > 0) s.S = q.S;
      this.sat.set(q.sat, s);
    }
  }
  add(e, pk, eph, o = {}) {
    if (this.t !== null && e.t <= this.t) return null;
    if (this.t !== null && e.t - this.t > Math.max(3, 3 * (this.dt || 1))) {
      this.gap.n++;
      this.gap.s += e.t - this.t;
    } else if (this.t !== null) this.dt = this.dt ? 0.9 * this.dt + 0.1 * (e.t - this.t) : e.t - this.t;
    this.t0 ??= e.t;
    this.n++;
    this.t = e.t;
    const s = eph ? solveCode(e, pk, eph, { mask: 10, phone: this.phone, iono: o.iono }) : null,
      ok = s && s.dop && s.dop.pdop < 6,
      r = this.ref() || (ok ? this.first(s.x) : null);
    // ---- satellites and signal
    let sum = 0,
      k = 0;
    const now = {};
    for (const id in e.sat) {
      const b = pk.bands(id[0]).reduce((a, q) => {
        const z = pk.get(e, id, q);
        return z ? { ...a, [q]: z.S } : a;
      }, {});
      const L = Object.values(b).filter((v) => v > 0);
      if (!L.length) continue;
      const S = Math.max(...L),
        q = this.sat.get(id) || { sat: id, n: 0 };
      if (r && eph) {
        const st = eph.state(id, e.t, -0.075);
        if (st) {
          const { e: u } = sagnacRange(st.p, r.x),
            d = azel(u, r.R);
          q.az = (d.az * 180) / Math.PI;
          q.el = (d.el * 180) / Math.PI;
        }
      }
      Object.assign(q, { S, b, t: e.t, vis: e.t, n: q.n + 1 });
      this.sat.set(id, q);
      now[id] = S;
      sum += S;
      k++;
    }
    for (const [id, q] of this.sat) if (e.t - q.vis > 600) this.sat.delete(id);
    this.put(e.t, k, k ? sum / k : 0, now);
    // ---- position
    if (ok) {
      const d = ecef2enu(
          r.R,
          s.x.map((v, i) => v - r.x[i])
        ),
        P = this.P,
        sd = P.v.map((v) => Math.sqrt(v / Math.max(1, P.n - 1)));
      if (P.n < 20 || d.every((v, i) => Math.abs(v - P.m[i]) < 5 * Math.max(sd[i], 0.4))) {
        P.n++;
        for (let i = 0; i < 3; i++) {
          const a = d[i] - P.m[i];
          P.m[i] += a / P.n;
          P.v[i] += a * (d[i] - P.m[i]);
        }
      } else P.out = (P.out || 0) + 1;
      if (this.n % P.step === 0) {
        P.dots.push([d[0], d[1], d[2], e.t]);
        if (P.dots.length > 800) {
          P.dots = P.dots.filter((_, i) => i % 2);
          P.step *= 2;
        }
      }
    }
    // ---- movement
    if (r && eph) this.step(e, pk, eph, r);
    return this;
  }
  first(x) {
    const g = ecef2geo(...x);
    return (this.P.ref = { x: x.slice(), R: enuMat(g.lat, g.lon), g });
  }
  put(t, n, S, sat) {
    const i = Math.floor((t - this.t0) / this.w),
      L = this.hist;
    let c = L[L.length - 1];
    if (!c || c.i !== i) L.push((c = { i, k: 0, n: 0, S: 0, lo: 1e9, sat: {} }));
    c.k++;
    c.n += n;
    c.S += S;
    c.lo = Math.min(c.lo, n);
    for (const s in sat) {
      const q = (c.sat[s] ||= [0, 0]);
      q[0] += sat[s];
      q[1]++;
    }
    if (L.length > this.cells) {
      this.w *= 2;
      const O = [];
      for (const q of L) {
        const j = q.i >> 1,
          a = O[O.length - 1];
        if (a && a.i === j) {
          a.k += q.k;
          a.n += q.n;
          a.S += q.S;
          a.lo = Math.min(a.lo, q.lo);
          for (const s in q.sat) {
            const z = (a.sat[s] ||= [0, 0]);
            z[0] += q.sat[s][0];
            z[1] += q.sat[s][1];
          }
        } else O.push({ ...q, i: j });
      }
      this.hist = O;
    }
    // every signal at once much weaker than a minute ago: covered antenna or a jammer
    const m = this.sm;
    this.sm = m === undefined ? S : 0.985 * m + 0.015 * S;
    this.weak = this.n > 60 && n && S < m - 8 ? this.weak || t : null;
  }
  // displacement between two epochs from the change of the carrier phase: millimetres to a centimetre, without knowing any ambiguity
  step(e, pk, eph, r) {
    const now = { t: e.t, L: new Map() };
    for (const id in e.sat) {
      for (const b of pk.bands(id[0])) {
        const q = pk.get(e, id, b, { needL: true });
        if (!q || !q.P) continue;
        const f = pk.freq(id, b);
        if (!f) continue;
        const st = eph.state(id, e.t, -q.P / C);
        if (!st || st.hlth) break;
        const { r: rho, e: u } = sagnacRange(st.p, r.x),
          { el } = azel(u, r.R);
        if (el < 0.21) break;
        const L = (q.L * C) / f;
        now.L.set(id, { v: L - (rho - C * st.clk + air(el)), L, P: q.P, eph: st.e, u, el, b, a: q.a, lli: q.lli });
        break;
      }
    }
    const p = this.prev,
      dt = p ? e.t - p.t : 0;
    this.prev = now;
    if (!p || dt > 65) {
      this.win = [];
      return;
    }
    let L = [];
    for (const [id, q] of now.L) {
      const z = p.L.get(id);
      if (!z || z.b !== q.b || z.a !== q.a || q.lli & 1) continue;
      if (z.eph !== q.eph) {
        // a new set of orbit elements arrived in between: both epochs must use the same one, or its small jump looks like a movement
        const st = eph.state(id, p.t, -z.P / C, { eph: q.eph });
        if (!st) continue;
        z.v = z.L - (sagnacRange(st.p, r.x).r - C * st.clk + air(z.el));
      }
      L.push({ id, y: q.v - z.v, u: ecef2enu(r.R, q.u), w: Math.sin(q.el) ** 2 });
    }
    let X = null,
      Q = null,
      s0 = 0;
    while (L.length >= 5) {
      const N = zeros(4),
        b = [0, 0, 0, 0];
      for (const q of L) {
        const a = [-q.u[0], -q.u[1], -q.u[2], 1];
        for (let i = 0; i < 4; i++) {
          b[i] += a[i] * q.w * q.y;
          for (let j = 0; j < 4; j++) N[4 * i + j] += a[i] * q.w * a[j];
        }
      }
      Q = invSym(N, 4);
      if (!Q) return;
      X = [0, 1, 2, 3].map((i) => b.reduce((s, v, j) => s + Q[4 * i + j] * v, 0));
      let mx = 0,
        mi = -1,
        vv = 0;
      L.forEach((q, i) => {
        q.v = q.y - (-q.u[0] * X[0] - q.u[1] * X[1] - q.u[2] * X[2] + X[3]);
        vv += q.w * q.v * q.v;
        if (Math.abs(q.v) * Math.sqrt(q.w) > mx) {
          mx = Math.abs(q.v) * Math.sqrt(q.w);
          mi = i;
        }
      });
      s0 = Math.sqrt(vv / Math.max(1, L.length - 4));
      const lim = (this.phone ? 0.05 : 0.018) * Math.sqrt(1 + dt / 10);
      if (mx > lim) {
        L.splice(mi, 1);
        X = null;
        continue;
      }
      break;
    }
    if (!X) return;
    const base = this.phone ? 0.008 : 0.003,
      s = Math.max(s0, base) * Math.sqrt(Q[0] + Q[5]);
    this.last = { t: e.t, d: X.slice(0, 3), s, n: L.length };
    this.win.push({ t: e.t, dt, d: X, s });
    while (this.win.length > 3 && e.t - this.win[0].t > 10) this.win.shift();
    const D = [0, 1, 2].map((i) => this.win.reduce((a, q) => a + q.d[i], 0)),
      // successive differences share the noise of the epoch between them, so the sum is as uncertain as one difference
      sd = Math.sqrt(this.win.reduce((a, q) => a + q.s * q.s, 0) / this.win.length),
      T = this.win.reduce((a, q) => a + q.dt, 0),
      len = hyp(D[0], D[1]),
      // between epochs far apart the ionosphere changes too
      lim = Math.max((this.phone ? 0.11 : 0.036) + 0.0006 * T + (dt > 5 ? 0.12 : 0), 5 * sd);
    this.hits = len > lim ? (this.hits || 0) + 1 : 0;
    if (this.hits >= (dt > 5 ? 2 : 3)) {
      // where in the window did it happen: the largest single step
      const big = this.win.reduce((a, q) => (hyp(q.d[0], q.d[1]) > hyp(a.d[0], a.d[1]) ? q : a));
      this.moved = {
        t: this.moved?.t ?? big.t,
        last: big.t,
        d: (this.moved?.d || [0, 0, 0]).map((v, i) => v + D[i]),
        n: (this.moved?.n || 0) + 1
      };
      this.moved.len = hyp(this.moved.d[0], this.moved.d[1]);
      this.win = [];
      this.hits = 0;
    }
  }
  // the mean position against the coordinate it should have
  place() {
    const P = this.P;
    if (P.n < 10) return { ok: "wait", n: P.n };
    const sd = P.v.map((v) => Math.sqrt(v / (P.n - 1))),
      d = hyp(P.m[0], P.m[1]),
      [a, b] = this.phone ? [10, 25] : [4, 10];
    return {
      ok: !this.x ? "none" : P.n < 30 ? "wait" : d < a ? "ok" : d < b ? "warn" : "bad",
      d,
      enu: P.m.slice(),
      sd,
      n: P.n
    };
  }
  // satellites heard now, for the sky plot and the signal bars
  now(age = 5) {
    const lim = Math.max(age, 2.5 * (this.dt || 1));
    return [...this.sat.values()]
      .filter((q) => this.t === null || this.t - (q.t ?? q.vis) <= lim)
      .sort((a, b) => (sat5(a.sat) < sat5(b.sat) ? -1 : 1));
  }
  series() {
    const at = (c) => this.t0 + (c.i + 0.5) * this.w,
      sat = {};
    for (const c of this.hist) for (const s in c.sat) (sat[s] ||= []).push([at(c), c.sat[s][0] / c.sat[s][1]]);
    return {
      n: this.hist.map((c) => [at(c), c.n / c.k]),
      S: this.hist.map((c) => [at(c), c.S / c.k]),
      sat,
      dots: this.P.dots
    };
  }
  // the same list of coloured lines as the checks of a computed point
  checks() {
    const L = [],
      add = (t, v, ok, why) => L.push({ t, v, ok, why }),
      p = this.place(),
      hm = (s) => {
        const x = Math.max(0, Math.round(s));
        return `${Math.floor(x / 3600)}:${String(Math.floor(x / 60) % 60).padStart(2, "0")}:${String(x % 60).padStart(2, "0")}`;
      };
    if (this.x)
      add(
        M("Yazılan koordinat bu nokta mı?", "Is this the point of the coordinate?"),
        p.ok === "wait"
          ? M("ölçülüyor", "measuring")
          : M(`ölçtüğü yer ${p.d.toFixed(1)} m farklı`, `it measures itself ${p.d.toFixed(1)} m away`),
        p.ok === "wait" ? "wait" : p.ok,
        p.ok === "bad"
          ? M(
              "Alıcının ölçtüğü yer yazılan koordinattan uzak: yanlış kod, yanlış nokta ya da taklit sinyal (spoofing). Araçlara izin verilmez.",
              "The receiver measures itself far from the coordinate: wrong code, wrong point or a faked signal (spoofing). No machine may drive."
            )
          : p.ok === "warn"
            ? M(
                "Beklenenden uzak. Kodu, noktayı ve anten yüksekliğini kontrol et.",
                "Farther than expected. Check code, point and antenna height."
              )
            : this.phone
              ? M(
                  "Telefonda 10 metreye kadar olağandır; bu denetim yanlış noktayı yakalar.",
                  "Up to 10 metres is normal for a phone; this check catches a wrong point."
                )
              : M(
                  "Kod ölçüsüyle 4 metreye kadar olağandır; bu denetim yanlış noktayı yakalar.",
                  "Up to 4 metres is normal with code ranges; this check catches a wrong point."
                )
      );
    add(
      M("Alıcı kıpırdadı mı?", "Did the receiver move?"),
      this.moved
        ? M(`${(this.moved.len * 100).toFixed(1)} cm`, `${(this.moved.len * 100).toFixed(1)} cm`)
        : this.last
          ? M("hayır", "no")
          : M("faz bekleniyor", "waiting for the phase"),
      this.moved ? "bad" : this.last ? "ok" : "wait",
      this.moved
        ? M(
            "Taşıyıcı fazı, antenin yer değiştirdiğini gösterdi. Noktaya yeniden kur; yazılan koordinat artık geçerli değil.",
            "The carrier phase shows that the antenna changed its place. Set it up again; the coordinate no longer holds."
          )
        : this.phone
          ? M(
              "Taşıyıcı fazıyla her saniye denetlenir; 12 santimetrelik kayma görülür.",
              "Checked every second with the carrier phase; a shift of 12 centimetres is seen."
            )
          : M(
              "Taşıyıcı fazıyla her saniye denetlenir; 5 santimetrelik kayma görülür.",
              "Checked every second with the carrier phase; a shift of 5 centimetres is seen."
            )
    );
    const c = this.hist[this.hist.length - 1],
      n = c ? c.n / c.k : 0,
      S = c ? c.S / c.k : 0;
    add(
      M("Uydu ve sinyal", "Satellites and signal"),
      M(
        `${n.toFixed(0)} uydu, ortalama ${S.toFixed(0)} dB-Hz`,
        `${n.toFixed(0)} satellites, mean ${S.toFixed(0)} dB-Hz`
      ),
      this.weak ? "bad" : n >= 12 ? "ok" : n >= 7 ? "warn" : "bad",
      this.weak
        ? M(
            "Bütün sinyaller birlikte zayıfladı: antenin üstü kapandı ya da yakında karıştırıcı (jamming) var.",
            "All signals weakened together: the antenna is covered, or a jammer is near."
          )
        : n >= 12
          ? M("Gökyüzü açık.", "The sky is open.")
          : M(
              "Gökyüzünün bir bölümü kapalı; duvar ve ağaçtan uzaklaş.",
              "Part of the sky is hidden; move away from walls and trees."
            )
    );
    add(
      M("Kesinti", "Interruptions"),
      this.gap.n
        ? M(`${this.gap.n} kez, toplam ${hm(this.gap.s)}`, `${this.gap.n} times, ${hm(this.gap.s)} in total`)
        : M("yok", "none"),
      this.gap.n === 0 ? "ok" : this.gap.s < 60 ? "warn" : "bad",
      this.gap.n
        ? M(
            "Kesinti olunca faz belirsizlikleri yeniden başlar; süreyi uzat.",
            "After an interruption the ambiguities start again; measure longer."
          )
        : M("Ölçü baştan beri kesintisiz.", "The observations are unbroken since the start.")
    );
    return L;
  }
}
