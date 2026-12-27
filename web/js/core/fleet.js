// Geodazi core — more than one base and more than one mover in the same closed network. Every mover solves against each base separately, compares the answers and keeps an eye on the others.
import { LiveRover, Stream } from "./live.js";
import { RelEngine, undiff, commonBands } from "./rel.js";
import { solveCode } from "./spp.js";
import { TYPE } from "./link.js";
import { ecef2geo, enuMat, ecef2enu, geo2ecef } from "./geo.js";
import { M } from "./msg.js";
const dec = new TextDecoder(),
  D = Math.PI / 180,
  fresh = (p, now, s = 6) => p && now - p.seen < s * 1000,
  json = (b) => {
    try {
      return JSON.parse(dec.decode(b));
    } catch {
      return null;
    }
  };
export const vectorOf = (a, b) => {
  const g = ecef2geo(...a),
    d = ecef2enu(
      enuMat(g.lat, g.lon),
      b.map((v, i) => v - a[i])
    ),
    h = Math.hypot(d[0], d[1]);
  return {
    enu: d,
    len: Math.hypot(...d),
    hor: h,
    az: (Math.atan2(d[0], d[1]) + 2 * Math.PI) % (2 * Math.PI),
    pitch: Math.atan2(d[2], h)
  };
};
// where another device is at time t: its last position carried on with its speed and course (at most 5 s)
export function carry(s, t) {
  const x = geo2ecef(s.lat * D, s.lon * D, s.h),
    dt = Math.max(-1, Math.min(5, t - s.t));
  if (!(s.speed > 0.05) || !Number.isFinite(s.course) || s.course === null) return x;
  const R = enuMat(s.lat * D, s.lon * D),
    e = s.speed * dt * Math.sin(s.course),
    n = s.speed * dt * Math.cos(s.course);
  return x.map((v, i) => v + R[i] * e + R[3 + i] * n);
}
export class Fleet {
  constructor(o = {}) {
    this.o = { limit: 0.06, height: 0, safe: 3, id: 0, ...o };
    this.main = new LiveRover(this.o);
    this.bases = new Map();
    this.peers = new Map();
    this.links = new Map();
    this.hold = null;
    this.use = null;
    this.last = null;
    this.clash = 0;
    this.stat = { switch: 0, sol: 0 };
  }
  get nav() {
    return this.main.nav;
  }
  get rov() {
    return this.main.rov;
  }
  get info() {
    return this.bases.get(this.use)?.L.info || [...this.bases.values()].find((b) => b.L.info)?.L.info || null;
  }
  addNav(n) {
    return this.main.addNav(n);
  }
  base(id) {
    let b = this.bases.get(id);
    if (!b) {
      if (this.bases.size >= 4) {
        const old = [...this.bases.values()].sort((p, q) => p.seen - q.seen)[0];
        this.bases.delete(old.id);
      }
      const L = new LiveRover(this.o);
      L.nav = this.main.nav;
      L.eph = this.main.eph;
      L.rov = this.main.rov;
      b = { id, L, seen: 0 };
      this.bases.set(id, b);
    }
    return b;
  }
  peer(id) {
    let p = this.peers.get(id);
    if (!p) this.peers.set(id, (p = { id, seen: 0 }));
    return p;
  }
  frame(type, payload, now, id = 0) {
    const T = now ?? Date.now();
    if (type === TYPE.STATION) {
      const s = json(payload);
      if (!s) return null;
      const p = this.peer(id);
      p.name = s.name || p.name;
      if (s.moving) {
        this.bases.delete(id);
        if (!this.links.has(id)) this.links.set(id, new Vector(this.main, { len: s.len || null }));
        p.moving = true;
        p.seen = T;
        return "moving";
      }
      p.role = "base";
      p.seen = T;
      p.st = s;
      const b = this.base(id);
      b.seen = T;
      return b.L.setBase(s) ? "station" : null;
    }
    if (type === TYPE.OBS) {
      const v = this.links.get(id);
      if (v) {
        v.push(payload, now);
        return "obs";
      }
      const b = this.base(id);
      b.seen = T;
      return b.L.frame(type, payload, now);
    }
    if (type === TYPE.EPH) return this.main.frame(type, payload, now);
    if (type === TYPE.SOLUTION) {
      const s = json(payload);
      if (!s || !Number.isFinite(s.lat + s.lon + s.h)) return null;
      const p = this.peer(id);
      p.sol = s;
      p.seen = T;
      p.role ||= "rover";
      return "solution";
    }
    if (type === TYPE.STATUS) {
      const s = json(payload);
      if (!s) return null;
      Object.assign(this.peer(id), { name: s.name, role: s.role, kind: s.kind, bat: s.bat, sats: s.sats, seen: T });
      return "status";
    }
    if (type === TYPE.COMMAND) {
      const c = json(payload);
      if (!c || (c.to && c.to !== this.o.id)) return null;
      if (c.cmd === "hold") this.hold = { by: String(c.by || "").slice(0, 40), at: T };
      else if (c.cmd === "go") this.hold = null;
      return "command";
    }
    return null;
  }
  roverBytes(b, now) {
    const E = this.rov.bytes(b, now);
    this.main.addEph(this.rov.eph.splice(0));
    let r = null;
    for (const e of E) r = this.solve(e, now) || r;
    return r;
  }
  solve(e, now) {
    const T = now ?? Date.now(),
      R = [];
    for (const B of this.bases.values()) {
      if (!B.L.info || !B.L.base.S.ep.length) continue;
      const r = B.L.solve(e);
      if (r && r.q < 5) R.push({ id: B.id, B, r });
    }
    let r;
    if (!R.length) r = this.main.solve(e);
    else {
      const rank = (z) =>
        (z.r.drive ? 0 : 10) + { 1: 0, 2: 3, 4: 6 }[z.r.q] + (z.r.verified ? 0 : 1) + Math.min(0.9, z.r.h95);
      R.sort((a, b) => rank(a) - rank(b));
      let k = R[0];
      const cur = R.find((z) => z.id === this.use);
      if (cur && rank(cur) - rank(k) < 0.5) k = cur;
      /* no hopping between equals */ if (this.use !== k.id) {
        if (this.use !== null) this.stat.switch++;
        this.use = k.id;
      }
      r = {
        ...k.r,
        why: k.r.why.slice(),
        baseName: k.B.L.info.name,
        bases: R.map((z) => ({ id: z.id, name: z.B.L.info.name, q: z.r.q, len: z.r.base, h95: z.r.h95 }))
      };
      const o = R.find((z) => z !== k && z.r.q === 1 && z.B.L.info.known);
      if (k.r.q === 1 && k.B.L.info.known && o) {
        const v = vectorOf(k.r.x, o.r.x),
          tol = 0.04 + 2e-6 * (k.r.base + o.r.base) + 1.5 * (k.r.h95 + o.r.h95),
          ok = v.hor <= tol;
        this.clash = ok ? 0 : this.clash + 1;
        r.second = { name: o.B.L.info.name, d: v.hor, up: v.enu[2], tol, ok };
        if (this.clash >= 3) {
          r.drive = false;
          r.why.push(
            M(
              `İki istasyon farklı konum veriyor (${(v.hor * 100).toFixed(1)} cm): birinin koordinatı yanlış olabilir`,
              `Two bases give different positions (${(v.hor * 100).toFixed(1)} cm): the coordinate of one of them may be wrong`
            )
          );
        }
      }
    }
    if (!r) return null;
    if (this.hold) {
      r.drive = false;
      r.why = [
        M(
          `Uzaktan durduruldu${this.hold.by ? ": " + this.hold.by : ""}`,
          `Stopped remotely${this.hold.by ? ": " + this.hold.by : ""}`
        ),
        ...r.why
      ];
      r.hold = true;
    }
    r.near = [];
    for (const p of this.peers.values()) {
      if (!p.sol || !fresh(p, T) || p.role === "base") continue;
      const v = vectorOf(r.x, carry(p.sol, r.t)),
        gap = this.o.safe + 2 * (r.speed || 0) + 2 * (p.sol.speed || 0) + (p.sol.h95 > 0.5 ? p.sol.h95 : 0);
      const q = {
        id: p.id,
        name: p.name,
        dist: v.hor,
        up: v.enu[2],
        az: v.az,
        gap,
        close: v.hor < gap && Math.abs(v.enu[2]) < 8
      };
      r.near.push(q);
      if (q.close) {
        r.drive = false;
        r.why.push(
          M(
            `${p.name || "Başka bir araç"} çok yakın: ${v.hor.toFixed(1)} m`,
            `${p.name || "Another machine"} is too close: ${v.hor.toFixed(1)} m`
          )
        );
      }
    }
    r.near.sort((a, b) => a.dist - b.dist);
    r.vectors = [];
    for (const [id, V] of this.links) {
      const v = V.solve(e);
      if (v) r.vectors.push({ id, name: this.peers.get(id)?.name, ...v });
    }
    this.stat.sol++;
    return (this.last = r);
  }
  list(now = Date.now()) {
    return [...this.peers.values()].map((p) => ({ ...p, age: (now - p.seen) / 1000 }));
  }
}
// ---- direct vector between two moving antennas (moving base): neither needs a known coordinate. Used for heading with two antennas on one machine and for a drone that lands on the tractor.
export class Vector {
  constructor(host, o = {}) {
    this.host = host;
    this.o = { len: null, tol: 0.02, ...o };
    this.base = new Stream();
    this.eng = null;
    this.key = "";
    this.ok = 0;
  }
  push(b, now) {
    const L = this.base.bytes(b, now);
    this.host.addEph(this.base.eph.splice(0));
    return L;
  }
  solve(e) {
    const B = this.base.S.ep,
      R = this.host.rov.picker,
      P = this.base.picker,
      eph = this.host.eph,
      iono = this.host.nav.iono;
    if (!B.length) return null;
    const b = B.reduce((a, q) => (Math.abs(q.t - e.t) < Math.abs(a.t - e.t) ? q : a));
    if (Math.abs(b.t - e.t) > 0.6) return null;
    const phone = this.host.rov.phone || this.base.phone,
      s = solveCode(b, P, eph, { mask: 10, phone: this.base.phone, iono });
    if (!s) return null;
    const bands = {};
    for (const c of phone ? "GECJ" : "GREC")
      if (R.T[c] && P.T[c]) {
        const q = commonBands(R, P, c, 2, this.host.rov.S.ep, B);
        if (q.length) bands[c] = q;
      }
    const sys = Object.keys(bands).join(""),
      key = JSON.stringify(bands);
    if (!sys) return null;
    const dt = e.t - b.t,
      v = s.v || [0, 0, 0],
      xb = s.x.slice();
    if (!this.eng || key !== this.key) {
      this.key = key;
      this.eng = new RelEngine(xb, {
        mode: "kinematic",
        mask: phone ? 12 : 10,
        ar: phone ? "off" : "continuous",
        phone,
        sys,
        bands,
        maxAge: 1,
        doppler: false,
        dynamics: false
      });
      this.ok = 0;
    }
    this.eng.xb = xb;
    const rows = undiff(b, xb, P, eph, { sys, bands, mask: this.eng.o.mask, eph: (q) => eph.select(q, e.t) }),
      r = this.eng.step(e, R, eph, { rows, t: b.t }, { iono });
    if (!r || r.q > 2) return null;
    const xr = r.x.map((q, i) => q - v[i] * dt),
      w = vectorOf(xb, xr),
      sd = [0, 4, 8].map((i) => Math.sqrt(Math.max(0, r.Qenu[i]))),
      fits = this.o.len ? Math.abs(w.len - this.o.len) <= this.o.tol + 2 * Math.hypot(...sd) : null;
    this.ok = r.q === 1 && fits !== false ? this.ok + 1 : 0;
    return {
      t: e.t,
      ...w,
      q: r.q,
      s: sd,
      sAz: Math.hypot(sd[0], sd[1]) / Math.SQRT2 / Math.max(0.05, w.hor),
      fits,
      sure: fits === null ? this.ok >= 20 : this.ok >= 2,
      n: r.n
    };
  }
}
// ---- a field point is not one epoch: the mean of several seconds, with its scatter
export const PLACES = {
  corner: M("Tarla köşesi", "Field corner"),
  obstacle: M("Engel", "Obstacle"),
  door: M("Kapı", "Door"),
  dock: M("Şarj yeri", "Charging dock"),
  marker: M("İşaret levhası", "Marker"),
  check: M("Kontrol noktası", "Check point")
};
export class Averager {
  constructor(n = 10) {
    this.n = n;
    this.L = [];
  }
  add(s) {
    if (this.L.length && s.t <= this.L[this.L.length - 1].t) return this.state();
    this.L.push(s);
    return this.state();
  }
  state() {
    const n = this.L.length;
    if (!n) return { n: 0, need: this.n, done: false };
    const m = (f) => this.L.reduce((a, s) => a + f(s), 0) / n,
      e = m((s) => s.tm.e),
      N = m((s) => s.tm.n),
      h = m((s) => s.geo.h),
      sd = (f, c) => Math.sqrt(this.L.reduce((a, s) => a + (f(s) - c) ** 2, 0) / Math.max(1, n - 1)),
      se = sd((s) => s.tm.e, e),
      sn = sd((s) => s.tm.n, N),
      q = Math.max(...this.L.map((s) => s.q));
    return {
      n,
      need: this.n,
      e,
      N,
      h,
      sh: Math.hypot(se, sn),
      sv: sd((s) => s.geo.h, h),
      q,
      h95: Math.max(...this.L.map((s) => s.h95)),
      moved: Math.hypot(se, sn) > (q === 1 ? 0.04 : 3),
      done: n >= this.n
    };
  }
}
