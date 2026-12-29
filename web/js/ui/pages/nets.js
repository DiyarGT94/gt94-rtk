// Terrestrial and network pages: GNSS network, station adjustment, direction-distance network, traverse, levelling, basic problems.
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
  addPoint,
  errNote,
  examples,
  pick,
  toast,
  parseNum
} from "../core.js";
import { M } from "../../core/msg.js";
import * as A from "../../core/adjust.js";
import * as IN from "../../core/indoor.js";
import * as N from "../../core/reports-net.js";
import { Report, num } from "../../core/report.js";
import { netMap } from "../../core/draw.js";
import { run } from "../core.js";
import { guide, more, TOOLS, pic } from "../guide.js";
const G = Math.PI / 200,
  D = Math.PI / 180,
  CC = Math.PI / 2e6,
  ANG = () => [
    ["gon", T("grad (g)", "gon (g)")],
    ["deg", T("derece (°)", "degree (°)")],
    ["dms", T("derece dakika saniye", "degrees minutes seconds")]
  ];
const toRad = (v, u) => {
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
const showBox = (p) => (p.err ? errNote(p.err) : p.out ? reportView(p.out) : null),
  calc = (p, redraw, f) => async () => {
    p.err = null;
    try {
      p.out = await f();
      S.jump = true;
    } catch (e) {
      p.err = e.msg ? e : { msg: M("Hesap yapılamadı: " + e.message, "The computation failed: " + e.message) };
      p.out = null;
    }
    redraw();
  },
  need = (ok, tr, en) => {
    if (!ok) throw { msg: M(tr, en) };
  };
const conf = (p, redraw) =>
  field({
    label: T("Güven düzeyi", "Confidence level"),
    type: "select",
    value: p.alpha || 0.05,
    opts: [
      [0.05, "95 %"],
      [0.01, "99 %"],
      [0.001, "99.9 %"]
    ],
    on: (v) => (p.alpha = +v)
  });
// tables from a spreadsheet: the first sheet, first row skipped when it is text
const importTable = (cols, set) =>
  pick(
    async (fs) => {
      try {
        const r = await run("add", { files: [{ name: fs[0].name, buf: await fs[0].arrayBuffer() }] }),
          t = r.find((q) => q.kind === "table");
        need(t, "Dosyada tablo bulunamadı.", "No table was found in the file.");
        for (const f of r) await run("remove", { id: f.id });
        const rows = t.data.sheets[0].rows
          .filter((q) => q.some((c) => c !== null && c !== undefined && c !== ""))
          .filter((q, i) => i || q.slice(1).some((c) => typeof c === "number"));
        set(
          rows.map((q) =>
            Object.fromEntries(
              cols.map((c, i) => [
                c.k,
                c.type === "num" ? parseNum(q[i]) : q[i] === null || q[i] === undefined ? "" : String(q[i])
              ])
            )
          )
        );
      } catch (e) {
        toast(e.msg || e.message);
      }
    },
    { one: true, accept: ".xlsx,.csv,.txt,.tsv" }
  );
// the entry of the section: the person says what was measured
export function hub(root) {
  const t = TOOLS(),
    cards = (L) =>
      h(
        "div.tools",
        L.map((k) =>
          h(
            "a.tool",
            { href: "#" + k },
            h("div", { style: "padding:0", html: pic(k) }),
            h("div", h("b", t[k].t), h("span", t[k].q), h("p", t[k].lead))
          )
        )
      );
  root.append(
    head(
      T("Ne ölçtün?", "What did you measure?"),
      T(
        "Ölçüne en çok benzeyen resmi seç. Her sayfa nasıl ölçüldüğünü ve sayıların nereye yazıldığını anlatır; örnek düğmesiyle gerçek sayılarla dolar.",
        "Choose the picture closest to your measurement. Each page says how it is measured and where the numbers go, and fills itself with real numbers when you press the example button."
      )
    ),
    cards(["indoor", "plane", "traverse", "level", "gnssnet", "station", "basic"]),
    h(
      "h2.q",
      { style: "margin-top:34px" },
      T("Elindeki koordinatı mı çevireceksin?", "Do you want to convert a coordinate?")
    ),
    cards(["datum", "geoid"]),
    h("h2.q", { style: "margin-top:34px" }, T("Havayla mı ilgili?", "Is it about the air?")),
    cards(["vapour", "tropo"])
  );
}
// the example fills the tables and computes, so that inputs and result can be read side by side
const example = (fill, go) => async () => {
  await fill();
  go();
};
const wipe = (id, redraw) => () => {
  delete S.page[id];
  redraw();
};
export function gnssnet(root, redraw) {
  const p = st("gnssnet", () => ({
    pts: [{ fixed: true }, {}],
    vec: [{}],
    name: "",
    w: "cov",
    mm: 5,
    ppm: 1,
    cls: "C2"
  }));
  const pc = [
      { k: "name", h: T("Nokta", "Point") },
      { k: "fixed", h: T("Sabit", "Fixed"), type: "check" },
      { k: "x", h: "X", u: "m", type: "num" },
      { k: "y", h: "Y", u: "m", type: "num" },
      { k: "z", h: "Z", u: "m", type: "num" }
    ],
    vc = [
      { k: "off", h: T("Kullan", "Use"), type: "check", inv: true },
      { k: "id", h: T("Baz", "Baseline") },
      { k: "from", h: T("Başlangıç", "From") },
      { k: "to", h: T("Bitiş", "To") },
      { k: "dx", h: "ΔX", u: "m", type: "num" },
      { k: "dy", h: "ΔY", u: "m", type: "num" },
      { k: "dz", h: "ΔZ", u: "m", type: "num" },
      ...["XX", "XY", "YY", "XZ", "YZ", "ZZ"].map((q, i) => ({
        k: "q" + i,
        h: "Q" + q,
        u: "mm²",
        type: "num",
        f: (v) => String(+v.toPrecision(6))
      }))
    ],
    fromV = (v) => ({
      id: v.id,
      from: v.from,
      to: v.to,
      dx: v.dx,
      dy: v.dy,
      dz: v.dz,
      ...Object.fromEntries((v.cov || []).map((q, i) => ["q" + i, q * 1e6]))
    });
  const team = async (k) => {
      const X = (await examples()).gnss;
      p.pts = X.points.map((q) => ({ ...q }));
      p.vec = X[k].map(fromV);
      p.name = "Ayazağa";
      p.w = "cov";
      p.ex = true;
      p.out = p.err = null;
    },
    go = calc(p, redraw, () => {
      const pts = p.pts
          .filter((q) => q.name)
          .map((q) => ({
            name: q.name,
            fixed: !!q.fixed,
            ...(Number.isFinite(q.x) && Number.isFinite(q.y) && Number.isFinite(q.z) ? { x: q.x, y: q.y, z: q.z } : {})
          })),
        vec = p.vec
          .filter((v) => v.from && v.to && [v.dx, v.dy, v.dz].every(Number.isFinite))
          .map((v, i) => {
            const d = [v.dx, v.dy, v.dz],
              L = Math.hypot(...d),
              s = (p.mm + (p.ppm * L) / 1000) / 1000,
              q = [0, 1, 2, 3, 4, 5].map((j) => v["q" + j]);
            return {
              id: v.id || `B${i + 1}`,
              from: v.from,
              to: v.to,
              d,
              off: !!v.off,
              cov:
                (p.w ?? "cov") === "cov" && [0, 2, 5].every((j) => q[j] > 0)
                  ? q.map((c) => (c || 0) * 1e-6 * (p.k ?? 1) ** 2)
                  : [s * s, 0, s * s, 0, 0, s * s]
            };
          });
      need(vec.length, "En az bir baz vektörü gir.", "Enter at least one baseline.");
      for (const v of vec) for (const n of [v.from, v.to]) if (!pts.some((q) => q.name === n)) pts.push({ name: n });
      need(
        pts.some((q) => q.fixed && q.x !== undefined) || pts.every((q) => q.x !== undefined),
        "En az bir noktayı koordinatıyla birlikte sabit işaretle.",
        "Mark at least one point with its coordinate as fixed."
      );
      const r = A.gnssNetwork({ points: pts, vectors: vec }, { alpha: p.alpha || 0.05 });
      p.r = r;
      return N.gnssNetReport(r, {
        name: p.name,
        cls: p.cls,
        datum: p.dat,
        loops: A.vectorLoops(vec.filter((v) => !v.off))
      });
    }),
    hasQ = (v) => [0, 2, 5].every((j) => v["q" + j] > 0),
    used = p.vec.filter((v) => Number.isFinite(v.dx));
  root.append(
    guide("gnssnet", {
      redraw,
      filled: p.ex,
      clear: wipe("gnssnet", redraw),
      ex: [
        [T("Örnekle göster: İTÜ Ayazağa", "Show with an example: ITU Ayazağa"), example(() => team("tbc"), go)],
        [T("Aynı ağ, Leica bazları", "Same network, Leica baselines"), example(() => team("leica"), go)]
      ]
    }),
    step(
      1,
      T("Bilinen ve yeni noktalar", "Known and new points"),
      T(
        "Bilinen noktaları “sabit” işaretle ve koordinatını yaz. Yeni noktaların koordinatı boş kalır.",
        "Mark the known points as “fixed” and enter their coordinates. The coordinates of new points stay empty."
      ),
      [
        grid({ cols: pc, rows: p.pts }),
        h(
          "div.bar",
          S.points.length
            ? btn(
                T("Bulduğum noktaları ekle", "Add points I found"),
                () => {
                  for (const q of S.points)
                    if (!p.pts.some((r) => r.name === q.name))
                      p.pts.push({ name: q.name, x: q.x[0], y: q.x[1], z: q.x[2], fixed: true });
                  p.pts = p.pts.filter((q) => q.name);
                  redraw();
                },
                { sm: true }
              )
            : null
        )
      ],
      { done: p.pts.some((q) => q.fixed && Number.isFinite(q.x)) }
    ),
    step(
      2,
      T("Baz vektörleri", "Baselines"),
      T(
        "Her satır bir vektör: hangi noktadan hangisine, üç bileşeni. Projende çözdüklerini aşağıdaki düğme ekler.",
        "Each row is a vector: from which point to which, and its three components. The button below adds those you solved in your project."
      ),
      [
        grid({ cols: p.q ? vc : vc.slice(0, 7), rows: p.vec }),
        h(
          "div.bar",
          S.vectors.length
            ? btn(
                T(`Çözdüğüm ${S.vectors.length} bazı ekle`, `Add my ${S.vectors.length} solved baselines`),
                () => {
                  p.vec = p.vec
                    .filter((v) => v.from)
                    .concat(S.vectors.filter((v) => !p.vec.some((q) => q.id === v.id)).map(fromV));
                  redraw();
                },
                { sm: true }
              )
            : null,
          btn(
            T("Excel ya da CSV'den al", "Import from Excel or CSV"),
            () =>
              importTable(vc.slice(1), (r) => {
                p.vec = r;
                redraw();
              }),
            { sm: true }
          )
        )
      ],
      { done: p.vec.some((v) => Number.isFinite(v.dx)) }
    ),
    step(
      3,
      T("Dengele", "Adjust"),
      null,
      [
        h(
          "div.bar",
          { style: "margin-top:0" },
          btn(T("Ağı dengele", "Adjust the network"), go, { go: true }),
          p.out
            ? btn(T("Yeni noktaları listeme ekle", "Add the new points to my list"), () => {
                p.r.points
                  .filter((q) => !q.fixed)
                  .forEach((q) =>
                    addPoint({
                      name: q.name,
                      x: Array.from(q.X),
                      frame: "TUREF",
                      src: M(`Ağ: ${p.name}`, `Network: ${p.name}`),
                      s: [q.sE, q.sN, q.sU]
                    })
                  );
                toast({ tr: "Noktalar eklendi.", en: "Points added." });
              })
            : null
        ),
        more(
          T("Ayarlar", "Settings"),
          [
            (p.w ?? "cov") === "cov"
              ? used.length && used.every(hasQ)
                ? T("vektörlerin kendi doğruluğu", "the accuracy of the vectors themselves")
                : T(
                    `doğruluğu olmayan vektöre ${p.mm} mm + ${p.ppm} ppm`,
                    `${p.mm} mm + ${p.ppm} ppm for vectors without one`
                  )
              : `${p.mm} mm + ${p.ppm} ppm`,
            T(`güven %${100 - (p.alpha || 0.05) * 100}`, `${100 - (p.alpha || 0.05) * 100} % confidence`),
            p.cls
          ].join(", "),
          options(
            [
              [
                "cov",
                T("Yazılımın verdiği doğruluk", "Accuracy given by the software"),
                T(
                  "Kovaryansı olan her vektör kendi doğruluğuyla girer. Leica'nınkiler fazla iyimserdir, çarpan verebilirsin.",
                  "Every vector with a covariance enters with it. Those of Leica are too optimistic; you can give a factor."
                )
              ],
              [
                "rule",
                T("Alıcının katalog doğruluğu", "Accuracy of the receiver"),
                T("Bütün vektörlere a mm + b ppm.", "a mm + b ppm for all vectors.")
              ]
            ],
            p.w ?? "cov",
            (v) => {
              p.w = v;
              redraw();
            }
          ),
          h("div", { style: "height:14px" }),
          form(
            (p.w ?? "cov") === "cov"
              ? field({
                  label: T("Çarpan (standart sapma)", "Factor on the standard deviations"),
                  type: "num",
                  value: p.k ?? 1,
                  on: (v) => (p.k = v)
                })
              : null,
            field({ label: "a", unit: "mm", type: "num", value: p.mm, on: (v) => (p.mm = v) }),
            field({ label: "b", unit: "ppm", type: "num", value: p.ppm, on: (v) => (p.ppm = v) }),
            conf(p),
            field({
              label: T("BÖHHBÜY ağ sınıfı", "Class in the Turkish regulation"),
              type: "select",
              value: p.cls,
              opts: ["C1", "C2", "C3"].map((c) => [c, c]),
              on: (v) => (p.cls = v)
            }),
            field({ label: T("Ağın adı", "Name of the network"), value: p.name, on: (v) => (p.name = v) }),
            field({ label: T("Datum", "Datum"), value: p.dat ?? "TUREF (ITRF96, 2005.0)", on: (v) => (p.dat = v) }),
            field({
              type: "check",
              label: T("Kovaryans sütunlarını göster", "Show the covariance columns"),
              value: p.q,
              on: (v) => {
                p.q = v;
                redraw();
              }
            })
          )
        )
      ],
      { done: !!p.out }
    )
  );
  const b = showBox(p);
  if (b) root.append(b);
}
export function station(root, redraw) {
  const p = st("station", () => ({
    name: "",
    u: "gon",
    rows: Array.from({ length: 6 }, (_, i) => ({ set: String(1 + Math.floor(i / 3)) }))
  }));
  const cols = [
    { k: "set", h: T("Silsile", "Set") },
    { k: "to", h: T("Hedef", "Target") },
    { k: "a", h: T("I. durum", "Face I") },
    { k: "b", h: T("II. durum", "Face II") }
  ];
  const ex = async () => {
      const X = (await examples()).station;
      p.u = "gon";
      p.name = "S";
      p.rows = X.sets.flatMap((q, i) =>
        q.map((v, j) => ({ set: String(i + 1), to: X.targets[j], a: v[0].toFixed(4), b: v[1].toFixed(4) }))
      );
      p.ex = true;
      p.out = p.err = null;
    },
    go = calc(p, redraw, () => {
      const m = new Map();
      for (const q of p.rows)
        if (q.to && (q.a || q.b))
          (m.get(q.set) || m.set(q.set, []).get(q.set)).push({
            to: q.to,
            I: toRad(q.a, p.u),
            II: q.b ? toRad(q.b, p.u) : NaN
          });
      const sets = [...m.values()];
      need(
        sets.length > 1 && sets[0].length > 1,
        "En az iki silsile ve iki hedef gerekir.",
        "At least two sets and two targets are needed."
      );
      need(
        sets.every((q) => q.length === sets[0].length && q.every((o, i) => o.to === sets[0][i].to)),
        "Bütün silsilelerde aynı hedefler aynı sırada olmalı.",
        "All sets must hold the same targets in the same order."
      );
      return N.stationReport(A.stationAdjust(sets), { name: p.name });
    });
  root.append(
    guide("station", {
      redraw,
      filled: p.ex,
      clear: wipe("station", redraw),
      ex: [[T("Örnekle göster: ders föyü", "Show with an example: course sheet"), example(ex, go)]]
    }),
    step(
      1,
      T("Ölçü çizelgesi", "Observations"),
      T(
        "Her silsilede aynı hedefler aynı sırayla yazılır; ilk hedef başlangıç doğrultusudur.",
        "Write the same targets in the same order in every set; the first target is the zero direction."
      ),
      [
        form(
          field({
            label: T("Açı birimi", "Angle unit"),
            type: "select",
            value: p.u,
            opts: ANG(),
            on: (v) => (p.u = v)
          }),
          field({ label: T("Durulan nokta", "Station"), value: p.name, on: (v) => (p.name = v) })
        ),
        h("div", { style: "height:12px" }),
        grid({ cols, rows: p.rows, blank: () => ({ set: p.rows[p.rows.length - 1]?.set || "1" }) }),
        h(
          "div.bar",
          btn(
            T("Excel ya da CSV'den al", "Import from Excel or CSV"),
            () =>
              importTable(cols, (r) => {
                p.rows = r;
                redraw();
              }),
            { sm: true }
          )
        )
      ],
      { done: p.rows.some((q) => q.a) }
    ),
    step(2, T("Dengele", "Adjust"), null, btn(T("Hesapla", "Compute"), go, { go: true }), { done: !!p.out })
  );
  const b = showBox(p);
  if (b) root.append(b);
}
export function plane(root, redraw) {
  const p = st("plane", () => ({
    name: "",
    u: "gon",
    sd: 5,
    mm: 3,
    ppm: 2,
    free: false,
    pts: [{ fixed: true }, { fixed: true }, {}],
    obs: [{}, {}, {}]
  }));
  const pc = [
      { k: "name", h: T("Nokta", "Point") },
      { k: "fixed", h: T("Sabit", "Fixed"), type: "check" },
      { k: "e", h: T("Sağa Y", "Easting"), u: "m", type: "num" },
      { k: "n", h: T("Yukarı X", "Northing"), u: "m", type: "num" }
    ],
    oc = [
      { k: "off", h: T("Kullan", "Use"), type: "check", inv: true },
      {
        k: "type",
        h: T("Tür", "Type"),
        type: "select",
        opts: [
          ["dir", T("Doğrultu", "Direction")],
          ["dist", T("Kenar", "Distance")],
          ["ang", T("Açı", "Angle")],
          ["az", T("Açıklık açısı", "Azimuth")]
        ]
      },
      { k: "at", h: T("Duran", "At") },
      { k: "to", h: T("Bakılan", "To") },
      { k: "from", h: T("Açının ilk kolu", "First arm (angle)") },
      { k: "set", h: T("Silsile", "Set") },
      { k: "v", h: T("Ölçü (açı ya da m)", "Value (angle or m)") },
      { k: "s", h: "σ (cc / mm)", type: "num" }
    ],
    ex = async (k, nm) => {
      const X = (await examples())[k];
      p.pts = X.points.map((q) => ({ ...q }));
      p.obs = X.obs.map((o) => ({
        type: o[0],
        at: o[1],
        to: o[2],
        set: o[3],
        v: o[0] === "dist" ? o[4].toFixed(3) : o[4].toFixed(5)
      }));
      p.u = "gon";
      p.name = nm;
      p.sd = k === "plane" ? 5 : 3;
      p.ex = true;
      p.out = p.err = null;
    },
    go = calc(p, redraw, () => {
      const pts = p.pts
          .filter((q) => q.name)
          .map((q) => ({
            name: q.name,
            fixed: !!q.fixed && !p.free,
            ...(Number.isFinite(q.e) && Number.isFinite(q.n) ? { e: q.e, n: q.n } : {})
          })),
        obs = p.obs
          .filter((o) => o.at && o.to && String(o.v ?? "").trim() !== "" && !o.off)
          .map((o) => {
            const t = o.type || "dir",
              v = t === "dist" ? parseNum(o.v) : toRad(o.v, p.u);
            need(
              Number.isFinite(v),
              `Ölçü okunamadı: ${o.at}–${o.to}: ${o.v}`,
              `This value cannot be read: ${o.at}–${o.to}: ${o.v}`
            );
            return {
              type: t,
              at: o.at,
              to: o.to,
              ...(o.from ? { from: o.from } : {}),
              set: o.set || "1",
              v,
              sigma:
                Number.isFinite(o.s) && o.s > 0
                  ? t === "dist"
                    ? o.s / 1000
                    : o.s * CC
                  : t === "dist"
                    ? Math.hypot(p.mm, (p.ppm * v) / 1000) / 1000
                    : p.sd * CC
            };
          });
      need(obs.length, "En az bir ölçü gir.", "Enter at least one observation.");
      for (const o of obs) for (const n of [o.at, o.to]) if (!pts.some((q) => q.name === n)) pts.push({ name: n });
      const r = A.planeNetwork({ points: pts, obs }, { alpha: p.alpha || 0.05, ...(p.free ? { datum: "free" } : {}) });
      return N.planeReport(r, { name: p.name });
    });
  root.append(
    guide("plane", {
      redraw,
      filled: p.ex,
      clear: wipe("plane", redraw),
      ex: [
        [
          T("Örnekle göster: ders föyü", "Show with an example: course sheet"),
          example(() => ex("planeCourse", "49-52"), go)
        ],
        [T("Arazi ölçüsü: IŞIK noktası", "Field data: point IŞIK"), example(() => ex("plane", "IŞIK"), go)]
      ]
    }),
    step(
      1,
      T("Noktalar", "Points"),
      T(
        "Bilinen noktaları “sabit” işaretle ve koordinatını yaz. Yeni noktanın yalnız adını yaz.",
        "Mark the known points as “fixed” and enter their coordinates. For a new point its name is enough."
      ),
      [grid({ cols: pc, rows: p.pts })],
      { done: p.pts.some((q) => q.name) }
    ),
    step(
      2,
      T("Ölçüler", "Observations"),
      T(
        "Her bakış bir satır. Aynı duruşta, aynı turda okunan doğrultular aynı silsile numarasını taşır.",
        "Each sight is one row. Directions read in one round at one station carry the same set number."
      ),
      [
        grid({
          cols:
            p.all || p.obs.some((q) => q.type === "ang" || Number.isFinite(q.s))
              ? oc
              : oc.filter((c) => c.k !== "from" && c.k !== "s"),
          rows: p.obs,
          blank: () => ({
            type: "dir",
            at: p.obs[p.obs.length - 1]?.at || "",
            set: p.obs[p.obs.length - 1]?.set || "1"
          })
        }),
        h("div", { style: "height:14px" }),
        form(
          field({
            label: T("Açı birimi", "Angle unit"),
            type: "select",
            value: p.u,
            opts: ANG(),
            on: (v) => (p.u = v)
          })
        ),
        more(
          T("Ayarlar", "Settings"),
          T(
            `doğrultu ${p.sd} cc, uzunluk ${p.mm} mm + ${p.ppm} ppm, güven %${100 - (p.alpha || 0.05) * 100}`,
            `directions ${p.sd} cc, distances ${p.mm} mm + ${p.ppm} ppm, ${100 - (p.alpha || 0.05) * 100} % confidence`
          ),
          h(
            "p.txt",
            T(
              "Aletin kataloğunda yazan duyarlık. Bir satıra σ yazarsan o ölçü için o geçerli olur.",
              "The precision in the catalogue of the instrument. A σ in a row holds for that reading alone."
            )
          ),
          form(
            field({
              label: T("Doğrultu hatası", "Direction accuracy"),
              unit: "cc",
              type: "num",
              value: p.sd,
              on: (v) => (p.sd = v)
            }),
            field({
              label: T("Uzunluk hatası, sabit", "Distance accuracy, constant"),
              unit: "mm",
              type: "num",
              value: p.mm,
              on: (v) => (p.mm = v)
            }),
            field({
              label: T("Uzunluk hatası, km başına", "Distance accuracy, per km"),
              unit: "ppm",
              type: "num",
              value: p.ppm,
              on: (v) => (p.ppm = v)
            }),
            conf(p),
            field({ label: T("Hesabın adı", "Name"), value: p.name, on: (v) => (p.name = v) }),
            field({
              type: "check",
              label: T("Açı ve σ sütunlarını göster", "Show the columns for angles and σ"),
              value: p.all,
              on: (v) => {
                p.all = v;
                redraw();
              }
            }),
            field({
              type: "check",
              label: T("Serbest dengeleme: hiçbir nokta sabit değil", "Free adjustment: no point is held fixed"),
              value: p.free,
              on: (v) => (p.free = v)
            })
          )
        )
      ],
      { done: p.obs.some((q) => q.v) }
    ),
    step(
      3,
      T("Dengele", "Adjust"),
      null,
      h("div.bar", { style: "margin-top:0" }, btn(T("Ağı dengele", "Adjust the network"), go, { go: true })),
      { done: !!p.out }
    )
  );
  const b = showBox(p);
  if (b) root.append(b);
}
export function traverse(root, redraw) {
  const p = st("traverse", () => ({ u: "gon", A: {}, R: {}, B: {}, S: {}, closed: true, rows: [{}, {}, {}] }));
  const ex = async () => {
      const X = (await examples()).traverse;
      for (const k of "ARBS") p[k] = { ...X[k] };
      p.u = "gon";
      p.closed = true;
      p.rows = X.angles.map((a, i) => ({
        name: i === 0 ? X.A.name : i <= X.names.length ? X.names[i - 1] : X.B.name,
        a: a.toFixed(4),
        s: X.dists[i]
      }));
      p.ex = true;
      p.out = p.err = null;
    },
    go = calc(p, redraw, () => {
      const ok = (q) => q && Number.isFinite(q.e) && Number.isFinite(q.n);
      need(
        ok(p.A) && ok(p.R),
        "Başlangıç noktası ve bakılan nokta gerekli.",
        "The start point and its backsight are needed."
      );
      const R = p.rows.filter((q) => q.a || Number.isFinite(q.s)),
        ang = R.filter((q) => q.a).map((q) => toRad(q.a, p.u)),
        dst = R.map((q) => q.s).filter(Number.isFinite);
      need(ang.every(Number.isFinite), "Açılardan biri okunamadı.", "One of the angles cannot be read.");
      const cl = p.closed && ok(p.B),
        o = {
          A: { name: p.A.name || "A", e: p.A.e, n: p.A.n },
          R: { name: p.R.name || "R", e: p.R.e, n: p.R.n },
          B: cl ? { name: p.B.name || "B", e: p.B.e, n: p.B.n } : null,
          S: cl && ok(p.S) ? { name: p.S.name || "S", e: p.S.e, n: p.S.n } : null,
          angles: ang
        };
      need(
        !p.closed || (cl && o.S),
        "Bitiş noktası ve bakılan nokta gerekli; yoksa “bilinen noktada bitiyor” işaretini kaldır.",
        "The end point and its foresight are needed; otherwise clear “ends at a known point”."
      );
      need(
        ang.length === dst.length + (cl ? 1 : 0),
        "Açı ve kenar sayısı uyuşmuyor: kapalı güzergâhta açı sayısı kenar sayısından bir fazladır.",
        "The number of angles and sides does not match: a closed traverse has one more angle than sides."
      );
      const nm = R.slice(1).map((q, i) => q.name || String(i + 1));
      const t = A.traverse({
        A: o.A,
        tA: A.azimuth(o.R, o.A),
        B: o.B || undefined,
        tB: o.S ? A.azimuth(o.B, o.S) : undefined,
        angles: ang,
        dists: dst,
        names: nm.slice(0, cl ? dst.length - 1 : dst.length)
      });
      if (cl) t.points[t.points.length - 1].name = o.B.name;
      return N.traverseReport(t, o);
    });
  root.append(
    guide("traverse", {
      redraw,
      filled: p.ex,
      clear: wipe("traverse", redraw),
      ex: [[T("Örnekle göster", "Show with an example"), example(ex, go)]]
    }),
    step(
      1,
      T("Bağlantı noktaları", "Tie points"),
      T(
        "Dört nokta: yolun iki ucu ve uçlardan görünen birer bilinen nokta.",
        "Four points: both ends of the road, and one known point visible from each end."
      ),
      [
        grid({
          fixed: true,
          cols: [
            { k: "lab", h: T("Görevi", "Role"), type: "label" },
            { k: "name", h: T("Nokta", "Point") },
            { k: "e", h: T("Sağa Y", "Easting"), u: "m", type: "num" },
            { k: "n", h: T("Yukarı X", "Northing"), u: "m", type: "num" }
          ],
          rows: [
            ["A", T("Başlangıç", "Start")],
            ["R", T("Başlangıçta bakılan", "Seen from the start")],
            ...(p.closed
              ? [
                  ["B", T("Bitiş", "End")],
                  ["S", T("Bitişte bakılan", "Seen from the end")]
                ]
              : [])
          ].map(([k, lab]) => Object.assign(p[k], { lab }))
        }),
        field({
          type: "check",
          label: T("Yol bilinen bir noktada bitiyor", "The road ends at a known point"),
          value: p.closed,
          on: (v) => {
            p.closed = v;
            redraw();
          }
        })
      ],
      { done: Number.isFinite(p.A.e) }
    ),
    step(
      2,
      T("Kırılma açıları ve kenarlar", "Angles and sides"),
      T(
        "Açı, geri bakıştan ileri bakışa saat yönünde. Kenar, o noktadan bir sonrakine. Son noktanın kenarı boş kalır.",
        "The angle runs clockwise from the backsight to the foresight. The side leads from this point to the next one; the last point has no side."
      ),
      [
        form(
          field({ label: T("Açı birimi", "Angle unit"), type: "select", value: p.u, opts: ANG(), on: (v) => (p.u = v) })
        ),
        h("div", { style: "height:12px" }),
        grid({
          cols: [
            { k: "name", h: T("Nokta", "Point") },
            { k: "a", h: T("Kırılma açısı", "Angle") },
            { k: "s", h: T("Kenar", "Side"), u: "m", type: "num" }
          ],
          rows: p.rows
        })
      ],
      { done: p.rows.some((q) => q.s) }
    ),
    step(3, T("Hesapla", "Compute"), null, btn(T("Poligonu hesapla", "Compute the traverse"), go, { go: true }), {
      done: !!p.out
    })
  );
  const b = showBox(p);
  if (b) root.append(b);
}
export function level(root, redraw) {
  const p = st("level", () => ({ name: "", km: 3, lim: 15, pts: [{ fixed: true }, {}], obs: [{}, {}] }));
  const oc = [
    { k: "off", h: T("Kullan", "Use"), type: "check", inv: true },
    { k: "from", h: T("Başlangıç", "From") },
    { k: "to", h: T("Bitiş", "To") },
    { k: "dh", h: "Δh", u: "m", type: "num" },
    { k: "s", h: T("Uzunluk", "Length"), u: "km", type: "num" }
  ];
  const ex = async () => {
      const X = (await examples()).level;
      p.pts = X.points.map((q) => ({ ...q }));
      p.obs = X.obs.map((o) => ({ from: o[0], to: o[1], dh: o[2], s: o[3] }));
      p.name = T("örnek", "example");
      p.ex = true;
      p.out = p.err = null;
    },
    go = calc(p, redraw, () => {
      const obs = p.obs
        .filter((o) => o.from && o.to && Number.isFinite(o.dh) && !o.off)
        .map((o) => ({ from: o.from, to: o.to, dh: o.dh, s: o.s }));
      need(obs.length, "En az bir yükseklik farkı gir.", "Enter at least one height difference.");
      const pts = p.pts
        .filter((q) => q.name)
        .map((q) => ({
          name: q.name,
          H: Number.isFinite(q.H) ? q.H : undefined,
          fixed: !!q.fixed && Number.isFinite(q.H)
        }));
      need(
        pts.some((q) => q.fixed),
        "En az bir röperi yüksekliğiyle sabit işaretle.",
        "Mark at least one benchmark with its height as fixed."
      );
      for (const o of obs) for (const n of [o.from, o.to]) if (!pts.some((q) => q.name === n)) pts.push({ name: n });
      return N.levelReport(A.levelNetwork({ points: pts, obs }, { mmkm: p.km, alpha: p.alpha || 0.05 }), {
        name: p.name,
        loops: A.levelLoops(obs, p.lim),
        limit: p.lim
      });
    });
  root.append(
    guide("level", {
      redraw,
      filled: p.ex,
      clear: wipe("level", redraw),
      ex: [[T("Örnekle göster", "Show with an example"), example(ex, go)]]
    }),
    step(
      1,
      T("Röperler ve noktalar", "Benchmarks and points"),
      T(
        "Yüksekliği bilinen röperi “sabit” işaretle ve yüksekliğini yaz. Yeni noktanın yalnız adını yaz.",
        "Mark a benchmark of known height as “fixed” and enter its height. For a new point its name is enough."
      ),
      [
        grid({
          cols: [
            { k: "name", h: T("Nokta", "Point") },
            { k: "fixed", h: T("Sabit", "Fixed"), type: "check" },
            { k: "H", h: "H", u: "m", type: "num" }
          ],
          rows: p.pts
        })
      ],
      { done: p.pts.some((q) => q.fixed && Number.isFinite(q.H)) }
    ),
    step(
      2,
      T("Yükseklik farkları", "Height differences"),
      T(
        "Her satır iki nokta arasıdır: gidiş dönüş ortalaması ve yolun uzunluğu. Yokuş yukarı artı, aşağı eksi.",
        "Each row joins two points: the mean of both runs and the length of the line. Uphill plus, downhill minus."
      ),
      [
        grid({ cols: oc, rows: p.obs }),
        h(
          "div.bar",
          btn(
            T("Excel ya da CSV'den al", "Import from Excel or CSV"),
            () =>
              importTable(oc.slice(1), (r) => {
                p.obs = r;
                redraw();
              }),
            { sm: true }
          )
        ),
        more(
          T("Ayarlar", "Settings"),
          T(
            `1 km'de ${p.km} mm, sınır ${p.lim}√L mm, güven %${100 - (p.alpha || 0.05) * 100}`,
            `${p.km} mm per km, limit ${p.lim}√L mm, ${100 - (p.alpha || 0.05) * 100} % confidence`
          ),
          form(
            field({
              label: T("1 km'nin hatası", "Error of 1 km"),
              unit: "mm",
              type: "num",
              value: p.km,
              on: (v) => (p.km = v)
            }),
            field({
              label: T("Nivelman türü", "Kind of levelling"),
              type: "select",
              value: p.lim,
              opts: [
                [15, T("Ana nivelman, 15√L", "Main levelling, 15√L")],
                [18, T("Ara nivelman, 18√L", "Intermediate levelling, 18√L")]
              ],
              on: (v) => (p.lim = +v)
            }),
            conf(p),
            field({ label: T("Ağın adı", "Name of the network"), value: p.name, on: (v) => (p.name = v) })
          )
        )
      ],
      { done: p.obs.some((q) => Number.isFinite(q.dh)) }
    ),
    step(3, T("Dengele", "Adjust"), null, btn(T("Ağı dengele", "Adjust the network"), go, { go: true }), {
      done: !!p.out
    })
  );
  const b = showBox(p);
  if (b) root.append(b);
}
// example numbers of the small computations: points of the ITU Ayazağa network, angles in gon that fit them
const Q1 = { Ae: 417956.827, An: 4552442.247, Be: 418029.471, Bn: 4552217.951, Ce: 417866.834, Cn: 4552341.236 },
  SMALL = {
    inv: { Ae: Q1.Ae, An: Q1.An, Be: Q1.Be, Bn: Q1.Bn },
    pol: { Ae: Q1.Ae, An: Q1.An, t: "180.0601", s: 235.767 },
    fwd: { Ae: Q1.Ae, An: Q1.An, Be: Q1.Be, Bn: Q1.Bn, al: "66.2694", be: "58.7510" },
    res: { Ae: Q1.Be, An: Q1.Bn, Be: Q1.Ce, Bn: Q1.Cn, Ce: Q1.Ae, Cn: Q1.An, al: "52.0082", be: "28.3492" },
    arc: { Ae: Q1.Ae, An: Q1.An, Be: Q1.Be, Bn: Q1.Bn, ra: 180.5, rb: 210.25 },
    trig: { s: 182.436, z: "97.4130", i: 1.55, t: 1.7, HA: 113.319 },
    recip: { s: 182.436, zab: "97.4130", zba: "102.5877", ia: 1.55, tb: 1.55, ib: 1.62, ta: 1.62 },
    tower: { b: 25, z1: "78.4210", z2: "69.8500", i1: 1.55, i2: 1.6 },
    sine: { b: 120.45, al: "62.3150", be: "71.8420" },
    area: {
      txt: "1  417621.85  4552636.17\n2  417956.83  4552442.25\n3  418029.47  4552217.95\n4  417866.83  4552341.24"
    }
  };
export function basic(root, redraw) {
  const p = st("basic", () => ({ k: "inv", u: "gon", v: {} })),
    v = p.v,
    num1 = (k, l, u = "m") => field({ label: l, unit: u, type: "num", value: v[k], on: (q) => (v[k] = q) }),
    ang = (k, l) => field({ label: l, value: v[k] ?? "", on: (q) => (v[k] = q) }),
    Pt = (n) => [num1(n + "e", `${n} ${T("sağa Y", "easting")}`), num1(n + "n", `${n} ${T("yukarı X", "northing")}`)],
    pt = (n) => {
      need(
        Number.isFinite(v[n + "e"]) && Number.isFinite(v[n + "n"]),
        `${n} noktasının koordinatını gir.`,
        `Enter the coordinate of ${n}.`
      );
      return { name: n, e: v[n + "e"], n: v[n + "n"] };
    },
    an = (k, l) => {
      const a = toRad(v[k] ?? "", p.u);
      need(Number.isFinite(a), `${l} değerini gir.`, `Enter ${l}.`);
      return a;
    },
    g4 = (r) => num((((r / G) % 400) + 400) % 400, 5, { u: "g" });
  const K = {
    inv: [
      T("İki noktadan açıklık ve uzunluk", "Azimuth and distance of two points"),
      () => [Pt("A"), Pt("B")],
      (R) => {
        const a = pt("A"),
          b = pt("B");
        R.kv([
          [M("Açıklık (AB)", "Azimuth (AB)"), g4(A.azimuth(a, b))],
          [M("Açıklık (BA)", "Azimuth (BA)"), g4(A.azimuth(b, a))],
          [M("Uzunluk", "Distance"), num(A.dist2(a, b), 4, { u: "m" })]
        ]);
        return [[a, b], [["A", "B"]]];
      }
    ],
    pol: [
      T("Açıklık ve uzunlukla nokta", "Point from azimuth and distance"),
      () => [Pt("A"), ang("t", T("Açıklık açısı", "Azimuth")), num1("s", T("Uzunluk", "Distance"))],
      (R) => {
        const a = pt("A"),
          q = { name: "P", ...A.polar(a, an("t", T("açıklık", "the azimuth")), v.s) };
        need(Number.isFinite(q.e), "Uzunluğu gir.", "Enter the distance.");
        R.kv([
          [M("P sağa Y", "P easting"), num(q.e, 4, { u: "m" })],
          [M("P yukarı X", "P northing"), num(q.n, 4, { u: "m" })]
        ]);
        return [[a, q], [["A", "P"]]];
      }
    ],
    fwd: [
      T("Önden kestirme", "Forward intersection"),
      () => [
        Pt("A"),
        Pt("B"),
        ang("al", T("α: A'daki açı (AP'den AB'ye)", "α: angle at A (from AP to AB)")),
        ang("be", T("β: B'deki açı (BA'dan BP'ye)", "β: angle at B (from BA to BP)"))
      ],
      (R) => {
        const a = pt("A"),
          b = pt("B"),
          w = A.forwardCut(a, b, an("al", "α"), an("be", "β"));
        need(w, "Doğrultular kesişmiyor.", "The rays do not intersect.");
        const q = { name: "P", ...w };
        R.kv([
          [M("P sağa Y", "P easting"), num(q.e, 4, { u: "m" })],
          [M("P yukarı X", "P northing"), num(q.n, 4, { u: "m" })],
          [M("AP / BP", "AP / BP"), `${A.dist2(a, q).toFixed(4)} / ${A.dist2(b, q).toFixed(4)} m`]
        ]);
        return [
          [a, b, q],
          [
            ["A", "B"],
            ["A", "P"],
            ["B", "P"]
          ]
        ];
      }
    ],
    res: [
      T("Geriden kestirme", "Resection"),
      () => [
        Pt("A"),
        Pt("B"),
        Pt("C"),
        ang("al", T("α: APB açısı", "α: angle APB")),
        ang("be", T("β: BPC açısı", "β: angle BPC"))
      ],
      (R) => {
        const a = pt("A"),
          b = pt("B"),
          c = pt("C"),
          w = A.resection(a, b, c, an("al", "α"), an("be", "β"));
        need(
          w,
          "Çözüm yok: noktalar aynı çember üzerinde (tehlikeli daire) ya da açılar tutarsız.",
          "No solution: the points lie on one circle (danger circle) or the angles do not fit."
        );
        const q = { name: "P", e: w.e, n: w.n };
        R.kv([
          [M("P sağa Y", "P easting"), num(q.e, 4, { u: "m" })],
          [M("P yukarı X", "P northing"), num(q.n, 4, { u: "m" })]
        ]);
        return [
          [a, b, c, q],
          [
            ["P", "A"],
            ["P", "B"],
            ["P", "C"]
          ]
        ];
      }
    ],
    arc: [
      T("Uzunluklarla kestirme", "Intersection of two distances"),
      () => [Pt("A"), Pt("B"), num1("ra", "AP"), num1("rb", "BP")],
      (R) => {
        const a = pt("A"),
          b = pt("B"),
          w = A.arcCut(a, v.ra, b, v.rb);
        need(w && w.length, "Bu uzunluklarla çemberler kesişmiyor.", "The circles do not meet with these distances.");
        R.table(
          [M("Çözüm", "Solution"), { h: M("Sağa Y", "Easting"), u: "m" }, { h: M("Yukarı X", "Northing"), u: "m" }],
          w.map((q, i) => [`P${i + 1}`, num(q.e, 4), num(q.n, 4)])
        );
        return [
          [a, b, ...w.map((q, i) => ({ name: `P${i + 1}`, ...q }))],
          w.flatMap((_, i) => [
            ["A", `P${i + 1}`],
            ["B", `P${i + 1}`]
          ])
        ];
      }
    ],
    trig: [
      T("Trigonometrik yükseklik farkı", "Height difference by angle"),
      () => [
        num1("s", T("Eğik uzunluk S", "Slope distance S")),
        ang("z", T("Başucu açısı z", "Zenith angle z")),
        num1("i", T("Alet yüksekliği i", "Instrument height i")),
        num1("t", T("İşaret yüksekliği t", "Target height t")),
        num1("HA", T("A'nın yüksekliği (varsa)", "Height of A (if known)"))
      ],
      (R) => {
        need(v.s > 0, "Eğik uzunluğu gir.", "Enter the slope distance.");
        const q = IN.trigHeight({ s: v.s, z: an("z", "z"), i: v.i || 0, t: v.t || 0 });
        R.f("ΔH = S·cos z + i − t + (1 − k)·D² / 2R").kv([
          [M("Yatay uzunluk D", "Horizontal distance D"), num(q.d, 4, { u: "m" })],
          [M("Yükseklik farkı", "Height difference"), num(q.dh, 4, { u: "m" })],
          [M("Küresellik ve kırılma payı", "Curvature and refraction"), num(q.curve * 1000, 1, { u: "mm" })],
          Number.isFinite(v.HA) ? [M("B'nin yüksekliği", "Height of B"), num(v.HA + q.dh, 4, { u: "m" })] : null
        ]);
        return null;
      }
    ],
    recip: [
      T("Karşılıklı gözlemle yükseklik", "Height from reciprocal sights"),
      () => [
        num1("s", T("Eğik uzunluk S", "Slope distance S")),
        ang("zab", T("A'dan B'ye başucu açısı", "Zenith angle from A to B")),
        ang("zba", T("B'den A'ya başucu açısı", "Zenith angle from B to A")),
        num1("ia", T("A'da alet yüksekliği", "Instrument height at A")),
        num1("tb", T("B'de işaret yüksekliği", "Target height at B")),
        num1("ib", T("B'de alet yüksekliği", "Instrument height at B")),
        num1("ta", T("A'da işaret yüksekliği", "Target height at A"))
      ],
      (R) => {
        need(v.s > 0, "Eğik uzunluğu gir.", "Enter the slope distance.");
        const q = IN.reciprocal({
          s: v.s,
          zAB: an("zab", "z(AB)"),
          zBA: an("zba", "z(BA)"),
          iA: v.ia || 0,
          tB: v.tb || 0,
          iB: v.ib || 0,
          tA: v.ta || 0
        });
        R.f("ΔH = [S·(cos z(AB) − cos z(BA)) + (i(A) − t(B)) − (i(B) − t(A))] / 2")
          .kv([
            [M("Yükseklik farkı (AB)", "Height difference (AB)"), num(q.dh, 4, { u: "m" })],
            [M("Tek yönden: gidiş / dönüş", "One way: out / back"), `${q.dA.toFixed(4)} / ${q.dB.toFixed(4)} m`],
            [M("Gidiş dönüş kapanması", "Closure of out and back"), num(q.w * 1000, 1, { u: "mm" })]
          ])
          .p(
            M(
              "İki yönden bakınca küresellik ve kırılma birbirini götürür; bu yüzden uzun bakışlarda karşılıklı gözlem tek yönlü gözlemden iyidir.",
              "Looking both ways cancels curvature and refraction, which is why reciprocal sights are better over long distances."
            )
          );
        return null;
      }
    ],
    tower: [
      T("Ulaşılamayan noktanın yüksekliği", "Height of a point out of reach"),
      () => [
        num1("b", T("İki duruş arası (aynı doğrultuda)", "Distance of the two stations (in line)")),
        ang("z1", T("Uzak duruştan başucu açısı", "Zenith angle from the far station")),
        ang("z2", T("Yakın duruştan başucu açısı", "Zenith angle from the near station")),
        num1("i1", T("Uzak duruşta alet yüksekliği", "Instrument height, far")),
        num1("i2", T("Yakın duruşta alet yüksekliği", "Instrument height, near"))
      ],
      (R) => {
        need(v.b > 0, "Duruşlar arasındaki uzunluğu gir.", "Enter the distance between the stations.");
        const q = IN.tower({ b: v.b, z1: an("z1", "z₁"), z2: an("z2", "z₂"), i1: v.i1 || 0, i2: v.i2 || 0 });
        need(
          q && q.d2 > 0,
          "Bu açılarla çözüm yok: yakın duruştaki açı daha dik olmalı.",
          "No solution with these angles: the sight from the near station must be steeper."
        );
        R.f("D₂ = (b·cot z₁ + i₁ − i₂) / (cot z₂ − cot z₁) ,   H = D₂·cot z₂ + i₂")
          .kv([
            [M("Yakın duruştan yatay uzaklık", "Horizontal distance from the near station"), num(q.d2, 3, { u: "m" })],
            [M("Yerden yükseklik", "Height above ground"), num(q.H, 3, { u: "m" })]
          ])
          .p(
            M(
              "Duruşların zemini aynı yükseklikte kabul edilir; değilse aralarındaki kot farkını alet yüksekliğine kat.",
              "Both stations are assumed to stand at the same ground height; if not, add the difference to the instrument height."
            )
          );
        return null;
      }
    ],
    sine: [
      T("Ulaşılamayan kenar (sinüs teoremi)", "Side out of reach (sine rule)"),
      () => [
        num1("b", T("Ölçülen baz AB", "Measured base AB")),
        ang("al", T("α: A'daki açı", "α: angle at A")),
        ang("be", T("β: B'deki açı", "β: angle at B"))
      ],
      (R) => {
        need(v.b > 0, "Bazı gir.", "Enter the base.");
        const q = IN.sineRule({ b: v.b, al: an("al", "α"), be: an("be", "β") });
        need(q, "Açıların toplamı 200 graddan küçük olmalı.", "The angles must add up to less than 200 gon.");
        R.f("BP = AB·sin α / sin γ ,   AP = AB·sin β / sin γ ,   γ = 200g − α − β").kv([
          ["AP", num(q.c, 4, { u: "m" })],
          ["BP", num(q.a, 4, { u: "m" })],
          [M("P'deki açı γ", "Angle at P, γ"), g4(q.g)]
        ]);
        return null;
      }
    ],
    area: [
      T("Alan ve çevre", "Area and perimeter"),
      () =>
        field({
          wide: true,
          type: "area",
          rows: 6,
          label: T("Her satıra bir köşe: ad  Y  X", "One corner per line: name  easting  northing"),
          value: v.txt,
          on: (q) => (v.txt = q),
          ph: "1  417621.85  4552636.17\n2  417956.83  4552442.25\n3  418029.47  4552217.95"
        }),
      (R) => {
        const P = String(v.txt || "")
          .split("\n")
          .map((l) => l.trim().split(/[\s;]+/))
          .filter((q) => q.length >= 2)
          .map((q, i) => {
            const m = q.map(parseNum);
            return q.length > 2 ? { name: q[0], e: m[1], n: m[2] } : { name: String(i + 1), e: m[0], n: m[1] };
          })
          .filter((q) => Number.isFinite(q.e) && Number.isFinite(q.n));
        need(P.length > 2, "En az üç köşe gir.", "Enter at least three corners.");
        const F =
            P.reduce((s, q, i) => {
              const r = P[(i + 1) % P.length];
              return s + (q.e - P[0].e) * (r.n - P[0].n) - (r.e - P[0].e) * (q.n - P[0].n);
            }, 0) / 2,
          U = P.reduce((s, q, i) => s + A.dist2(q, P[(i + 1) % P.length]), 0);
        R.kv([
          [M("Alan", "Area"), num(Math.abs(F), 3, { u: "m²" })],
          [M("Alan", "Area"), num(Math.abs(F) / 1e4, 5, { u: "ha" })],
          [M("Çevre", "Perimeter"), num(U, 3, { u: "m" })]
        ]);
        return [P, P.map((q, i) => [q.name, P[(i + 1) % P.length].name])];
      }
    ]
  };
  const c = K[p.k];
  let go;
  root.append(
    guide("basic", { redraw, ex: [] }),
    panel(
      null,
      options(
        Object.entries(K).map(([k, q]) => [k, q[0]]),
        p.k,
        (k) => {
          p.k = k;
          p.out = p.err = null;
          redraw();
        }
      )
    ),
    panel(
      c[0],
      form(
        field({ label: T("Açı birimi", "Angle unit"), type: "select", value: p.u, opts: ANG(), on: (q) => (p.u = q) }),
        c[1]()
      ),
      h(
        "div.bar",
        btn(
          T("Hesapla", "Compute"),
          (go = calc(p, redraw, () => {
            const R = new Report({
              kind: "basic",
              title: M(
                ...{
                  inv: ["İki noktadan açıklık ve uzunluk", "Azimuth and distance of two points"],
                  pol: ["Açıklık ve uzunlukla nokta", "Point from azimuth and distance"],
                  fwd: ["Önden kestirme", "Forward intersection"],
                  res: ["Geriden kestirme", "Resection"],
                  arc: ["Uzunluklarla kestirme", "Intersection of two distances"],
                  trig: ["Trigonometrik yükseklik farkı", "Height difference by angle"],
                  recip: ["Karşılıklı gözlemle yükseklik", "Height from reciprocal sights"],
                  tower: ["Ulaşılamayan noktanın yüksekliği", "Height of a point out of reach"],
                  sine: ["Ulaşılamayan kenar (sinüs teoremi)", "Side out of reach (sine rule)"],
                  area: ["Alan ve çevre", "Area and perimeter"]
                }[p.k]
              ),
              subtitle: M("Temel ödev", "Basic problem")
            });
            const Q = c[2](R);
            if (!Q) return R;
            const [P, L] = Q;
            R.table(
              [M("Nokta", "Point"), { h: M("Sağa Y", "Easting"), u: "m" }, { h: M("Yukarı X", "Northing"), u: "m" }],
              P.map((q) => [q.name, num(q.e, 4), num(q.n, 4)])
            ).fig(
              () =>
                netMap({
                  h: 360,
                  points: P.map((q) => ({ ...q, fixed: /^[ABC]$/.test(q.name) && p.k !== "area" })),
                  lines: L.map(([a, b]) => ({ from: a, to: b }))
                }),
              M("Noktaların planı.", "Plan of the points.")
            );
            return R;
          })),
          { go: true }
        ),
        btn(T("Örnek sayıları yaz", "Fill in example numbers"), () => {
          p.v = { ...SMALL[p.k] };
          p.u = "gon";
          p.out = p.err = null;
          redraw();
        })
      )
    )
  );
  const b = showBox(p);
  if (b) root.append(b);
}
