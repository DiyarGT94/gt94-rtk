// Stand-in for the Android bridge in a normal browser: plays the example day through the same path as the app. Shown as "rehearsal" on the screen.
import { gunzip, toText } from "../core/bytes.js";
import { crx2rnx } from "../core/hatanaka.js";
import { parseObs, parseNav } from "../core/rinex.js";
import { Rehearsal, asPhone } from "../core/demo.js";
import { stationMsg } from "../core/live.js";
import { TYPE } from "../core/link.js";
import { skyAt, setOrbits } from "../ui/sky.js";
import { plan } from "../core/mission.js";
import { asset, b64, saveFile, T } from "../ui/core.js";
import { leapAt } from "../core/time.js";
import { ecef2geo } from "../core/geo.js";
const F = [
    [417760, 4552560],
    [417905, 4552585],
    [417930, 4552470],
    [417850, 4552425],
    [417745, 4552455]
  ].map(([e, n]) => ({ e, n })),
  Z = [
    [417838, 4552505],
    [417856, 4552508],
    [417858, 4552492],
    [417840, 4552489]
  ].map(([e, n]) => ({ e, n }));
export async function bridge(emit) {
  let H = null,
    halt = false,
    still = false;
  let D = null,
    timer = null,
    st = { run: false },
    cfg = {},
    k = 0,
    parts = [],
    files = [];
  const get = async (n) =>
      toText(await gunzip(new Uint8Array(await (await fetch(asset("examples/ista-2025-358/" + n))).arrayBuffer()))),
    data = async () =>
      (D ||= {
        o: parseObs(crx2rnx(await get("ISTA00TUR_R_20253580000_01D_30S_MO.crx.gz"))),
        n: parseNav(await get("BRDC00IGS_R_20253580000_01D_MN.rnx.gz"))
      }),
    te = new TextEncoder();
  const realNow = Date.now.bind(Date);
  const go = async (c) => {
    cfg = JSON.parse(c);
    const d = await data(),
      P = plan(F, { zones: [Z], machine: { width: 3, overlap: 0.1, radius: 2.5 } });
    halt = still = false;
    H = new Rehearsal(d.o, d.n, {
      path: cfg.mode === "rover" ? P.legs : null,
      speed: 1.2,
      ...(cfg.mode === "rover" ? { second: [640, -380, 4], more: [{ path: P.legs, speed: 0.9, s: 420 }] } : {})
    });
    const shift = (H.t + 315964800 - leapAt(H.t)) * 1000 - realNow();
    Date.now = () => realNow() + shift;
    k = 0;
    const start = Date.now();
    st = {
      run: true,
      mode: cfg.mode,
      epochs: 0,
      start,
      age: 0,
      sats: 0,
      error: "",
      bat: 91,
      cfg,
      peers: cfg.mode === "base" ? 2 : cfg.mode === "rover" ? 1 : 0,
      link: "on",
      file: cfg.file ? "GZ_prova.gzr" : undefined,
      bytes: 0,
      free: 48e9,
      cn0: 39
    };
    parts = [
      te.encode("GZRAW1\n" + JSON.stringify({ marker: cfg.name || "PROVA", man: "prova", model: "rehearsal" }) + "\n")
    ];
    emit("nav", d.n);
    emit("state", JSON.stringify(st));
    if (cfg.mode === "rover")
      emit(
        "frame",
        JSON.stringify({
          t: TYPE.MISSION,
          s: 3,
          b: b64(te.encode(JSON.stringify({ name: "prova tarlası", cm: 30, field: F, zones: [Z], legs: P.legs })))
        })
      );
    clearInterval(timer);
    timer = setInterval(
      () => {
        const fast = cfg.mode === "rover" ? 2 : cfg.mode === "test" ? 6 : 1;
        for (let q = 0; q < fast; q++) {
          H.hold = halt || still;
          const s = H.step();
          if (!s) return;
          k++;
          if (cfg.mode === "rover") {
            if (k % 5 === 1)
              emit(
                "frame",
                JSON.stringify({
                  t: TYPE.STATION,
                  s: 1,
                  b: b64(stationMsg({ ...H.station(), name: T("İTÜ pilye", "ITU pillar") }))
                })
              );
            emit("frame", JSON.stringify({ t: TYPE.OBS, s: 1, b: b64(s.base) }));
            if (k % 5 === 1) {
              emit(
                "frame",
                JSON.stringify({
                  t: TYPE.STATION,
                  s: 2,
                  b: b64(stationMsg({ ...H.station2(), name: T("2. istasyon", "Second base") }))
                })
              );
              emit(
                "frame",
                JSON.stringify({
                  t: TYPE.STATUS,
                  s: 4,
                  b: b64(te.encode(JSON.stringify({ role: "rover", name: T("Traktör 2", "Tractor 2"), bat: 81 })))
                })
              );
            }
            emit("frame", JSON.stringify({ t: TYPE.OBS, s: 2, b: b64(s.base2) }));
            {
              const m = s.more[0].truth,
                g = ecef2geo(...m.X);
              emit(
                "frame",
                JSON.stringify({
                  t: TYPE.SOLUTION,
                  s: 4,
                  b: b64(
                    te.encode(
                      JSON.stringify({
                        t: s.t,
                        lat: g.lat * 57.29577951308232,
                        lon: g.lon * 57.29577951308232,
                        h: g.h,
                        q: 1,
                        n: 14,
                        h95: 0.02,
                        speed: 0.9,
                        course: m.az
                      })
                    )
                  )
                })
              );
            }
            emit("raw", b64(s.rover));
          } else {
            const L = H.at(s.t),
              b = asPhone(s.t, L, H.slot, k);
            emit("raw", b64(b));
            const u = new Uint8Array(4 + b.length);
            new DataView(u.buffer).setUint32(0, b.length);
            u.set(b, 4);
            parts.push(u);
            st.bytes += u.length;
          }
          const SK = skyAt(s.t);
          st.sats = s.sats.length;
          st.epochs = k;
          emit(
            "sky",
            JSON.stringify(
              SK.filter((q) => q.el > 0.05).map((q) => [
                1,
                +q.s.slice(1),
                28 + 20 * Math.sin(q.el),
                Math.round((q.az * 57.2958 + 360) % 360),
                Math.round(q.el * 57.2958),
                1,
                1575
              ])
            )
          );
          if (k % 4 === 0) {
            const x = H.g;
            emit("fix", JSON.stringify({ lat: x.lat * 57.29577951, lon: x.lon * 57.29577951, h: x.h, acc: 3 }));
          }
          if (fast > 1) {
            const b0 = Date.now;
            const t = (s.t + 315964800 - leapAt(s.t)) * 1000;
            Date.now = () => t;
            void b0;
          }
        }
        emit("state", JSON.stringify(st));
      },
      cfg.mode === "rover" ? 420 : cfg.mode === "test" ? 250 : 1000
    );
  };
  return {
    rehearsal: true,
    info: () =>
      JSON.stringify({
        man: T("prova", "rehearsal"),
        model: T("tarayıcı", "browser"),
        sdk: 35,
        full: true,
        ip: ["192.168.1.34"],
        port: 47474,
        free: 48e9,
        perm: true,
        battery: true
      }),
    start: (c) => void go(c),
    stop: () => {
      clearInterval(timer);
      Date.now = realNow;
      if (cfg.file && parts.length > 1) {
        const n = parts.reduce((s, p) => s + p.length, 0),
          u = new Uint8Array(n);
        let i = 0;
        for (const p of parts) {
          u.set(p, i);
          i += p.length;
        }
        files.unshift({ name: `GZ_20251224_120000_${cfg.name || "PROVA"}.gzr`, size: n, time: realNow(), u });
      }
      st = { run: false };
      emit("state", JSON.stringify(st));
    },
    state: () => JSON.stringify(st),
    send(t, b) {
      if (t === TYPE.COMMAND) halt = JSON.parse(atob(b)).cmd === "hold";
    },
    still(on) {
      still = on;
    },
    eph() {},
    station() {},
    always: () => true,
    nmea() {},
    screen() {},
    files: () => JSON.stringify(files.map(({ name, size, time }) => ({ name, size, time }))),
    remove: (n) => {
      files = files.filter((f) => f.name !== n);
      return true;
    },
    export: () => "",
    share() {},
    get: (name) => setTimeout(() => emit("get", JSON.stringify({ name, ok: false })), 10),
    open() {},
    writeBegin: undefined,
    _file: (n) => files.find((f) => f.name === n)?.u
  };
}
export { setOrbits, saveFile };
