// Field pages: live network of phones, tractor and drone; and the field / flight plan.
import {
  h,
  T,
  S,
  st,
  head,
  step,
  btn,
  field as fld,
  form,
  options,
  errNote,
  reportView,
  saveFile,
  toast,
  pick,
  load,
  save,
  parseNum
} from "../core.js";
import { M } from "../../core/msg.js";
import { mapPad, toGeo, toTm } from "../map.js";
import * as Mi from "../../core/mission.js";
import { missionReport } from "../../core/reports-net.js";
import { fieldMap } from "../../core/draw.js";
import { TYPE } from "../../core/link.js";
import { LIVE } from "../net.js";
import { SAMPLE, P2 } from "../sample.js";
import { inPoly } from "../../core/geoid.js";
const D = Math.PI / 180,
  dec = new TextDecoder(),
  te = new TextEncoder();
// ---- plan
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
