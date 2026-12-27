// Closed spaces: from points measured outside to coordinates inside, with whatever instrument is at hand.
import {
  h,
  T,
  S,
  st,
  head,
  step,
  panel,
  btn,
  field,
  form,
  options,
  grid,
  reportView,
  note,
  errNote,
  saveFile,
  load,
  toast,
  parseNum
} from "../core.js";
import { M } from "../../core/msg.js";
import * as I from "../../core/indoor.js";
import { indoorReport } from "../../core/reports-indoor.js";
import { ecef2geo, tm3 } from "../../core/geo.js";
const G = Math.PI / 200,
  D = Math.PI / 180,
  ANG = () => [
    ["gon", T("grad (g)", "gon (g)")],
    ["deg", T("derece (°)", "degree (°)")],
    ["dms", T("derece dakika saniye", "degrees minutes seconds")]
  ],
  rad = (v, u) => {
    if (v === undefined || v === null || String(v).trim() === "") return NaN;
    if (u === "gon") return parseNum(v) * G;
    if (u === "deg") return parseNum(v) * D;
    const m = String(v)
      .trim()
      .replace(/[°'"′″]/g, " ")
      .trim()
      .split(/[\s:]+/)
      .map(parseNum);
    return m.length && m.every(Number.isFinite)
      ? (Math.abs(m[0]) + (m[1] || 0) / 60 + (m[2] || 0) / 3600) * D * (String(v).trim()[0] === "-" ? -1 : 1)
      : NaN;
  };
// a small barn: two points in the yard, a station inside the door, four boards and the charging dock
const EX = {
  known: [
    { name: "D1", e: 417800, n: 4552500, H: 110.2 },
    { name: "D2", e: 417808.4, n: 4552502.6, H: 110.25 }
  ],
  total: {
    rows: [
      ["K1", "D1", "179.3078", "99.2440", "10.101", 1.52, 1.3],
      ["K1", "D2", "116.9348", "98.6909", "8.268", 1.52, 1.3],
      ["K1", "K2", "389.0555", "100.3920", "9.721", 1.52, 1.61],
      ["K1", "DOCK", "399.9925", "117.0120", "5.151", 1.52, 0.4],
      ["K1", "DIREK", "358.9707", "103.3525", "7.222", 1.52, 1.3],
      ["K2", "K1", "99.9271", "99.6080", "9.724", 1.61, 1.52],
      ["K2", "D2", "67.1473", "99.0370", "15.201", 1.61, 1.3],
      ["K2", "M1L", "194.7746", "100.0676", "9.478", 1.61, 0],
      ["K2", "M1R", "195.6719", "100.0679", "9.211", 1.61, 0],
      ["K2", "M2", "303.4806", "99.0516", "6.710", 1.61, 0],
      ["K2", "DOCK", "88.8459", "116.4984", "5.073", 1.61, 0.4],
      ["K2", "DIREK", "149.7194", "104.3669", "4.668", 1.61, 1.3],
      ["K1", "M2", "390.5036", "99.8445", "16.428", 1.52, 0]
    ]
  }
};
export function indoor(root, redraw) {
  const p = st("indoor", () => ({
      name: "",
      tool: "total",
      u: "gon",
      known: [{}, {}],
      rows: [{}, {}, {}],
      tape: [{ side: "L" }],
      rough: [{}],
      decl: 6,
      origin: "",
      axis: ""
    })),
    kc = [
      { k: "name", h: T("Nokta", "Point") },
      { k: "e", h: T("Sağa Y", "Easting"), u: "m", type: "num" },
      { k: "n", h: T("Yukarı X", "Northing"), u: "m", type: "num" },
      { k: "H", h: T("Yükseklik", "Height"), u: "m", type: "num" }
    ],
    a = p.u === "gon" ? "g" : "°";
  const phone = [...(load("phone", {}).points || []), ...load("fieldpoints", [])],
    put = (L) => {
      p.known = p.known.filter((q) => q.name);
      for (const q of L) if (!p.known.some((r) => r.name === q.name)) p.known.push(q);
      p.out = p.err = null;
      redraw();
    };
  root.append(
    head(
      T("Kapalı alan", "Closed space"),
      T(
        "Çatı altında uydu yoktur. Kapının önünde GNSS ile iki nokta ölç; içerideki işaretlerin, engellerin ve şarj yerinin koordinatını buradan içeri taşı. Total station yoksa teodolit, metre, hatta pusula da olur.",
        "There are no satellites under a roof. Measure two points with GNSS in front of the door and carry the coordinates inside to the markers, obstacles and the charging dock. Without a total station a theodolite, a tape or even a compass will do."
      )
    )
  );
  root.append(
    step(
      1,
      T("Dışarıda bilinen noktalar", "Known points outside"),
      T(
        "Birbirini gören en az iki nokta. Aralarındaki uzaklık ne kadar büyükse içerideki yön o kadar doğru olur: kapı önünde 10 metre iyi bir başlangıçtır.",
        "At least two points that see each other. The longer the distance between them, the better the direction inside: 10 metres in front of the door is a good start."
      ),
      [
        grid({ cols: kc, rows: p.known }),
        h(
          "div.bar",
          phone.length
            ? btn(
                T(`Sahada ölçtüğüm ${phone.length} nokta`, `${phone.length} points I measured`),
                () => put(phone.map((z) => ({ name: z.name, e: z.e, n: z.n, H: z.h }))),
                { sm: true }
              )
            : null,
          S.points.length
            ? btn(
                T("Bulduğum noktalar", "Points I found"),
                () =>
                  put(
                    S.points.map((q) => {
                      const g = ecef2geo(...q.x),
                        z = tm3(g.lat, g.lon);
                      return { name: q.name, e: +z.e.toFixed(4), n: +z.n.toFixed(4), H: +g.h.toFixed(4) };
                    })
                  ),
                { sm: true }
              )
            : null,
          btn(
            T("Örnek: ahır", "Example: barn"),
            () => {
              p.known = EX.known.map((q) => ({ ...q }));
              p.tool = "total";
              p.u = "gon";
              const nm = (v) => (v === "DIREK" ? T("DIREK", "POST") : v);
              p.rows = EX.total.rows.map((r) => ({
                at: nm(r[0]),
                to: nm(r[1]),
                hz: r[2],
                z: r[3],
                s: +r[4],
                i: r[5],
                t: r[6]
              }));
              p.name = T("ahır", "barn");
              p.origin = "DOCK";
              p.axis = "M2";
              p.out = p.err = null;
              redraw();
            },
            { sm: true }
          )
        )
      ],
      { done: p.known.filter((q) => q.name && Number.isFinite(q.e)).length > 1 }
    )
  );
  root.append(
    step(
      2,
      T("Elinde ne var?", "What do you have?"),
      null,
      options(
        [
          [
            "total",
            T("Total station", "Total station"),
            T(
              "Doğrultu, düşey açı ve kenar. Milimetre–santimetre.",
              "Directions, zenith angles and distances. Millimetres to a centimetre."
            )
          ],
          [
            "theo",
            T("Teodolit, kenar yok", "Theodolite, no distances"),
            T(
              "Yalnız açı: her nokta iki duruştan görülmeli. Santimetre.",
              "Angles only: every point must be seen from two stations. Centimetres."
            )
          ],
          [
            "tape",
            T("Şerit metre ya da lazer metre", "Tape or laser meter"),
            T(
              "Her nokta iki bilinen noktadan ölçülür. Santimetre.",
              "Every point is measured from two known points. Centimetres."
            )
          ],
          [
            "rough",
            T("Pusula, eğim ölçer, metre", "Compass, clinometer, tape"),
            T(
              "Telefonun pusulası da olur. Desimetre, yalnız kaba yerleştirme.",
              "The compass of a phone will do. Decimetres, for rough placement only."
            )
          ]
        ],
        p.tool,
        (v) => {
          p.tool = v;
          p.out = p.err = null;
          redraw();
        }
      ),
      { done: true }
    )
  );
  const rc = [
      { k: "at", h: T("Durulan", "At") },
      { k: "to", h: T("Bakılan", "To") },
      {
        k: "hz",
        h: `${p.tool === "rough" ? T("Pusula", "Compass") : T("Yatay doğrultu", "Horizontal direction")} (${p.tool === "rough" ? "°" : a})`
      },
      {
        k: "z",
        h: p.tool === "rough" ? T("Eğim (° yukarı +)", "Slope (° up +)") : `${T("Başucu açısı", "Zenith angle")} (${a})`
      },
      ...(p.tool === "theo" ? [] : [{ k: "s", h: T("Eğik uzunluk", "Slope distance"), u: "m", type: "num" }]),
      { k: "i", h: T("Alet yüks.", "Instr. height"), u: "m", type: "num" },
      { k: "t", h: T("İşaret yüks.", "Target height"), u: "m", type: "num" }
    ],
    tc = [
      { k: "to", h: T("Yeni nokta", "New point") },
      { k: "a", h: T("1. bilinen", "Known 1") },
      { k: "da", h: T("uzunluk", "distance"), u: "m", type: "num" },
      { k: "b", h: T("2. bilinen", "Known 2") },
      { k: "db", h: T("uzunluk", "distance"), u: "m", type: "num" },
      {
        k: "side",
        h: T("1'den 2'ye bakınca", "Looking from 1 to 2"),
        type: "select",
        opts: [
          ["L", T("solda", "left")],
          ["R", T("sağda", "right")]
        ]
      },
      { k: "c", h: T("Denetim noktası", "Check point") },
      { k: "dc", h: T("uzunluk", "distance"), u: "m", type: "num" },
      { k: "dh", h: T("1. noktaya göre kot farkı", "Height above known 1"), u: "m", type: "num" }
    ];
  const rows = p.tool === "tape" ? p.tape : p.tool === "rough" ? p.rough : p.rows;
  root.append(
    step(
      3,
      T("Okumalar", "Readings"),
      {
        total: T(
          "Durduğun noktadan önce bilinen bir noktaya bak, sonra yenilere. İçeride bilinmeyen bir yerde durabilirsin; iki bilinen noktayı görmen yeter.",
          "From your station sight a known point first, then the new ones. You may stand on an unknown spot inside, as long as you see two known points."
        ),
        theo: T(
          "Aynı noktalara iki ayrı duruştan bak. Işınların kesişme açısı 100 grada yakın olsun.",
          "Sight the same points from two stations. The rays should cross at about a right angle."
        ),
        tape: T(
          "Metreyi yatay tut. İçeride bulduğun nokta, bir sonraki için bilinen nokta olur. Üçüncü bir uzunluk hatayı yakalar.",
          "Hold the tape level. A point found inside becomes a known point for the next one. A third distance catches mistakes."
        ),
        rough: T(
          "Demirden, motordan ve elektrik panosundan uzak dur: pusulayı onlarca derece saptırırlar.",
          "Keep away from iron, engines and switchboards: they turn a compass by tens of degrees."
        )
      }[p.tool],
      [
        grid({
          cols: p.tool === "tape" ? tc : rc,
          rows,
          blank: () =>
            p.tool === "tape" ? { side: "L" } : { at: rows[rows.length - 1]?.at || "", i: rows[rows.length - 1]?.i }
        }),
        h("div", { style: "height:14px" }),
        form(
          p.tool === "tape" || p.tool === "rough"
            ? null
            : field({
                label: T("Açı birimi", "Angle unit"),
                type: "select",
                value: p.u,
                opts: ANG(),
                on: (v) => {
                  p.u = v;
                  redraw();
                }
              }),
          p.tool === "rough"
            ? field({
                label: T("Manyetik sapma (doğu +)", "Magnetic declination (east +)"),
                unit: "°",
                type: "num",
                value: p.decl,
                on: (v) => (p.decl = v),
                help: T(
                  "İstanbul'da yaklaşık 6° doğu. Telefon gerçek kuzeyi gösteriyorsa 0 yaz.",
                  "About 6° east in Istanbul. Enter 0 if the phone shows true north."
                )
              })
            : null,
          field({ label: T("Yerin adı", "Name of the place"), value: p.name, on: (v) => (p.name = v) }),
          field({
            label: T("Robot çerçevesi: başlangıç noktası", "Robot frame: origin"),
            value: p.origin,
            ph: "DOCK",
            on: (v) => (p.origin = v.trim())
          }),
          field({
            label: T("Robot çerçevesi: x ekseninin baktığı nokta", "Robot frame: x axis points to"),
            value: p.axis,
            on: (v) => (p.axis = v.trim()),
            help: T(
              "İsteğe bağlı. Traktör yazılımı içeride metre cinsinden küçük koordinatlarla çalışır.",
              "Optional. Inside, the tractor's software works with small coordinates in metres."
            )
          })
        )
      ],
      { done: rows.some((r) => r.to) }
    )
  );
  const go = () => {
    p.err = null;
    try {
      const known = p.known.filter((q) => q.name && Number.isFinite(q.e) && Number.isFinite(q.n));
      let r;
      if (p.tool === "tape") {
        const q = I.tapeRows(
          p.tape.filter((x) => x.to && x.a && x.b && Number.isFinite(x.da) && Number.isFinite(x.db)),
          known
        );
        r = I.indoor({ known, rows: q.rows, tool: "tape" }, { approx: q.approx, heights: q.heights });
      } else {
        const rough = p.tool === "rough",
          L = rows
            .filter((x) => x.at && x.to)
            .map((x) => {
              const z = rough ? Math.PI / 2 - rad(x.z, "deg") : rad(x.z, p.u);
              return {
                at: x.at,
                to: x.to,
                hz: rad(x.hz, rough ? "deg" : p.u),
                z: rough && !Number.isFinite(z) ? NaN : z,
                s: p.tool === "theo" ? NaN : x.s,
                i: x.i,
                t: x.t
              };
            }),
          k0 = known[0];
        let conv = 0;
        if (rough && k0 && k0.e > 1e5) conv = ((k0.e - 500000) / 6373394) * Math.tan(k0.n / 6367449);
        r = I.indoor({ known, rows: L, tool: p.tool }, { decl: (p.decl || 0) * D, conv });
      }
      p.r = r;
      p.out = indoorReport(r, { name: p.name, origin: p.origin, axis: p.axis });
      S.jump = true;
    } catch (e) {
      p.err = e.msg ? e : { msg: M("Hesap yapılamadı: " + e.message, "The computation failed: " + e.message) };
      p.out = null;
    }
    redraw();
  };
  const json = () => {
    const r = p.r,
      F = p.origin && p.axis ? I.localFrame(r.points, p.origin, p.axis) : null,
      rd = (v, d = 4) => (Number.isFinite(v) ? +v.toFixed(d) : null);
    return JSON.stringify(
      {
        geodazi: "closed-space",
        name: p.name,
        frame: F
          ? { origin: F.origin, axis: F.axis, azimuth_deg: rd(F.az / D, 5), axes: "x forward, y left, z up" }
          : null,
        points: r.points.map((q) => {
          const l = F?.points.find((x) => x.name === q.name);
          return {
            name: q.name,
            known: q.known,
            e: rd(q.e),
            n: rd(q.n),
            h: rd(q.H),
            sigma_m: rd(q.sP),
            checked: q.checked,
            ...(l ? { x: rd(l.x), y: rd(l.y), z: rd(l.z) } : {})
          };
        }),
        markers: I.markers(r.points).map((b) => ({
          id: b.id,
          e: rd(b.e),
          n: rd(b.n),
          h: rd(b.H),
          width_m: rd(b.width),
          faces_deg: rd(b.face / D, 2),
          ...(F ? { yaw_in_frame_deg: rd((((F.az - b.face) / D + 540) % 360) - 180, 2) } : {})
        }))
      },
      null,
      1
    );
  };
  root.append(
    step(
      4,
      T("Hesapla", "Compute"),
      null,
      h(
        "div.bar",
        { style: "margin-top:0" },
        btn(T("Koordinatları bul", "Find the coordinates"), go, { go: true }),
        p.out
          ? btn("CSV", () => {
              const F = p.origin && p.axis ? I.localFrame(p.r.points, p.origin, p.axis) : null;
              saveFile(
                `${p.name || "kapali-alan"}.csv`,
                "name;e_m;n_m;h_m;sigma_mm;checked" +
                  (F ? ";x_m;y_m;z_m" : "") +
                  "\r\n" +
                  p.r.points
                    .map((q) => {
                      const l = F?.points.find((x) => x.name === q.name);
                      return [
                        q.name,
                        q.e.toFixed(4),
                        q.n.toFixed(4),
                        Number.isFinite(q.H) ? q.H.toFixed(4) : "",
                        Number.isFinite(q.sP) ? (q.sP * 1000).toFixed(1) : "0",
                        q.checked ? 1 : 0,
                        ...(l ? [l.x, l.y, l.z].map((v) => (Number.isFinite(v) ? v.toFixed(4) : "")) : [])
                      ].join(";");
                    })
                    .join("\r\n"),
                "text/csv"
              );
            })
          : null,
        p.out
          ? btn(T("Traktör yazılımı için JSON", "JSON for the tractor software"), () =>
              saveFile(`${p.name || "kapali-alan"}.json`, json(), "application/json")
            )
          : null
      ),
      { done: !!p.out }
    )
  );
  if (p.err) root.append(errNote(p.err));
  if (p.out) root.append(reportView(p.out));
  void note;
  void panel;
  void toast;
}
