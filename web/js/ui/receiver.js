// Geodazi interface — a GNSS receiver on this computer: USB through the browser's serial port, or the raw stream of a base in the network. Everything ends in one recording.
import { S, T, saveFile, addFiles } from "./core.js";
import { M } from "../core/msg.js";
import { Stream, rtcmObs, stationMsg, OBSKIND } from "../core/live.js";
import { Watch } from "../core/watch.js";
import { Fleet } from "../core/fleet.js";
import { TYPE } from "../core/link.js";
import { ephMsg } from "../core/live.js";
import { Rehearsal } from "../core/demo.js";
import { gps2cal } from "../core/time.js";
import { gpsToUnix } from "../core/time.js";
import { example, LIVE, online } from "./net.js";
const te = new TextEncoder(),
  p2 = (v) => String(v).padStart(2, "0");
// keeps the stream exactly as it arrived; the file is made at the end
export class Recorder {
  constructor(name = "") {
    this.name = name;
    this.parts = [];
    this.size = 0;
    this.n = 0;
    this.kind = null;
    this.t0 = null;
  }
  put(b, epochs = []) {
    this.kind ??= b[0];
    if (b[0] !== this.kind) return;
    let u;
    if (b[0] === OBSKIND.RTCM) u = b.slice(1);
    else {
      u = new Uint8Array(4 + b.length);
      new DataView(u.buffer).setUint32(0, b.length);
      u.set(b, 4);
    }
    this.parts.push(u);
    this.size += u.length;
    this.n += epochs.length;
    if (epochs.length) this.t0 ??= epochs[0].t;
    /* many small pieces cost more memory than the data itself */
    if (this.parts.length > 4096) this.parts = [this.join()];
  }
  join() {
    const n = this.parts.reduce((s, p) => s + p.length, 0),
      u = new Uint8Array(n);
    let i = 0;
    for (const p of this.parts) {
      u.set(p, i);
      i += p.length;
    }
    return u;
  }
  file() {
    const raw = this.kind === OBSKIND.RAW,
      body = this.join(),
      head = raw
        ? te.encode("GZRAW1\n" + JSON.stringify({ marker: this.name, man: "geodazi", model: "network" }) + "\n")
        : new Uint8Array(0),
      u = new Uint8Array(head.length + body.length),
      c = gps2cal(this.t0 || 0);
    u.set(head);
    u.set(body, head.length);
    return {
      name: `GZ_${c.y}${p2(c.mo)}${p2(c.d)}_${p2(c.h)}${p2(c.mi)}_${(this.name || "nokta").replace(/[^\p{L}\p{N}]+/gu, "-")}.${raw ? "gzr" : "rtcm3"}`,
      buf: u.buffer
    };
  }
}
export const RX = {
  on: false,
  src: "",
  w: null,
  rec: null,
  str: null,
  err: null,
  name: "",
  h: 0,
  base: null,
  stop: null,
  ear: new Set()
};
export const canSerial = () => "serial" in navigator;
const nav = () => (LIVE.nav ||= new Fleet());
const tell = () => [...RX.ear].forEach((f) => f());
export const onRx = (f) => (RX.ear.add(f), () => RX.ear.delete(f));
function begin(src) {
  RX.stop?.();
  Object.assign(RX, {
    on: true,
    src,
    err: null,
    str: new Stream(),
    rec: new Recorder(RX.name),
    w: new Watch({ x: RX.base?.x || null, h: RX.h || 0, name: RX.name }),
    last: 0
  });
}
// one piece of the stream: recorded, watched, and passed on when this computer is a base
function feed(b, now) {
  const L = RX.str.bytes(b, now);
  if (RX.str.eph.length) nav().main.addEph(RX.str.eph.splice(0));
  RX.rec.put(b, L);
  for (const e of L) RX.w.add(e, RX.str.picker, nav().main.eph, { iono: nav().nav.iono });
  if (RX.base && LIVE.send) {
    LIVE.send(TYPE.OBS, b);
    if (L.length && Date.now() - RX.last > 5000) {
      RX.last = Date.now();
      LIVE.send(
        TYPE.STATION,
        stationMsg({ ...RX.base, h: RX.h || 0, known: !RX.w.moved, moved: RX.w.moved?.len || 0 })
      );
      LIVE.send(TYPE.EPH, ephMsg(nav().nav, Object.keys(L[L.length - 1].sat), L[L.length - 1].t));
    }
  }
  tell();
}
// a receiver that sends RTCM 3 (LC29H, u-blox, Leica, Trimble) on a serial port
export async function openSerial(baud = 115200) {
  if (!canSerial())
    throw {
      msg: M(
        "Bu tarayıcı USB alıcıya bağlanamıyor. Chrome ya da Edge ile aç.",
        "This browser cannot connect to a USB receiver. Open the page in Chrome or Edge."
      )
    };
  const port = await navigator.serial.requestPort();
  await port.open({ baudRate: +baud, bufferSize: 65536 });
  begin("usb");
  let run = true,
    reader = null;
  RX.stop = async () => {
    run = false;
    RX.stop = null;
    RX.on = false;
    try {
      await reader?.cancel();
    } catch {
      /* already closed */
    }
    tell();
  };
  (async () => {
    while (run && port.readable) {
      reader = port.readable.getReader();
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          if (value?.length) feed(rtcmObs(value));
        }
      } catch (e) {
        // a framing error leaves the port open and the loop goes on; an unplugged cable ends it
        if (!port.readable) RX.err = { msg: M("Alıcının bağlantısı koptu.", "The receiver was disconnected.") };
      } finally {
        reader.releaseLock();
      }
    }
    try {
      await port.close();
    } catch {
      /* gone */
    }
    if (run) RX.stop?.();
    tell();
  })();
  tell();
}
// the example day second by second, through the same path as a real receiver
export async function openExample() {
  const { o, n } = await example(),
    H = new Rehearsal(o, n, { from: 43200 });
  nav().addNav(n);
  begin("demo");
  RX.rec.name = RX.name = RX.name || "ISTA";
  RX.w.name = RX.name;
  const step = (k) => {
    for (let i = 0; i < k; i++) {
      const s = H.step();
      if (!s) return RX.stop?.();
      feed(s.base, gpsToUnix(s.t));
    }
  };
  step(30);
  const id = setInterval(() => step(3), 600);
  RX.stop = () => {
    clearInterval(id);
    RX.stop = null;
    RX.on = false;
    tell();
  };
  tell();
}
// the stream of a base in the closed network
export function recordBase(d) {
  RX.stop?.();
  RX.err = null;
  RX.name = d.name || "BAZ";
  const rec = new Recorder(RX.name);
  Object.assign(RX, { on: true, src: "net", rec, w: d.watch, str: d.str, h: d.st?.h || 0 });
  d.rec = rec;
  const id = setInterval(() => {
    RX.w = d.watch;
    if (!online()) RX.stop?.();
    tell();
  }, 1000);
  RX.stop = () => {
    clearInterval(id);
    d.rec = null;
    RX.stop = null;
    RX.on = false;
    tell();
  };
  tell();
}
export const saveRaw = () => {
  const f = RX.rec.file();
  saveFile(f.name, f.buf, "application/octet-stream");
};
// hands the recording to a new project; antenna height and name go with it
export async function toProject(start) {
  const f = RX.rec.file(),
    a = { name: RX.name, h: RX.h || 0 };
  RX.stop?.();
  await start("ppp");
  await addFiles([f]);
  S.page.ppp = { ...(S.page.ppp || { w: {}, vel: { plate: "EURA" }, C: {}, parts: true }), a };
  location.hash = "proje";
  void T;
}
