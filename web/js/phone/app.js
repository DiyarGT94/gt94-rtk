// Geodazi on the phone: static log without a time limit, base, rover, device test. Runs inside the Android app (window.GZ); in a normal browser a rehearsal takes its place.
import {
  h,
  T,
  ui,
  save,
  load,
  clear,
  S,
  asset,
  btn,
  field,
  form,
  options,
  coordForm,
  coordXyz,
  note,
  toast,
  b64,
  saveFile,
  panel
} from "../ui/core.js";
import { ambient, setOrbits } from "../ui/sky.js";
import { mapPad, toTm } from "../ui/map.js";
import { MARK_LIVE } from "../core/mark.js";
import { M } from "../core/msg.js";
import { newPairCode, cleanCode, TYPE } from "../core/link.js";
import { Fleet, Averager, PLACES } from "../core/fleet.js";
import { unpackRaw, stationMsg, ephMsg, nmea, guide, Stream } from "../core/live.js";
import { RawClock } from "../core/gnsslogger.js";
import { productPlan } from "../core/products.js";
import { parseNav } from "../core/rinex.js";
import { gunzip, toText } from "../core/bytes.js";
import { rawToLogger, rawToRinex, streamOf } from "../core/files.js";
import { Watch } from "../core/watch.js";
import { gnssView, checkLines } from "../ui/gnssview.js";
import { codePoint } from "../ui/codes.js";
import { unixToGps } from "../core/time.js";
import { ecef2geo } from "../core/geo.js";
const u8 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)),
  dec = new TextDecoder(),
  te = new TextEncoder(),
  D = Math.PI / 180,
  P = load("phone", { name: "", ant: 0, C: {}, code: "", host: "", every: 1, know: "code", nmeaLan: false }),
  keep = () => save("phone", P);
let tab = "measure",
  st = { run: false },
  sky = [],
  fix = null,
  rover = null,
  sol = null,
  trail = [],
  plan = load("plan", null),
  nav = null,
  navAt = 0,
  str = null,
  w = null,
  test = null,
  view = {},
  live = null,
  main,
  aver = null;
const need = [],
  mb = (b) => (b < 1e6 ? `${(b / 1024).toFixed(0)} KB` : `${(b / 1048576).toFixed(1)} MB`),
  hm = (s) =>
    `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, "0")}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const GZ = globalThis.GZ || (await (await import("./rehearsal.js")).bridge((k, d) => globalThis.gz(k, d)));
globalThis.GZ ||= GZ;
const info = () => {
  try {
    return JSON.parse(GZ.info());
  } catch {
    return {};
  }
};
const IC = {
    log: "M12 9 7 21M12 9l5 12M12 9v12M9 6a3 3 0 1 1 6 0 3 3 0 0 1-6 0z",
    base: "M12 11 7 21M12 11l5 10M12 11v10M5 9a7 7 0 0 1 14 0M8 9.500a4 4 0 0 1 8 0",
    look: "M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0M12 3v18M3 12h18M8 8h.01M15.500 7h.01M16 15h.01M7.500 16h.01",
    rover:
      "M4 15V9l2-4h6l1.500 4H20v6M4 15h1M10 15h5M20 15h-1M7.500 18a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5zM17 17.500a1.700 1.700 0 1 0 0-3.400 1.700 1.700 0 0 0 0 3.400zM9 3h2",
    test: "M8 3h8v18H8zM11 18h2M10.500 10l1.200 1.400 2-2.800"
  },
  icon = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${IC[k]}"/></svg>`;
// ---- broadcast orbits: fetched once an hour by whoever has internet, then shared with the group
async function wantNav() {
  const now = unixToGps(Date.now());
  if (Date.now() - navAt < 3.3e6 || need.length) return;
  navAt = Date.now();
  for (const back of [0, 86400]) {
    const f = productPlan(now - back, { now }).files.find((q) => q.kind === "nav");
    need.push(f.name);
    GZ.get(f.name, f.urls.filter((u) => !u.includes("cddis")).join(" "));
  }
}
async function gotNav(d) {
  need.splice(need.indexOf(d.name), 1);
  if (!d.ok) {
    if (!nav) navAt = Date.now() - 3.2e6;
    return;
  }
  try {
    let b = new Uint8Array(await (await fetch("/cache/" + d.file)).arrayBuffer());
    if (b[0] === 0x1f) b = await gunzip(b);
    addNav(parseNav(toText(b)));
  } catch {
    navAt = Date.now() - 3.2e6;
  }
}
function addNav(n) {
  nav ||= new Fleet();
  nav.addNav(n);
  rover?.addNav(n);
}
// ---- events from the service
globalThis.gz = (kind, data) => {
  try {
    if (kind === "state") {
      const was = st.run,
        m = st.mode;
      st = JSON.parse(data);
      if (st.run && (!was || m !== st.mode)) begin();
      if (was && !st.run) {
        view.p = null;
        if (m === "log") tab = "files";
      }
      /* a finished recording: show it */ if (was !== st.run) {
        draw();
        scrollTo(0, 0);
      } else live?.();
    } else if (kind === "sky") {
      sky = JSON.parse(data).map((s) => ({
        sat:
          ({ 1: "G", 3: "R", 4: "J", 5: "C", 6: "E" }[s[0]] || "S") +
          String(s[0] === 4 && s[1] > 192 ? s[1] - 192 : s[0] === 3 && s[1] > 92 ? s[1] - 92 : s[1]).padStart(2, "0"),
        S: s[2],
        az: s[3],
        el: s[4],
        used: !!s[5],
        f: s[6]
      }));
      w?.sky(sky, w.t);
    } else if (kind === "fix") {
      fix = JSON.parse(data);
      autoStation();
    } else if (kind === "raw") raw(u8(data));
    else if (kind === "frame") frame(JSON.parse(data));
    else if (kind === "get") gotNav(JSON.parse(data));
    else if (kind === "nav") addNav(data);
  } catch (e) {
    console.error(kind, e);
  }
};
// base without a known coordinate: the mean of the phone's own positions of the first 20 seconds
let mean = null;
const stationJson = (X, known) => {
  const g = ecef2geo(...X);
  return JSON.stringify({
    name: P.name || "BAZ",
    x: X.map((v) => +v.toFixed(4)),
    h: +P.ant || 0,
    known: known && !w?.moved,
    moved: w?.moved ? +w.moved.len.toFixed(3) : 0,
    since: st.start || 0,
    geo: [g.lat / D, g.lon / D, g.h]
  });
};
// the coordinate the base works with: from the point code, typed in, or none
const known = () => {
  if (P.know === "code") {
    const q = codePoint(P.point, P.codes);
    return q && !q.msg ? q.x : null;
  }
  return P.know === "yes" ? coordXyz(P.C) : null;
};
function autoStation() {
  if (!st.run || st.mode !== "base" || P.know !== "no" || P.auto || !(fix.acc < 30)) return;
  const x = geo2(fix);
  mean = mean ? { n: mean.n + 1, s: mean.s.map((v, i) => v + x[i]) } : { n: 1, s: x };
  if (mean.n < 20) return;
  P.auto = mean.s.map((v) => v / mean.n);
  GZ.station(stationJson(P.auto, false));
}
function begin() {
  mean = null;
  sol = null;
  trail = [];
  str = new Stream();
  told = false;
  w = new Watch({ x: st.mode === "base" ? known() : null, h: +P.ant || 0, phone: true, name: P.name });
  test = st.mode === "test" ? { R: new RawClock(), n: 0, disc: new Set(), t0: Date.now(), done: null } : null;
  aver = null;
  rover = st.mode === "rover" ? new Fleet({ height: +st.cfg?.antH || 0, limit: 0.06, id: st.id || 0 }) : null;
  if (rover && nav) rover.addNav(nav.nav);
  GZ.screen(st.mode === "rover");
  wantNav();
}
let told = false;
// every epoch goes through the watch: sky, signal, position, movement. A rover moves, so for it only the signal counts.
function look(b) {
  const o = st.mode === "rover" ? null : nav?.main.eph || null;
  for (const e of str.bytes(b)) {
    w.add(e, str.picker, o, { iono: nav?.nav.iono });
    if (st.mode === "base" && nav && st.epochs % 30 === 5) GZ.eph(b64(ephMsg(nav.nav, Object.keys(e.sat), e.t)));
  }
  /* a pushed tripod: the coordinate no longer holds, and every rover hears it at once */ if (
    st.mode === "base" &&
    w.moved &&
    !told
  ) {
    told = true;
    const x = known() || P.auto;
    if (x) GZ.station(stationJson(x, false));
    draw();
  }
}
function raw(b) {
  if (w) look(b);
  if (test && !test.done) {
    const e = unpackRaw(b);
    if (e) {
      test.n++;
      test.disc.add(e.clk.HardwareClockDiscontinuityCount);
      test.R.epoch(e.clk, e.list);
      if (test.n >= 60) finishTest();
    }
  }
  if (rover) {
    const q = rover.roverBytes(b);
    if (q) solved(q);
    if (P.share) {
      /* raw data for a direct vector: another machine can take this one as its moving base */ GZ.send(
        TYPE.OBS,
        b64(b)
      );
      if (st.epochs % 5 === 0)
        GZ.send(
          TYPE.STATION,
          b64(stationMsg({ name: P.name || T("gezici", "rover"), moving: true, len: P.len || null }))
        );
    }
  }
  wantNav();
}
function placed(a) {
  const s = aver.state(),
    cm = (v, d = 1) => (v < 1 ? `${(v * 100).toFixed(d)} cm` : `${v.toFixed(1)} m`);
  GZ.still?.(false);
  aver = null;
  if (s.moved) {
    toast(
      M(
        `Kaydedilmedi: ölçerken cihaz ya da konum ±${cm(s.sh, 0)} oynadı. Noktanın üstünde kıpırdatmadan tutup yeniden ölç.`,
        `Not saved: the device or the position moved by ±${cm(s.sh, 0)} while measuring. Hold it still over the point and measure again.`
      )
    );
    return draw();
  }
  const z = {
    kind: a.kind,
    name: a.name,
    e: +s.e.toFixed(3),
    n: +s.N.toFixed(3),
    h: +s.h.toFixed(3),
    q: s.q,
    cnt: s.n,
    sd: +s.sh.toFixed(3),
    sv: +s.sv.toFixed(3),
    h95: +s.h95.toFixed(3),
    t: sol.t,
    cm: sol.tm.cm
  };
  P.cm = z.cm;
  (P.points ||= []).push(z);
  if (z.kind === "corner") (P.corners ||= []).push([z.e, z.n, z.h, z.q]);
  keep();
  GZ.send(TYPE.POINTS, b64(te.encode(JSON.stringify(P.points))));
  toast(
    M(
      `${z.name} kaydedildi: ${s.n} saniye, ±${cm(s.sh)}${s.q === 1 ? "" : ", çözüm sabit değil"}.`,
      `${z.name} saved: ${s.n} s, ±${cm(s.sh)}${s.q === 1 ? "" : ", not a fixed solution"}.`
    )
  );
  draw();
}
const pointForm = () => {
  const k = P.kind || "corner",
    nm = () => `${T(PLACES[k])} ${(P.points || []).filter((z) => z.kind === k).length + 1}`;
  return aver
    ? h(
        "div",
        h("div.state", `${aver.state().n} / ${aver.n}`),
        h("p.txt", T("Anteni noktanın üstünde kıpırdatmadan tut.", "Hold the antenna still over the point.")),
        btn(
          T("Vazgeç", "Cancel"),
          () => {
            aver = null;
            GZ.still?.(false);
            draw();
          },
          { sm: true }
        )
      )
    : h(
        "div",
        form(
          field({
            label: T("Nokta türü", "Kind of point"),
            type: "select",
            value: k,
            opts: Object.entries(PLACES).map(([a, b]) => [a, T(b)]),
            on: (v) => {
              P.kind = v;
              keep();
              draw();
            }
          }),
          field({
            label: T("Kaç saniye ölçülsün?", "Seconds to measure"),
            type: "select",
            value: P.secs || 10,
            opts: [
              [5, "5"],
              [10, "10"],
              [30, "30"],
              [60, "60"]
            ],
            on: (v) => {
              P.secs = +v;
              keep();
            }
          })
        ),
        h(
          "div.bar",
          btn(
            T("Noktayı ölç", "Measure the point"),
            () => {
              if (!sol) return toast(M("Henüz konum yok.", "No position yet."));
              aver = new Averager(P.secs || 10);
              aver.kind = k;
              aver.name = nm();
              GZ.still?.(true);
              draw();
            },
            { sm: true }
          ),
          h("span.mut", T(`${(P.points || []).length} nokta kayıtlı`, `${(P.points || []).length} points saved`))
        )
      );
};
function solved(q) {
  sol = q;
  if (aver && aver.add(q).done) placed(aver);
  trail.push({ e: q.tm.e, n: q.tm.n, q: q.q });
  if (trail.length > 4000) trail.splice(0, 800);
  if (!view.cm) {
    view = { cm: q.tm.cm, s: 4, c: { e: q.tm.e, n: q.tm.n } };
  }
  if (P.follow !== false) view.c = { e: q.tm.e, n: q.tm.n };
  GZ.send(
    TYPE.SOLUTION,
    b64(
      te.encode(
        JSON.stringify({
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
          second: q.second && { name: q.second.name, d: +q.second.d.toFixed(4), ok: q.second.ok }
        })
      )
    )
  );
  GZ.nmea(nmea(q));
  live?.();
}
function frame(f) {
  const p = u8(f.b);
  if (rover) rover.frame(f.t, p, undefined, f.s);
  if (f.t === TYPE.MISSION) {
    plan = JSON.parse(dec.decode(p));
    save("plan", plan);
    toast(M(`Plan geldi: ${plan.name}`, `Plan received: ${plan.name}`));
  }
  if (f.t === TYPE.CODES) {
    // the computer sends solved points; a base may be told to use one while it goes on measuring
    const m = JSON.parse(dec.decode(p));
    P.codes = [...(m.list || []), ...(P.codes || []).filter((z) => !(m.list || []).some((q) => q.id === z.id))].slice(
      0,
      60
    );
    keep();
    if (st.mode === "base" && m.use === st.id && m.list?.[0]) {
      const z = m.list[0];
      Object.assign(P, { know: "code", point: z.code || z.id, name: z.name || P.name, ant: z.h ?? P.ant });
      keep();
      w = new Watch({ x: z.x, h: +P.ant || 0, phone: true, name: P.name });
      told = false;
      GZ.station(stationJson(z.x, true));
      toast(M(`Nokta kodu geldi: ${z.id || z.name}`, `Point code received: ${z.id || z.name}`));
      draw();
    }
  }
}
// ---- pages
const start = (mode, o = {}) => {
    keep();
    GZ.start(JSON.stringify({ mode, name: P.name || "", every: 1, ...o }));
  },
  stopBtn = () => {
    let arm = -1e9;
    const now = () => performance.now(),
      b = btn(T("Durdur", "Stop"), () => {
        if (now() - arm > 3000) {
          arm = now();
          b.textContent = T("Durdurmak için bir daha bas", "Press again to stop");
          setTimeout(() => (b.textContent = T("Durdur", "Stop")), 3000);
          return;
        }
        GZ.stop();
      });
    b.classList.add("stop", "wide");
    return b;
  },
  kv = (L) =>
    h(
      "dl.kv",
      L.filter(Boolean).map((q) => h("div", h("dt", q[0]), h("dd", q[1])))
    ),
  ERR = {
    permission: M(
      "Konum izni yok. “Yalnızca uygulamayı kullanırken: Kesin konum” seçeneğini ver.",
      "No location permission. Allow “While using the app: precise location”."
    ),
    gpsoff: M("Telefonun konumu kapalı.", "Location is switched off."),
    space: M(
      "Depolama dolmak üzere; kayıt durduruldu, kaydedilenler güvende.",
      "Storage is almost full; recording stopped, what was recorded is safe."
    ),
    file: M("Kayıt dosyası yazılamadı.", "The recording could not be written."),
    link: M("Ağ açılamadı. Kodu kontrol et.", "The network could not be opened. Check the code."),
    nogps: M("Bu cihaz ham GNSS ölçüsü vermiyor.", "This device gives no raw GNSS measurements.")
  };
const warn = () =>
  st.error
    ? note("bad", ERR[st.error] || M(st.error, st.error))
    : st.weak
      ? note(
          "warn",
          M(
            "Bütün sinyaller aynı anda zayıfladı: anten kapandı ya da yakında bir karıştırıcı (jamming) var.",
            "All signals weakened at the same moment: the antenna is covered, or a jammer is near."
          )
        )
      : st.age > 5000
        ? note(
            "warn",
            M(
              "Epok gelmiyor. Telefonu açık gökyüzüne çıkar.",
              "No epochs are arriving. Take the phone under the open sky."
            )
          )
        : st.heat >= 3
          ? note(
              "warn",
              M(
                "Telefon çok ısındı; Android yongayı yavaşlatabilir. Gölgeye al, kılıfını çıkar.",
                "The phone is very hot; Android may slow the chip down. Put it in the shade and take off the cover."
              )
            )
          : null;
function running() {
  const gv = gnssView({ one: true, id: "gvp" }),
    ck = h("div"),
    a = h("div"),
    wn = h("div"),
    m = st.mode;
  const secs = () => (Date.now() - st.start) / 1000;
  if (m === "rover") {
    const pad = mapPad(view, {
        height: 330,
        layers: () => ({
          field: plan?.cm === view.cm ? plan.field : null,
          zones: plan?.zones,
          legs: plan?.cm === view.cm ? plan.legs : null,
          trail,
          rover: sol?.tm,
          near: view.g?.near,
          marks: [
            ...[...(rover?.bases.values() || [])]
              .filter((b) => b.L.info)
              .map((b) => ({ ...toTm(...geoDeg(b.L.info.x), view.cm), kind: "base", name: b.L.info.name })),
            ...(rover?.list() || [])
              .filter((d) => d.sol && d.age < 10)
              .map((d) => ({
                ...toTm(d.sol.lat, d.sol.lon, view.cm),
                name: d.name || "",
                course: d.sol.course,
                c: "s2"
              })),
            ...(P.points || [])
              .filter((z) => z.cm === view.cm)
              .map((z) => ({ e: z.e, n: z.n, kind: "point", name: z.name })),
            ...(sol ? [{ ...sol.tm, course: sol.course, c: { 1: "good", 2: "warn" }[sol.q] || "bad" }] : [])
          ]
        })
      }),
      s = h("div");
    live = () => {
      clear(wn).append(...[warn()].filter(Boolean));
      const g = (view.g = plan && sol && plan.cm === view.cm ? guide(plan, sol.tm, sol.course) : null);
      clear(a).append(
        h(
          `div.state.${sol?.drive ? "ok" : sol?.q === 1 ? "warn" : "bad"}`,
          sol
            ? {
                1: T("SABİT", "FIXED"),
                2: T("YÜZER", "FLOAT"),
                4: T("KOD FARKI", "CODE DIFF."),
                5: T("TEK ALICI", "SINGLE")
              }[sol.q]
            : T("Bekleniyor", "Waiting")
        ),
        h(
          "div.big",
          sol
            ? `±${sol.h95 < 1 ? (sol.h95 * 100).toFixed(sol.h95 < 0.1 ? 1 : 0) + " cm" : sol.h95.toFixed(1) + " m"}`
            : "–"
        ),
        sol
          ? sol.drive
            ? note(
                "ok",
                M(
                  "Konum iki bağımsız çözümle doğrulandı; otomatik sürüş koşulları sağlanıyor.",
                  "The position is confirmed by two independent solutions; the conditions for automatic driving are met."
                )
              )
            : note("warn", h("span", sol.why.map((q) => T(q)).join("; ")))
          : ""
      );
      clear(s);
      if (g) {
        const lim = 1,
          x = Math.max(-1, Math.min(1, g.xte / lim));
        s.append(
          h(
            "div.steer",
            h("u", { style: x > 0 ? `left:${50 - x * 48}%;right:50%` : `right:${50 + x * 48}%;left:50%` }),
            h("i"),
            h("b", g.xte > 0.02 ? "◀ " + Math.abs(g.xte).toFixed(2) + " m" : ""),
            h("b", g.xte < -0.02 ? Math.abs(g.xte).toFixed(2) + " m ▶" : "")
          )
        );
      }
      s.append(
        kv([
          [T("Uydu", "Satellites"), String(sol?.n ?? 0)],
          [T("Baz yaşı", "Age of base data"), Number.isFinite(sol?.age) ? Math.abs(sol.age).toFixed(1) + " s" : "–"],
          [
            T("İstasyona uzaklık", "Distance to base"),
            Number.isFinite(sol?.base)
              ? sol.base > 2000
                ? (sol.base / 1000).toFixed(2) + " km"
                : sol.base.toFixed(1) + " m"
              : "–"
          ],
          [T("Bağlantı", "Link"), linkText()],
          [T("Hız", "Speed"), Number.isFinite(sol?.speed) ? sol.speed.toFixed(2) + " m/s" : "–"],
          g
            ? [T("Hattın sonuna", "To the end of line"), g.left.toFixed(1) + " m"]
            : [T("Plan", "Plan"), plan ? plan.name : T("yok", "none")],
          sol?.baseName
            ? [
                T("Kullanılan istasyon", "Base in use"),
                sol.baseName + (sol.bases.length > 1 ? ` (+${sol.bases.length - 1})` : "")
              ]
            : null,
          sol?.second
            ? [
                T("İkinci istasyonla fark", "Difference to the second base"),
                (sol.second.d * 100).toFixed(1) + " cm" + (sol.second.ok ? " ✓" : "")
              ]
            : null,
          sol?.near?.length
            ? [T("En yakın araç", "Nearest machine"), `${sol.near[0].name || "?"}: ${sol.near[0].dist.toFixed(1)} m`]
            : null,
          ...(sol?.vectors || []).map((v) => [
            T(`${v.name || "Anten"} ile vektör`, `Vector to ${v.name || "antenna"}`),
            `${v.len.toFixed(3)} m, ${(v.az / D).toFixed(1)}°${v.sure ? " ✓" : ""}`
          ])
        ])
      );
      if (sol) pad.draw();
    };
    return [
      wn,
      h("section.panel", a, s),
      pad.el,
      h("div", { style: "height:12px" }),
      panel(T("Nokta ölç", "Measure a point"), pointForm()),
      h("div", { style: "height:2px" }),
      (() => {
        const x = rover?.hold;
        const b = btn(
          x ? T("Durdurmayı kaldır", "Release the stop") : T("Bütün araçları durdur", "Stop all machines"),
          () => {
            const c = { cmd: rover.hold ? "go" : "hold", by: P.name || T("telefon", "phone") };
            GZ.send(TYPE.COMMAND, b64(te.encode(JSON.stringify(c))));
            rover.frame(TYPE.COMMAND, te.encode(JSON.stringify(c)));
            draw();
          },
          { sm: true }
        );
        if (!x) b.classList.add("stop");
        return b;
      })(),
      h("div", { style: "height:12px" }),
      stopBtn()
    ];
  }
  if (m === "test") {
    const r = h("div");
    live = () => {
      clear(wn).append(...[warn()].filter(Boolean));
      clear(r);
      if (test?.done) r.append(...test.done);
      else
        r.append(
          h("div.big", `${test?.n ?? 0} / 60`),
          h(
            "p.txt",
            T(
              "Telefonu açık gökyüzüne koy ve bir dakika dokunma.",
              "Put the phone under the open sky and leave it alone for a minute."
            )
          )
        );
      gv.paint(w);
    };
    return [wn, h("section.panel", h("h2", T("Cihaz testi", "Device test")), r), h("section.panel", gv), stopBtn()];
  }
  live = () => {
    const s = secs();
    clear(wn).append(...[warn()].filter(Boolean));
    clear(a).append(
      h("div.big", hm(s)),
      kv([
        [T("Epok", "Epochs"), String(st.epochs)],
        [T("Çözümde uydu", "Satellites used"), String(st.sats)],
        st.file
          ? [T("Dosya", "File"), mb(st.bytes || 0) + (st.parts > 1 ? T(`, ${st.parts}. gün`, `, day ${st.parts}`) : "")]
          : null,
        st.file
          ? [
              T("Bu hızla yer", "Room at this rate"),
              st.bytes > 1e5
                ? T(
                    `${Math.floor(st.free / (st.bytes / s) / 3600)} saat`,
                    `${Math.floor(st.free / (st.bytes / s) / 3600)} h`
                  )
                : "–"
            ]
          : null,
        [T("Pil", "Battery"), T(`%${st.bat}`, `${st.bat} %`)],
        m === "base"
          ? [T("Bağlı cihaz", "Connected"), String(st.peers || 0)]
          : [T("Ortalama sinyal", "Mean signal"), (st.cn0 || 0).toFixed(1) + " dB-Hz"]
      ])
    );
    if (m === "log")
      a.append(
        s < 3600
          ? note(
              "info",
              M(
                `En az 2 saat ölç; şimdiye kadar ${Math.floor(s / 60)} dakika. Uzun ölçü yüksekliği iyileştirir.`,
                `Measure at least 2 hours; so far ${Math.floor(s / 60)} minutes. A longer session improves the height.`
              )
            )
          : note(
              "ok",
              M(
                "Kayıt sürüyor. Ekranı kapatabilirsin; süre sınırı yok.",
                "Recording continues. You may switch the screen off; there is no time limit."
              )
            )
      );
    if (m === "base") {
      const i = info();
      a.append(
        h("p.txt", (i.ip || []).map((q) => `${q}:${i.port}`).join("  ")),
        !known()
          ? note(
              "info",
              M(
                "Koordinat bilinmiyor: gezici doğru vektörü bulur ama mutlak konum birkaç metre kayıktır.",
                "The coordinate is unknown: the rover finds the right vector but the absolute position is off by metres."
              )
            )
          : "",
        h(
          "p.mut",
          { style: "font-size:14px" },
          T(
            `Reddedilen paket: yabancı ${st.foreign || 0}, sahte ${st.forged || 0}, tekrar ${st.replay || 0}`,
            `Rejected packets: foreign ${st.foreign || 0}, forged ${st.forged || 0}, replayed ${st.replay || 0}`
          )
        )
      );
    }
    clear(ck).append(checkLines(w.checks()));
    gv.paint(w);
  };
  if (m === "look") return [wn, h("section.panel", gv), h("section.panel", ck), stopBtn()];
  return [
    wn,
    h("section.panel", h("h2", m === "log" ? T("Statik kayıt", "Static log") : T("Sabit istasyon", "Base")), a),
    h(
      "section.panel",
      h(
        "h2",
        m === "base" ? T("İstasyon kendini denetliyor", "The base checks itself") : T("Ölçü nasıl?", "How is the data?")
      ),
      ck
    ),
    h("section.panel", gv),
    stopBtn()
  ];
}
const geoDeg = (x) => {
    const g = ecef2geo(...x);
    return [g.lat / D, g.lon / D];
  },
  linkText = () =>
    ({
      on: T("bağlı", "connected"),
      off: T("koptu", "lost"),
      search: T("istasyon aranıyor", "looking for the base"),
      fail: T("ulaşılamıyor", "unreachable")
    })[st.link] || "–";
function finishTest() {
  const s = test.R.stat,
    i = info(),
    f = s.used / Math.max(1, s.ep),
    adr = s.adr / Math.max(1, s.used),
    l5 = s.l5 / Math.max(1, s.used),
    duty = test.disc.size > 5,
    V = [],
    row = (ok, a, b) =>
      V.push(
        h(
          "div.tst",
          h(`span.${ok === 1 ? "good" : ok ? "warn" : "bad"}`, ok === 1 ? "✓" : ok ? "!" : "✕"),
          h("div", h("b", a), h("p", b))
        )
      );
  row(
    f > 20 ? 1 : f > 10 ? 2 : 0,
    T(`Epok başına ${f.toFixed(0)} ölçü`, `${f.toFixed(0)} observations per epoch`),
    T("20 üstü iyidir.", "Above 20 is good.")
  );
  row(
    l5 > 0.1 ? 1 : 2,
    l5 > 0
      ? T(`İkinci frekans var (%${(l5 * 100).toFixed(0)})`, `Second frequency present (${(l5 * 100).toFixed(0)} %)`)
      : T("İkinci frekans yok", "No second frequency"),
    l5 > 0
      ? T("L5/E5a kod ölçüsü çok daha az gürültülüdür.", "L5/E5a code is far less noisy.")
      : T(
          "Yalnız L1: PPP yapılamaz, yakın istasyona göre çözüm yapılır.",
          "L1 only: no PPP; solve relative to a nearby station."
        )
  );
  row(
    adr > 0.6 && !duty ? 1 : adr > 0.2 ? 2 : 0,
    adr > 0
      ? T(`Faz ölçüsü %${(adr * 100).toFixed(0)}`, `Carrier phase on ${(adr * 100).toFixed(0)} %`)
      : T("Faz ölçüsü yok", "No carrier phase"),
    adr > 0.2
      ? T("Statik ölçü için uygundur.", "Fit for static sessions.")
      : T("Bu telefonla yalnız kod konumu (metre) alınır.", "This phone gives code positions (metres) only.")
  );
  row(
    !duty ? 1 : 0,
    duty
      ? T("Tam GNSS ölçümü kapalı", "Full GNSS measurements are off")
      : T("Tam GNSS ölçümü açık", "Full GNSS measurements are on"),
    duty
      ? T(
          "Yonga saniyede bir uyuyor, faz kopuyor. Geliştirici seçenekleri → “Tam GNSS ölçümlerini zorla” ayarını aç ve telefonu yeniden başlat.",
          "The chip sleeps every second and the phase breaks. Developer options → switch on “Force full GNSS measurements” and restart the phone."
        )
      : T("Faz kesintisiz izleniyor.", "The phase is tracked without breaks.")
  );
  const good = f > 10 && adr > 0.2 && !duty;
  test.done = [
    h(
      `div.state.${good ? "ok" : "warn"}`,
      good ? T("Statik ölçüye hazır", "Ready for static sessions") : T("Kısıtlı kullanım", "Limited use")
    ),
    h("p.txt", `${i.man || ""} ${i.model || ""}, Android API ${i.sdk || ""}`),
    h("div", V),
    duty ? btn(T("Geliştirici seçeneklerini aç", "Open developer options"), () => GZ.open("dev"), { sm: true }) : null
  ].filter(Boolean);
  live?.();
}
addEventListener("popstate", () => {
  if (!view.p) return;
  view.p = null;
  draw();
});
const back = () => btn("‹ " + T("Geri", "Back"), () => history.back(), { sm: true, quiet: true }),
  wide = (b) => {
    b.classList.add("wide");
    return b;
  },
  codeForm = () => [
    form(
      field({
        label: T("Ağın kodu (25 karakter)", "Code of the network (25 characters)"),
        value: P.code,
        on: (v) => {
          P.code = v.trim();
          keep();
          draw();
        }
      })
    ),
    cleanCode(P.code).length < 25
      ? btn(
          T("Yeni kod üret", "Create a new code"),
          () => {
            P.code = newPairCode();
            keep();
            draw();
          },
          { sm: true }
        )
      : h(
          "div.bar",
          { style: "margin-top:10px" },
          btn(
            T("Kodu kopyala", "Copy the code"),
            () =>
              navigator.clipboard?.writeText(P.code).then(
                () =>
                  toast(M("Kopyalandı. Yalnız kendi cihazlarına yaz.", "Copied. Enter it only on your own devices.")),
                () => {}
              ),
            { sm: true }
          ),
          btn(
            T("Yeni kod", "New code"),
            () => {
              P.code = newPairCode();
              keep();
              draw();
            },
            { sm: true, quiet: true }
          )
        )
  ],
  hostForm = (b) =>
    form(
      field({
        label: b
          ? T("Köprü adresi (isteğe bağlı)", "Relay address (optional)")
          : T("İstasyonun ya da köprünün adresi", "Address of the base or relay"),
        value: P.host,
        ph: T("boş: aynı ağda kendisi bulur", "empty: finds it on the same network"),
        help: T(
          "Hücreselde: Tailscale adresi (100.x.y.z) ya da Mac'inin adresi.",
          "Over cellular: the Tailscale address (100.x.y.z) or that of your Mac."
        ),
        on: (v) => {
          P.host = v.trim();
          keep();
        }
      })
    ),
  hp = () => {
    const m = P.host.match(/^\[?([^\]:]+)\]?(?::(\d+))?$/);
    return m ? { host: m[1], port: +(m[2] || 47474) } : { host: "" };
  };
const SETUP = {
  log: () => [
    h("h1", T("Statik kayıt", "Static log")),
    h(
      "p.lead",
      T(
        "Telefonu sabitle, gökyüzü açık olsun, dokunma. Süre sınırı yok, ekran kapanabilir.",
        "Fix the phone with open sky and leave it alone. No time limit; the screen may be off."
      )
    ),
    panel(
      null,
      form(
        field({
          label: T("Nokta adı", "Point name"),
          value: P.name,
          on: (v) => {
            P.name = v;
            keep();
          }
        }),
        field({
          label: T("İşaretten telefonun üst yüzüne yükseklik", "Height from the mark to the top face of the phone"),
          unit: "m",
          type: "num",
          value: P.ant,
          on: (v) => {
            P.ant = v;
            keep();
          }
        }),
        field({
          label: T("Kayıt aralığı", "Recording interval"),
          type: "select",
          value: P.every,
          opts: [
            [1, T("1 saniye (en iyi)", "1 second (best)")],
            [5, T("5 saniye", "5 seconds")],
            [15, T("15 saniye", "15 seconds")],
            [30, T("30 saniye (günler boyu)", "30 seconds (for days)")]
          ],
          on: (v) => {
            P.every = +v;
            keep();
          }
        })
      )
    ),
    wide(
      btn(T("Kaydı başlat", "Start recording"), () => start("log", { file: true, every: P.every, antH: P.ant || 0 }), {
        go: true
      })
    ),
    h(
      "p.txt",
      { style: "margin-top:14px" },
      T(
        "Bitince Kayıtlar bölümünden RINEX yap ya da doğrudan hesapla. İnternet yoksa olsun, kayıt telefonda durur.",
        "When finished, make a RINEX under Files or compute directly. No internet is needed; the recording stays on the phone."
      )
    )
  ],
  base: () => {
    if (!["code", "yes", "no"].includes(P.know)) P.know = "code";
    const q = P.know === "code" ? codePoint(P.point, P.codes) : null,
      ok = P.know === "no" || !!known(),
      code = cleanCode(P.code).length >= 25;
    return [
      h("h1", T("Sabit istasyon", "Base")),
      h(
        "p.lead",
        T(
          "Bu telefon bilinen bir noktada durur ve ölçülerini şifreleyip geziciye gönderir.",
          "This phone stands on a known point, encrypts its observations and sends them to the rover."
        )
      ),
      panel(
        T("Noktanın koordinatı", "Coordinate of the point"),
        options(
          [
            ["code", T("Nokta kodum var", "I have a point code")],
            ["yes", T("Koordinatı yazacağım", "I will type the coordinate")],
            ["no", T("Bilmiyorum, yaklaşık olsun", "I do not know it, approximate is fine")]
          ],
          P.know,
          (v) => {
            P.know = v;
            P.auto = null;
            keep();
            draw();
          }
        ),
        P.know === "code"
          ? h(
              "div",
              { style: "margin-top:14px" },
              form(
                field({
                  label: T("Noktanın kodu", "Code of the point"),
                  value: P.point || "",
                  ph: "YXP-KP2",
                  list: "pcodes",
                  help: T(
                    "Bu telefonda çözüldüyse 6, değilse 30 karakter.",
                    "6 characters if solved on this phone, otherwise 30."
                  ),
                  on: (v) => {
                    P.point = v.trim();
                    const z = codePoint(P.point, P.codes);
                    if (z && !z.msg) {
                      if (z.name) P.name = z.name;
                      if (Number.isFinite(z.ant)) P.ant = z.ant;
                    }
                    keep();
                    draw();
                  }
                })
              ),
              h(
                "datalist",
                { id: "pcodes" },
                [...S.points, ...(P.codes || [])].filter((z) => z.id).map((z) => h("option", { value: z.id }, z.name))
              ),
              q?.msg
                ? note("bad", q.msg)
                : q
                  ? note(
                      "ok",
                      M(
                        `${q.name || q.id}: ${geoDeg(q.x)
                          .map((v) => v.toFixed(7) + "°")
                          .join("  ")}, ${q.geo.h.toFixed(3)} m, ${q.frame}`,
                        `${q.name || q.id}: ${geoDeg(q.x)
                          .map((v) => v.toFixed(7) + "°")
                          .join("  ")}, ${q.geo.h.toFixed(3)} m, ${q.frame}`
                      )
                    )
                  : null
            )
          : null,
        P.know === "yes"
          ? h(
              "div",
              { style: "margin-top:14px" },
              coordForm(P.C, (r) => {
                keep();
                if (r) draw();
              })
            )
          : null,
        h("div", { style: "height:12px" }),
        form(
          field({
            label: T("Nokta adı", "Point name"),
            value: P.name,
            on: (v) => {
              P.name = v;
              keep();
            }
          }),
          field({
            label: T("Anten yüksekliği", "Antenna height"),
            unit: "m",
            type: "num",
            value: P.ant,
            on: (v) => {
              P.ant = v;
              keep();
            }
          })
        )
      ),
      panel(T("Ağ", "Network"), codeForm(), hostForm(true)),
      wide(
        btn(
          T("Yayını başlat", "Go on air"),
          () => {
            const x = known();
            if (P.know !== "no" && !x)
              return toast(M("Kodu ya da koordinatı eksiksiz gir.", "Enter the code or the complete coordinate."));
            P.auto = null;
            w = null;
            st.start = Date.now();
            start("base", {
              file: true,
              antH: +P.ant || 0,
              code: P.code,
              ...hp(),
              station: x ? stationJson(x, true) : ""
            });
          },
          { go: true, off: !code || !ok }
        )
      )
    ];
  },
  rover: () => [
    h("h1", T("Gezici", "Rover")),
    h(
      "p.lead",
      T(
        "Traktörün ya da elindeki telefonun konumu, istasyona göre saniyede bir çözülür.",
        "The position of the tractor or of the phone in your hand, solved against the base every second."
      )
    ),
    panel(
      T("Ağ", "Network"),
      codeForm(),
      hostForm(false),
      h("div", { style: "height:10px" }),
      form(
        field({
          label: T("Antenin yerden yüksekliği", "Antenna height above ground"),
          unit: "m",
          type: "num",
          value: P.antR ?? 0,
          on: (v) => {
            P.antR = v;
            keep();
          }
        }),
        field({
          label: T("Bu cihazın adı", "Name of this device"),
          value: P.name,
          ph: T("Traktör 1", "Tractor 1"),
          on: (v) => {
            P.name = v;
            keep();
          }
        }),
        field({
          type: "check",
          label: T("Ham ölçüyü ağdaki araçlarla paylaş", "Share raw data with the other machines"),
          help: T(
            "Öteki araç bu alıcıyı hareketli istasyon sayar: aralarındaki vektör ve yön doğrudan bulunur. Aynı araçtaki ikinci antenle traktörün baktığı yön çıkar.",
            "The other machine takes this receiver as a moving base: the vector and direction between them are found directly. With a second antenna on the same machine this gives the heading."
          ),
          value: P.share,
          on: (v) => {
            P.share = v;
            keep();
            draw();
          }
        }),
        P.share
          ? field({
              label: T(
                "Aynı araçtaysa iki anten arası (değilse 0)",
                "Distance to the antenna on the same machine (0 if none)"
              ),
              type: "num",
              unit: "m",
              value: P.len || 0,
              on: (v) => {
                P.len = v;
                keep();
              }
            })
          : null,
        field({
          type: "check",
          label: T("NMEA'yı yerel ağa aç (port 10110)", "Offer NMEA on the local network (port 10110)"),
          help: T(
            "Traktörün denetim kartı konumu buradan okur. Yalnız konum gider, komut kabul edilmez.",
            "The tractor's control board reads the position here. Only positions go out; no commands are accepted."
          ),
          value: P.nmeaLan,
          on: (v) => {
            P.nmeaLan = v;
            keep();
          }
        })
      )
    ),
    wide(
      btn(
        T("Başlat", "Start"),
        () => start("rover", { file: true, antH: P.antR || 0, code: P.code, ...hp(), nmeaLan: !!P.nmeaLan }),
        { go: true, off: cleanCode(P.code).length < 25 }
      )
    ),
    note(
      "info",
      M(
        "İki telefonla açık alanda desimetre–metre beklenir. Santimetre için traktöre dış antenli RTK alıcısı (LC29H gibi) takılır; ağ aynı kalır.",
        "With two phones expect decimetres to metres in the open. For centimetres fit an RTK receiver with an external antenna (such as the LC29H); the network stays the same."
      )
    )
  ]
};
// a recording of days is read and written piece by piece, never as a whole
async function rinex(f, on) {
  const url = "/olcu/" + encodeURIComponent(f.name),
    name = f.name.replace(/\.gzr$/, ".rnx"),
    open = async () => (GZ._file ? [GZ._file(f.name)] : streamOf(await fetch(url)));
  if (!GZ.writeBegin) {
    const L = [],
      n = await rawToRinex(open, (t) => L.push(t), { on });
    await saveFile(name, new TextEncoder().encode(L.join("")), "text/plain");
    return n;
  }
  const id = GZ.writeBegin(name, "text/plain");
  if (!id) throw new Error(T("Dosya açılamadı.", "The file could not be opened."));
  const e = new TextEncoder(),
    n = await rawToRinex(
      open,
      (t) => {
        const u = e.encode(t);
        for (let i = 0; i < u.length; i += 393216)
          if (!GZ.writeChunk(id, b64(u.subarray(i, i + 393216))))
            throw new Error(T("Dosya yazılamadı.", "The file could not be written."));
      },
      { on }
    );
  GZ.writeEnd(id);
  return n;
}
const geo2 = (f) => {
  const a = f.lat * D,
    b = f.lon * D,
    N = 6378137 / Math.sqrt(1 - 0.0066943800229 * Math.sin(a) ** 2);
  return [
    (N + f.h) * Math.cos(a) * Math.cos(b),
    (N + f.h) * Math.cos(a) * Math.sin(b),
    (N * (1 - 0.0066943800229) + f.h) * Math.sin(a)
  ];
};
const mode = (k, t, d) =>
  h("button.mode", {
    type: "button",
    onclick: () =>
      k === "test" ? start("test") : ((view.p = k), history.pushState({ p: k }, ""), draw(), scrollTo(0, 0)),
    html: icon(k) + `<b>${t}</b><span>${d}</span>`
  });
const PAGE = {
  sat: () => {
    if (st.run) {
      const gv = gnssView({ one: true, id: "gvs" }),
        ck = h("div");
      live = () => {
        if (!w) return;
        if (st.mode !== "rover") clear(ck).append(checkLines(w.checks()));
        gv.paint(w);
      };
      return [
        h("h1", T("Uydular", "Satellites")),
        h("section.panel", gv),
        st.mode === "rover" ? null : h("section.panel", ck),
        st.mode === "look" ? stopBtn() : null
      ];
    }
    return [
      h("h1", T("Uydular", "Satellites")),
      h(
        "p.lead",
        T(
          "Kayıt yapmadan gökyüzüne bak: hangi uydular görünüyor, sinyal ne kadar güçlü, nokta ölçüme uygun mu?",
          "Look at the sky without recording: which satellites are visible, how strong is the signal, is the point fit for measuring?"
        )
      ),
      wide(btn(T("Uyduları göster", "Show the satellites"), () => start("look"), { go: true }))
    ];
  },
  measure: () =>
    st.run
      ? running()
      : view.p
        ? [back(), ...SETUP[view.p]()]
        : [
            h("h1", T("Ne yapacaksın?", "What will you do?")),
            st.error ? note("bad", ERR[st.error] || M(st.error, st.error)) : null,
            mode(
              "log",
              T("Statik kayıt", "Static log"),
              T(
                "Tek noktada saatlerce ölç, koordinatı hesapla.",
                "Measure one point for hours, compute its coordinate."
              )
            ),
            mode(
              "base",
              T("Sabit istasyon", "Base"),
              T("Bilinen noktadan geziciye veri gönder.", "Send data from a known point to the rover.")
            ),
            mode(
              "rover",
              T("Gezici", "Rover"),
              T("Traktörde ya da elde, canlı konum ve hat.", "On the tractor or in hand: live position and line.")
            ),
            mode(
              "test",
              T("Cihaz testi", "Device test"),
              T("Bu telefon neyi, ne kadar iyi ölçüyor?", "What does this phone measure, and how well?")
            )
          ],
  files: () => {
    const L = JSON.parse(GZ.files()).sort((a, b) => b.time - a.time),
      one = async (f) =>
        GZ._file
          ? GZ._file(f.name)
          : new Uint8Array(await (await fetch("/olcu/" + encodeURIComponent(f.name))).arrayBuffer());
    return [
      h("h1", T("Kayıtlar", "Recordings")),
      L.length
        ? L.map((f) => {
            const busy = h("div");
            return h(
              "section.panel",
              h("h2", { style: "font-size:17px;overflow-wrap:anywhere" }, f.name),
              h("p.mut", `${mb(f.size)}, ${new Date(f.time).toLocaleString(ui.lang === "tr" ? "tr-TR" : "en-GB")}`),
              h(
                "div.bar",
                btn(
                  T("Hesapla", "Compute"),
                  () => {
                    location.href = "index.html?olcu=" + encodeURIComponent(f.name) + "#proje";
                  },
                  { sm: true, go: true }
                ),
                btn(
                  "RINEX",
                  async () => {
                    busy.textContent = T("Çevriliyor…", "Converting…");
                    try {
                      busy.textContent = `${await rinex(f, (q) => (busy.textContent = T(`Çevriliyor, %${Math.round(q * 100)}`, `Converting, ${Math.round(q * 100)} %`)))} ${T("epok, Download/Geodazi klasöründe", "epochs, in Download/Geodazi")}`;
                    } catch (e) {
                      busy.textContent = e.msg ? T(e.msg) : e.message;
                    }
                  },
                  { sm: true }
                ),
                btn(
                  "GnssLogger",
                  async () => {
                    busy.textContent = T("Çevriliyor…", "Converting…");
                    await saveFile(f.name.replace(/\.gzr$/, ".txt"), rawToLogger(await one(f)), "text/plain");
                    busy.textContent = "";
                  },
                  { sm: true }
                ),
                btn(
                  T("Paylaş", "Share"),
                  () => {
                    const u = GZ.export(f.name);
                    u ? GZ.share(u, "application/octet-stream") : toast(M("Kopyalanamadı.", "Could not copy."));
                  },
                  { sm: true }
                ),
                btn(
                  T("Sil", "Delete"),
                  (e) => {
                    const b = e.currentTarget;
                    if (b.dataset.arm) {
                      GZ.remove(f.name);
                      draw();
                    } else {
                      b.dataset.arm = "1";
                      b.textContent = T("Silinsin mi?", "Delete?");
                      setTimeout(() => {
                        delete b.dataset.arm;
                        b.textContent = T("Sil", "Delete");
                      }, 3000);
                    }
                  },
                  { sm: true, quiet: true }
                )
              ),
              busy
            );
          })
        : h("p.lead", T("Henüz kayıt yok.", "No recordings yet.")),
      P.points?.length
        ? h(
            "section.panel",
            h("h2", T(`${P.points.length} saha noktası`, `${P.points.length} field points`)),
            h(
              "dl.kv",
              P.points.map((z) =>
                h(
                  "div",
                  h("dt", z.name),
                  h(
                    "dd",
                    { style: "font-size:15.5px" },
                    `${z.e.toFixed(3)}  ${z.n.toFixed(3)}  ${z.h.toFixed(3)}`,
                    h(
                      "small.mut",
                      { style: "display:block" },
                      `±${(z.sd * 100).toFixed(1)} cm, ${{ 1: T("sabit", "fixed"), 2: T("yüzer", "float") }[z.q] || T("kaba", "coarse")}, TM${z.cm}`
                    )
                  )
                )
              )
            ),
            h(
              "div.bar",
              btn(
                "CSV",
                () =>
                  saveFile(
                    "noktalar.csv",
                    "kind;name;tm;e_m;n_m;h_m;q;seconds;sd_m\r\n" +
                      P.points
                        .map((z) =>
                          [
                            z.kind,
                            z.name,
                            z.cm,
                            z.e.toFixed(3),
                            z.n.toFixed(3),
                            z.h.toFixed(3),
                            z.q,
                            z.cnt,
                            z.sd.toFixed(3)
                          ].join(";")
                        )
                        .join("\r\n"),
                    "text/csv"
                  ),
                { sm: true }
              ),
              btn(
                T("Temizle", "Clear"),
                () => {
                  P.points = [];
                  P.corners = [];
                  keep();
                  draw();
                },
                { sm: true, quiet: true }
              )
            )
          )
        : null
    ];
  },
  set: () => {
    const i = info();
    return [
      h("h1", T("Ayarlar", "Settings")),
      panel(
        null,
        form(
          field({
            label: T("Dil", "Language"),
            type: "select",
            value: ui.lang,
            opts: [
              ["tr", "Türkçe"],
              ["en", "English"]
            ],
            on: (v) => {
              ui.lang = v;
              save("lang", v);
              draw();
            }
          }),
          field({
            label: T("Görünüm", "Appearance"),
            type: "select",
            value: ui.theme,
            opts: [
              ["dark", T("Koyu", "Dark")],
              ["light", T("Güneş altı (açık)", "Sunlight (light)")]
            ],
            on: (v) => {
              ui.theme = v;
              save("theme", v);
              draw();
            }
          })
        )
      ),
      panel(
        T("Uzun kayıt için", "For long recordings"),
        h(
          "p",
          T(
            "Android pil koruması uygulamayı uyutabilir. Geodazi'yi bu korumadan çıkar; Samsung'da ayrıca “Hiç uyumayan uygulamalar” listesine ekle.",
            "Battery protection may put the app to sleep. Exempt Geodazi from it; on Samsung also add it to “Never sleeping apps”."
          )
        ),
        h(
          "div.bar",
          btn(
            i.battery
              ? T("Pil koruması kapalı ✓", "Battery protection off ✓")
              : T("Pil korumasını kapat", "Switch battery protection off"),
            () => GZ.open("battery"),
            { sm: true }
          )
        ),
        h(
          "p",
          { style: "margin-top:14px" },
          i.sdk >= 31
            ? T(
                "Bu Android sürümünde tam GNSS ölçümü uygulama tarafından istenir; ek ayar gerekmez.",
                "On this Android version the app itself requests full GNSS measurements; no extra setting is needed."
              )
            : T(
                "Bu telefonda “Tam GNSS ölçümlerini zorla” ayarı geliştirici seçeneklerinde açık olmalı.",
                "On this phone “Force full GNSS measurements” must be on in the developer options."
              )
        ),
        i.sdk < 31 ? btn(T("Geliştirici seçenekleri", "Developer options"), () => GZ.open("dev"), { sm: true }) : null,
        h(
          "p",
          { style: "margin-top:14px" },
          T(
            "Android bellek sıkışınca uygulamayı kapatırsa kaydı kendisi yeniden başlatır. Bunun ekran kapalıyken de çalışması için konum iznini “Her zaman” yap. Kayıt her gün yeni bir dosyaya geçer; telefon kapanırsa en çok son on saniye kaybolur.",
            "If Android closes the app when memory runs short, it starts the recording again by itself. For this to work with the screen off set the location permission to “All the time”. The recording moves to a new file every day; if the phone dies you lose ten seconds at most."
          )
        ),
        GZ.always
          ? btn(
              GZ.always()
                ? T("Konum izni: her zaman ✓", "Location: all the time ✓")
                : T("Konum iznini “her zaman” yap", "Allow location all the time"),
              () => GZ.open("always"),
              { sm: true }
            )
          : null
      ),
      panel(
        T("Bu telefon", "This phone"),
        kv([
          [T("Model", "Model"), `${i.man || ""} ${i.model || ""}`],
          ["Android API", String(i.sdk || "")],
          [T("Ağ adresi", "Network address"), (i.ip || []).join(", ") || "–"],
          [T("Boş yer", "Free space"), i.free ? (i.free / 1e9).toFixed(1) + " GB" : "–"]
        ])
      )
    ];
  }
};
function draw() {
  live = null;
  document.documentElement.lang = ui.lang;
  document.documentElement.dataset.theme = ui.theme;
  const y = scrollY,
    root = clear(document.getElementById("app")),
    a = h("div.brand", h("span", { html: MARK_LIVE }));
  a.firstChild.append(
    h("img.on-dark", { src: asset("assets/img/geodazi-dark@2x.webp"), alt: "geodazi" }),
    h("img.on-light", { src: asset("assets/img/geodazi-light@2x.webp"), alt: "geodazi" })
  );
  if (GZ.rehearsal) a.append(h("small.mut", T("prova", "rehearsal")));
  main = h("main.main", a, PAGE[tab]());
  root.append(
    main,
    h(
      "nav.tabs",
      [
        ["measure", T("Ölç", "Measure")],
        ["sat", T("Uydular", "Satellites")],
        ["files", T("Kayıtlar", "Files")],
        ["site", T("Hesap", "Compute")],
        ["set", T("Ayarlar", "Settings")]
      ].map(([k, t]) => {
        const b = h(
          "button",
          {
            type: "button",
            onclick: () => {
              if (k === "site") {
                if (st.run && st.mode !== "log")
                  return toast(
                    M(
                      "İstasyon ve gezici çalışırken bu ekran açık kalmalı. Önce durdur.",
                      "While base or rover is running this screen must stay open. Stop it first."
                    )
                  );
                location.href = "index.html";
                return;
              }
              tab = k;
              view.p = null;
              draw();
              scrollTo(0, 0);
            }
          },
          t
        );
        if (k === tab) b.setAttribute("aria-current", "page");
        return b;
      })
    )
  );
  if (GZ.rehearsal && self === top && tab === "measure" && !st.run)
    main.append(h("div.foot", h("a", { href: "index.html" }, "‹ geodazi"), h("span", { "data-gt94": true })));
  globalThis.GT94Link?.();
  live?.();
  scrollTo(0, y);
}
fetch(asset("data/orbits.json"))
  .then((r) => r.json())
  .then(setOrbits)
  .catch(() => {})
  .finally(() => ambient(document.querySelector(".sky")));
draw();
try {
  globalThis.gz("state", GZ.state());
} catch {
  /* the service has not started yet */
}
wantNav();
