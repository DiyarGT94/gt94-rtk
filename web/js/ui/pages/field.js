// Field pages: live network of phones, tractor and drone; and the field / flight plan.
import {
  h,
  T,
  S,
  st,
  head,
  step,
  panel,
  btn,
  link,
  field as fld,
  form,
  options,
  note,
  errNote,
  reportView,
  saveFile,
  toast,
  pick,
  load,
  save,
  clear,
  parseNum
} from "../core.js";
import { M } from "../../core/msg.js";
import { mapPad, toGeo, toTm } from "../map.js";
import * as Mi from "../../core/mission.js";
import { missionReport } from "../../core/reports-net.js";
import { fieldMap } from "../../core/draw.js";
import { newPairCode, cleanCode, deriveNet, SecureLink, TYPE } from "../../core/link.js";
import { guide, stationMsg } from "../../core/live.js";
import { Fleet, PLACES, vectorOf, carry } from "../../core/fleet.js";
import { Rehearsal } from "../../core/demo.js";
import { crx2rnx } from "../../core/hatanaka.js";
import { parseObs, parseNav } from "../../core/rinex.js";
import { gunzip, toText } from "../../core/bytes.js";
import { plan as planOf } from "../../core/mission.js";
import { gpsToUnix } from "../../core/time.js";
import { asset } from "../core.js";
import { inPoly } from "../../core/geoid.js";
import { fmtGps } from "../../core/time.js";
const D = Math.PI / 180,
  dec = new TextDecoder(),
  te = new TextEncoder();
// ---- plan
const SAMPLE = {
    cm: 30,
    field: [
      [417760, 4552560],
      [417905, 4552585],
      [417930, 4552470],
      [417850, 4552425],
      [417745, 4552455]
    ],
    zones: [
      [
        [417838, 4552505],
        [417856, 4552508],
        [417858, 4552492],
        [417840, 4552489]
      ]
    ]
  },
  P2 = (L) => L.map(([e, n]) => ({ e, n }));
function readArea(name, text, cm) {
  const out = [];
  let c = cm;
  const ll = (lon, lat) => {
    const z = toTm(lat, lon, c);
    c ??= z.cm;
    return { e: z.e, n: z.n };
  };
  if (/<kml/i.test(text))
    for (const m of text.matchAll(/<(?:outerBoundaryIs|LineString)[\s\S]*?<coordinates>([\s\S]*?)<\/coordinates>/gi))
      out.push(
        m[1]
          .trim()
          .split(/\s+/)
          .map((s) => s.split(",").map(Number))
          .filter((q) => q.length > 1)
          .map((q) => ll(q[0], q[1]))
      );
  else if (/^\s*\{/.test(text)) {
    const go = (g) => {
      if (!g) return;
      if (g.features) g.features.forEach((f) => go(f.geometry));
      else if (g.geometry) go(g.geometry);
      else if (g.type === "Polygon") out.push(g.coordinates[0].map((q) => ll(q[0], q[1])));
      else if (g.type === "MultiPolygon") g.coordinates.forEach((q) => out.push(q[0].map((r) => ll(r[0], r[1]))));
      else if (g.type === "LineString") out.push(g.coordinates.map((q) => ll(q[0], q[1])));
    };
    go(JSON.parse(text));
  } else {
    const L = text
      .split(/\r?\n/)
      .map((l) =>
        l
          .trim()
          .split(/[;,\t ]+/)
          .map(parseNum)
          .filter(Number.isFinite)
      )
      .filter((q) => q.length >= 2)
      .map((q) =>
        q.slice(-3).length === 3 && Math.abs(q[q.length - 1]) < 9000 && Math.abs(q[q.length - 2]) > 9000
          ? q.slice(-3, -1)
          : q.slice(-2)
      );
    if (L.length)
      out.push(
        L.map((q) =>
          Math.abs(q[0]) <= 90 && Math.abs(q[1]) <= 180
            ? ll(q[1], q[0])
            : q[0] > q[1]
              ? { e: q[1], n: q[0] }
              : { e: q[0], n: q[1] }
        )
      );
  }
  const R = out
    .map((P) =>
      P.length > 3 && Math.hypot(P[0].e - P[P.length - 1].e, P[0].n - P[P.length - 1].n) < 0.01 ? P.slice(0, -1) : P
    )
    .filter((P) => P.length > 2);
  if (!R.length) throw { msg: M(`${name} dosyasında alan bulunamadı.`, `No area was found in ${name}.`) };
  return { cm: c ?? cm, areas: R };
}
const corners = () => load("phone", {}).corners || [],
  points = () => {
    const L = [...(load("phone", {}).points || []), ...load("fieldpoints", [])],
      k = new Set();
    return L.filter((z) => {
      const q = z.name + z.e + z.n;
      return !k.has(q) && k.add(q);
    });
  },
  disc = (z, r) =>
    Array.from({ length: 12 }, (_, i) => ({
      e: z.e + r * Math.cos((i * Math.PI) / 6),
      n: z.n + r * Math.sin((i * Math.PI) / 6)
    }));
const READY = {
  tractor: [
    [
      "six",
      M("6×6 model traktör (yerinde döner)", "6×6 model tractor (turns on the spot)"),
      { width: 0.4, overlap: 0.05, radius: 0.05, speed: 0.5, turnSpeed: 0.3 }
    ],
    [
      "garden",
      M("Bahçe traktörü", "Garden tractor"),
      { width: 1.2, overlap: 0.05, radius: 1.5, speed: 0.8, turnSpeed: 0.4 }
    ],
    [
      "farm",
      M("Tarla traktörü, 3 m alet", "Farm tractor, 3 m implement"),
      { width: 3, overlap: 0.1, radius: 5, speed: 2, turnSpeed: 1 }
    ]
  ],
  drone: [
    [
      "m3",
      M("4/3 inç algılayıcı (Mavic 3 sınıfı)", "4/3-inch sensor (Mavic 3 class)"),
      { focal: 12.3, sensorW: 17.3, sensorH: 13, pxW: 5280 }
    ],
    [
      "mini",
      M("1/1.3 inç algılayıcı (Mini 4 sınıfı)", "1/1.3-inch sensor (Mini 4 class)"),
      { focal: 6.72, sensorW: 9.6, sensorH: 7.2, pxW: 4032 }
    ]
  ]
};
export function field(root, redraw) {
  const p = st("field", () => ({
    name: "",
    v: { fit: true },
    field: [],
    zones: [],
    mode: "field",
    kind: "tractor",
    az: null,
    head: null,
    clr: 0.5,
    m: { width: 1.2, overlap: 0.05, radius: 1.5, speed: 0.8, turnSpeed: 0.4 },
    d: { height: 40, focal: 12.3, sensorW: 17.3, sensorH: 13, pxW: 5280, side: 0.7, front: 0.8 }
  }));
  const upd = () => {
    p.err = null;
    p.plan = null;
    if (p.field.length < 3) return;
    try {
      p.plan = Mi.plan(p.field, {
        az: Number.isFinite(p.az) ? p.az * D : null,
        zones: p.zones.filter((z) => z.length > 2),
        headland: Number.isFinite(p.head) ? p.head : null,
        clearance: p.clr,
        ...(p.kind === "drone"
          ? {
              drone: { ...p.d, focal: p.d.focal / 1000, sensorW: p.d.sensorW / 1000, sensorH: p.d.sensorH / 1000 },
              machine: { speed: p.d.speed || 5, turnSpeed: 3, radius: 0.5 }
            }
          : { machine: p.m })
      });
      if (p.dock && p.kind === "tractor") p.plan = Mi.withDock(p.plan, { dock: p.dock, door: p.door || null });
    } catch (e) {
      p.err = e;
    }
  };
  if (!p.plan && !p.err) upd();
  const geo = (q) => toGeo(q, p.v.cm ?? 30),
    chg = (o, k) => (v) => {
      o[k] = v;
      upd();
      redraw();
    };
  root.append(
    head(
      T("Tarla ve uçuş planı", "Field and flight plan"),
      T(
        "Alanı çiz, girilmez yerleri işaretle, hat açısını seç. Plan burada yapılır, traktör ya da drone yazılımı onu izler; aynı koordinat sistemi, aynı ağ.",
        "Draw the area, mark no-go zones, choose the direction of the lines. The plan is made here and followed by the tractor or drone software, in the same coordinate system and network."
      )
    )
  );
  const pad = mapPad(p.v, {
    height: 500,
    edit: () => p.mode !== "look",
    layers: () => ({
      field: p.field,
      zones: p.zones,
      legs: p.plan?.legs,
      marks: [
        p.dock && { ...p.dock, kind: "point", name: T("şarj yeri", "dock") },
        p.door && { ...p.door, kind: "point", name: T("kapı", "door") }
      ].filter(Boolean)
    }),
    onadd: (q) => {
      if (p.mode === "dock" || p.mode === "door") p[p.mode] = q;
      else if (p.mode === "field") p.field.push(q);
      else {
        if (!p.zones.length || p.newZone) {
          p.zones.push([]);
          p.newZone = false;
        }
        p.zones[p.zones.length - 1].push(q);
      }
      upd();
      redraw();
    },
    onmove: () => {
      upd();
      redraw();
    }
  });
  root.append(
    step(
      1,
      T("Alan nerede?", "Where is the field?"),
      T(
        "Haritaya tıklayarak köşe ekle, köşeyi sürükleyerek düzelt. En doğrusu köşeleri gezici alıcıyla ölçüp içe aktarmaktır.",
        "Click the map to add corners, drag a corner to correct it. Best of all, measure the corners with the rover and import them."
      ),
      [
        h(
          "div.row",
          { style: "margin-bottom:12px" },
          h(
            "div.seg",
            { role: "group" },
            [
              ["field", T("Sınır çiz", "Draw boundary")],
              ["zone", T("Girilmez bölge çiz", "Draw no-go zone")],
              ["dock", T("Şarj yeri", "Dock")],
              ["door", T("Kapı", "Door")],
              ["look", T("Yalnız gezin", "Pan only")]
            ].map(([k, t]) =>
              h(
                "button",
                {
                  type: "button",
                  "aria-pressed": String(p.mode === k),
                  onclick: () => {
                    p.mode = k;
                    if (k === "zone") p.newZone = true;
                    redraw();
                  }
                },
                t
              )
            )
          ),
          btn(
            T("Son köşeyi sil", "Remove last corner"),
            () => {
              if (p.mode === "dock" || p.mode === "door") p[p.mode] = null;
              else if (p.mode === "zone" && p.zones.length) {
                const z = p.zones[p.zones.length - 1];
                z.pop();
                if (!z.length) p.zones.pop();
              } else p.field.pop();
              upd();
              redraw();
            },
            { sm: true }
          ),
          btn(
            T("Temizle", "Clear"),
            () => {
              p.field = [];
              p.zones = [];
              p.dock = p.door = null;
              p.plan = null;
              redraw();
            },
            { sm: true }
          )
        ),
        pad.el,
        h(
          "div.bar",
          btn(
            T("Dosyadan al (KML, GeoJSON, CSV)", "Import (KML, GeoJSON, CSV)"),
            () =>
              pick(
                async (fs) => {
                  try {
                    const r = readArea(fs[0].name, await fs[0].text(), p.field.length ? p.v.cm : undefined);
                    p.v.cm = r.cm;
                    p.field = r.areas[0];
                    p.zones = r.areas.slice(1).filter((z) => z.every((q) => inPoly(p.field, q.e, q.n)));
                    p.name ||= fs[0].name.replace(/\.\w+$/, "");
                    p.v.fit = true;
                    upd();
                    redraw();
                  } catch (e) {
                    toast(e.msg || e.message);
                  }
                },
                { one: true, accept: ".kml,.geojson,.json,.csv,.txt" }
              ),
            { sm: true }
          ),
          corners().length > 2
            ? btn(
                T(`Telefonla ölçülen ${corners().length} köşe`, `${corners().length} corners measured with the phone`),
                () => {
                  const C = corners();
                  p.v.cm = load("phone", {}).cm ?? p.v.cm ?? 30;
                  p.field = P2(C);
                  p.v.fit = true;
                  p.name ||= T("ölçülen tarla", "measured field");
                  upd();
                  redraw();
                },
                { sm: true }
              )
            : null,
          points().length
            ? btn(
                T(`Sahada ölçülen ${points().length} nokta`, `${points().length} points measured in the field`),
                () => {
                  const L = points(),
                    cm = L[L.length - 1].cm,
                    A = L.filter((z) => z.cm === cm),
                    of = (k) => A.filter((z) => z.kind === k);
                  p.v.cm = cm;
                  if (of("corner").length > 2) p.field = of("corner").map((z) => ({ e: z.e, n: z.n }));
                  for (const z of of("obstacle")) p.zones.push(disc(z, p.obs || 1));
                  if (of("dock").length) p.dock = (({ e, n }) => ({ e, n }))(of("dock").at(-1));
                  if (of("door").length) p.door = (({ e, n }) => ({ e, n }))(of("door").at(-1));
                  p.v.fit = true;
                  p.name ||= T("ölçülen tarla", "measured field");
                  upd();
                  redraw();
                  toast(
                    M(
                      `${of("corner").length} köşe, ${of("obstacle").length} engel, ${of("dock").length ? "şarj yeri" : "şarj yeri yok"}, ${of("door").length ? "kapı" : "kapı yok"}.`,
                      `${of("corner").length} corners, ${of("obstacle").length} obstacles, ${of("dock").length ? "dock" : "no dock"}, ${of("door").length ? "door" : "no door"}.`
                    )
                  );
                },
                { sm: true }
              )
            : null,
          btn(
            T("Örnek tarla", "Example field"),
            () => {
              p.v.cm = SAMPLE.cm;
              p.field = P2(SAMPLE.field);
              p.zones = SAMPLE.zones.map(P2);
              p.name = T("örnek", "example");
              p.v.fit = true;
              upd();
              redraw();
            },
            { sm: true }
          ),
          h(
            "span.mut",
            { style: "font-size:14px" },
            p.field.length > 2 ? `TM${p.v.cm}, ${(Mi.area(p.field) / 1e4).toFixed(3)} ha` : `TM${p.v.cm ?? 30}`
          )
        )
      ],
      { done: p.field.length > 2 }
    )
  );
  root.append(
    step(
      2,
      T("Kim çalışacak?", "Who will work there?"),
      null,
      [
        options(
          [
            [
              "tractor",
              T("Traktör", "Tractor"),
              T("Çalışma genişliği, dönüş yarıçapı ve hız.", "Working width, turning radius and speed.")
            ],
            [
              "drone",
              T("Drone (haritalama uçuşu)", "Drone (mapping flight)"),
              T("Yükseklik ve bindirmeden hat aralığı çıkar.", "Line spacing follows from height and overlap.")
            ]
          ],
          p.kind,
          (v) => {
            p.kind = v;
            upd();
            redraw();
          }
        ),
        h(
          "div.row",
          { style: "margin:12px 0" },
          READY[p.kind].map(([k, t, v]) =>
            btn(
              T(t),
              () => {
                Object.assign(p.kind === "tractor" ? p.m : p.d, v);
                upd();
                redraw();
              },
              { sm: true }
            )
          )
        ),
        form(
          p.kind === "tractor"
            ? [
                fld({
                  label: T("Çalışma genişliği", "Working width"),
                  unit: "m",
                  type: "num",
                  value: p.m.width,
                  on: chg(p.m, "width")
                }),
                fld({
                  label: T("Hatların bindirmesi", "Overlap of passes"),
                  unit: "m",
                  type: "num",
                  value: p.m.overlap,
                  on: chg(p.m, "overlap")
                }),
                fld({
                  label: T("En küçük dönüş yarıçapı", "Smallest turning radius"),
                  unit: "m",
                  type: "num",
                  value: p.m.radius,
                  on: chg(p.m, "radius")
                }),
                fld({
                  label: T("Çalışma hızı", "Working speed"),
                  unit: "m/s",
                  type: "num",
                  value: p.m.speed,
                  on: chg(p.m, "speed")
                }),
                fld({
                  label: T("Dönüş hızı", "Turning speed"),
                  unit: "m/s",
                  type: "num",
                  value: p.m.turnSpeed,
                  on: chg(p.m, "turnSpeed")
                })
              ]
            : [
                fld({
                  label: T("Uçuş yüksekliği", "Flight height"),
                  unit: "m",
                  type: "num",
                  value: p.d.height,
                  on: chg(p.d, "height")
                }),
                fld({
                  label: T("Odak uzaklığı", "Focal length"),
                  unit: "mm",
                  type: "num",
                  value: p.d.focal,
                  on: chg(p.d, "focal")
                }),
                fld({
                  label: T("Algılayıcı genişliği", "Sensor width"),
                  unit: "mm",
                  type: "num",
                  value: p.d.sensorW,
                  on: chg(p.d, "sensorW")
                }),
                fld({
                  label: T("Algılayıcı yüksekliği", "Sensor height"),
                  unit: "mm",
                  type: "num",
                  value: p.d.sensorH,
                  on: chg(p.d, "sensorH")
                }),
                fld({
                  label: T("Resim genişliği", "Image width"),
                  unit: "px",
                  type: "num",
                  value: p.d.pxW,
                  on: chg(p.d, "pxW")
                }),
                fld({
                  label: T("Yan bindirme", "Side overlap"),
                  type: "num",
                  value: p.d.side,
                  on: chg(p.d, "side"),
                  help: T("0.7 = %70", "0.7 = 70 %")
                }),
                fld({
                  label: T("İleri bindirme", "Forward overlap"),
                  type: "num",
                  value: p.d.front,
                  on: chg(p.d, "front")
                })
              ],
          fld({
            label: T("Hat açısı (kuzeyden)", "Line direction (from north)"),
            unit: "°",
            type: "num",
            value: p.az ?? "",
            ph: T("boş: en kısa yol", "empty: shortest path"),
            on: chg(p, "az")
          }),
          fld({
            label: T("Dönüş payı (baş taraf)", "Headland for turning"),
            unit: "m",
            type: "num",
            value: p.head ?? "",
            ph: T("boş: kendiliğinden", "empty: automatic"),
            on: chg(p, "head")
          }),
          fld({
            label: T("Engelden uzaklık", "Clearance from obstacles"),
            unit: "m",
            type: "num",
            value: p.clr,
            on: chg(p, "clr")
          }),
          fld({ label: T("Planın adı", "Name of the plan"), value: p.name, on: (v) => (p.name = v) })
        )
      ],
      { done: !!p.plan }
    )
  );
  if (p.err) root.append(errNote(p.err));
  if (!p.plan) return;
  const nm = (p.name || "plan").replace(/\s+/g, "_"),
    P = p.plan,
    mission = () => ({
      name: p.name || "plan",
      cm: p.v.cm ?? 30,
      legs: P.legs.map((l) => ({ type: l.type, pts: l.pts.map((q) => ({ e: +q.e.toFixed(3), n: +q.n.toFixed(3) })) })),
      field: p.field,
      zones: p.zones,
      kind: p.kind,
      dock: p.dock || null,
      door: p.door || null,
      machine: P.machine
    });
  root.append(
    step(
      3,
      T("Planı ver", "Hand over the plan"),
      T(
        "GeoJSON ve CSV traktör yazılımına, KML haritaya, .plan dosyası QGroundControl'e.",
        "GeoJSON and CSV for the tractor software, KML for maps, the .plan file for QGroundControl."
      ),
      [
        h(
          "div.bar",
          { style: "margin-top:0" },
          btn("GeoJSON", () => saveFile(nm + ".geojson", JSON.stringify(Mi.toGeoJSON(P, geo)), "application/geo+json")),
          btn("CSV", () => saveFile(nm + ".csv", Mi.toCSV(P, geo), "text/csv")),
          btn("KML", () =>
            saveFile(nm + ".kml", Mi.toKML(P, geo, p.name || "Geodazi"), "application/vnd.google-earth.kml+xml")
          ),
          p.kind === "drone"
            ? btn(".plan (QGroundControl)", () =>
                saveFile(
                  nm + ".plan",
                  JSON.stringify(Mi.toQGC(P, geo, { height: p.d.height, speed: 5 })),
                  "application/json"
                )
              )
            : null,
          globalThis.GZ
            ? btn(T("Bu telefondaki geziciye ver", "Give to the rover on this phone"), () => {
                save("plan", mission());
                toast({ tr: "Plan, Gezici ekranında hazır.", en: "The plan is ready on the Rover screen." });
              })
            : null,
          btn(T("Canlı ağa gönder", "Send to the live network"), () => {
            S.mission = mission();
            if (LIVE.send)
              LIVE.send(TYPE.MISSION, te.encode(JSON.stringify(S.mission))).then(() =>
                toast({ tr: "Plan ağdaki cihazlara gönderildi.", en: "The plan was sent to the devices." })
              );
            else {
              location.hash = "live";
              toast({
                tr: "Önce ağa bağlan; plan hazır bekliyor.",
                en: "Connect to the network first; the plan is waiting."
              });
            }
          })
        )
      ],
      { done: true }
    )
  );
  root.append(
    reportView(
      missionReport(P, {
        name: p.name,
        draw: () => fieldMap({ field: p.field, zones: p.zones, legs: P.legs, photos: P.photos })
      })
    )
  );
}
// ---- live network. The browser is a full member of the closed group: it holds the key, the relay only passes sealed packets on.
const LIVE = { dev: new Map(), trail: [], n: 0, hold: false };
let sock = null,
  timer = null;
const online = () => LIVE.demo || (sock && sock.readyState === 1);
function stop() {
  LIVE.demo = null;
  clearInterval(timer);
  timer = null;
  if (sock) {
    sock.onclose = null;
    sock.close();
    sock = null;
  }
  LIVE.send = null;
}
export function live(root, redraw) {
  const p = st("live", () => ({ code: load("pair", ""), url: load("hub", ""), v: { s: 3 } }));
  if (!p.url)
    p.url =
      S.helper && !S.helper.phone
        ? `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/link`
        : "ws://localhost:4747/link";
  root.append(
    head(
      T("Canlı ağ", "Live network"),
      T(
        "Sabit istasyon, traktör, drone ve bu bilgisayar aynı kapalı ağda. Kodu bilmeyen dinleyemez, araya veri sokamaz.",
        "Base, tractor, drone and this computer in one closed network. Without the code nobody can listen or inject data."
      )
    )
  );
  if (S.helper?.phone)
    root.append(
      note(
        "info",
        h(
          "span",
          T(
            "Bu telefon ağa “Telefon ekranı”ndaki Sabit istasyon ya da Gezici ile katılır. Bu sayfa bilgisayardan izlemek içindir; burada yalnız prova yapabilirsin.",
            "This phone joins the network with Base or Rover on the “Phone screen”. This page is for watching from a computer; here you can only run the rehearsal."
          )
        )
      )
    );
  const valid = cleanCode(p.code).length >= 25;
  root.append(
    step(
      1,
      T("Ağın kodu", "Code of the network"),
      T(
        "Bir kez üret, bütün cihazlara yaz. Kod hiçbir zaman ağdan geçmez; ondan türetilen anahtarla her paket şifrelenir ve imzalanır (AES-256-GCM).",
        "Create it once and enter it on every device. The code itself never travels; every packet is encrypted and authenticated with a key derived from it (AES-256-GCM)."
      ),
      [
        form(
          fld({
            wide: true,
            label: T("Eşleme kodu (25 karakter)", "Pairing code (25 characters)"),
            value: p.code,
            ph: "ABCDE-FGHJK-MNPQR-STVWX-YZ234",
            on: (v) => {
              p.code = v.trim();
              save("pair", p.code);
              redraw();
            }
          })
        ),
        h(
          "div.bar",
          btn(
            T("Yeni kod üret", "Create a new code"),
            () => {
              p.code = newPairCode();
              save("pair", p.code);
              stop();
              redraw();
            },
            { sm: true }
          ),
          valid
            ? btn(
                T("Kopyala", "Copy"),
                () =>
                  navigator.clipboard?.writeText(p.code).then(
                    () => toast({ tr: "Kopyalandı.", en: "Copied." }),
                    () => {}
                  ),
                { sm: true }
              )
            : null
        )
      ],
      { done: valid }
    )
  );
  const connect = async () => {
    stop();
    p.err = null;
    try {
      const net = await deriveNet(p.code),
        L = new SecureLink(net, crypto.getRandomValues(new Uint32Array(1))[0] >>> 0);
      LIVE.link = L;
      LIVE.dev.clear();
      LIVE.trail = [];
      await new Promise((ok, no) => {
        sock = new WebSocket(p.url);
        sock.binaryType = "arraybuffer";
        sock.onopen = ok;
        sock.onerror = () =>
          no({
            msg: M(
              `Köprüye ulaşılamadı: ${p.url}. Mac yardımcısı açık mı, adres doğru mu?`,
              `The relay cannot be reached: ${p.url}. Is the Mac helper running and the address right?`
            )
          });
      });
      save("hub", p.url);
      LIVE.send = async (t, b) => {
        if (online()) sock.send(await L.seal(t, b));
      };
      sock.onmessage = async (e) => {
        const f = await L.open(new Uint8Array(e.data));
        if (f) take(f);
      };
      sock.onclose = () => {
        LIVE.send = null;
        if (location.hash === "#live") redraw();
      };
      await LIVE.send(TYPE.STATUS, te.encode(JSON.stringify({ role: "monitor", name: T("Bilgisayar", "Computer") })));
      if (S.mission) await LIVE.send(TYPE.MISSION, te.encode(JSON.stringify(S.mission)));
      timer = setInterval(() => {
        if (location.hash === "#live") paint();
      }, 500);
    } catch (e) {
      p.err = e;
      stop();
    }
    redraw();
  };
  const take = (f) => {
    LIVE.n++;
    const d = LIVE.dev.get(f.sender) || { id: f.sender, trail: [] };
    d.seen = Date.now();
    d.count = (d.count || 0) + 1;
    try {
      if (f.type === TYPE.STATUS) Object.assign(d, JSON.parse(dec.decode(f.payload)));
      if (f.type === TYPE.STATION) {
        const s = JSON.parse(dec.decode(f.payload));
        if (s.moving) Object.assign(d, { shares: true, name: d.name || s.name });
        else Object.assign(d, { role: "base", name: s.name, st: s });
      }
      if (f.type === TYPE.OBS) d.obs = (d.obs || 0) + 1;
      if (f.type === TYPE.SOLUTION) {
        const s = JSON.parse(dec.decode(f.payload));
        d.role ||= "rover";
        d.sol = s;
        const g = toTm(s.lat, s.lon, p.v.cm);
        if (p.v.cm === undefined || ![...LIVE.dev.values()].some((x) => x.pos)) {
          p.v.cm = g.cm;
          p.v.c = { e: g.e, n: g.n };
        }
        const z = { e: g.e, n: g.n, q: s.q, t: s.t, h: s.h };
        d.trail.push(z);
        if (d.trail.length > 6000) d.trail.splice(0, 1000);
        d.pos = g;
      }
      if (f.type === TYPE.MISSION) S.mission = JSON.parse(dec.decode(f.payload));
      if (f.type === TYPE.COMMAND) {
        const c = JSON.parse(dec.decode(f.payload));
        if (c.cmd === "hold") LIVE.hold = c.by || true;
        if (c.cmd === "go") LIVE.hold = false;
      }
      if (f.type === TYPE.POINTS) {
        const L = JSON.parse(dec.decode(f.payload)).filter((z) => PLACES[z.kind] && Number.isFinite(z.e + z.n));
        save("fieldpoints", L.slice(-200));
        toast(
          M(
            `${L.length} saha noktası geldi; “Tarla ve uçuş planı” bölümünde kullanılabilir.`,
            `${L.length} field points arrived; use them under “Field and flight plan”.`
          )
        );
      }
    } catch {
      return;
    }
    if (!LIVE.dev.has(f.sender)) {
      if (LIVE.send && !LIVE.demo) {
        if (S.mission && f.type !== TYPE.MISSION) LIVE.send(TYPE.MISSION, te.encode(JSON.stringify(S.mission)));
        if (LIVE.hold)
          LIVE.send(TYPE.COMMAND, te.encode(JSON.stringify({ cmd: "hold", by: T("bilgisayar", "computer") })));
      }
    }
    /* a device that joins later gets the plan and a standing stop too */ LIVE.dev.set(f.sender, d);
  };
  const halt = (on) => {
    LIVE.hold = on;
    const c = te.encode(JSON.stringify({ cmd: on ? "hold" : "go", by: T("bilgisayar", "computer") }));
    if (LIVE.demo) LIVE.demo.R.forEach((r) => r.frame(TYPE.COMMAND, c));
    else LIVE.send?.(TYPE.COMMAND, c);
    paint?.();
  };
  // rehearsal: the whole chain on real satellites without leaving the desk
  const rehearse = async () => {
    stop();
    p.err = null;
    p.wait = true;
    redraw();
    try {
      const get = async (n) =>
          toText(await gunzip(new Uint8Array(await (await fetch(asset("examples/ista-2025-358/" + n))).arrayBuffer()))),
        [o, n] = await Promise.all([
          get("ISTA00TUR_R_20253580000_01D_30S_MO.crx.gz").then((t) => parseObs(crx2rnx(t))),
          get("BRDC00IGS_R_20253580000_01D_MN.rnx.gz").then(parseNav)
        ]),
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
      LIVE.dev.clear();
      LIVE.trail = [];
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
      p.v.fit = true;
      LIVE.demo = { H, R };
      const by = (x) => (x instanceof Uint8Array ? x : te.encode(JSON.stringify(x))),
        mk = (sender, type, x) => take({ sender, type, payload: by(x) }),
        NAME = [T("Traktör 1", "Tractor 1"), T("Traktör 2", "Tractor 2")];
      let k = 0;
      const tick = () => {
        for (let i = 0; i < 3; i++) {
          H.hold = !!LIVE.hold;
          const s = H.step();
          if (!s) return stop();
          const now = gpsToUnix(s.t),
            base = [
              [1, { ...H.station(), name: T("İTÜ pilye", "ITU pillar") }, s.base],
              [4, { ...H.station2(), name: T("2. istasyon", "Second base") }, s.base2]
            ];
          if (k % 5 === 0)
            for (const [id, st, b] of base) {
              mk(id, TYPE.STATION, st);
              mk(id, TYPE.STATUS, { role: "base", name: st.name, bat: 87 - id, sats: s.sats.length });
              R.forEach((r) => r.frame(TYPE.STATION, stationMsg(st), now, id));
              void b;
            }
          for (const [id, , b] of base) {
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
      };
      tick();
      timer = setInterval(() => {
        if (location.hash !== "#live") return;
        tick();
        LIVE.paint?.();
      }, 600);
    } catch (e) {
      p.err = e;
      stop();
    }
    p.wait = false;
    redraw();
  };
  root.append(
    step(
      2,
      T("Köprüye bağlan", "Connect to the relay"),
      T(
        "Köprü, şifreli paketleri cihazlar arasında taşır; içini okuyamaz. Mac yardımcısı köprüyü kendiliğinden açar. Hücresel ağda telefonlarla Mac'i Tailscale gibi özel bir ağda birleştirip aynı adresi kullan.",
        "The relay carries sealed packets between devices and cannot read them. The Mac helper opens it by itself. Over cellular, join the phones and the Mac in a private network such as Tailscale and use the same address."
      ),
      [
        form(
          fld({
            wide: true,
            label: T("Köprü adresi", "Address of the relay"),
            value: p.url,
            on: (v) => (p.url = v.trim())
          })
        ),
        h(
          "div.bar",
          online()
            ? btn(T("Bağlantıyı kes", "Disconnect"), () => {
                stop();
                redraw();
              })
            : btn(T("Bağlan", "Connect"), connect, { go: true, off: !valid }),
          LIVE.demo
            ? h(
                "span.mut",
                T(
                  "Prova sürüyor: gerçek uydular, hareketi hesaplanan traktör",
                  "Rehearsal running: real satellites, a tractor moved by calculation"
                )
              )
            : online()
              ? h("span.mut", T("Bağlı", "Connected"))
              : btn(
                  p.wait
                    ? T("Hazırlanıyor…", "Preparing…")
                    : T("Sahaya çıkmadan prova et", "Rehearse without going to the field"),
                  rehearse,
                  { off: !!p.wait }
                )
        ),
        p.err ? errNote(p.err) : null,
        !S.helper && !online()
          ? note(
              "info",
              h(
                "span",
                T(
                  "Köprü, Geodazi'nin bilgisayardaki yardımcısıyla gelir; yardımcı ve telefon uygulaması henüz yayımlanmadı. Bu sayfada ağın tamamını prova edebilirsin.",
                  "The relay comes with the helper of Geodazi for the computer; the helper and the phone app are not published yet. On this page you can rehearse the whole network."
                )
              )
            )
          : null
      ],
      { done: online() }
    )
  );
  if (!online()) {
    root.append(
      panel(
        T("Sahada nasıl kurulur?", "How is it set up in the field?"),
        h(
          "ol.txt",
          { style: "padding-left:22px" },
          [
            T(
              "S25 Ultra'yı açık gökyüzü gören, bilinen bir noktaya sabitle. Geodazi uygulamasında “Sabit istasyon” seç, noktanın koordinatını ve anten yüksekliğini gir.",
              "Fix the S25 Ultra on a known point with open sky. In the Geodazi app choose “Base”, and enter the coordinate and antenna height."
            ),
            T(
              "Koordinatı bilmiyorsan önce “Statik kayıt” ile 2–6 saat ölç, dosyayı bu sitedeki “Statik nokta” bölümünde çöz, çıkan koordinatı istasyona yaz.",
              "If you do not know the coordinate, log 2–6 hours with “Static log”, solve the file under “Static point” on this site and enter the result."
            ),
            T(
              "Note 9'u traktöre bağla, “Gezici” seç, aynı kodu yaz. Aynı Wi-Fi ya da telefonun erişim noktasındaysa istasyonu kendisi bulur.",
              "Mount the Note 9 on the tractor, choose “Rover” and enter the same code. On the same Wi-Fi or hotspot it finds the base by itself."
            ),
            T(
              "Bu bilgisayar da aynı kodla bağlanırsa konumu, izi, uyarıları ve plana göre sapmayı burada görürsün.",
              "When this computer joins with the same code you see position, track, warnings and the deviation from the plan here."
            )
          ].map((t) => h("li", { style: "margin:0 0 8px" }, t))
        ),
        globalThis.GZ
          ? null
          : h(
              "div.bar",
              link(
                T("Telefon uygulamasının ekranını burada dene", "Try the screen of the phone app here"),
                "phone.html",
                { btn: true, sm: true }
              )
            ),
        note(
          "warn",
          M(
            "Telefonların iç anteniyle santimetre beklenmez: açık alanda desimetre–metre. Traktörü yalnız bu konumla sürme. Santimetre için traktöre LC29H gibi çift frekanslı RTK alıcısı ve dış anten tak; aynı ağ ve aynı uygulama çalışmaya devam eder.",
            "Do not expect centimetres from the antennas inside phones: in the open it is decimetres to metres. Do not drive the tractor on that position alone. For centimetres fit a dual-frequency RTK receiver such as the LC29H with an external antenna; the same network and app keep working."
          )
        )
      )
    );
    return;
  }
  const list = h("div"),
    big = h("div"),
    pairs = h("div"),
    stopRow = h("div.bar"),
    COL = ["s1", "s2", "s5", "s4", "s3"],
    movers = () => [...LIVE.dev.values()].filter((d) => d.pos),
    sel = () => movers().find((d) => d.id === p.sel) || movers()[0],
    mis = () => (S.mission && S.mission.cm === p.v.cm ? S.mission : null),
    pad = mapPad(p.v, {
      height: 480,
      layers: () => {
        const M0 = [],
          ms = mis(),
          r = sel(),
          W = movers();
        for (const d of LIVE.dev.values())
          if (d.st?.geo) M0.push({ ...toTm(d.st.geo[0], d.st.geo[1], p.v.cm), kind: "base", name: d.name });
        W.forEach((d) =>
          M0.push({ ...d.pos, name: d.name || "", course: d.sol.course, c: { 1: "good", 2: "warn" }[d.sol.q] || "bad" })
        );
        for (const z of [
          ms?.dock && { ...ms.dock, name: T("şarj yeri", "dock") },
          ms?.door && { ...ms.door, name: T("kapı", "door") }
        ])
          if (z) M0.push({ ...z, kind: "point" });
        const g = ms && r ? guide(ms, r.pos, r.sol.course ?? null) : null;
        LIVE.g = g;
        return {
          field: ms?.field,
          zones: ms?.zones,
          legs: ms?.legs,
          trail: W.flatMap((d) => d.trail),
          marks: M0,
          rover: r?.pos,
          near: g?.near
        };
      }
    });
  function paint() {
    if (!pad.el.isConnected) return;
    pad.draw();
    const now = Date.now(),
      role = {
        base: T("sabit istasyon", "base"),
        rover: T("gezici", "rover"),
        monitor: T("izleyici", "monitor"),
        drone: "drone",
        hub: T("köprü", "relay")
      },
      QN = {
        1: T("SABİT, santimetre", "FIXED, centimetre"),
        2: T("YÜZER, desimetre", "FLOAT, decimetre"),
        4: T("KOD FARKI, metre", "CODE DIFFERENCE, metre"),
        5: T("TEK ALICI, metre", "SINGLE, metre")
      },
      W = movers();
    clear(stopRow).append(
      LIVE.hold
        ? btn(T("Durdurmayı kaldır", "Release the stop"), () => halt(false))
        : (() => {
            const b = btn(T("Bütün araçları durdur", "Stop all machines"), () => halt(true));
            b.classList.add("stop");
            return b;
          })(),
      h(
        "span.mut",
        { style: "font-size:14px" },
        LIVE.hold
          ? T(
              "Durdurma geçerli: hiçbir araca sürüş izni verilmiyor.",
              "The stop stands: no machine is allowed to drive."
            )
          : T(
              "Şifreli komut bütün gezicilere gider; sürüş izni hemen kalkar.",
              "A sealed command goes to all rovers; their permission to drive ends at once."
            )
      )
    );
    clear(list).append(
      h(
        "div.files",
        [...LIVE.dev.values()].map((d) => {
          const age = (now - d.seen) / 1000;
          return h(
            `div.file${age > 6 ? ".bad" : ""}`,
            h("span.k", role[d.role] || "?"),
            h(
              "span.n",
              d.name || T("cihaz", "device"),
              h(
                "div.i",
                [
                  d.sol ? QN[d.sol.q] : "",
                  d.sol?.h95
                    ? `±${d.sol.h95 < 1 ? (d.sol.h95 * 100).toFixed(1) + " cm" : d.sol.h95.toFixed(1) + " m"}`
                    : "",
                  d.bat ? T(`pil %${d.bat}`, `battery ${d.bat} %`) : "",
                  d.sats ? `${d.sats} ${T("uydu", "satellites")}` : "",
                  d.shares ? T("ham ölçü paylaşıyor", "shares raw data") : "",
                  d.sol ? (d.sol.drive ? T("sürüş izni var", "may drive") : T("sürüş izni yok", "may not drive")) : ""
                ]
                  .filter(Boolean)
                  .join(", ")
              )
            ),
            h("span", age < 2 ? T("şimdi", "now") : `${age.toFixed(0)} s`)
          );
        })
      )
    );
    const X = W.map((d) => ({ d, x: carry(d.sol, d.sol.t) })),
      pr = [];
    for (let i = 0; i < X.length; i++)
      for (let j = i + 1; j < X.length; j++) pr.push([X[i].d, X[j].d, vectorOf(X[i].x, X[j].x)]);
    clear(pairs);
    if (pr.length)
      pairs.append(
        h(
          "div.rep",
          h(
            "div.scroll",
            h(
              "table",
              h(
                "thead",
                h(
                  "tr",
                  [
                    T("Araçlar", "Machines"),
                    T("Uzaklık", "Distance"),
                    T("Yön", "Direction"),
                    T("Kot farkı", "Height difference"),
                    T("Belirsizlik", "Uncertainty")
                  ].map((t, i) => h(`th${i ? ".n" : ""}`, t))
                )
              ),
              h(
                "tbody",
                pr.map(([a, b, v]) =>
                  h(
                    "tr",
                    h("td", `${a.name || "?"} → ${b.name || "?"}`),
                    h("td.n", `${v.hor.toFixed(2)} m`),
                    h("td.n", `${(v.az / D).toFixed(1)}°`),
                    h("td.n", `${(Math.round(v.enu[2] * 100) / 100 || 0).toFixed(2)} m`),
                    h("td.n", `±${(Math.hypot(a.sol.h95 || 9, b.sol.h95 || 9) * 100).toFixed(1)} cm`)
                  )
                )
              )
            )
          )
        )
      );
    const r = sel(),
      L = LIVE.link?.stat;
    clear(big).append(
      ...(r
        ? [
            W.length > 1
              ? h(
                  "div.seg",
                  { role: "group", style: "margin-bottom:10px" },
                  W.map((d) =>
                    h(
                      "button",
                      {
                        type: "button",
                        "aria-pressed": String(d === r),
                        onclick: () => {
                          p.sel = d.id;
                          paint();
                        }
                      },
                      d.name || "?"
                    )
                  )
                )
              : "",
            h(
              "div.kv",
              [
                [T("Durum", "State"), QN[r.sol.q]],
                [T("Tahmini yatay hata (%95)", "Estimated horizontal error (95 %)"), `${r.sol.h95?.toFixed(3)} m`],
                [
                  T("Uydu / baz yaşı", "Satellites / base age"),
                  `${r.sol.n} / ${Number.isFinite(r.sol.age) ? Math.abs(r.sol.age).toFixed(1) + " s" : "–"}`
                ],
                [T("Hız", "Speed"), Number.isFinite(r.sol.speed) ? `${r.sol.speed.toFixed(2)} m/s` : "–"],
                r.sol.base ? [T("Kullanılan istasyon", "Base in use"), r.sol.base] : null,
                r.sol.second
                  ? [
                      T("İkinci istasyonla fark", "Difference to the second base"),
                      `${(r.sol.second.d * 100).toFixed(1)} cm`
                    ]
                  : null,
                LIVE.g
                  ? [
                      T("Hatta göre sapma", "Deviation from the line"),
                      `${Math.abs(LIVE.g.xte).toFixed(2)} m ${LIVE.g.xte > 0 ? T("sağda", "right") : T("solda", "left")}`
                    ]
                  : null,
                LIVE.g ? [T("Hattın sonuna", "To the end of the line"), `${LIVE.g.left.toFixed(1)} m`] : null
              ]
                .filter(Boolean)
                .map((q) => h("div", h("dt", q[0]), h("dd", q[1])))
            ),
            r.sol.drive
              ? note("ok", M("Sürüş için güvenlik koşulları sağlanıyor.", "The safety conditions for driving are met."))
              : note(
                  "warn",
                  h(
                    "span",
                    h("b", T("Otomatik sürüşe izin yok: ", "Automatic driving not allowed: ")),
                    (r.sol.why || []).map((w) => T(w)).join("; ")
                  )
                )
          ]
        : [h("p.txt", T("Gezici henüz konum göndermedi.", "The rover has not sent a position yet."))]),
      h(
        "p.mut",
        { style: "font-size:13.5px" },
        L
          ? T(
              `Kabul edilen paket ${L.ok}; yabancı ${L.foreign}, sahte ${L.forged}, tekrar ${L.replay}, gecikmiş ${L.late} paket reddedildi.`,
              `Accepted packets ${L.ok}; rejected: foreign ${L.foreign}, forged ${L.forged}, replayed ${L.replay}, late ${L.late}.`
            )
          : ""
      )
    );
  }
  LIVE.paint = paint;
  root.append(
    panel(
      T("Konum", "Position"),
      big,
      pad.el,
      stopRow,
      h(
        "div.bar",
        S.mission
          ? h("span.mut", `${T("Plan", "Plan")}: ${S.mission.name}`)
          : link(T("Tarla planı yap", "Make a field plan"), "#field", { btn: true, sm: true }),
        movers().length
          ? btn(
              T("İzleri CSV olarak indir", "Download the tracks as CSV"),
              () =>
                saveFile(
                  "iz.csv",
                  "device;gps_time;e_m;n_m;h_m;q\r\n" +
                    movers()
                      .flatMap((d) =>
                        d.trail.map((t) =>
                          [d.name || d.id, fmtGps(t.t, 1), t.e.toFixed(3), t.n.toFixed(3), t.h.toFixed(3), t.q].join(
                            ";"
                          )
                        )
                      )
                      .join("\r\n"),
                  "text/csv"
                ),
              { sm: true }
            )
          : null
      )
    ),
    panel(T("Ağdaki cihazlar", "Devices in the network"), list),
    panel(T("Araçların birbirine göre konumu", "Machines relative to each other"), pairs)
  );
  paint();
}
export const liveTake = LIVE;
