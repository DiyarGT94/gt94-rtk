// Geodazi interface — the closed network seen from this computer: joining it, what every device reports, commands, and the rehearsal on real satellites.
import { S, T, load, save, toast, asset } from "./core.js";
import { M } from "../core/msg.js";
import { toTm } from "./map.js";
import { newPairCode, cleanCode, deriveNet, SecureLink, TYPE } from "../core/link.js";
import { stationMsg, Stream } from "../core/live.js";
import { Fleet, PLACES } from "../core/fleet.js";
import { Watch } from "../core/watch.js";
import { Rehearsal } from "../core/demo.js";
import { crx2rnx } from "../core/hatanaka.js";
import { parseObs, parseNav } from "../core/rinex.js";
import { gunzip, toText } from "../core/bytes.js";
import { plan as planOf } from "../core/mission.js";
import { gpsToUnix } from "../core/time.js";
import { SAMPLE, P2 } from "./sample.js";
const D = Math.PI / 180,
  dec = new TextDecoder(),
  te = new TextEncoder(),
  js = (x) => te.encode(JSON.stringify(x));
export const LIVE = {
  dev: new Map(),
  n: 0,
  hold: false,
  err: null,
  wait: false,
  v: { s: 3 },
  link: null,
  demo: null,
  send: null,
  log: [],
  ear: new Set()
};
let sock = null,
  timer = null;
export const pair = {
  get code() {
    return load("pair", "");
  },
  set code(v) {
    save("pair", v);
  },
  get url() {
    return (
      load("hub", "") ||
      (S.helper && !S.helper.phone
        ? `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/link`
        : "ws://localhost:4747/link")
    );
  },
  set url(v) {
    save("hub", v);
  },
  get valid() {
    return cleanCode(this.code).length >= 25;
  },
  fresh() {
    this.code = newPairCode();
  }
};
export const online = () => !!LIVE.demo || (sock && sock.readyState === 1);
// listeners: f("tick") for new data, f("state") when joined, left or failed
export const onNet = (f) => (LIVE.ear.add(f), () => LIVE.ear.delete(f));
// a copy: a listener may redraw the page, which adds new listeners
const tell = (k) => [...LIVE.ear].forEach((f) => f(k));
const note = (k, m) => {
  const L = LIVE.log[LIVE.log.length - 1];
  if (L && L.k === k && T(L.m) === T(m)) return;
  LIVE.log.push({ t: Date.now(), k, m });
  if (LIVE.log.length > 200) LIVE.log.shift();
};
export function leave() {
  LIVE.demo = null;
  clearInterval(timer);
  timer = null;
  if (sock) {
    sock.onclose = null;
    sock.close();
    sock = null;
  }
  LIVE.send = null;
  LIVE.link = null;
  tell("state");
}
export async function join() {
  leave();
  LIVE.err = null;
  try {
    const net = await deriveNet(pair.code),
      L = new SecureLink(net, crypto.getRandomValues(new Uint32Array(1))[0] >>> 0),
      url = pair.url;
    LIVE.link = L;
    LIVE.dev.clear();
    await new Promise((ok, no) => {
      sock = new WebSocket(url);
      sock.binaryType = "arraybuffer";
      sock.onopen = ok;
      sock.onerror = () =>
        no({
          msg: M(
            `Köprüye ulaşılamadı: ${url}. Bilgisayardaki yardımcı açık mı, adres doğru mu?`,
            `The relay cannot be reached: ${url}. Is the helper on the computer running and the address right?`
          )
        });
    });
    LIVE.send = async (t, b) => {
      if (sock && sock.readyState === 1) sock.send(await L.seal(t, b));
    };
    sock.onmessage = async (e) => {
      const f = await L.open(new Uint8Array(e.data));
      if (f) take(f);
    };
    sock.onclose = () => {
      LIVE.send = null;
      note("bad", M("Bağlantı koptu.", "The connection was lost."));
      tell("state");
    };
    await LIVE.send(TYPE.STATUS, js({ role: "monitor", name: T("Bilgisayar", "Computer") }));
    if (S.mission) await LIVE.send(TYPE.MISSION, js(S.mission));
    timer = setInterval(() => tell("tick"), 500);
    note("ok", M("Ağa bağlanıldı.", "Joined the network."));
  } catch (e) {
    LIVE.err = e;
    leave();
  }
  tell("state");
}
export function take(f) {
  LIVE.n++;
  const d = LIVE.dev.get(f.sender) || { id: f.sender, trail: [] };
  d.seen = Date.now();
  d.count = (d.count || 0) + 1;
  try {
    if (f.type === TYPE.STATUS) Object.assign(d, JSON.parse(dec.decode(f.payload)));
    if (f.type === TYPE.STATION) {
      const s = JSON.parse(dec.decode(f.payload));
      if (s.moving) Object.assign(d, { shares: true, name: d.name || s.name });
      else {
        if (!d.st || JSON.stringify(d.st.x) !== JSON.stringify(s.x) || d.st.since !== s.since) d.watch = null;
        Object.assign(d, { role: "base", name: s.name, st: s });
      }
    }
    if (f.type === TYPE.OBS) {
      d.obs = (d.obs || 0) + 1;
      if (d.role === "base") base(d, f.payload);
    }
    if (f.type === TYPE.EPH && LIVE.nav) LIVE.nav.frame(TYPE.EPH, f.payload);
    if (f.type === TYPE.SOLUTION) {
      const s = JSON.parse(dec.decode(f.payload)),
        was = d.sol?.drive;
      d.role ||= "rover";
      d.sol = s;
      const v = LIVE.v,
        g = toTm(s.lat, s.lon, v.cm);
      if (v.cm === undefined || ![...LIVE.dev.values()].some((x) => x.pos)) {
        v.cm = g.cm;
        v.c = { e: g.e, n: g.n };
      }
      d.trail.push({ e: g.e, n: g.n, q: s.q, t: s.t, h: s.h });
      if (d.trail.length > 6000) d.trail.splice(0, 1000);
      d.pos = g;
      if (was !== undefined && was !== s.drive)
        note(
          s.drive ? "ok" : "warn",
          s.drive
            ? M(`${d.name || "?"}: sürüş izni verildi`, `${d.name || "?"}: may drive`)
            : M(
                `${d.name || "?"}: sürüş izni kalktı (${(s.why || []).map((w) => w.tr || w).join("; ")})`,
                `${d.name || "?"}: may no longer drive (${(s.why || []).map((w) => w.en || w).join("; ")})`
              )
        );
    }
    if (f.type === TYPE.MISSION) S.mission = JSON.parse(dec.decode(f.payload));
    if (f.type === TYPE.COMMAND) {
      const c = JSON.parse(dec.decode(f.payload));
      if (c.cmd === "hold") {
        LIVE.hold = c.by || true;
        note("bad", M(`Durdurma: ${c.by || "?"}`, `Stop: ${c.by || "?"}`));
      }
      if (c.cmd === "go") {
        LIVE.hold = false;
        note("ok", M(`Durdurma kalktı: ${c.by || "?"}`, `Stop released: ${c.by || "?"}`));
      }
    }
    if (f.type === TYPE.POINTS) {
      const L = JSON.parse(dec.decode(f.payload)).filter((z) => PLACES[z.kind] && Number.isFinite(z.e + z.n));
      save("fieldpoints", L.slice(-200));
      if (L.length)
        toast(
          M(
            `${L.length} saha noktası geldi; tarla planında kullanılabilir.`,
            `${L.length} field points arrived; use them in the field plan.`
          )
        );
    }
  } catch {
    return;
  }
  /* a device that joins later gets the plan and a standing stop too */
  if (!LIVE.dev.has(f.sender) && LIVE.send && !LIVE.demo) {
    if (S.mission && f.type !== TYPE.MISSION) LIVE.send(TYPE.MISSION, js(S.mission));
    if (LIVE.hold) LIVE.send(TYPE.COMMAND, js({ cmd: "hold", by: T("bilgisayar", "computer") }));
  }
  LIVE.dev.set(f.sender, d);
}
// the raw data of a base: watched here too, and recorded when asked
function base(d, bytes) {
  LIVE.nav ||= new Fleet();
  d.str ||= new Stream();
  d.watch ||= new Watch({ x: d.st?.known === false ? null : d.st?.x || null, h: d.st?.h || 0, name: d.name });
  const L = d.str.bytes(bytes, LIVE.demo ? LIVE.demo.now : undefined);
  d.watch.phone = d.str.phone;
  if (d.str.eph.length) LIVE.nav.main.addEph(d.str.eph.splice(0));
  for (const e of L) d.watch.add(e, d.str.picker, LIVE.nav.main.eph, { iono: LIVE.nav.nav.iono });
  if (d.rec) d.rec.put(bytes, L);
}
export function halt(on) {
  LIVE.hold = on;
  const c = js({ cmd: on ? "hold" : "go", by: T("bilgisayar", "computer") });
  note(
    on ? "bad" : "ok",
    on ? M("Durdurma: bilgisayar", "Stop: computer") : M("Durdurma kalktı: bilgisayar", "Stop released: computer")
  );
  if (LIVE.demo) LIVE.demo.R.forEach((r) => r.frame(TYPE.COMMAND, c));
  else LIVE.send?.(TYPE.COMMAND, c);
  tell("tick");
}
export const example = async () => {
  const get = async (n) =>
      toText(await gunzip(new Uint8Array(await (await fetch(asset("examples/ista-2025-358/" + n))).arrayBuffer()))),
    [o, n] = await Promise.all([
      get("ISTA00TUR_R_20253580000_01D_30S_MO.crx.gz").then((t) => parseObs(crx2rnx(t))),
      get("BRDC00IGS_R_20253580000_01D_MN.rnx.gz").then(parseNav)
    ]);
  return { o, n };
};
// rehearsal: the whole chain on real satellites without leaving the desk
export async function rehearse() {
  leave();
  LIVE.err = null;
  LIVE.wait = true;
  tell("state");
  try {
    const { o, n } = await example(),
      f = P2(SAMPLE.field),
      z = SAMPLE.zones.map(P2),
      P = planOf(f, { zones: z, machine: { width: 3, overlap: 0.1, radius: 2.5, speed: 1.2 } }),
      P1 = { ...P, legs: P.legs.slice(0, Math.floor(P.legs.length / 2)) },
      H = new Rehearsal(o, n, {
        path: P.legs,
        speed: 1.2,
        second: [640, -380, 4],
        more: [{ path: P1.legs, speed: 1, s: 700 }]
      }),
      R = [new Fleet({ limit: 0.06, id: 2 }), new Fleet({ limit: 0.06, id: 3 })],
      sol = [null, null];
    R.forEach((r) => r.addNav(n));
    LIVE.nav = new Fleet();
    LIVE.nav.addNav(n);
    LIVE.dev.clear();
    LIVE.link = null;
    LIVE.hold = false;
    S.mission = {
      name: T("prova tarlası", "rehearsal field"),
      cm: SAMPLE.cm,
      field: f,
      zones: z,
      legs: P.legs,
      kind: "tractor"
    };
    LIVE.v.fit = true;
    LIVE.demo = { H, R, now: 0 };
    const by = (x) => (x instanceof Uint8Array ? x : js(x)),
      mk = (sender, type, x) => take({ sender, type, payload: by(x) }),
      NAME = [T("Traktör 1", "Tractor 1"), T("Traktör 2", "Tractor 2")];
    let k = 0;
    const tick = () => {
      for (let i = 0; i < 3; i++) {
        H.hold = !!LIVE.hold;
        const s = H.step();
        if (!s) return leave();
        const now = (LIVE.demo.now = gpsToUnix(s.t)),
          bases = [
            [1, { ...H.station(), name: T("İTÜ pilye", "ITU pillar") }, s.base],
            [4, { ...H.station2(), name: T("2. istasyon", "Second base") }, s.base2]
          ];
        if (k % 5 === 0)
          for (const [id, st] of bases) {
            mk(id, TYPE.STATION, st);
            mk(id, TYPE.STATUS, { role: "base", name: st.name, bat: 87 - id, sats: s.sats.length });
            R.forEach((r) => r.frame(TYPE.STATION, stationMsg(st), now, id));
          }
        for (const [id, , b] of bases) {
          mk(id, TYPE.OBS, b);
          R.forEach((r) => r.frame(TYPE.OBS, b, now, id));
        }
        R.forEach((r, j) => {
          const q = r.roverBytes(j ? s.more[0].bytes : s.rover, now);
          if (!q) return;
          if (k % 5 === 0) mk(2 + j, TYPE.STATUS, { role: "rover", name: NAME[j], bat: 74 + 9 * j, sats: q.n });
          const x = {
            t: q.t,
            lat: q.geo.lat / D,
            lon: q.geo.lon / D,
            h: q.geo.h,
            q: q.q,
            n: q.n,
            h95: q.h95,
            age: q.age,
            speed: q.speed,
            course: q.course,
            drive: q.drive,
            why: q.why,
            base: q.baseName,
            second: q.second,
            near: q.near
          };
          sol[j] = x;
          mk(2 + j, TYPE.SOLUTION, x);
          R[1 - j].frame(TYPE.STATUS, by({ role: "rover", name: NAME[j] }), now, 2 + j);
          R[1 - j].frame(TYPE.SOLUTION, by(x), now, 2 + j);
        });
        k++;
      }
      tell("tick");
    };
    tick();
    timer = setInterval(() => {
      if (/^#(saha|statik|sabit|gezici|live)$/.test(location.hash)) tick();
    }, 600);
  } catch (e) {
    LIVE.err = e;
    leave();
  }
  LIVE.wait = false;
  tell("state");
}
