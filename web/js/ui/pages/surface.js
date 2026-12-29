// Datum and height pages: coordinate conversion, transformations with common points, local geoid.
import {
  h,
  T,
  S,
  st,
  step,
  panel,
  btn,
  field,
  form,
  options,
  grid,
  reportView,
  coordForm,
  coordXyz,
  errNote,
  examples,
  saveFile
} from "../core.js";
import { M } from "../../core/msg.js";
import { Report, num } from "../../core/report.js";
import * as D from "../../core/datum.js";
import * as E from "../../core/geo.js";
import * as N from "../../core/reports-net.js";
import { geoidModel, compareMethods, geoidGrid } from "../../core/geoid.js";
import { guide, more } from "../guide.js";
const R2D = 180 / Math.PI,
  need = (ok, tr, en) => {
    if (!ok) throw { msg: M(tr, en) };
  },
  calc = (p, k, redraw, f) => async () => {
    p.err = null;
    try {
      p[k] = await f();
      S.jump = true;
    } catch (e) {
      p.err = e.msg ? e : { msg: M("Hesap yapılamadı: " + e.message, "The computation failed: " + e.message) };
      p[k] = null;
    }
    redraw();
  };
const FR = () => [
    ["TUREF", T("TUREF (ITRF96, 2005.0)", "TUREF (ITRF96, epoch 2005.0)")],
    ...D.FRAMES.filter((f) => f !== "ITRF96").map((f) => [f, f]),
    ["ITRF96", "ITRF96"]
  ],
  TB = [M("Bileşen", "Component"), { h: M("Değer", "Value"), a: "r" }];
const coordTable = (R, x, cap, Ell = E.ELL.GRS80) => {
  const g = E.ecef2geo(...x, Ell),
    z = E.tm3(g.lat, g.lon, Ell),
    u = E.utm(g.lat, g.lon, Ell);
  return R.table(
    TB,
    [
      ["X", num(x[0], 4, { u: "m" })],
      ["Y", num(x[1], 4, { u: "m" })],
      ["Z", num(x[2], 4, { u: "m" })],
      [M("Enlem", "Latitude"), E.dms(g.lat, 5)],
      [M("Boylam", "Longitude"), E.dms(g.lon, 5)],
      [M("Elipsoit yüksekliği h", "Ellipsoidal height h"), num(g.h, 4, { u: "m" })],
      [M(`TM${z.cm} sağa (Y)`, `TM${z.cm} easting`), num(z.e, 4, { u: "m" })],
      [M(`TM${z.cm} yukarı (X)`, `TM${z.cm} northing`), num(z.n, 4, { u: "m" })],
      [M(`${u.name} sağa`, `${u.name} easting`), num(u.e, 4, { u: "m" })],
      [M(`${u.name} yukarı`, `${u.name} northing`), num(u.n, 4, { u: "m" })]
    ],
    { caption: cap }
  );
};
const DATUM0 = () => ({
    tab: "pt",
    C: {},
    from: "ITRF2020",
    to: "TUREF",
    e0: new Date().getFullYear(),
    e1: new Date().getFullYear(),
    plate: "EURA",
    v: [],
    E: {},
    dir: "ed",
    H: { type: "helmert", rows: [{}, {}, {}, {}], nw: [{}], from: "ED50", to: "TUREF" }
  }),
  datum0 = (_, tab) => (S.page.datum = { ...DATUM0(), tab });
// the buttons of the page as it was drawn last: an example changes the tab, draws the page again and then presses one of them
const GO = {};
export function datum(root, redraw) {
  const p = st("datum", DATUM0);
  const go = GO,
    wipe = () => {
      const t = p.tab;
      delete S.page.datum;
      datum0(p, t);
      redraw();
    };
  root.append(
    guide("datum", {
      redraw,
      filled: p.ex,
      clear: wipe,
      ex: [
        [
          T("Örnekle göster: ISTA, bugünden 2005'e", "Show with an example: ISTA, from today to 2005"),
          () => {
            Object.assign(p, {
              tab: "pt",
              C: { kind: "xyz", x: 4208829.9159, y: 2334850.6575, z: 4171267.442 },
              from: "ITRF2020",
              to: "TUREF",
              e0: 2025.979,
              plate: "own",
              v: [-17.58, 14.99, 10.35],
              ex: true
            });
            redraw();
            go.pt();
          }
        ],
        [
          T("Eski paftadan TUREF'e, dört ortak nokta", "From an old map to TUREF, four common points"),
          async () => {
            const X = await examples();
            p.tab = "hel";
            p.H.rows = X.helmert.map(([name, e1, n1, e2, n2]) => ({ name, e1, n1, e2, n2 }));
            p.H.nw = X.helmertNew.map(([name, e, n]) => ({ name, e, n }));
            p.ex = true;
            redraw();
            go.hel();
          }
        ]
      ]
    }),
    panel(
      null,
      options(
        [
          [
            "pt",
            T("Tek nokta: ITRF, TUREF, TM, UTM", "One point: ITRF, TUREF, TM, UTM"),
            T("Parametreler IERS/IGN tanımlarından gelir.", "Parameters come from the IERS/IGN definitions.")
          ],
          [
            "hel",
            T("Ortak noktalarla dönüşüm", "Transformation with common points"),
            T(
              "Helmert (benzerlik) ya da afin; ED50 paftadan TUREF'e doğru yol budur.",
              "Helmert (similarity) or affine; the right way from ED50 maps to TUREF."
            )
          ],
          [
            "ed",
            T("ED50 ↔ WGS84, yaklaşık", "ED50 ↔ WGS84, approximate"),
            T("Harita okumak için, 2 metre dolayında.", "For reading maps, about 2 metres.")
          ]
        ],
        p.tab,
        (v) => {
          p.tab = v;
          p.err = null;
          redraw();
        }
      )
    )
  );
  if (p.tab === "pt") {
    const vel = p.plate === "own";
    root.append(
      panel(
        T("Elindeki koordinat", "The coordinate you have"),
        coordForm(p.C, (r) => r && redraw()),
        h("div", { style: "height:14px" }),
        form(
          field({
            label: T("Çerçevesi", "Its frame"),
            type: "select",
            value: p.from,
            opts: FR(),
            on: (v) => {
              p.from = v;
              redraw();
            }
          }),
          p.from === "TUREF"
            ? null
            : field({
                label: T("Epoğu (ondalık yıl)", "Its epoch (decimal year)"),
                type: "num",
                value: p.e0,
                on: (v) => (p.e0 = v)
              }),
          field({
            label: T("İstediğin çerçeve", "The frame you want"),
            type: "select",
            value: p.to,
            opts: FR(),
            on: (v) => {
              p.to = v;
              redraw();
            }
          }),
          p.to === "TUREF"
            ? null
            : field({
                label: T("İstediğin epok", "The epoch you want"),
                type: "num",
                value: p.e1,
                on: (v) => (p.e1 = v)
              }),
          field({
            label: T("Noktanın hızı", "Velocity of the point"),
            type: "select",
            value: p.plate,
            opts: [
              ["EURA", T("Avrasya levhası", "Eurasian plate")],
              ["ANAT", T("Anadolu levhası", "Anatolian plate")],
              ["own", T("Kendi hızım", "My own velocity")]
            ],
            on: (v) => {
              p.plate = v;
              redraw();
            }
          }),
          vel
            ? ["vX", "vY", "vZ"].map((k, i) =>
                field({ label: k, unit: T("mm/yıl", "mm/yr"), type: "num", value: p.v[i], on: (v) => (p.v[i] = v) })
              )
            : null
        ),
        h(
          "div.bar",
          btn(
            T("Dönüştür", "Convert"),
            (go.pt = calc(p, "out", redraw, () => {
              const x = coordXyz(p.C);
              need(x, "Koordinatı eksiksiz gir.", "Enter the complete coordinate.");
              const f0 = p.from === "TUREF" ? "ITRF96" : p.from,
                t0 = p.from === "TUREF" ? 2005 : p.e0,
                f1 = p.to === "TUREF" ? "ITRF96" : p.to,
                t1 = p.to === "TUREF" ? 2005 : p.e1;
              need(
                Number.isFinite(t0) && Number.isFinite(t1),
                "Epoğu ondalık yıl olarak yaz, örneğin 2025.98.",
                "Write the epoch as a decimal year, for example 2025.98."
              );
              need(
                !vel || p.v.filter(Number.isFinite).length === 3,
                "Hızın üç bileşenini gir.",
                "Enter the three components of the velocity."
              );
              const v0 = vel ? p.v.map((q) => q / 1000) : D.itrf(x, "ITRF2020", f0, t0, D.plateVelocity(x, p.plate)).v,
                a = D.shift(x, v0, t0, t1),
                b = D.itrf(a, f0, f1, t1, v0),
                g = E.ecef2geo(...x),
                L = E.enuMat(g.lat, g.lon),
                d1 = E.ecef2enu(
                  L,
                  a.map((q, i) => q - x[i])
                ),
                d2 = E.ecef2enu(
                  L,
                  b.x.map((q, i) => q - a[i])
                ),
                nm = (f, t) => (f === "ITRF96" && t === 2005 ? "TUREF" : `${f} @ ${(+t).toFixed(3)}`),
                R = new Report({
                  kind: "datum",
                  title: M("Koordinat dönüşümü", "Coordinate conversion"),
                  subtitle: `${nm(f0, t0)} → ${nm(f1, t1)}`
                });
              coordTable(R.h(M("Sonuç", "Result")), b.x, nm(f1, t1));
              R.table(
                [
                  M("Adım", "Step"),
                  { h: M("Doğu", "East"), u: "mm" },
                  { h: M("Kuzey", "North"), u: "mm" },
                  { h: M("Yukarı", "Up"), u: "mm" }
                ],
                [
                  [
                    M(
                      `Epok ${(+t0).toFixed(3)} → ${(+t1).toFixed(3)}, noktanın hızıyla`,
                      `Epoch ${(+t0).toFixed(3)} → ${(+t1).toFixed(3)} with the velocity`
                    ),
                    ...d1.map((q) => num(q * 1000, 1))
                  ],
                  [`${f0} → ${f1}`, ...d2.map((q) => num(q * 1000, 1))]
                ],
                { caption: M("Ne kadar değişti?", "How much did it change?") }
              );
              coordTable(R, x, M(`Girilen koordinat: ${nm(f0, t0)}`, `Coordinate entered: ${nm(f0, t0)}`));
              if (!vel && Math.abs(t1 - t0) > 0.5)
                R.note(
                  "warn",
                  M(
                    "Hız levha modelinden alındı; levha sınırlarında yılda bir santimetreye varan hata yapabilir.",
                    "The velocity comes from a plate model; near plate boundaries it may err by up to a centimetre per year."
                  )
                );
              return R;
            })),
            { go: true }
          )
        )
      )
    );
    if (p.err) root.append(errNote(p.err));
    if (p.out) root.append(reportView(p.out));
  } else if (p.tab === "ed") {
    root.append(
      panel(
        T("ED50 ↔ WGS84", "ED50 ↔ WGS84"),
        h(
          "p",
          T(
            "Türkiye için EPSG:1784 yedi parametresi kullanılır; doğruluğu yaklaşık 2 metredir. Arazi işinde kullanma: orada ortak noktalarla dönüşüm yap.",
            "Uses the seven parameters EPSG:1784 for Türkiye; good to about 2 metres. Not for survey work: there use common points."
          )
        ),
        options(
          [
            ["ed", "ED50 → WGS84"],
            ["wgs", "WGS84 → ED50"]
          ],
          p.dir,
          (v) => {
            p.dir = v;
            redraw();
          }
        ),
        h("div", { style: "height:14px" }),
        form(
          field({
            label: T("Dilim orta meridyeni (UTM 6°)", "Central meridian (UTM 6°)"),
            type: "num",
            unit: "°",
            value: p.E.cm,
            ph: "27",
            on: (v) => (p.E.cm = v)
          }),
          field({ label: T("Sağa (Y)", "Easting"), unit: "m", type: "num", value: p.E.e, on: (v) => (p.E.e = v) }),
          field({ label: T("Yukarı (X)", "Northing"), unit: "m", type: "num", value: p.E.n, on: (v) => (p.E.n = v) })
        ),
        h(
          "div.bar",
          btn(
            T("Dönüştür", "Convert"),
            calc(p, "ed", redraw, () => {
              const q = p.E;
              need(
                [q.cm, q.e, q.n].every(Number.isFinite),
                "Dilim, sağa ve yukarı değerlerini gir.",
                "Enter the zone, easting and northing."
              );
              const I = E.ELL.INT24,
                W = E.ELL.WGS84,
                a = E.tmInv(q.n, q.e, q.cm / R2D, p.dir === "ed" ? I : W, 0.9996, 500000, 0),
                g = p.dir === "ed" ? D.ed50ToWgs(a.lat, a.lon, 0) : D.wgsToEd50(a.lat, a.lon, 0),
                Q = p.dir === "ed" ? W : I,
                u = E.utm(g.lat, g.lon, Q),
                z = E.tm3(g.lat, g.lon, Q),
                R = new Report({
                  kind: "ed50",
                  title: p.dir === "ed" ? "ED50 → WGS84" : "WGS84 → ED50",
                  subtitle: M("EPSG:1784, yaklaşık 2 m", "EPSG:1784, about 2 m")
                });
              return R.table(TB, [
                [M("Enlem", "Latitude"), E.dms(g.lat, 3)],
                [M("Boylam", "Longitude"), E.dms(g.lon, 3)],
                [M(`${u.name} sağa`, `${u.name} easting`), num(u.e, 2, { u: "m" })],
                [M(`${u.name} yukarı`, `${u.name} northing`), num(u.n, 2, { u: "m" })],
                [M(`TM${z.cm} sağa`, `TM${z.cm} easting`), num(z.e, 2, { u: "m" })],
                [M(`TM${z.cm} yukarı`, `TM${z.cm} northing`), num(z.n, 2, { u: "m" })]
              ]).note(
                "warn",
                M(
                  "Bu değerler harita okumak içindir, aplikasyon ve kadastro için kullanılmaz.",
                  "These values are for reading maps, not for setting out or cadastre."
                )
              );
            }),
            { go: true }
          )
        )
      )
    );
    if (p.err) root.append(errNote(p.err));
    if (p.ed) root.append(reportView(p.ed));
  } else {
    const q = p.H,
      c = [
        { k: "off", h: T("Kullan", "Use"), type: "check", inv: true },
        { k: "name", h: T("Nokta", "Point") },
        { k: "e1", h: T("1. sistem Y", "System 1 easting"), type: "num" },
        { k: "n1", h: T("1. sistem X", "System 1 northing"), type: "num" },
        { k: "e2", h: T("2. sistem Y", "System 2 easting"), type: "num" },
        { k: "n2", h: T("2. sistem X", "System 2 northing"), type: "num" }
      ];
    root.append(
      step(
        1,
        T("Ortak noktalar", "Common points"),
        T(
          "İki sistemde de koordinatı bilinen noktalar. Yönetmelik en az dört nokta ister.",
          "Points known in both systems. The regulation asks for at least four."
        ),
        [
          grid({ cols: c, rows: q.rows }),
          h("div", { style: "height:14px" }),
          form(
            field({ label: T("1. sistemin adı", "Name of system 1"), value: q.from, on: (v) => (q.from = v) }),
            field({ label: T("2. sistemin adı", "Name of system 2"), value: q.to, on: (v) => (q.to = v) }),
            field({
              label: T("Yöntem", "Method"),
              type: "select",
              value: q.type,
              opts: [
                ["helmert", T("Benzerlik (Helmert), 4 parametre", "Similarity (Helmert), 4 parameters")],
                ["affine", T("Afin, 6 parametre", "Affine, 6 parameters")]
              ],
              on: (v) => (q.type = v)
            })
          )
        ],
        { done: q.rows.some((r) => Number.isFinite(r.e1)) }
      ),
      step(
        2,
        T("Dönüştürülecek noktalar", "Points to transform"),
        null,
        grid({
          cols: [
            { k: "name", h: T("Nokta", "Point") },
            { k: "e", h: T("1. sistem Y", "System 1 easting"), type: "num" },
            { k: "n", h: T("1. sistem X", "System 1 northing"), type: "num" }
          ],
          rows: q.nw
        }),
        { done: q.nw.some((r) => Number.isFinite(r.e)) }
      ),
      step(
        3,
        T("Hesapla", "Compute"),
        null,
        btn(
          T("Dönüşümü hesapla", "Compute the transformation"),
          (go.hel = calc(p, "hel", redraw, () => {
            const P = q.rows
                .filter((r) => [r.e1, r.n1, r.e2, r.n2].every(Number.isFinite))
                .map((r, i) => ({ ...r, name: r.name || String(i + 1) })),
              on = P.filter((r) => !r.off).length;
            need(
              on >= (q.type === "affine" ? 3 : 2),
              "Ortak nokta sayısı yetersiz.",
              "There are too few common points."
            );
            const r = q.type === "affine" ? D.affine2D(P) : D.helmert2D(P);
            if (r.max === undefined)
              r.max = Math.max(...r.rows.filter((x) => !x.off).map((x) => Math.max(Math.abs(x.vE), Math.abs(x.vN))));
            r.limits ||= { count: on >= 4, m0: r.m0 <= 0.09, max: r.max <= 0.14 };
            return N.helmertReport(r, {
              type: q.type,
              from: q.from,
              to: q.to,
              points: q.nw
                .filter((x) => Number.isFinite(x.e) && Number.isFinite(x.n))
                .map((x) => ({ name: x.name, ...r.apply(x.e, x.n) }))
            });
          })),
          { go: true }
        ),
        { done: !!p.hel }
      )
    );
    if (p.err) root.append(errNote(p.err));
    if (p.hel) root.append(reportView(p.hel));
  }
}
export function geoid(root, redraw) {
  const p = st("geoid", () => ({
      name: "",
      method: "poly",
      deg: 2,
      cmp: true,
      rows: Array.from({ length: 6 }, () => ({ use: "ctrl" })),
      nw: [{}]
    })),
    c = [
      { k: "name", h: T("Nokta", "Point") },
      {
        k: "use",
        h: T("Görev", "Role"),
        type: "select",
        opts: [
          ["ctrl", T("Dayanak", "Control")],
          ["test", "Test"],
          ["off", T("Kapalı", "Off")]
        ]
      },
      { k: "e", h: T("Sağa Y", "Easting"), u: "m", type: "num" },
      { k: "n", h: T("Yukarı X", "Northing"), u: "m", type: "num" },
      { k: "h", h: "h", u: "m", type: "num" },
      { k: "H", h: "H", u: "m", type: "num" }
    ];
  const ex = async () => {
      const X = await examples();
      p.rows = X.geoid.map(([name, e, n, hh, H, use]) => ({ name, e, n, h: hh, H, use }));
      p.nw = X.geoidNew.map(([name, e, n, hh]) => ({ name, e, n, h: hh }));
      p.name = "Ayazağa";
      p.ex = true;
      go();
    },
    go = calc(p, "out", redraw, () => {
      const P = p.rows
        .filter((r) => [r.e, r.n, r.h, r.H].every(Number.isFinite))
        .map((r, i) => ({ ...r, name: r.name || String(i + 1), use: r.use || "ctrl" }));
      need(
        P.filter((r) => r.use === "ctrl").length >= 3,
        "En az üç dayanak noktası gir.",
        "Enter at least three control points."
      );
      const r = geoidModel(P, { method: p.method, degree: p.deg });
      p.r = r;
      return N.geoidReport(r, {
        name: p.name,
        compare: p.cmp ? compareMethods(P, { degree: p.deg }) : null,
        points: p.nw
          .filter((x) => Number.isFinite(x.e) && Number.isFinite(x.n))
          .map((x) => ({ ...x, inside: r.inside(x.e, x.n) }))
      });
    });
  root.append(
    guide("geoid", {
      redraw,
      filled: p.ex,
      clear: () => {
        delete S.page.geoid;
        redraw();
      },
      ex: [[T("Örnekle göster: Ayazağa, 11 nokta", "Show with an example: Ayazağa, 11 points"), ex]]
    }),
    step(
      1,
      T("Hem h hem H bilinen noktalar", "Points with known h and H"),
      T(
        "Birkaçını “test” yap: yüzey onlardan habersiz kurulur ve onlarda sınanır.",
        "Mark a few as “test”: the surface is built without them and tested there."
      ),
      [grid({ cols: c, rows: p.rows, blank: () => ({ use: "ctrl" }) })],
      { done: p.rows.some((r) => Number.isFinite(r.H)) }
    ),
    step(
      2,
      T("H'si aranan noktalar", "Points whose H you need"),
      T("GNSS ile ölçtüğün yeni noktalar: yeri ve h.", "New points measured with GNSS: position and h."),
      grid({ cols: [c[0], c[2], c[3], c[4]], rows: p.nw }),
      { done: p.nw.some((r) => Number.isFinite(r.e)) }
    ),
    step(
      3,
      T("Hesapla", "Compute"),
      null,
      [
        h(
          "div.bar",
          { style: "margin:0" },
          btn(T("Geoidi kur", "Build the geoid"), go, { go: true }),
          p.out
            ? btn(T("Yüzeyi ızgara olarak indir (CSV)", "Download the surface as a grid (CSV)"), () => {
                const g = geoidGrid(p.r, { clip: true }),
                  L = ["e_m;n_m;N_m"];
                for (let j = 0; j < g.ny; j++)
                  for (let i = 0; i < g.nx; i++)
                    if (Number.isFinite(g.z[j * g.nx + i]))
                      L.push(
                        [
                          (g.e0 + i * g.step).toFixed(2),
                          (g.n0 + j * g.step).toFixed(2),
                          g.z[j * g.nx + i].toFixed(4)
                        ].join(";")
                      );
                saveFile(`geoit_${p.name || "yuzey"}.csv`, L.join("\r\n"), "text/csv");
              })
            : null
        ),
        more(
          T("Ayarlar", "Settings"),
          T(
            { poly: `polinom, derece ${p.deg}`, mq: "multikuadrik", krig: "kriging", idw: "ters uzaklık" }[p.method],
            { poly: `polynomial, degree ${p.deg}`, mq: "multiquadric", krig: "kriging", idw: "inverse distance" }[
              p.method
            ]
          ),
          options(
            [
              [
                "poly",
                T("Polinom", "Polynomial"),
                T("Küçük alan için, yönetmelikteki yöntem.", "For small areas; the method of the regulation.")
              ],
              [
                "mq",
                T("Multikuadrik", "Multiquadric"),
                T("Noktalardan aynen geçer.", "Passes exactly through the points.")
              ],
              [
                "krig",
                "Kriging",
                T("Uzaklıkla azalan ilişkiye dayanır.", "Based on correlation that falls with distance.")
              ],
              ["idw", T("Ters uzaklık", "Inverse distance"), T("En basit yöntem.", "The simplest method.")]
            ],
            p.method,
            (v) => {
              p.method = v;
              redraw();
            }
          ),
          h("div", { style: "height:14px" }),
          form(
            p.method === "poly"
              ? field({
                  label: T("En yüksek derece", "Highest degree"),
                  type: "select",
                  value: p.deg,
                  opts: [
                    [1, T("1 (düzlem)", "1 (plane)")],
                    [2, "2"],
                    [3, "3"]
                  ],
                  on: (v) => (p.deg = +v)
                })
              : null,
            field({ label: T("Bölgenin adı", "Name of the area"), value: p.name, on: (v) => (p.name = v) }),
            field({
              type: "check",
              label: T("Dört yöntemi karşılaştır", "Compare the four methods"),
              value: p.cmp,
              on: (v) => (p.cmp = v)
            })
          )
        )
      ],
      { done: !!p.out }
    )
  );
  if (p.err) root.append(errNote(p.err));
  if (p.out) root.append(reportView(p.out));
}
