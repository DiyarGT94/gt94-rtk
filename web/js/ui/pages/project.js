// My project: one question, the files it needs and the way to the answer, one step at a time.
import {
  h,
  T,
  ui,
  S,
  st,
  step as panelStep,
  panel,
  btn,
  link,
  field,
  form,
  options,
  fileBox,
  byKind,
  run,
  job,
  reportView,
  addPoint,
  addVector,
  coordForm,
  coordXyz,
  note,
  errNote,
  toast,
  saveFile,
  loadExample,
  listen,
  emit,
  clear,
  keepFiles,
  addFiles,
  tables,
  setTables,
  dayOf
} from "../core.js";
import { M } from "../../core/msg.js";
import { pppReport, relReport, qualityReport, epochReport, seriesReport } from "../../core/reports-gnss.js";
import { decimalYear, fmtGps } from "../../core/time.js";
import { ecef2geo, dms } from "../../core/geo.js";
import { codePoint } from "../codes.js";
import { STATIONS } from "../../core/products.js";
import { listProjects, saveProject, saveFiles, projectFiles, dropProject } from "../store.js";
import { sendReport } from "../mail.js";
import {
  obsList,
  productBox,
  windowForm,
  windowArgs,
  antennaForm,
  applyAntenna,
  near,
  SPEEDS,
  epochForm
} from "./gnss.js";
void panelStep;
// ---- the questions a project can answer
const IC = {
  ppp: "M12 21V11M12 11 6.500 21M12 11l5.500 10M5 8.500a7.500 7.500 0 0 1 14 0|o12,7.500,2.200",
  rel: "M4 20 7 12l3 8M14 20l3-8 3 8M7 9.500c3-3.500 7-3.500 10 0|o7,10,1.600|o17,10,1.600",
  rtk: "M4 17h3M17 17h3M9.500 17h5M5 14v-3l2-4h5l1.500 4H20v3|o8,17,2|o16,17,2|M9 4.500a5 5 0 0 1 7 0",
  epoch: "M7 4H4v16h3M17 4h3v16h-3M9 9h.01M12 9h.01M15 9h.01M9 15h.01M12 15h.01M15 15h.01"
};
const svg = (d) =>
  `<svg viewBox="0 0 24 24" aria-hidden="true">${d
    .split("|")
    .map((p) =>
      p[0] === "o"
        ? `<circle cx="${p.slice(1).split(",")[0]}" cy="${p.split(",")[1]}" r="${p.split(",")[2]}"/>`
        : `<path d="${p}"/>`
    )
    .join("")}</svg>`;
export const GOALS = {
  ppp: {
    t: M("Bir noktanın koordinatı", "The coordinate of one point"),
    d: M(
      "Alıcını noktaya kurdun, saatlerce kıpırdamadan ölçtü. CSRS-PPP ve AUSPOS'un yaptığı iş.",
      "Your receiver stood on the point for hours without moving. The job of CSRS-PPP and AUSPOS."
    ),
    n: M("Gereken: 1 ölçü dosyası", "Needed: 1 observation file")
  },
  rel: {
    t: M("Yeni nokta, iki alıcıyla", "A new point with two receivers"),
    d: M(
      "Biri bilinen noktada, öteki yeni noktada aynı anda durdu. Kısa sürede santimetre altı.",
      "One stood on a known point, the other on the new one, at the same time. Below a centimetre in a short time."
    ),
    n: M("Gereken: 2 ölçü dosyası", "Needed: 2 observation files")
  },
  rtk: {
    t: M("Hareketli iz (RTK)", "A moving track (RTK)"),
    d: M(
      "Sabit istasyon dururken traktör, drone ya da araç gezdi. Her an için ayrı konum.",
      "The base stood still while a tractor, drone or car moved. A position for every moment."
    ),
    n: M("Gereken: 2 ölçü dosyası", "Needed: 2 observation files")
  },
  epoch: {
    t: M("Ders hesabı, bütün matrislerle", "Course computation with all matrices"),
    d: M(
      "Birkaç epoktan elle hesabın aynısı: tasarım matrisi, ağırlıklar, düzeltmeler. Kendi çizelgeni denetle.",
      "The hand computation from a few epochs: design matrix, weights, corrections. Check your own sheet with it."
    ),
    n: M("Gereken: 1 ölçü dosyası ve yörünge", "Needed: 1 observation file and orbits")
  }
};
export const proj = () => st("proje", () => ({ id: "", name: "", goal: "", at: 0, skip: [] }));
const relState = () => st("rel", () => ({ mode: "static", w: {}, C: {}, src: "coord" })),
  pppState = () => st("ppp", () => ({ w: {}, a: {}, vel: { plate: "EURA" }, C: {}, parts: true })),
  epState = () =>
    st("epoch", () => ({ n: 4, gap: 15, start: "12:00:00", trop: "saas", mode: "if", sys: "G", orbit: "auto" }));

// ---- keeping the project in the browser
const light = (o) =>
  JSON.parse(
    JSON.stringify(o || {}, (k, v) =>
      ["out", "q", "needs", "err"].includes(k) ? undefined : typeof v === "number" && !Number.isFinite(v) ? null : v
    )
  );
export function keepProject() {
  const p = proj();
  if (!p.id) return;
  saveProject({
    id: p.id,
    name: p.name,
    goal: p.goal,
    at: p.at,
    skip: p.skip,
    created: p.created,
    sum: p.sum || null,
    state: { ppp: light(S.page.ppp), rel: light(S.page.rel), epoch: light(S.page.epoch) },
    tables: tables()
  });
}
keepFiles((files) => {
  /* the first file starts a project of its own, unless only a tool page is in use */
  const p = proj();
  if (!p.goal && location.hash !== "#proje") return;
  if (!p.id)
    Object.assign(p, { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), created: Date.now() });
  saveFiles(p.id, files).then(() => keepProject());
});
export async function newProject(goal = "") {
  await run("clear");
  S.files = [];
  S.bad = [];
  for (const k of ["proje", "ppp", "rel", "epoch"]) delete S.page[k];
  if (goal) Object.assign(proj(), { goal, at: 1 });
}
export async function openProject(q) {
  await newProject();
  const p = Object.assign(proj(), {
    id: q.id,
    name: q.name,
    goal: q.goal,
    at: q.at || 1,
    skip: q.skip || [],
    created: q.created,
    sum: q.sum
  });
  setTables(q.tables);
  for (const k of ["ppp", "rel", "epoch"]) if (q.state?.[k] && Object.keys(q.state[k]).length) S.page[k] = q.state[k];
  const F = await projectFiles(q.id);
  if (F.length) {
    S.quiet = true;
    await addFiles(F.map((f) => ({ name: f.name, buf: f.buf.slice(0) })));
    S.quiet = false;
    for (const f of S.files.filter((f) => p.skip.includes(f.name))) await run("remove", { id: f.id });
    if (p.skip.length) S.files = await run("list");
    /* the numbers of the files are new; find them again by name */
    const by = (n) => S.files.find((f) => f.name === n)?.id;
    for (const [k, L] of [
      ["ppp", ["obs"]],
      ["rel", ["base", "rover"]],
      ["epoch", ["obs"]]
    ]) {
      const s = S.page[k];
      if (s) for (const x of L) if (s[x + "Name"]) s[x] = by(s[x + "Name"]);
    }
  }
  location.hash = "proje";
  emit("files");
}
// the list of kept projects, for the start page and the first step
export function projectList(redraw, max = 6) {
  const box = h("div.projs");
  listProjects().then((L) => {
    const M0 = L.filter((q) => q.goal).slice(0, max);
    if (!M0.length) return;
    box.append(
      h("h2.q", T("Projelerin", "Your projects")),
      h(
        "div.cards",
        M0.map((q) =>
          h(
            "div.card",
            h("button.go", {
              type: "button",
              onclick: () => openProject(q),
              html: svg(IC[q.goal] || IC.ppp)
            }),
            h(
              "div",
              h("b", q.name || T(GOALS[q.goal].t)),
              h(
                "span",
                T(GOALS[q.goal].t) + ", " + new Date(q.changed).toLocaleDateString(ui.lang === "tr" ? "tr-TR" : "en-GB")
              ),
              q.sum ? h("span.res", T(q.sum)) : null
            ),
            h(
              "button.x",
              {
                type: "button",
                "aria-label": T("Projeyi sil", "Delete the project"),
                title: T("Projeyi sil", "Delete the project"),
                onclick: async (e) => {
                  const b = e.currentTarget;
                  if (!b.classList.contains("sure")) {
                    b.classList.add("sure");
                    b.textContent = T("Sil?", "Delete?");
                    setTimeout(() => {
                      b.classList.remove("sure");
                      b.textContent = "×";
                    }, 3000);
                    return;
                  }
                  await dropProject(q.id);
                  if (proj().id === q.id) proj().id = "";
                  redraw();
                }
              },
              "×"
            )
          )
        )
      )
    );
  });
  return box;
}
// ---- what the computation needs, which file does it, and why
const DOT = { file: "ok", model: "ok", weak: "warn", miss: "bad" },
  SAY = {
    file: M("dosyadan", "from a file"),
    model: M("program içinde", "built in"),
    weak: M("eksik ama hesap yapılır", "missing, but it works"),
    miss: M("gerekli", "needed")
  };
function needsBox(p, f, base, goal, redraw) {
  const key = [goal, f.id, base?.id, ...S.files.map((q) => q.id), f.ant].join(),
    box = h("div");
  if (p.needs?.key !== key) {
    run("needs", { obs: f.id, base: base?.id, goal: goal === "ppp" ? "ppp" : "rel" }).then(
      (r) => {
        p.needs = { key, r };
        redraw();
      },
      (e) => clear(box).append(errNote(e))
    );
    box.append(h("p.mut", T("Dosyalar eşleştiriliyor…", "Matching the files…")));
    return { box, miss: true };
  }
  const r = p.needs.r,
    row = (t, src, ok, why, extra) =>
      h(
        "div.need",
        h("i.dot." + DOT[ok], { title: T(SAY[ok]) }),
        h("div", h("b", T(t)), h("span", T(src)), h("small", T(why)), extra || null)
      );
  box.append(
    h(
      "div.needs",
      row(
        M("Gözlem", "Observations"),
        r.file,
        "file",
        M(
          "Alıcının kaydettiği kod ve faz ölçüleri: senin dosyan.",
          "Code and phase recorded by the receiver: your file."
        )
      ),
      base
        ? row(
            M("Sabit istasyonun gözlemi", "Observations of the base"),
            r.base,
            "file",
            M(
              "Aynı saatlerde ölçen ikinci alıcı; ortak hatalar farkta yok olur.",
              "The second receiver at the same hours; the common errors cancel in the difference."
            )
          )
        : null,
      r.roles.map((q) => row(q.t, q.src, q.ok, q.why))
    )
  );
  return { box, miss: r.roles.some((q) => q.ok === "miss"), roles: r.roles, t0: r.t0, t1: r.t1 };
}
const checksBox = (L) =>
  h(
    "div.needs",
    L.map((q) => h("div.need", h("i.dot." + q.ok), h("div", h("b", T(q.t)), h("span", T(q.v)), h("small", T(q.why)))))
  );
// the point that came out: coordinate, precision, code
function pointCard(p) {
  const g = ecef2geo(...p.x),
    copy = (t) =>
      navigator.clipboard?.writeText(t).then(
        () => toast({ tr: "Kopyalandı.", en: "Copied." }),
        () => {}
      );
  return h(
    "section.panel.point",
    h(
      "div.row",
      { style: "justify-content:space-between;align-items:flex-start" },
      h("div", h("h2", p.name), h("span.mut", `${p.frame}${p.frame === "TUREF" ? " (ITRF96, 2005.0)" : ""}`)),
      h(
        "div.code",
        h("span.mut", T("Nokta kodu", "Point code")),
        h("button", { type: "button", title: T("Kopyala", "Copy"), onclick: () => copy(p.id) }, p.id)
      )
    ),
    h(
      "div.kv",
      [
        [T("Enlem", "Latitude"), dms(g.lat, 5)],
        [T("Boylam", "Longitude"), dms(g.lon, 5)],
        [T("Elipsoit yüksekliği", "Ellipsoidal height"), `${g.h.toFixed(4)} m`],
        ["X", `${p.x[0].toFixed(4)} m`],
        ["Y", `${p.x[1].toFixed(4)} m`],
        ["Z", `${p.x[2].toFixed(4)} m`]
      ].map((q) => h("div", h("dt", q[0]), h("dd", q[1])))
    ),
    h(
      "p.txt",
      { style: "margin:12px 0 0" },
      T(
        "Bu kodu “Saha” bölümünde ya da telefonda sabit istasyona yaz: koordinat, datum, doğruluk ve anten yüksekliği kendiliğinden gelir; istasyon ölçerken kendini bu koordinatla karşılaştırır.",
        "Enter this code under “Field” or on the phone when you set up the base: coordinate, datum, precision and antenna height come by themselves, and while the base measures it compares itself with this coordinate."
      )
    ),
    h(
      "details",
      h("summary", T("İnternetsiz uzun kod", "Long code that needs no connection")),
      h("button.long", { type: "button", title: T("Kopyala", "Copy"), onclick: () => copy(p.code) }, p.code)
    )
  );
}
const NEXT = (kind, p) => [
  [
    "saha",
    T("Sabit istasyon yap", "Make it a base"),
    T("RTK için bu noktaya alıcı kur.", "Set up a receiver here for RTK."),
    () => (S.baseCode = p?.id)
  ],
  [
    "gnssnet",
    T("Ağa ekle", "Add to a network"),
    T("Öteki noktalarla birlikte dengele.", "Adjust it together with other points.")
  ],
  [
    "indoor",
    T("Kapalı alana taşı", "Carry it indoors"),
    T("Uydu görmeyen yere ölçüyle geç.", "Continue by measuring where satellites cannot be seen.")
  ],
  ["datum", T("Başka sisteme çevir", "Convert it"), T("ED50, TM, UTM, eski paftalar.", "ED50, TM, UTM, old maps.")],
  ...(kind === "ppp" && S.page.ppp?.out?.r.pwv
    ? [
        [
          "vapour",
          T("Su buharını hesapla", "Compute the water vapour"),
          T("Aynı ölçüden yağış göstergesi.", "A rain indicator from the same data.")
        ]
      ]
    : [])
];
function outputs(R, p, kind) {
  return [
    p ? pointCard(p) : null,
    panel(
      T("Çıktıyı al", "Take the output"),
      h(
        "p",
        T(
          "PDF, CSRS ve AUSPOS raporu gibi sayfalar hâlindedir: sonuç, denetim, grafikler, uydular. Excel'de her grafiğin sayıları ve kendi grafiği ayrı sayfadadır.",
          "The PDF comes in pages like the reports of CSRS and AUSPOS: result, checks, charts, satellites. In the Excel file every chart has its own sheet with its numbers."
        )
      ),
      reportView.bar(R, { mail: () => sendReport(R) })
    ),
    p
      ? panel(
          T("Bu noktayla ne yapacaksın?", "What will you do with this point?"),
          h(
            "div.opts",
            NEXT(kind, p).map(([id, t, d, f]) =>
              h("a.opt", { href: "#" + id, onclick: () => f?.() }, h("b", t), h("span", d))
            )
          )
        )
      : null,
    reportView(R, { bare: true })
  ];
}
// ---- the coordinate of the base: typed, chosen from the list, or by its code
function basePart(p, B, redraw) {
  const P = S.points.map((q, i) => [String(i), `${q.name} (${q.id || q.frame || ""})`]);
  return [
    options(
      [
        [
          "code",
          T("Nokta kodunu yazacağım", "I will enter the point code"),
          T("Daha önce çözdüğün noktanın kodu.", "The code of a point you solved before.")
        ],
        [
          "coord",
          T("Koordinatını yazacağım", "I will enter the coordinate"),
          T("TUTGA, TUSAGA-Aktif ya da başka bir kaynak.", "From TUTGA, TUSAGA-Aktif or another source.")
        ],
        ...(P.length
          ? [
              [
                "list",
                T("Listemden seçeceğim", "I will choose from my list"),
                T("Bu tarayıcıda çözdüklerin.", "Points solved in this browser.")
              ]
            ]
          : []),
        [
          "none",
          T("Bilmiyorum", "I do not know it"),
          T(
            "Vektör doğru çıkar, mutlak yer metre kayabilir.",
            "The vector will be right, the place may be off by metres."
          )
        ]
      ],
      p.src,
      (v) => {
        p.src = v;
        redraw();
      }
    ),
    h("div", { style: "height:14px" }),
    p.src === "code"
      ? h(
          "div",
          form(
            field({
              label: T("Nokta kodu", "Point code"),
              value: p.code || "",
              ph: "Q14-8K0",
              wide: true,
              on: (v) => {
                p.code = v.trim();
                redraw();
              },
              help: T(
                "6 karakterlik kısa kod ya da 30 karakterlik uzun kod.",
                "The short code of 6 or the long code of 30 characters."
              )
            })
          ),
          (() => {
            const q = codePoint(p.code);
            return q === null
              ? null
              : q.msg
                ? note("bad", q.msg)
                : note(
                    "ok",
                    M(
                      `${q.name ? q.name + ": " : ""}${dms(q.geo.lat, 4)}, ${dms(q.geo.lon, 4)}, ${q.geo.h.toFixed(3)} m, ${q.frame}`,
                      `${q.name ? q.name + ": " : ""}${dms(q.geo.lat, 4)}, ${dms(q.geo.lon, 4)}, ${q.geo.h.toFixed(3)} m, ${q.frame}`
                    )
                  );
          })()
        )
      : p.src === "coord"
        ? [
            coordForm(p.C, (r) => r && redraw()),
            h(
              "div.bar",
              byKind("ssc").length
                ? btn(
                    T("ITRF listesinden al", "Take from the ITRF listing"),
                    async () => {
                      const q = await run("itrf", { id: B.marker, x: B.pos, t: (B.t0 + B.t1) / 2 });
                      if (!q)
                        return toast({
                          tr: "Bu istasyon yüklü ITRF listesinde yok.",
                          en: "This station is not in the loaded ITRF listing."
                        });
                      p.C = { kind: "xyz", x: q.x[0], y: q.x[1], z: q.x[2] };
                      p.fr = "ITRF2020";
                      redraw();
                    },
                    { sm: true }
                  )
                : null,
              btn(
                T("ISTA'nın TUREF koordinatı", "TUREF coordinate of ISTA"),
                () => {
                  p.C = { kind: "xyz", x: 4208830.3219, y: 2334850.3126, z: 4171267.2233 };
                  p.fr = "TUREF";
                  redraw();
                },
                { sm: true }
              )
            ),
            h("div", { style: "height:12px" }),
            form(
              field({
                label: T("Bu koordinatın datumu", "Datum of this coordinate"),
                type: "select",
                value: p.fr || "TUREF",
                opts: [
                  ["TUREF", T("TUREF (ITRF96, 2005.0)", "TUREF (ITRF96, 2005.0)")],
                  ["ITRF2020", T("ITRF2020, ölçü günü (PPP sonucu)", "ITRF2020, day of observation (PPP result)")],
                  [" ", T("Bilmiyorum", "I do not know")]
                ],
                on: (v) => (p.fr = v),
                help: T("Yeni nokta da aynı datumda çıkar.", "The new point comes out in the same datum.")
              })
            )
          ]
        : p.src === "list"
          ? form(
              field({ label: T("Nokta", "Point"), type: "select", value: p.pt || "0", opts: P, on: (v) => (p.pt = v) })
            )
          : null
  ];
}
const geoDeg = (x) => ecef2geo(...x);
const baseXyz = (p) => {
  if (p.src === "code") {
    const q = codePoint(p.code);
    return q && !q.msg ? { x: q.x, frame: q.frame } : null;
  }
  if (p.src === "coord") {
    const x = coordXyz(p.C);
    return x ? { x, frame: (p.fr || "TUREF").trim() } : null;
  }
  if (p.src === "list") {
    const q = S.points[+(p.pt || 0)];
    return q ? { x: q.x, frame: q.frame } : null;
  }
  return { x: null, frame: "" };
};
// ---- the checks of a baseline or a track
function relChecks(r) {
  const L = [],
    add = (t, v, ok, why) => L.push({ t, v, ok, why }),
    h1 = (r.t1 - r.t0) / 3600,
    km = r.len / 1000,
    s = [0, 4, 8].map((i) => Math.sqrt(r.Qenu[i]) * 1000);
  if (r.mode === "static")
    add(
      M("Tamsayı belirsizlik", "Integer ambiguities"),
      r.fixed ? M(`sabit, oran ${r.ratio?.toFixed(1)}`, `fixed, ratio ${r.ratio?.toFixed(1)}`) : M("yüzer", "float"),
      r.fixed ? "ok" : r.phone ? "warn" : "bad",
      r.fixed
        ? M(
            "Dalga sayıları tam bulundu; vektör santimetre altında.",
            "The whole waves were found; the vector is below a centimetre."
          )
        : M(
            "Tam dalga sayısı bulunamadı: daha uzun ölç ya da istasyona yaklaş.",
            "The whole number of waves was not found: measure longer or closer to the base."
          )
    );
  else
    add(
      M("Sabit çözüm oranı", "Share of fixed positions"),
      M(`%${(r.fixRate * 100).toFixed(1)}`, `${(r.fixRate * 100).toFixed(1)} %`),
      r.fixRate > 0.9 ? "ok" : r.fixRate > 0.5 ? "warn" : r.phone ? "warn" : "bad",
      r.fixRate > 0.9
        ? M("İzin neredeyse tamamı santimetre düzeyinde.", "Almost the whole track is at the centimetre level.")
        : M(
            "Yüzer yerlerde konum desimetrelerce oynar; ağaç ve yapı altını kontrol et.",
            "Where it floats the position moves by decimetres; look at trees and buildings."
          )
    );
  add(
    M("Ortak süre", "Common time"),
    M(`${h1.toFixed(2)} saat`, `${h1.toFixed(2)} hours`),
    r.mode !== "static" || h1 >= 0.5 ? "ok" : h1 >= 0.2 ? "warn" : "bad",
    M(
      "10 km'ye kadar 20–30 dakika, 20 km'ye kadar 1 saat iyi bir alt sınırdır.",
      "Up to 10 km 20–30 minutes, up to 20 km one hour is a good minimum."
    )
  );
  add(
    M("Baz uzunluğu", "Length of the baseline"),
    `${km.toFixed(2)} km`,
    km < 20 ? "ok" : km < 60 ? "warn" : "bad",
    km < 20
      ? M("İki uçta atmosfer neredeyse aynı.", "The atmosphere is almost the same at both ends.")
      : M(
          "Uzun bazda atmosfer farkı büyür; tek nokta (PPP) daha güvenlidir.",
          "On a long line the atmosphere differs; a single point (PPP) is safer."
        )
  );
  add(
    M("Sabit noktanın koordinatı", "Coordinate of the base"),
    r.baseGiven ? M("verildi", "given") : M("kod ölçüsünden, metre düzeyinde", "from the code, at the metre level"),
    r.baseGiven ? "ok" : "warn",
    r.baseGiven
      ? M("Yeni nokta bu koordinatın datumunda.", "The new point is in the datum of this coordinate.")
      : M(
          "Vektör doğru, ama bütün noktalar birlikte metrelerce kaymış olabilir.",
          "The vector is right, but all points together may be shifted by metres."
        )
  );
  if (r.mode === "static")
    add(
      M("Tahmini σ", "Estimated σ"),
      `${s[0].toFixed(1)} / ${s[1].toFixed(1)} / ${s[2].toFixed(1)} mm`,
      s[2] < 15 ? "ok" : s[2] < 60 ? "warn" : "bad",
      M("Doğu, kuzey, yukarı.", "East, north, up.")
    );
  return L;
}
// ---- the ways of the four goals, each a list of steps
function wayPpp(redraw) {
  const p = pppState(),
    L = byKind("obs");
  let f = L.find((q) => q.id === +p.obs) || L[0];
  if (f && p.obs !== f.id) {
    if (p.obsName !== f.name) Object.assign(p, { a: {}, w: {}, out: null });
    p.obs = f.id;
    p.obsName = f.name;
  }
  const N = f ? needsBox(p, f, null, "ppp", redraw) : null,
    go = h("div");
  const view = async () => {
    /* the report is made again when the comparison or the velocity changes; the solution stays */
    const { r } = p.out,
      own = p.vel.plate === "own" && p.vel.v && p.vel.v.every(Number.isFinite),
      it = await run("itrf", { id: p.a.name || f.marker, x: r.x, t: r.tMean }),
      cmp = near(
        byKind("result").flatMap((q) => q.data),
        r.x
      ).concat(
        coordXyz(p.C) ? [{ source: T("AUSPOS ya da elle girilen", "AUSPOS or typed"), x: coordXyz(p.C) }] : [],
        it
          ? [
              {
                source: M(
                  `ITRF listesi (${it.frame}), ${it.year.toFixed(2)}`,
                  `ITRF listing (${it.frame}), ${it.year.toFixed(2)}`
                ),
                x: it.x,
                list: true
              }
            ]
          : []
      ),
      R = pppReport(r, {
        name: p.a.name,
        compare: cmp,
        vel: own
          ? { v: p.vel.v.map((q) => q / 1000), src: p.vel.src || M("Sen girdin", "Entered by you") }
          : { plate: p.vel.plate }
      }),
      e = R.turef,
      s = r.Qenu.filter((_, i) => i % 4 === 0).map(Math.sqrt);
    p.out.R = R;
    p.out.point = addPoint({
      name: p.a.name || r.marker || "P1",
      x: Array.from(e.x),
      frame: "TUREF",
      year: 2005,
      src: M("PPP, TUREF 2005.0", "PPP, TUREF 2005.0"),
      itrf: r.x,
      t: r.tMean,
      s,
      ant: r.dHEN[0]
    });
    proj().sum = M(
      `${p.out.point.id}, ±${(R.checks.s95[0] * 1000).toFixed(0)} mm`,
      `${p.out.point.id}, ±${(R.checks.s95[0] * 1000).toFixed(0)} mm`
    );
    if (!proj().name) proj().name = `${p.a.name || r.marker || "P1"}, ${dayOf(r.t0)}`;
    keepProject();
  };
  const compute = async () => {
    p.err = null;
    try {
      const a = windowArgs(p.w, f);
      await applyAntenna(f, p.a);
      const { r, s } = await job(go, M("Hesaplanıyor", "Computing"), (cb) =>
        run("ppp", { obs: f.id, ...a, parts: p.parts && f.t1 - f.t0 > 14000 ? 4 : 0 }, cb)
      );
      p.out = { r, s };
      await view();
      proj().at++;
      redraw(true);
    } catch (e) {
      if (!go.childNodes.length) go.append(errNote(e));
    }
  };
  return [
    {
      t: T("Ölçü", "Data"),
      h: T("Ölçünü getir", "Bring your observations"),
      why: T(
        "Alıcının dosyasını bırak. O güne ait başka dosyaların varsa (yörünge, saat, hava, CSRS sonucu) hepsini birlikte bırakabilirsin; hangisinin ne olduğunu program içinden anlar.",
        "Drop the file of your receiver. If you have more files of that day (orbits, clocks, weather, a CSRS result) drop them all together; the program sees from the content which is which."
      ),
      ok: !!f,
      wait: T("Bir ölçü dosyası bekleniyor.", "Waiting for an observation file."),
      body: () => [
        fileBox({
          hint: T(
            "RINEX, CRINEX, GnssLogger, RTCM, ZIP: hepsi olur, gerekirse kendisi çevirir.",
            "RINEX, CRINEX, GnssLogger, RTCM, ZIP: all are fine and converted when needed."
          )
        }),
        L.length > 1
          ? form(
              field({
                label: T("Hangi ölçüyü çözelim?", "Which observations shall we solve?"),
                type: "select",
                value: f.id,
                opts: obsList(),
                on: (v) => {
                  Object.assign(p, { obs: +v, obsName: L.find((q) => q.id === +v)?.name, a: {}, w: {}, out: null });
                  redraw();
                }
              })
            )
          : null,
        f
          ? null
          : h(
              "details",
              h("summary", T("Ölçü dosyam yok, nasıl alırım?", "I have no file. How do I get one?")),
              howTo()
            ),
        f?.isPhone
          ? note(
              "warn",
              M(
                "Telefon ölçüsü: iç antenle metre–desimetre beklenir. Santimetre için iki alıcıyla ölç ya da dış antenli alıcı kullan.",
                "Phone data: with the built-in antenna expect metres to decimetres. For centimetres measure with two receivers or use one with an external antenna."
              )
            )
          : null
      ]
    },
    {
      t: T("Gerekenler", "Needs"),
      h: T("Hesap için ne gerekiyor?", "What does the computation need?"),
      why: T(
        "Tek alıcının ölçüsü kendi başına metrelerce yanılır. Aşağıdakiler hatayı milimetreye indirir. Dosyaları sen seçmiyorsun: ölçünün gününü ve saatini kapsayan her dosyayı program kendisi eşleştirir.",
        "On its own a receiver is wrong by metres. The items below bring the error down to millimetres. You do not choose the files: the program matches every file that covers the day and hours of the observations."
      ),
      ok: !!N && !N.miss,
      wait: T("Uydu yörüngesi (SP3) eksik.", "The satellite orbits (SP3) are missing."),
      body: () => [
        N.box,
        N.roles && N.roles.some((q) => q.ok === "miss" || q.k === "clk")
          ? h(
              "details",
              { open: N.miss, style: "margin-top:16px" },
              h(
                "summary",
                N.miss
                  ? T("Eksik dosyaları getir", "Get the missing files")
                  : T("Daha iyi saat ve yan dosyalar", "Better clocks and side files")
              ),
              productBox(f.t0, { kinds: ["sp3", "clk", "erp", "nav", "met"], all: !N.miss })
            )
          : null
      ]
    },
    {
      t: T("Kurulum", "Set-up"),
      h: T("Alıcı noktaya nasıl kurulmuştu?", "How did the receiver stand on the point?"),
      why: T(
        "Uydu sinyali antende ölçülür, koordinat yerdeki işaret için istenir. Aradaki yükseklik yanlışsa sonuç aynen o kadar yanlış çıkar. Dosyada yazan değerler dolduruldu; doğruysa geç.",
        "The signal is measured at the antenna, the coordinate is wanted for the mark on the ground. An error in the height between them goes straight into the result. The values in the file are filled in; if they are right, go on."
      ),
      ok: true,
      body: () => [
        antennaForm(f, p.a, redraw),
        h("h3", T("Nokta hangi levhada?", "Which plate is the point on?")),
        h(
          "p.txt",
          T(
            "Türkiye yılda 2–3 cm kayar. Harita datumu TUREF 2005 yılına ait olduğundan noktanın hızı bilinmelidir.",
            "Türkiye moves by 2–3 cm a year. The map datum TUREF belongs to 2005, so the velocity of the point is needed."
          )
        ),
        options(SPEEDS(), p.vel.plate, (v) => {
          p.vel.plate = v;
          redraw();
        }),
        p.vel.plate === "own"
          ? h(
              "div",
              { style: "margin-top:12px" },
              form(
                ["vX", "vY", "vZ"].map((k, i) =>
                  field({
                    label: k,
                    type: "num",
                    unit: T("mm/yıl", "mm/yr"),
                    value: p.vel.v?.[i] ?? "",
                    on: (v) => {
                      p.vel.v ||= [];
                      p.vel.v[i] = v;
                    }
                  })
                )
              ),
              h(
                "div.bar",
                btn(
                  "ISTA (İTÜ)",
                  () => {
                    p.vel.v = [-17.58, 14.99, 10.35];
                    p.vel.src = M("ISTA istasyonunun ITRF2020 hızı (IGS)", "ITRF2020 velocity of station ISTA (IGS)");
                    redraw();
                  },
                  { sm: true }
                )
              )
            )
          : null
      ]
    },
    timeStep(p, f, redraw, {}),
    {
      t: T("Hesap", "Compute"),
      h: T("Koordinatı hesapla", "Compute the coordinate"),
      why: T(
        "Hesap bu bilgisayarda yapılır, dosyaların bir yere gönderilmez. 24 saatlik dosya en çok bir dakika sürer.",
        "The computation runs on this computer; your files are not sent anywhere. A 24-hour file takes a minute at most."
      ),
      ok: !!p.out?.R,
      wait: T("Önce hesapla.", "Compute first."),
      body: () => [
        field({
          type: "check",
          label: T("Bağımsız parçalarla da denetle", "Check with independent parts too"),
          help: T(
            "Ölçüyü dörde böler, her parçayı sıfırdan çözer ve aynı yeri verip vermediğine bakar. Süreyi yaklaşık iki katına çıkarır.",
            "Cuts the session into four, solves each part from scratch and looks whether they give the same place. About doubles the time."
          ),
          value: p.parts !== false,
          on: (v) => (p.parts = v)
        }),
        h(
          "div.bar",
          btn(p.out ? T("Yeniden hesapla", "Compute again") : T("Hesapla", "Compute"), compute, {
            go: true,
            off: !N || N.miss
          })
        ),
        go,
        p.out
          ? h(
              "p.mut",
              { style: "margin-top:10px" },
              T(
                `Son hesap ${p.out.s.toFixed(1)} saniye sürdü.`,
                `The last computation took ${p.out.s.toFixed(1)} seconds.`
              )
            )
          : null
      ]
    },
    {
      t: T("Denetim", "Checks"),
      h: T("Sonuç güvenilir mi?", "Can the result be trusted?"),
      why: T(
        "Bir koordinat, doğruluğu kanıtlanınca kullanılır. Yeşil satırlar uygun; sarı ve kırmızı satırlar ne yapman gerektiğini söyler.",
        "A coordinate is used once its quality is shown. Green lines are fine; yellow and red lines say what to do."
      ),
      ok: !!p.out?.R,
      body: () => [
        checksBox(p.out.R.checks.list),
        h(
          "details",
          { style: "margin-top:16px" },
          h("summary", T("AUSPOS ya da başka bir sonucu ekle", "Add a result of AUSPOS or another program")),
          h(
            "p.txt",
            T(
              "CSRS'nin .sum ya da .snx dosyasını ilk adıma bırakırsan kendiliğinden karşılaştırılır. AUSPOS PDF'indeki koordinatı buraya yaz; ITRF2020 ve ölçü günü olmalı.",
              "If you drop the .sum or .snx file of CSRS in the first step it is compared by itself. Type the coordinate from the AUSPOS PDF here; it must be ITRF2020 at the day of observation."
            )
          ),
          coordForm(p.C, (r) => r && redraw()),
          h(
            "div.bar",
            btn(T("Karşılaştır", "Compare"), async () => (await view(), redraw()))
          )
        )
      ]
    },
    {
      t: T("Sonuç", "Result"),
      h: T("Koordinat hazır", "The coordinate is ready"),
      ok: true,
      plain: true,
      body: () => outputs(p.out.R, p.out.point, "ppp")
    }
  ];
}
function timeStep(p, f, redraw, o) {
  const go = h("div");
  return {
    t: T("Süre", "Hours"),
    h: T("Hangi saatleri işleyelim?", "Which hours shall we process?"),
    why: T(
      "Emin değilsen dosyanın tamamını bırak. Kesintili saatleri çıkarmak ya da epokları seyreltmek istersen burada yaparsın.",
      "If unsure, keep the whole file. Here you can leave out interrupted hours or thin out the epochs."
    ),
    ok: true,
    body: () => [
      windowForm(p.w, f, redraw, o),
      h(
        "div.bar",
        btn(
          T("Önce ölçü kalitesine bak", "Look at the data quality first"),
          async () => {
            try {
              const { r } = await job(go, M("Kalite inceleniyor", "Checking the quality"), (cb) =>
                run("quality", { id: f.id }, cb)
              );
              p.q = qualityReport(r, f);
              redraw();
            } catch {
              /* shown in place */
            }
          },
          { sm: true }
        )
      ),
      go,
      p.q ? h("details", { open: true }, h("summary", T("Ölçü kalitesi", "Data quality")), reportView(p.q)) : null
    ]
  };
}
const howTo = () =>
  h(
    "ol.txt",
    { style: "padding-left:22px" },
    [
      T(
        "Geodazi telefon uygulamasında “Statik kayıt”ı başlat, telefonu noktanın üstünde kıpırdatmadan bırak. En az 1–2 saat, mümkünse daha uzun.",
        "Start “Static log” in the Geodazi phone app and leave the phone still on the point. At least 1–2 hours, longer if you can."
      ),
      T(
        "Jeodezik alıcıda RINEX kaydını aç: 1–30 saniye aralık, 10° yükseklik maskesi. Anten yüksekliğini ölç ve yaz.",
        "On a geodetic receiver switch on RINEX logging: 1–30 seconds, 10° mask. Measure and write down the antenna height."
      ),
      T(
        "Öğrenmek için İTÜ istasyonunun örnek gününü yükle; bütün adımlar gerçek veriyle çalışır.",
        "To learn, load the example day of the ITU station; all steps work with real data."
      )
    ].map((t) => h("li", { style: "margin:0 0 8px" }, t))
  );
function wayRel(redraw, moving) {
  const p = relState(),
    L = byKind("obs"),
    long = [...L].sort((a, b) => b.t1 - b.t0 - (a.t1 - a.t0));
  p.mode = moving ? "kinematic" : "static";
  const B = L.find((q) => q.id === +p.base) || long[0],
    R = L.find((q) => q.id === +p.rover && q !== B) || L.find((q) => q !== B);
  Object.assign(p, { base: B?.id, rover: R?.id, baseName: B?.name, roverName: R?.name });
  if (p.out && p.out.key !== `${B?.id}-${R?.id}-${p.mode}`) p.out = null;
  if (S.baseCode && p.src !== "code") Object.assign(p, { src: "code", code: S.baseCode });
  const ov = R ? Math.min(B.t1, R.t1) - Math.max(B.t0, R.t0) : 0,
    N = R ? needsBox(p, R, B, "rel", redraw) : null,
    bx = baseXyz(p),
    go = h("div");
  const compute = async () => {
    try {
      const a = windowArgs(p.w, R),
        { r, s } = await job(go, M("Çift farklar çözülüyor", "Solving double differences"), (cb) =>
          run(
            "rel",
            {
              rover: R.id,
              base: B.id,
              baseX: bx?.x || null,
              mode: p.mode,
              ...a,
              ...(p.ar ? { ar: p.ar === "off" ? "off" : "continuous" } : {})
            },
            cb
          )
        );
      p.out = { R: relReport(r), r, s, key: `${B.id}-${R.id}-${p.mode}`, list: relChecks(r) };
      if (r.mode === "static") {
        p.out.point = addPoint({
          name: r.rover,
          x: Array.from(r.x),
          frame: bx?.frame || "",
          year: bx?.frame === "TUREF" ? 2005 : decimalYear((r.t0 + r.t1) / 2),
          src: M(`Baz: ${r.base}`, `Baseline: ${r.base}`),
          s: [0, 4, 8].map((i) => Math.sqrt(r.Qenu[i])),
          ant: r.hgt[0]
        });
        if (r.Q)
          addVector({
            id: `${r.base}-${r.rover}-${fmtGps(r.t0).slice(2, 16)}`,
            from: r.base,
            to: r.rover,
            dx: r.d[0],
            dy: r.d[1],
            dz: r.d[2],
            cov: [r.Q[0], r.Q[1], r.Q[4], r.Q[2], r.Q[5], r.Q[8]]
          });
      }
      proj().sum =
        r.mode === "static"
          ? M(`${p.out.point.id}, ${r.fixed ? "sabit" : "yüzer"}`, `${p.out.point.id}, ${r.fixed ? "fixed" : "float"}`)
          : M(`%${(r.fixRate * 100).toFixed(0)} sabit`, `${(r.fixRate * 100).toFixed(0)} % fixed`);
      if (!proj().name) proj().name = `${r.base} – ${r.rover}, ${dayOf(r.t0)}`;
      keepProject();
      proj().at++;
      redraw(true);
    } catch (e) {
      if (!go.childNodes.length) go.append(errNote(e));
    }
  };
  return [
    {
      t: T("Ölçü", "Data"),
      h: T("İki alıcının dosyasını getir", "Bring the files of both receivers"),
      why: T(
        "Aynı saatlerde ölçmüş iki alıcı gerekir. İkinci alıcın yoksa yakındaki sürekli istasyonun aynı günkü dosyası da olur.",
        "Two receivers that measured at the same hours are needed. If you have only one, the file of a nearby permanent station of the same day will do."
      ),
      ok: !!R && ov >= 60,
      wait: R
        ? T("Bu iki dosyanın ortak zamanı yok.", "These two files have no time in common.")
        : T("İkinci dosya bekleniyor.", "Waiting for the second file."),
      body: () => [
        fileBox(),
        R
          ? [
              h("div", { style: "height:14px" }),
              form(
                field({
                  label: T("Sabit istasyon", "Base"),
                  type: "select",
                  value: B.id,
                  opts: obsList(),
                  on: (v) => {
                    p.base = +v;
                    if (+v === R.id) p.rover = B.id;
                    redraw();
                  }
                }),
                field({
                  label: moving ? T("Gezici", "Rover") : T("Yeni nokta", "New point"),
                  type: "select",
                  value: R.id,
                  opts: obsList(),
                  on: (v) => {
                    p.rover = +v;
                    if (+v === B.id) p.base = R.id;
                    redraw();
                  }
                })
              ),
              h(
                "p.txt",
                { style: "margin-top:12px" },
                T(`Ortak ölçü süresi ${(ov / 3600).toFixed(2)} saat.`, `Common time ${(ov / 3600).toFixed(2)} hours.`)
              )
            ]
          : null,
        B && !R
          ? h(
              "details",
              { open: true },
              h("summary", T("Sürekli istasyonun dosyasını kullan", "Use the file of a permanent station")),
              form(
                field({
                  label: T("İstasyon", "Station"),
                  type: "select",
                  value: p.sta || "ISTA00TUR",
                  opts: STATIONS.map((s) => [s.id, `${s.id.slice(0, 4)}: ${s.name}`]),
                  on: (v) => {
                    p.sta = v;
                    redraw();
                  }
                })
              ),
              productBox(B.t0, { station: p.sta || "ISTA00TUR", kinds: ["obs"] })
            )
          : null
      ]
    },
    {
      t: T("Gerekenler", "Needs"),
      h: T("Hesap için ne gerekiyor?", "What does the computation need?"),
      why: T(
        "İki alıcının farkı alınınca hataların çoğu kendiliğinden düşer. Geriye uydu yörüngesi kalır; yayın yörüngesi yeter.",
        "In the difference of two receivers most errors cancel by themselves. What remains is the satellite orbit; the broadcast one is enough."
      ),
      ok: !!N && !N.miss,
      wait: T("Uydu yörüngesi eksik.", "The satellite orbits are missing."),
      body: () => [
        N.box,
        N.miss
          ? h(
              "details",
              { open: true, style: "margin-top:16px" },
              h("summary", T("Eksik dosyaları getir", "Get the missing files")),
              productBox(B.t0, { kinds: ["nav", "sp3"] })
            )
          : null
      ]
    },
    {
      t: T("Sabit nokta", "Base point"),
      h: T("Sabit istasyonun koordinatı ne?", "What is the coordinate of the base?"),
      why: T(
        "Hesap iki nokta arasındaki vektörü verir. Yeni nokta, bu vektör sabit noktanın koordinatına eklenerek bulunur; datum da oradan gelir.",
        "The computation gives the vector between the points. The new point is this vector added to the coordinate of the base; the datum comes from there too."
      ),
      ok: !!bx,
      wait: T(
        "Koordinatı ya da kodu gir, ya da “Bilmiyorum” seç.",
        "Enter the coordinate or the code, or choose “I do not know it”."
      ),
      body: () => basePart(p, B, redraw)
    },
    timeStep(p, R || {}, redraw, { maskDef: R?.isPhone || B?.isPhone ? 12 : 10 }),
    {
      t: T("Hesap", "Compute"),
      h: moving ? T("İzi hesapla", "Compute the track") : T("Vektörü hesapla", "Compute the vector"),
      why: T(
        "Uydu ve alıcı saatleri çift farkta yok olur, kalan dalga sayısı LAMBDA yöntemiyle tamsayı olarak bulunur.",
        "Satellite and receiver clocks cancel in the double difference; the remaining number of waves is found as integers with LAMBDA."
      ),
      ok: !!p.out,
      wait: T("Önce hesapla.", "Compute first."),
      body: () => [
        h(
          "details",
          h("summary", T("Belirsizlik ayarı", "Ambiguity setting")),
          form(
            field({
              label: T("Belirsizlik çözümü", "Ambiguity resolution"),
              type: "select",
              value: p.ar || "",
              opts: [
                ["", T("Kendin karar ver", "Decide automatically")],
                ["fix", T("Tamsayıya sabitle (LAMBDA)", "Fix to integers (LAMBDA)")],
                ["off", T("Sabitleme, yüzer çözüm", "Do not fix, float solution")]
              ],
              on: (v) => (p.ar = v),
              help: T("Telefon verisinde kendiliğinden kapalıdır.", "Switched off automatically for phone data.")
            })
          )
        ),
        h(
          "div.bar",
          btn(p.out ? T("Yeniden hesapla", "Compute again") : T("Hesapla", "Compute"), compute, {
            go: true,
            off: !R || ov < 60 || !bx || N.miss
          })
        ),
        go
      ]
    },
    {
      t: T("Denetim", "Checks"),
      h: T("Sonuç güvenilir mi?", "Can the result be trusted?"),
      why: T(
        "Yeşil satırlar uygun; sarı ve kırmızı satırlar ne yapman gerektiğini söyler.",
        "Green lines are fine; yellow and red lines say what to do."
      ),
      ok: !!p.out,
      body: () => checksBox(p.out.list)
    },
    {
      t: T("Sonuç", "Result"),
      h: moving ? T("İz hazır", "The track is ready") : T("Yeni nokta hazır", "The new point is ready"),
      ok: true,
      plain: true,
      body: () => [
        moving
          ? h(
              "div.bar",
              { style: "margin:0 0 16px" },
              btn(T("İzi CSV olarak indir", "Download the track as CSV"), () =>
                saveFile(
                  `${p.out.r.rover}_RTK.csv`,
                  "\ufeffgps_time;e_m;n_m;h_m;q\r\n" +
                    p.out.r.track
                      .map((q) => [fmtGps(q[0], 2), q[1].toFixed(4), q[2].toFixed(4), q[3].toFixed(4), q[4]].join(";"))
                      .join("\r\n"),
                  "text/csv"
                )
              )
            )
          : null,
        ...outputs(p.out.R, p.out.point || null, "rel")
      ]
    }
  ];
}
function wayEpoch(redraw) {
  const p = epState(),
    L = byKind("obs"),
    f = L.find((q) => q.id === +p.obs) || L[0],
    orb = byKind("sp3").length || byKind("nav").length,
    go = h("div");
  if (f) Object.assign(p, { obs: f.id, obsName: f.name });
  const compute = async () => {
    try {
      const { fromHms } = await import("../core.js"),
        t0 = fromHms(f.t0, p.start);
      if (!Number.isFinite(t0)) throw { msg: M("Saati 12:00:00 biçiminde yaz.", "Write the time as 12:00:00.") };
      const one = /^C\d/.test(p.mode),
        ten = p.lay === "ten",
        r = await run("epochs", {
          obs: f.id,
          times: Array.from({ length: p.n }, (_, i) => t0 + i * p.gap * 60),
          trop: p.trop,
          mode: one ? "single" : p.mode,
          code: one ? p.mode : null,
          simple: !!p.simple,
          series: ten,
          sys: ten || one ? "G" : p.sys,
          orbit: p.orbit,
          mask: p.mask ?? 10
        }),
        cmp = async (x) => {
          const it = await run("itrf", { id: f.marker, x, t: t0 });
          return near(
            byKind("result").flatMap((q) => q.data),
            x
          ).concat(it ? [{ source: M(`ITRF listesi (${it.frame})`, `ITRF listing (${it.frame})`), x: it.x }] : []);
        };
      p.out = r.series
        ? seriesReport(r.series, {
            name: f.marker || f.name,
            trop: p.trop,
            simple: !!p.simple,
            iono: r.iono,
            other: r.other,
            lang: ui.lang,
            compare: await cmp(r.series.find((q) => q.r)?.r.x || [0, 0, 0])
          })
        : epochReport(r, { name: f.marker || f.name, trop: p.trop, compare: await cmp(r.x) });
      if (!proj().name) proj().name = `${f.marker || f.name}, ${dayOf(f.t0)}`;
      proj().sum = r.series ? M("10 çözüm", "10 solutions") : M(`${p.n} epok`, `${p.n} epochs`);
      keepProject();
      proj().at++;
      redraw(true);
    } catch (e) {
      clear(go).append(errNote(e));
    }
  };
  return [
    {
      t: T("Ölçü", "Data"),
      h: T("Ölçü ve yörünge dosyasını getir", "Bring the observation and orbit files"),
      why: T(
        "Dersteki gibi: RINEX gözlem dosyası ve o günün SP3 ya da navigasyon dosyası.",
        "As in the course: a RINEX observation file and the SP3 or navigation file of the day."
      ),
      ok: !!f && !!orb,
      wait: f
        ? T("Yörünge dosyası bekleniyor.", "Waiting for an orbit file.")
        : T("Gözlem dosyası bekleniyor.", "Waiting for an observation file."),
      body: () => [fileBox(), f && !orb ? productBox(f.t0, { kinds: ["sp3", "nav"] }) : null]
    },
    {
      t: T("Epoklar ve model", "Epochs and model"),
      h: T("Hangi epoklar, hangi model?", "Which epochs, which model?"),
      why: T(
        "Her epok kendi alıcı saat hatasını bilinmeyen olarak getirir: 4 epokta 3 + 4 = 7 bilinmeyen.",
        "Each epoch adds its own receiver clock error as an unknown: with 4 epochs 3 + 4 = 7 unknowns."
      ),
      ok: true,
      body: () => epochForm(p, redraw)
    },
    {
      t: T("Hesap", "Compute"),
      h: T("Dengele", "Adjust"),
      why: T(
        "Matrisler, düzeltmeler ve testler raporun içinde, Excel'e formülleriyle aktarılabilir.",
        "Matrices, corrections and tests are in the report and can be exported to Excel."
      ),
      ok: !!p.out,
      wait: T("Önce hesapla.", "Compute first."),
      body: () => [
        h(
          "div.bar",
          { style: "margin-top:0" },
          btn(p.out ? T("Yeniden hesapla", "Compute again") : T("Hesapla", "Compute"), compute, { go: true })
        ),
        go
      ]
    },
    {
      t: T("Sonuç", "Result"),
      h: T("Hesap hazır", "The computation is ready"),
      ok: true,
      plain: true,
      body: () => outputs(p.out, null, "epoch")
    }
  ];
}
// ---- the page
export function project(root, redraw) {
  const p = proj(),
    again = (top) => {
      S.top = top === true;
      redraw();
    };
  const way =
    p.goal === "ppp"
      ? wayPpp(again)
      : p.goal === "rel"
        ? wayRel(again, false)
        : p.goal === "rtk"
          ? wayRel(again, true)
          : p.goal === "epoch"
            ? wayEpoch(again)
            : [];
  const start = {
    t: T("Amaç", "Goal"),
    h: T("Neyi bulmak istiyorsun?", "What do you want to find?"),
    why: T(
      "Bir soru seç. Gerisini program adım adım sorar, gereken dosyaları kendisi eşleştirir ve her adımda nedenini söyler.",
      "Choose a question. The program asks for the rest step by step, matches the files it needs by itself and says why at every step."
    ),
    ok: !!p.goal,
    wait: T("Bir amaç seç.", "Choose a goal."),
    body: () => [
      h(
        "div.goals",
        Object.entries(GOALS).map(([k, g]) =>
          h(
            "button.goal",
            {
              type: "button",
              "aria-pressed": String(p.goal === k),
              onclick: () => {
                p.goal = k;
                p.at = 1;
                again(true);
              }
            },
            h("i", { html: svg(IC[k]) }),
            h("b", T(g.t)),
            h("span", T(g.d)),
            h("small", T(g.n))
          )
        )
      ),
      h(
        "p.txt",
        { style: "margin:16px 0 0" },
        T(
          "Total station, nivelman ya da metre ile ölçtüysen ",
          "If you measured with a total station, a level or a tape, go to "
        ),
        link(T("Ağ ve yersel ölçü", "Networks and terrestrial"), "#aglar"),
        T(" bölümüne geç.", ".")
      ),
      projectList(redraw)
    ]
  };
  const steps = [start, ...way];
  // the furthest step that may be opened: every step before it is complete
  let far = 0;
  while (far < steps.length - 1 && steps[far].ok) far++;
  p.at = Math.max(0, Math.min(p.at, far));
  p.seen = Math.min(far, Math.max(p.seen || 0, p.at));
  const now = steps[p.at],
    to = (i) => {
      p.at = i;
      keepProject();
      again(true);
    };
  if (p.goal)
    root.append(
      h(
        "div.phead",
        h("input.pname", {
          value: p.name,
          placeholder: T("Projenin adı", "Name of the project"),
          "aria-label": T("Projenin adı", "Name of the project"),
          id: "pname",
          onchange: (e) => {
            p.name = e.target.value.trim();
            keepProject();
          }
        }),
        h("span.mut", T(GOALS[p.goal].t)),
        btn(
          T("Yeni proje", "New project"),
          async () => {
            keepProject();
            await newProject();
            again(true);
          },
          { sm: true }
        )
      ),
      h(
        "ol.flow",
        { "aria-label": T("Projenin adımları", "Steps of the project") },
        steps.map((q, i) =>
          h(
            `li${i === p.at ? ".now" : i <= p.seen ? ".done" : ""}`,
            h(
              "button",
              { type: "button", disabled: i > far, "aria-current": i === p.at ? "step" : null, onclick: () => to(i) },
              h("i", i < p.at || (i < p.seen && i !== p.at) ? "✓" : String(i + 1)),
              h("span", q.t)
            )
          )
        )
      )
    );
  const body = [].concat(now.body());
  root.append(
    ...[
      now.plain
        ? h("div.stage", h("h1", now.h), body)
        : h("section.panel.stage", h("h1", now.h), now.why ? h("p.why", now.why) : null, h("div.body", body)),
      p.goal
        ? h(
            "div.steps",
            p.at ? btn(T("‹ Geri", "‹ Back"), () => to(p.at - 1)) : h("span"),
            p.at < steps.length - 1
              ? h(
                  "div.row",
                  now.ok ? null : h("span.mut", now.wait || ""),
                  btn(T(`Devam: ${steps[p.at + 1].t}`, `Next: ${steps[p.at + 1].t}`), () => to(p.at + 1), {
                    go: true,
                    off: !now.ok
                  })
                )
              : btn(T("Yeni proje", "New project"), async () => {
                  keepProject();
                  await newProject();
                  again(true);
                })
          )
        : null
    ].filter(Boolean)
  );
}
// the old addresses open the project with their question already chosen
export const goalPage = (goal) => (root, redraw) => {
  const p = proj();
  if (p.goal !== goal) Object.assign(p, { goal, at: 1 });
  project(root, redraw);
};
export async function exampleProject() {
  await newProject("ppp");
  proj().name = T("Örnek: ISTA, 24 Aralık 2025", "Example: ISTA, 24 December 2025");
  location.hash = "proje";
  await loadExample();
}
void listen;
