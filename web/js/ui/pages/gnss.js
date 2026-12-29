// Pieces shared by the satellite computations (products of a day, time window, antenna, chosen epochs) and the page of the file tools.
import {
  h,
  T,
  ui,
  S,
  st,
  head,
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
  note,
  errNote,
  toast,
  saveFile,
  fromHms,
  hms,
  dayOf,
  addFiles,
  fetchProduct,
  clear,
  emit
} from "../core.js";
import { M } from "../../core/msg.js";
import { qualityReport } from "../../core/reports-gnss.js";
import { sideReport } from "../../core/sides.js";
import { productPlan, login, STATIONS } from "../../core/products.js";
import { cal2gps, gps2cal, unixToGps, fmtGps } from "../../core/time.js";
const SG = [
    ["G", "GPS"],
    ["R", "GLONASS"],
    ["E", "Galileo"],
    ["C", "BeiDou"],
    ["J", "QZSS"]
  ],
  mb = (n) => (n > 1e6 ? (n / 1e6).toFixed(1) + " MB" : Math.round(n / 1e3) + " kB");
export const obsList = () => byKind("obs").map((f) => [f.id, `${f.marker || f.name} (${fmtGps(f.t0).slice(0, 16)})`]);
// ---- which product files the day needs, and a way to get them
export function productBox(t, o = {}) {
  const p = productPlan(t, o),
    have = (k) => S.files.some((f) => f.kind === k && (!f.t0 || (f.t0 <= t + 86400 && (f.t1 ?? f.t0) >= t - 7200))),
    box = h("div"),
    c = `${p.y}-${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
  const get = async (fs, b) => {
    b.disabled = true;
    for (const f of fs) {
      b.textContent = T("İndiriliyor: ", "Downloading: ") + f.name;
      try {
        await addFiles([await fetchProduct(f)]);
      } catch (e) {
        box.append(
          note("warn", M(`${f.name} indirilemedi: ${e.message}`, `${f.name} could not be downloaded: ${e.message}`))
        );
      }
    }
    b.disabled = false;
    b.textContent = T("Bitti", "Done");
  };
  const L = p.files.filter((f) => (o.kinds ? o.kinds.includes(f.kind) : true)),
    miss = L.filter((f) => !have(f.kind));
  box.append(
    h(
      "div.kv",
      [
        [T("Tarih", "Date"), c],
        [T("Yılın günü", "Day of year"), p.doy],
        [T("GPS haftası", "GPS week"), `${p.week}, ${T("gün", "day")} ${p.dow}`]
      ].map((r) => h("div", h("dt", r[0]), h("dd", String(r[1]))))
    ),
    h("p.txt", T(p.note)),
    h(
      "div.files",
      L.map((f) =>
        h(
          "div.file",
          h(
            "span.k",
            have(f.kind) ? "✓ " : "",
            {
              obs: T("Gözlem", "Observations"),
              nav: T("Yayın yörüngesi", "Broadcast orbits"),
              sp3: T("Hassas yörünge", "Precise orbits"),
              clk: T("Uydu saatleri", "Satellite clocks"),
              erp: T("Dünya dönmesi", "Earth rotation"),
              ionex: T("İyonosfer", "Ionosphere"),
              met: T("Hava ölçüleri", "Weather")
            }[f.kind]
          ),
          h("span.n", f.name, h("div.i", T(f.why), f.optional ? T(" (isteğe bağlı)", " (optional)") : "")),
          h(
            "span.row",
            { style: "gap:4px" },
            f.urls.slice(0, 2).map((u, i) => link(i ? T("yedek", "mirror") : T("indir", "download"), u, { sm: true })),
            login(f.urls[0])
              ? h("small", { style: "color:var(--mut)" }, T("Earthdata hesabı ister", "needs an Earthdata account"))
              : null
          )
        )
      )
    )
  );
  if (S.helper && miss.length)
    box.append(
      h(
        "div.bar",
        btn(
          T(
            `Eksik ${miss.filter((f) => !f.optional || o.all).length} dosyayı otomatik indir`,
            `Download the ${miss.filter((f) => !f.optional || o.all).length} missing files`
          ),
          (e) =>
            get(
              miss.filter((f) => !f.optional || o.all),
              e.currentTarget
            ),
          { go: true }
        )
      )
    );
  else if (miss.length)
    box.append(
      h(
        "p.mut",
        { style: "font-size:14.5px;margin-top:10px" },
        T(
          "Tarayıcı bu sunuculardan kendisi çekemez: dosyaya tıkla, inince buraya bırak.",
          "A browser cannot fetch from these servers by itself: click the file and drop it here when it has arrived."
        )
      )
    );
  return box;
}
export const warnMissing = (f) => {
  const has = (k) => byKind(k).some((q) => q.t0 <= f.t1 && (q.t1 ?? q.t0) >= f.t0);
  return !has("sp3");
};
// ---- time window shared by the pages
export function windowForm(w, f, redraw, o = {}) {
  const all = w.mode !== "part";
  return h(
    "div",
    options(
      [
        ["all", T("Dosyanın tamamı", "The whole file"), `${hms(f.t0)} – ${hms(f.t1)}, ${f.n} ${T("epok", "epochs")}`],
        [
          "part",
          T("Yalnız belli saatler", "Only some hours"),
          T(
            "Kesintili ya da gölgeli saatleri dışarıda bırak, hesabı hızlandır.",
            "Leave out interrupted or shaded hours, and compute faster."
          )
        ]
      ],
      w.mode || "all",
      (v) => {
        w.mode = v;
        if (v === "part") {
          w.from ??= hms(f.t0);
          w.to ??= hms(f.t1);
        }
        redraw();
      }
    ),
    h("div", { style: "height:14px" }),
    form(
      all
        ? null
        : [
            field({
              label: T("Başlangıç (GPS zamanı)", "Start (GPS time)"),
              value: w.from,
              ph: "12:00:00",
              on: (v) => (w.from = v)
            }),
            field({
              label: T("Bitiş (GPS zamanı)", "End (GPS time)"),
              value: w.to,
              ph: "14:00:00",
              on: (v) => (w.to = v)
            })
          ],
      field({
        label: T("Epok aralığı", "Epoch interval"),
        type: "select",
        value: w.step || 0,
        opts: [
          [0, T(`Dosyadaki gibi (${f.dt} s)`, `As in the file (${f.dt} s)`)],
          ...[1, 5, 10, 15, 30, 60, 120, 300, 900]
            .filter((s) => s > f.dt)
            .map((s) => [s, s < 60 ? `${s} s` : `${s / 60} ${T("dk", "min")}`])
        ],
        on: (v) => (w.step = +v)
      }),
      o.mask === false
        ? null
        : field({
            label: T("Yükseklik maskesi", "Elevation mask"),
            type: "num",
            unit: "°",
            value: w.mask ?? (o.maskDef || 7.5),
            on: (v) => (w.mask = v),
            help: T("Bu açının altındaki uydular kullanılmaz.", "Satellites below this angle are not used.")
          })
    ),
    h(
      "div.row",
      { style: "margin-top:12px", role: "group", "aria-label": T("Uydu takımları", "Constellations") },
      SG.filter(([s]) => f.types[s]).map(([s, n]) =>
        h(
          "label.chk",
          h("input", {
            type: "checkbox",
            checked: !(w.off || []).includes(s),
            onchange: (e) => {
              w.off = (w.off || []).filter((q) => q !== s);
              if (!e.target.checked) w.off.push(s);
            }
          }),
          n
        )
      )
    )
  );
}
export const windowArgs = (w, f) => {
  const a = {
    step: w.step || 0,
    mask: Number.isFinite(w.mask) ? w.mask : undefined,
    sys: SG.map((s) => s[0])
      .filter((s) => f.types[s] && !(w.off || []).includes(s))
      .join("")
  };
  if (w.mode === "part") {
    const x = fromHms(f.t0, w.from),
      y = fromHms(f.t0, w.to);
    if (!Number.isFinite(x) || !Number.isFinite(y))
      throw { msg: M("Saatleri 12:00:00 biçiminde yaz.", "Write the times as 12:00:00.") };
    a.from = x - 0.1;
    a.to = (y < x ? y + 86400 : y) + 0.1;
  }
  return a;
};
// ---- antenna and marker
export function antennaForm(f, a, redraw) {
  a.name ??= f.marker || "";
  a.ant ??= f.ant || "";
  a.h ??= f.dHEN?.[0] ?? 0;
  a.how ||= "arp";
  const id = "antlist",
    dl = h("datalist", { id }),
    find = async (v) => {
      if (v.length < 3) return;
      const L = await run("antennas", { q: v }).catch(() => []);
      clear(dl).append(...L.map((n) => h("option", { value: n })));
    };
  return h(
    "div",
    form(
      field({ label: T("Nokta adı", "Point name"), value: a.name, on: (v) => (a.name = v) }),
      field({
        label: T("Alıcı anteni (IGS adı)", "Receiver antenna (IGS name)"),
        value: a.ant,
        list: id,
        on: (v) => (a.ant = v),
        live: find,
        help: T(
          "Birkaç harf yazınca listeden seçebilirsin. Telefonda boş bırak.",
          "Type a few letters to choose from the list. Leave empty for a phone."
        )
      }),
      field({
        label: T("Anten yüksekliği nasıl ölçüldü?", "How was the antenna height measured?"),
        type: "select",
        value: a.how,
        opts: [
          ["arp", T("Noktadan anten altına, düşey", "From the mark to the antenna base, vertical")],
          ["slant", T("Noktadan anten kenarına, eğik", "From the mark to the rim, slant")]
        ],
        on: (v) => {
          a.how = v;
          redraw();
        }
      }),
      field({
        label: a.how === "slant" ? T("Eğik yükseklik", "Slant height") : T("Anten yüksekliği", "Antenna height"),
        type: "num",
        unit: "m",
        value: a.h,
        on: (v) => (a.h = v)
      }),
      a.how === "slant"
        ? [
            field({
              label: T("Anten yarıçapı (kenara)", "Antenna radius (to the rim)"),
              type: "num",
              unit: "m",
              value: a.rad ?? 0.17,
              on: (v) => (a.rad = v)
            }),
            field({
              label: T("Kenarın anten altından yüksekliği", "Rim above the antenna base"),
              type: "num",
              unit: "m",
              value: a.off ?? 0.04,
              on: (v) => (a.off = v)
            })
          ]
        : null
    ),
    dl
  );
}
export const applyAntenna = async (f, a) => {
  let v = a.h;
  if (a.how === "slant") v = Math.sqrt(a.h ** 2 - (a.rad ?? 0.17) ** 2) - (a.off ?? 0.04);
  if (!Number.isFinite(v)) throw { msg: M("Anten yüksekliğini gir.", "Enter the antenna height.") };
  await run("station", { id: f.id, ant: a.ant, marker: a.name, dHEN: [v, f.dHEN?.[1] || 0, f.dHEN?.[2] || 0] });
};
export const near = (L, x) => L.filter((q) => q.x && Math.hypot(...q.x.map((v, i) => v - x[i])) < 3000);
export const SPEEDS = () => [
  ["EURA", T("Avrasya: Kuzey Anadolu Fayı'nın kuzeyi", "Eurasian: north of the North Anatolian Fault")],
  ["ANAT", T("Anadolu: fayın güneyi", "Anatolian: south of the fault")],
  ["own", T("Hızı biliyorum (istasyonun yayımlanmış hızı)", "I know the velocity (published for a station)")]
];
// the choices of the course computation: which epochs, which model
export const epochForm = (p, redraw) =>
  form(
    field({
      label: T("Çözüm düzeni", "Layout of the solution"),
      type: "select",
      value: p.lay || "one",
      opts: [
        ["one", T("Seçtiğim epoklar birlikte", "The chosen epochs together")],
        [
          "ten",
          T(
            "Dönem ödevi: 4 epok ayrı ve birlikte, C1C ve C2W (10 çözüm)",
            "Term project: 4 epochs apart and together, C1C and C2W (10 solutions)"
          )
        ]
      ],
      on: (v) => {
        p.lay = v;
        if (v === "ten") {
          p.start = "00:00:00";
          p.n = 4;
          p.gap = 360;
        }
        redraw();
      }
    }),
    field({
      label: T("Uydu konumu", "Satellite position"),
      type: "select",
      value: p.simple ? "s" : "t",
      opts: [
        ["t", T("Sinyalin çıktığı anda (doğrusu)", "At transmission (correct)")],
        ["s", T("SP3'ün epok satırı (basit ders yolu)", "SP3 line of the epoch (simplified)")]
      ],
      on: (v) => (p.simple = v === "s"),
      help: T(
        "Basit yol onlarca metre sapar; nedenini rapor gösterir.",
        "The simplified way is tens of metres off; the report shows why."
      )
    }),
    field({
      label: T("İlk epok (GPS zamanı)", "First epoch (GPS time)"),
      value: p.start,
      on: (v) => (p.start = v)
    }),
    field({
      label: T("Epok sayısı", "Number of epochs"),
      type: "num",
      value: p.n,
      on: (v) => (p.n = Math.max(1, Math.min(8, Math.round(v))))
    }),
    field({
      label: T("Epoklar arası", "Spacing"),
      type: "num",
      unit: T("dk", "min"),
      value: p.gap,
      on: (v) => (p.gap = v)
    }),
    field({
      label: T("Troposfer modeli", "Troposphere model"),
      type: "select",
      value: p.trop,
      opts: [
        ["saas", "Saastamoinen"],
        ["hopfield", "Hopfield"],
        ["hopmod", T("Düzeltilmiş Hopfield", "Modified Hopfield")],
        ["none", T("Kullanma", "None")]
      ],
      on: (v) => (p.trop = v)
    }),
    field({
      label: T("Ölçü", "Observable"),
      type: "select",
      value: p.mode,
      opts: [
        ["if", T("İyonosfersiz (iki frekans)", "Ionosphere-free (two frequencies)")],
        ["single", T("Tek frekans", "Single frequency")],
        ["C1C", T("Yalnız C/A kodu (C1C, GPS)", "C/A code only (C1C, GPS)")],
        ["C2W", T("Yalnız P(Y) kodu (C2W, GPS)", "P(Y) code only (C2W, GPS)")]
      ],
      on: (v) => (p.mode = v)
    }),
    field({
      label: T("Takımlar", "Constellations"),
      type: "select",
      value: p.sys,
      opts: [
        ["G", "GPS"],
        ["GE", "GPS + Galileo"],
        ["GREC", T("Hepsi", "All")]
      ],
      on: (v) => (p.sys = v)
    }),
    field({
      label: T("Yörünge", "Orbits"),
      type: "select",
      value: p.orbit,
      opts: [
        ["auto", T("Varsa SP3", "SP3 if loaded")],
        ["brdc", T("Yayın yörüngesi", "Broadcast")]
      ],
      on: (v) => (p.orbit = v)
    }),
    field({
      label: T("Yükseklik maskesi", "Elevation mask"),
      type: "num",
      unit: "°",
      value: p.mask ?? 10,
      on: (v) => (p.mask = v)
    })
  );
// ---- chosen epochs only: small files of the day, and what the side files say
const PRE = () => [
  ["noon", T("Öğle epoğu", "The midday epoch"), "12:00:00"],
  ["four", T("Günün dört epoğu", "Four epochs of the day"), "00, 06, 12, 18"],
  ["own", T("Kendi saatlerim", "My own times"), T("Bir ya da birkaç saat yaz.", "Write one or more times.")],
  [
    "step",
    T("Eşit aralıkla seyrelt", "Thin out evenly"),
    T("Örneğin 15 dakikada bir epok.", "For example one epoch every 15 minutes.")
  ]
];
const timesOf = (p, base) => {
  const day = Math.floor(base / 86400) * 86400;
  if (p.set === "noon") return [day + 43200];
  if (p.set === "four") return [0, 21600, 43200, 64800].map((s) => day + s);
  const L = String(p.list || "")
    .split(/[;,\s]+/)
    .filter(Boolean)
    .map((s) => fromHms(base, /:/.test(s) ? (s.split(":").length < 3 ? s + ":00" : s) : s + ":00:00"));
  if (!L.length || !L.every(Number.isFinite))
    throw {
      msg: M(
        "Saatleri 12:00:00 biçiminde yaz; birden çoksa aralarına boşluk koy.",
        "Write the times as 12:00:00, separated by spaces."
      )
    };
  return [...new Set(L)].sort((a, b) => a - b);
};
function reducePanel(p, f, redraw) {
  const q = (p.r ||= { set: "noon", sys: "GREC", off: [], nav: "near", side: 4, out: "sum" }),
    KN = {
      obs: T("Gözlem", "Observations"),
      sp3: T("Hassas yörünge", "Precise orbits"),
      met: T("Hava ölçüleri", "Weather"),
      nav: T("Yayın yörüngesi", "Broadcast orbits"),
      ssc: T("ITRF koordinatı", "ITRF coordinate")
    },
    U = S.files.filter((x) => KN[x.kind]),
    go = h("div"),
    base = f ? f.t0 : U.find((x) => x.t0)?.t0;
  if (!U.length || !base) return null;
  const kinds = [...new Set(U.map((x) => x.kind))],
    on = kinds.filter((k) => !q.off.includes(k)),
    fail = (e) => clear(go).append(errNote(e));
  const make = async (what) => {
    try {
      const ids = U.filter((x) => on.includes(x.kind)).map((x) => x.id);
      if (!ids.length)
        throw { msg: M("En az bir dosya türü seçili kalsın.", "Keep at least one kind of file selected.") };
      const sys = q.sys,
        stepped = q.set === "step",
        a = stepped ? { step: (q.every || 15) * 60 } : { times: timesOf(q, base) };
      if (what === "thin" || stepped) {
        const L = await run("thin", {
          ids,
          ...a,
          sys,
          side: q.side,
          navWin: q.nav === "near" ? undefined : +q.nav,
          lang: ui.lang
        });
        q.done = {
          L: L.map((x) => ({ name: x.name, bytes: x.bytes, n: x.n, total: x.total, picks: x.picks })),
          itrf: null
        };
        q.rep = null;
      } else {
        const r = await run("digest", {
          ids,
          ...a,
          obs: f?.id,
          sys,
          side: q.side,
          navWin: q.nav === "near" ? undefined : +q.nav,
          lang: ui.lang
        });
        q.done = { L: r.files.map((x, i) => ({ ...x, ...r.info[i] })), itrf: r.itrf };
        q.rep = r.side ? sideReport(r.side, { name: f?.marker || "", files: r.info.map((x) => x.src) }) : null;
        if (r.itrf)
          addPoint({
            name: `${r.itrf.id} ITRF`,
            x: r.itrf.x,
            frame: r.itrf.frame.split("-")[0],
            src: M(`ITRF listesi, ${r.itrf.year.toFixed(3)}`, `ITRF listing, ${r.itrf.year.toFixed(3)}`),
            s: r.itrf.s
          });
      }
      redraw();
    } catch (e) {
      fail(e);
    }
  };
  const box = panel(
    T("İstediğin epoklara sadeleştir", "Reduce to the epochs you want"),
    h(
      "p",
      T(
        "Büyük günlük dosyalardan yalnız seçtiğin anları alır. Satırlar özgün dosyadan aynen kopyalanır, hiçbir sayı değişmez. Yan dosyalar isteğe bağlıdır: yörünge, hava, navigasyon ve ITRF kaydı da aynı epoklar için toplanıp değerlendirilir.",
        "Takes only the moments you choose out of the large daily files. Lines are copied as they stand; no number changes. The side files are optional: orbits, weather, navigation and the ITRF record are collected and evaluated for the same epochs."
      )
    ),
    options(PRE(), q.set, (v) => {
      q.set = v;
      q.done = null;
      redraw();
    }),
    h("div", { style: "height:14px" }),
    form(
      q.set === "own"
        ? field({
            label: T("Saatler (GPS zamanı)", "Times (GPS time)"),
            value: q.list ?? "12:00:00",
            ph: "11:30:00 12:00:00",
            on: (v) => (q.list = v)
          })
        : null,
      q.set === "step"
        ? field({
            label: T("Kaç dakikada bir?", "Every how many minutes?"),
            type: "num",
            unit: T("dk", "min"),
            value: q.every ?? 15,
            on: (v) => (q.every = Math.max(0.5, v))
          })
        : null,
      field({
        label: T("Takımlar", "Constellations"),
        type: "select",
        value: q.sys,
        opts: [
          ["GREC", T("Hepsi", "All")],
          ["G", "GPS"],
          ["GE", "GPS + Galileo"],
          ["GR", "GPS + GLONASS"]
        ],
        on: (v) => (q.sys = v)
      }),
      kinds.includes("sp3") && q.set !== "step"
        ? field({
            label: T("Epoğun iki yanından alınacak SP3 düğümü", "SP3 nodes on each side of the epoch"),
            type: "select",
            value: q.side,
            opts: [
              [0, T("Yalnız epok", "The epoch alone")],
              [2, T("2 (30 dakika)", "2 (30 minutes)")],
              [4, T("4 (dokuz noktalı Lagrange)", "4 (nine-point Lagrange)")],
              [5, T("5 (on bir noktalı)", "5 (eleven points)")]
            ],
            on: (v) => (q.side = +v)
          })
        : null,
      kinds.includes("nav") && q.set !== "step"
        ? field({
            label: T("Navigasyon kayıtları", "Navigation records"),
            type: "select",
            value: q.nav,
            opts: [
              ["near", T("Her uydunun en yakın kaydı", "The nearest record of each satellite")],
              ["2", T("±2 saat", "±2 hours")],
              ["4", T("±4 saat", "±4 hours")]
            ],
            on: (v) => (q.nav = v)
          })
        : null
    ),
    h(
      "div.row",
      { style: "margin-top:12px", role: "group", "aria-label": T("Toplanacak dosyalar", "Files to collect") },
      kinds.map((k) =>
        h(
          "label.chk",
          h("input", {
            type: "checkbox",
            checked: on.includes(k),
            onchange: (e) => {
              q.off = q.off.filter((x) => x !== k);
              if (!e.target.checked) q.off.push(k);
            }
          }),
          KN[k]
        )
      )
    ),
    h(
      "div.bar",
      q.set === "step" ? null : btn(T("Topla ve değerlendir", "Collect and evaluate"), () => make("sum"), { go: true }),
      btn(
        q.set === "step"
          ? T("Dosyaları seyrelt", "Thin the files")
          : T("Başka program için kısa dosyalar", "Short files for other programs"),
        () => make("thin"),
        {
          go: q.set === "step",
          title: T(
            "Başlığı yeni epoklara uyarlanmış geçerli RINEX ve SP3",
            "Valid RINEX and SP3 with headers adapted to the new epochs"
          )
        }
      )
    ),
    go
  );
  if (q.done) {
    const L = q.done.L;
    box.append(
      h(
        "div.files",
        { style: "margin-top:16px" },
        L.map((x) =>
          h(
            "div.file",
            h(
              "span.k",
              { obs: KN.obs, sp3: KN.sp3, met: KN.met, nav: KN.nav, itrf: KN.ssc }[x.kind.toLowerCase()] || ""
            ),
            h(
              "span.n",
              x.name,
              h(
                "div.i",
                x.kind === "ITRF"
                  ? T(
                      `İstasyonun ${x.n} çözüm dönemi, ${mb(x.bytes.length)}`,
                      `${x.n} solution intervals of the station, ${mb(x.bytes.length)}`
                    )
                  : T(
                      `${x.total} kaydın ${x.n} tanesi, ${mb(x.bytes.length)}`,
                      `${x.n} of ${x.total} records, ${mb(x.bytes.length)}`
                    ),
                (x.picks || []).some((z) => Math.abs(z.gap) > 0.5) && x.kind.toLowerCase() !== "sp3"
                  ? T(
                      " · istenen anda kayıt yok, en yakını alındı",
                      " · no record at that moment, the nearest was taken"
                    )
                  : ""
              )
            ),
            h(
              "span.row",
              btn(T("indir", "download"), () => saveFile(x.name, x.bytes, "text/plain"), { sm: true })
            )
          )
        )
      )
    );
    if (L.length > 1)
      box.append(
        h(
          "div.bar",
          btn(T("Hepsini ZIP olarak indir", "Download all as ZIP"), async () =>
            saveFile(
              `${f?.marker || "geodazi"}_${dayOf(base).replace(/-/g, "")}_${ui.lang === "tr" ? "ozet" : "summary"}.zip`,
              await run("zipped", { files: L.map((x) => ({ name: x.name, bytes: x.bytes })) }),
              "application/zip"
            )
          )
        )
      );
  }
  return [box, q.rep ? reportView(q.rep) : null];
}
export function data(root, redraw) {
  const p = st("data", () => {
      const c = gps2cal(unixToGps(Date.now()) - 86400);
      return {
        date: `${c.y}-${String(c.mo).padStart(2, "0")}-${String(c.d).padStart(2, "0")}`,
        sta: "ISTA00TUR",
        w: {}
      };
    }),
    L = byKind("obs"),
    f = L.find((q) => q.id === +p.obs) || L[0];
  root.append(
    head(
      T("Dosyalar ve ürünler", "Files and products"),
      T(
        "Her dosya buraya bırakılır: tür içerikten tanınır, sıkıştırma açılır, CRINEX RINEX'e çevrilir. Tarihi seçince o günün gereken bütün ürünleri adıyla çıkar.",
        "Drop any file here: the type is recognised by content, archives are opened, CRINEX becomes RINEX. Pick a date and every product of that day is listed by name."
      )
    ),
    panel(T("Yüklü dosyalar", "Loaded files"), fileBox())
  );
  if (S.files.length > 1)
    root.append(
      h(
        "div.bar",
        { style: "margin:0 0 16px" },
        L.length > 1
          ? btn(
              T("Aynı noktanın dosyalarını birleştir", "Merge files of the same point"),
              async () => {
                try {
                  await run("merge", { ids: L.map((q) => q.id) });
                  S.files = await run("list");
                  emit("files");
                } catch (e) {
                  toast(e.msg || e.message);
                }
              },
              { sm: true }
            )
          : null,
        btn(
          T("Hepsini kaldır", "Remove all"),
          async () => {
            await run("clear");
            S.files = [];
            emit("files");
          },
          { sm: true }
        )
      )
    );
  if (f) {
    const go = h("div");
    root.append(
      panel(
        T("Kes, seyrelt, RINEX olarak kaydet", "Cut, thin out, save as RINEX"),
        h(
          "p",
          T(
            "Yalnız istediğin saatleri ve takımları içeren yeni bir RINEX 3 dosyası yazar. Telefon kaydı, RTCM akışı ve CRINEX de böyle RINEX'e çevrilir.",
            "Writes a new RINEX 3 file with only the hours and constellations you want. Phone logs, RTCM streams and CRINEX are converted to RINEX the same way."
          )
        ),
        L.length > 1
          ? form(
              field({
                label: T("Dosya", "File"),
                type: "select",
                value: f.id,
                opts: obsList(),
                on: (v) => {
                  p.obs = +v;
                  p.w = {};
                  redraw();
                }
              })
            )
          : null,
        h("div", { style: "height:10px" }),
        windowForm(p.w, f, redraw, { mask: false }),
        h(
          "div.bar",
          btn(
            T("RINEX indir", "Download RINEX"),
            async () => {
              try {
                const a = windowArgs(p.w, f),
                  r = await run("rinex", { obs: f.id, ...a });
                saveFile(`${f.marker || "geodazi"}_${dayOf(f.t0).replace(/-/g, "")}.rnx`, r.bytes, "text/plain");
                toast({ tr: `${r.n} epok, ${mb(r.bytes.length)}`, en: `${r.n} epochs, ${mb(r.bytes.length)}` });
              } catch (e) {
                clear(go).append(errNote(e));
              }
            },
            { go: true }
          ),
          btn(T("Kalite raporu", "Quality report"), async () => {
            try {
              const { r } = await job(go, M("Kalite inceleniyor", "Checking the quality"), (cb) =>
                run("quality", { id: f.id }, cb)
              );
              p.q = qualityReport(r, f);
              redraw();
            } catch {
              /* shown */
            }
          })
        ),
        go
      )
    );
    if (p.q) root.append(reportView(p.q));
    if (f.phone)
      root.append(
        panel(
          T("Telefonun ölçebildikleri", "What this phone can measure"),
          h(
            "dl.kv",
            [
              [
                T("Faz ölçüsü (ADR)", "Carrier phase (ADR)"),
                f.phone.adr
                  ? T(
                      `Var, ölçülerin %${(f.phone.adrShare * 100).toFixed(0)}'i`,
                      `Yes, ${(f.phone.adrShare * 100).toFixed(0)} % of the observations`
                    )
                  : T("Yok: yalnız kod konumu yapılabilir", "No: only code positions are possible")
              ],
              [
                T("İkinci frekans (L5/E5a)", "Second frequency (L5/E5a)"),
                f.phone.l5
                  ? T(`Var, %${(f.phone.l5Share * 100).toFixed(0)}`, `Yes, ${(f.phone.l5Share * 100).toFixed(0)} %`)
                  : T("Yok", "No")
              ],
              [T("Faz sıçraması payı", "Share of cycle slips"), `${(f.phone.slipShare * 100).toFixed(1)} %`],
              [T("Epok başına ölçü", "Observations per epoch"), f.phone.perEpoch.toFixed(1)],
              [T("Kesinti", "Gaps"), f.phone.gaps]
            ].map((r) => h("div", h("dt", r[0]), h("dd", String(r[1]))))
          )
        )
      );
  }
  const rp = reducePanel(p, f, redraw);
  if (rp) root.append(...rp.filter(Boolean));
  const c = p.date.split("-").map(Number),
    t = c.length === 3 && c.every(Number.isFinite) ? cal2gps(c[0], c[1], c[2], 12) : NaN;
  root.append(
    panel(
      T("Günün ürünleri", "Products of a day"),
      h(
        "p",
        T(
          "Tarih, GPS haftası ve yılın günü arasındaki hesabı sen yapma: gün seç, dosya adları ve adresleri çıksın. Kesin ürünler yaklaşık üç hafta sonra yayımlanır.",
          "No need to work out GPS week and day of year: pick a day and the file names and addresses appear. Final products are published after about three weeks."
        )
      ),
      form(
        field({
          label: T("Gün", "Day"),
          type: "date",
          value: p.date,
          on: (v) => {
            p.date = v;
            redraw();
          }
        }),
        field({
          label: T("Sürekli istasyon", "Permanent station"),
          type: "select",
          value: p.sta,
          opts: STATIONS.map((s) => [s.id, `${s.id.slice(0, 4)}: ${s.name}`]),
          on: (v) => {
            p.sta = v;
            redraw();
          }
        })
      ),
      h("div", { style: "height:8px" }),
      Number.isFinite(t) ? productBox(t, { station: p.sta, all: true }) : null
    )
  );
}
