// Geodazi core — reports of the satellite part. Each function turns a result into one bilingual report with its explanation.
import { M } from "./msg.js";
import { Report, num, tr } from "./report.js";
import * as D from "./draw.js";
import { fmtGps, decimalYear, gnssDay } from "./time.js";
import { dms, ecef2geo, enuMat, ecef2enu, tm3 } from "./geo.js";
import { itrf, shift, plateVelocity, FRAMES } from "./datum.js";
import { compareXyz } from "./compare.js";
import { rainIndex } from "./tropo.js";
import { R2D } from "./const.js";
export const FRAME = (f) => {
  const k = String(f || "").toUpperCase();
  return /20/.test(k)
    ? "ITRF2020"
    : /14/.test(k)
      ? "ITRF2014"
      : /08/.test(k)
        ? "ITRF2008"
        : FRAMES.includes(k)
          ? k
          : "ITRF2020";
};
const mm = (v, d = 1) => num(v * 1000, d),
  dur = (s) => {
    const h = Math.floor(s / 3600 + 1e-6),
      m = Math.round((s - h * 3600) / 60);
    return M(`${h} sa ${m} dk`, `${h} h ${m} min`);
  },
  SG = { G: "GPS", R: "GLONASS", E: "Galileo", C: "BeiDou", J: "QZSS" },
  sys = (s) => [...s].map((c) => SG[c] || c).join(", "),
  geoRows = (g, s) => [
    [M("Enlem", "Latitude"), dms(g.lat, 5), mm(s[1])],
    [M("Boylam", "Longitude"), dms(g.lon, 5), mm(s[0])],
    [M("Elipsoit yüksekliği", "Ellipsoidal height"), num(g.h, 4, { u: "m" }), mm(s[2])]
  ];
const comp = [M("Bileşen", "Component"), { h: M("Değer", "Value"), a: "r" }, { h: "σ", u: "mm" }],
  proj = (P) => [
    [`TM${P.tm.cm}`, num(P.tm.e, 4), num(P.tm.n, 4), num(P.tm.k, 8), num(P.tm.gamma * R2D, 5)],
    [P.utm.name, num(P.utm.e, 4), num(P.utm.n, 4), num(P.utm.k, 8), num(P.utm.gamma * R2D, 5)]
  ],
  projCols = [
    M("İzdüşüm", "Projection"),
    { h: M("Sağa (Y)", "Easting"), u: "m" },
    { h: M("Yukarı (X)", "Northing"), u: "m" },
    M("Ölçek", "Scale"),
    { h: M("Meridyen yakınsaması", "Convergence"), u: "°" }
  ];
// how a point gets from the satellites' frame to the national frame, step by step
export function turefBlock(R, x, frame, t, vel) {
  // vel: {v:[..] (frame of the solution), src: M} | null
  const ep = decimalYear(t),
    f = FRAME(frame),
    v = vel && vel.v ? vel.v : plateVelocity(x, vel?.plate || "EURA"),
    a = itrf(x, f, "ITRF96", ep, v),
    y = shift(a.x, a.v, ep, 2005),
    g = ecef2geo(...y),
    E = enuMat(g.lat, g.lon),
    z = tm3(g.lat, g.lon),
    d1 = ecef2enu(
      E,
      a.x.map((q, i) => q - x[i])
    ),
    d2 = ecef2enu(
      E,
      y.map((q, i) => q - a.x[i])
    ),
    src =
      vel?.src ||
      (vel?.plate === "ANAT"
        ? M("Anadolu levhası (McClusky ve ark. 2000 kutbu)", "Anatolian plate (pole of McClusky et al. 2000)")
        : M("Avrasya levhası (ITRF2020 levha modeli)", "Eurasian plate (ITRF2020 plate model)"));
  R.h(M("TUREF koordinatı (ITRF96, 2005.0)", "TUREF coordinate (ITRF96, epoch 2005.0)"))
    .p(
      M(
        `Türkiye'de pafta ve proje koordinatları TUREF'tedir: ITRF96 çerçevesi, 2005.0 epoğu, GRS80 elipsoidi. Çözüm ise ${f} çerçevesinde ve ölçü anındadır (${ep.toFixed(3)}). Geçiş iki adımdır: önce aynı anda çerçeve değişir, sonra nokta hızıyla 2005.0'a geri taşınır.`,
        `Maps and projects in Türkiye use TUREF: the ITRF96 frame at epoch 2005.0 on the GRS80 ellipsoid. The solution is in ${f} at the time of measurement (${ep.toFixed(3)}). The transfer has two steps: change the frame at the same epoch, then carry the point back to 2005.0 with its velocity.`
      )
    )
    .table(
      [
        M("Adım", "Step"),
        { h: M("Doğu", "East"), u: "mm" },
        { h: M("Kuzey", "North"), u: "mm" },
        { h: M("Yukarı", "Up"), u: "mm" }
      ],
      [
        [M(`${f} → ITRF96, epok ${ep.toFixed(3)}`, `${f} → ITRF96 at ${ep.toFixed(3)}`), ...d1.map((q) => mm(q))],
        [M(`Epok ${ep.toFixed(3)} → 2005.0`, `Epoch ${ep.toFixed(3)} → 2005.0`), ...d2.map((q) => mm(q))]
      ],
      { caption: M("Uygulanan değişimler", "Applied changes") }
    )
    .table(
      [M("Bileşen", "Component"), { h: M("Değer", "Value"), a: "r" }],
      [
        ["X", num(y[0], 4, { u: "m" })],
        ["Y", num(y[1], 4, { u: "m" })],
        ["Z", num(y[2], 4, { u: "m" })],
        [M("Enlem", "Latitude"), dms(g.lat, 5)],
        [M("Boylam", "Longitude"), dms(g.lon, 5)],
        [M("Elipsoit yüksekliği", "Ellipsoidal height"), num(g.h, 4, { u: "m" })],
        [M(`TM${z.cm} sağa (Y)`, `TM${z.cm} easting`), num(z.e, 4, { u: "m" })],
        [M(`TM${z.cm} yukarı (X)`, `TM${z.cm} northing`), num(z.n, 4, { u: "m" })]
      ],
      { caption: "TUREF" }
    )
    .kv([
      [
        M("Kullanılan hız (yıllık)", "Velocity used (per year)"),
        ecef2enu(E, a.v)
          .map((q, i) => ["E ", "N ", "U "][i] + (q * 1000).toFixed(1))
          .join("  ") + " mm"
      ],
      [M("Hızın kaynağı", "Source of the velocity"), src]
    ]);
  if (!vel?.v)
    R.note(
      "warn",
      M(
        "Hız levha modelinden alındı. Türkiye'de levha sınırları nedeniyle model gerçek hızdan yılda birkaç milimetre ile santimetre arasında ayrılabilir; 2005'ten bugüne fark desimetreyi bulabilir. Resmî işte TUSAGA-Aktif ya da TUTGA noktalarının yayımlanmış hızını gir veya ağı bu noktalara bağla.",
        "The velocity comes from a plate model. Near the plate boundaries in Türkiye the model may differ from the true velocity by millimetres to a centimetre per year, up to a decimetre since 2005. For official work enter the published velocity of a TUSAGA-Aktif or TUTGA station, or tie the network to such stations."
      )
    );
  return { x: y, v: a.v, geo: g, tm: z };
}
export function pppReport(r, o = {}) {
  const s = [0, 4, 8].map((i) => Math.sqrt(r.Qenu[i])),
    sx = [0, 4, 8].map((i) => Math.sqrt(r.Q[i])),
    f = FRAME(r.frame),
    P = r.place,
    d = gnssDay(r.tMean),
    name = o.name || r.marker || r.file,
    wide = r.step > 60;
  const R = new Report({
    kind: "ppp",
    title: M(`Statik nokta: ${name}`, `Static point: ${name}`),
    subtitle: M(
      `Hassas nokta konumlama (PPP), ${fmtGps(r.t0).slice(0, 10)}`,
      `Precise point positioning (PPP), ${fmtGps(r.t0).slice(0, 10)}`
    ),
    meta: [
      [M("Dosya", "File"), r.file],
      [M("Süre", "Duration"), dur(r.t1 - r.t0)],
      [
        M("Başlangıç – bitiş (GPS zamanı)", "Start – end (GPS time)"),
        `${fmtGps(r.t0).slice(0, 16)} – ${fmtGps(r.t1).slice(5, 16)}`
      ],
      [
        M("GPS haftası / gün / yılın günü", "GPS week / day / day of year"),
        `${d.week ?? ""} / ${d.dow ?? ""} / ${d.doy ?? ""}`
      ],
      [M("Alıcı", "Receiver"), r.rec || "–"],
      [
        M("Anten ve yüksekliği", "Antenna and height"),
        `${(r.ant || "–").replace(/\s+/g, " ")}, ${r.dHEN[0].toFixed(4)} m`
      ],
      [
        M("Yörünge ve saat", "Orbits and clocks"),
        M(`${r.orbit || ""} ${r.clkSrc}, ${r.clkDt} s`, `${r.orbit || ""} ${r.clkSrc}, ${r.clkDt} s`)
      ],
      [M("Kullanılan takımlar", "Constellations used"), sys(r.opt.sys)]
    ]
  });
  R.h(M("Sonuç", "Result"))
    .p(
      M(
        `Aşağıdaki koordinat ${f} çerçevesinde ve ölçünün ortasındaki andadır (${decimalYear(r.tMean).toFixed(4)}). Verilen σ bir standart sapmadır; %95 güven için yatayda 2.45, düşeyde 1.96 ile çarp.`,
        `The coordinate below is in ${f} at the middle of the session (${decimalYear(r.tMean).toFixed(4)}). σ is one standard deviation; for 95 % confidence multiply by 2.45 horizontally and by 1.96 vertically.`
      )
    )
    .table(
      comp,
      [
        ["X", num(r.x[0], 4, { u: "m" }), mm(sx[0])],
        ["Y", num(r.x[1], 4, { u: "m" }), mm(sx[1])],
        ["Z", num(r.x[2], 4, { u: "m" }), mm(sx[2])],
        ...geoRows(P.geo, s)
      ],
      {
        caption: M(`${f}, epok ${decimalYear(r.tMean).toFixed(4)}`, `${f}, epoch ${decimalYear(r.tMean).toFixed(4)}`),
        sheet: M("Koordinat", "Coordinates")
      }
    )
    .table(projCols, proj(P), {
      caption: M("Düzlem koordinatlar (aynı çerçeve ve epok)", "Plane coordinates (same frame and epoch)")
    })
    .kv([
      [M("Geoit yüksekliği N (EGM96)", "Geoid height N (EGM96)"), num(P.N, 3, { u: "m" })],
      [
        M("Yaklaşık ortometrik yükseklik H = h − N", "Approximate orthometric height H = h − N"),
        num(P.H, 3, { u: "m" }),
        M(
          "EGM96 Türkiye'de birkaç desimetre sapabilir; santimetre için yerel geoit kullan.",
          "EGM96 may be off by a few decimetres in Türkiye; use a local geoid for centimetres."
        )
      ]
    ]);
  if (r.opt.mode === "kinematic")
    R.note(
      "info",
      M(
        "Kinematik çözüm: her epok ayrı bir konumdur; tablodaki değer son epoğa aittir.",
        "Kinematic solution: every epoch is its own position; the table shows the last epoch."
      )
    );
  for (const l of r.log) R.note("info", l);
  if (o.turef !== false) R.turef = turefBlock(R, r.x, r.frame, r.tMean, o.vel);
  R.h(M("Bu nokta ağa nasıl bağlandı?", "How is this point tied to the network?"))
    .p(
      M(
        `Yerde ikinci bir alıcı kullanılmadı. Bağlantı uydular üzerinden kuruldu: yörünge ve saatler, dünyaya yayılmış yüzlerce IGS istasyonunun ortak dengelemesinden gelir ve ${f} çerçevesini taşır. Nokta bu yörüngelere göre bulunduğu için aynı çerçeveye oturur. Yerel bir ağ kuracaksan bu noktayı bilinen nokta olarak ver; öteki noktalar baz vektörleriyle ona bağlanır.`,
        `No second receiver on the ground was used. The tie runs through the satellites: their orbits and clocks come from a joint adjustment of hundreds of IGS stations around the world and carry the ${f} frame. Because the point is computed relative to these orbits, it falls into the same frame. To build a local network, give this point as a known point; the others connect to it with baseline vectors.`
      )
    )
    .f(
      M(
        "P₃ = ρ + c·dt − c·dT + Z·m(E) ,   L₃ = ρ + c·dt − c·dT + Z·m(E) + λ·B",
        "P₃ = ρ + c·dt − c·dT + Z·m(E) ,   L₃ = ρ + c·dt − c·dT + Z·m(E) + λ·B"
      ),
      M(
        "İki frekans birleştirilerek iyonosfer giderilir. Bilinmeyenler: konum, alıcı saati dt, ıslak zenit gecikmesi Z ve her uydu geçişi için bir belirsizlik B. Uydu saati dT üründen alınır.",
        "Two frequencies are combined to remove the ionosphere. Unknowns: position, receiver clock dt, wet zenith delay Z and one ambiguity B per satellite pass. The satellite clock dT comes from the product."
      )
    );
  const S = r.series,
    tk = (k) => S.map((q) => [q.t, q.enu[k] * 1000]),
    lim =
      Math.max(
        20,
        ...S.slice(Math.floor(S.length * 0.3)).map((q) => Math.max(...q.enu.map((v) => Math.abs(v * 1000))))
      ) * 1.4;
  R.h(M("Çözüm nasıl oturdu?", "How did the solution settle?")).fig(
    (t) =>
      D.lineChart({
        h: 270,
        x: { type: "time", label: t("GPS zamanı", "GPS time") },
        y: {
          label: t("Son değere göre fark (mm)", "Difference to the final value (mm)"),
          min: -lim,
          max: lim,
          unit: "mm"
        },
        series: [
          { name: t("Doğu", "East"), c: "s1", pts: tk(0) },
          { name: t("Kuzey", "North"), c: "s2", pts: tk(1) },
          { name: t("Yukarı", "Up"), c: "s3", pts: tk(2) }
        ]
      }),
    M(
      "Koordinatın son değere yakınsaması. Başlangıçta fark büyüktür; uydular yer değiştirip belirsizlikler çözüldükçe milimetrelere iner.",
      "Convergence of the coordinate to its final value. The differences are large at first and fall to millimetres as the satellites move and the ambiguities settle."
    )
  );
  R.fig(
    (t) =>
      D.lineChart({
        h: 230,
        x: { type: "time", label: t("GPS zamanı", "GPS time") },
        y: { label: t("Zenit gecikmesi (m)", "Zenith delay (m)"), dec: 3, unit: "m" },
        series: [
          { name: "Geodazi", c: "s1", pts: S.map((q) => [q.t, q.ztd]) },
          ...(r.tro
            ? [
                {
                  name: t("Karşılaştırma dosyası", "Comparison file"),
                  c: "s2",
                  pts: r.tro.rows.map((q) => [q[0], q[1]])
                }
              ]
            : [])
        ],
        bands: [{ c: "s1", pts: S.map((q) => [q.t, q.ztd - q.szwd, q.ztd + q.szwd]) }]
      }),
    r.tro
      ? M(
          `Troposferin zenitteki toplam gecikmesi. Yüklenen .tro dosyasıyla ortalama fark ${(r.tro.mean * 1000).toFixed(1)} mm, saçılma ${(r.tro.sd * 1000).toFixed(1)} mm.`,
          `Total delay of the troposphere at the zenith. Mean difference to the loaded .tro file ${(r.tro.mean * 1000).toFixed(1)} mm, scatter ${(r.tro.sd * 1000).toFixed(1)} mm.`
        )
      : M(
          "Troposferin zenitteki toplam gecikmesi. Islak kısmı su buharını taşır; “Troposfer ve hava” bölümü bundan yağabilir su miktarını hesaplar.",
          "Total delay of the troposphere at the zenith. Its wet part carries the water vapour; the “Troposphere and weather” section turns it into precipitable water."
        )
  );
  const ok = r.resid.filter((q) => Number.isFinite(q[4]));
  R.h(M("Artıklar ve uydular", "Residuals and satellites"))
    .fig(
      (t) =>
        D.lineChart({
          h: 230,
          x: { label: t("Yükseklik açısı (°)", "Elevation (°)"), min: 0, max: 90 },
          y: { label: t("Faz artığı (mm)", "Phase residual (mm)"), sym: true, unit: "mm" },
          series: [{ name: "", c: "s1", dots: true, op: 0.35, r: 1.5, pts: ok.map((q) => [q[3] * R2D, q[4] * 1000]) }],
          legendOn: false
        }),
      M(
        `İyonosfersiz faz artıkları. Karesel ortalama ${(r.rms.L * 1000).toFixed(1)} mm. Alçak uydularda atmosfer ve yansıma nedeniyle büyür.`,
        `Ionosphere-free phase residuals. Root mean square ${(r.rms.L * 1000).toFixed(1)} mm. They grow at low elevation because of the atmosphere and reflections.`
      )
    )
    .table(
      [
        M("Uydu", "Satellite"),
        { h: M("Epok", "Epochs") },
        { h: M("Faz", "Phase"), u: "mm" },
        { h: M("Kod", "Code"), u: "m" },
        { h: M("Atılan", "Rejected") }
      ],
      r.sats.map((q) => [q.sat, q.n, mm(q.l), num(q.p, 2), q.rej || 0]),
      {
        caption: M("Uydu başına artıkların karesel ortalaması", "Root mean square of the residuals per satellite"),
        sheet: M("Uydular", "Satellites")
      }
    );
  R.h(M("Hesap ayarları", "Processing settings")).kv([
    [M("İşlenen epok / ölçü", "Epochs / observations"), `${r.counts.ep} / ${r.counts.obs}`],
    [M("Epok aralığı", "Epoch interval"), `${Math.round(r.step)} s`],
    [M("Yükseklik maskesi", "Elevation mask"), `${r.opt.mask}°`],
    [M("Belirsizlik sayısı / faz sıçraması", "Ambiguities / cycle slips"), `${r.arcs.n} / ${r.arcs.slips}`],
    [
      M("Troposfer", "Troposphere"),
      r.opt.met
        ? M(
            "Kuru kısım: istasyonun basıncı. Islak kısım ve gradyanlar: çözülür",
            "Dry part: station pressure. Wet part and gradients: estimated"
          )
        : M(
            "Kuru kısım: GPT2 iklim modeli. Islak kısım ve gradyanlar: çözülür",
            "Dry part: GPT2 climate model. Wet part and gradients: estimated"
          )
    ],
    [M("Dünya gelgiti", "Solid Earth tide"), r.opt.tides ? M("Uygulandı", "Applied") : M("Kapalı", "Off")],
    [
      M("Kutup gelgiti", "Pole tide"),
      r.opt.erp ? M("Uygulandı", "Applied") : M("ERP dosyası yok; etkisi birkaç mm", "No ERP file; effect of a few mm")
    ],
    [
      M("Okyanus yüklemesi", "Ocean loading"),
      r.opt.blq
        ? M("Uygulandı", "Applied")
        : M("BLQ dosyası yok; İstanbul'da birkaç mm", "No BLQ file; a few mm in Istanbul")
    ],
    [
      M("Anten faz merkezi", "Antenna phase centre"),
      r.antenna
        ? r.antenna.replace(/\s+/g, " ") + " (IGS20)"
        : M("Alıcı anteni için kalibrasyon yok", "No calibration for the receiver antenna")
    ],
    [M("Birim ağırlık karesel ortalaması", "Unit-weight rms"), num(r.m0, 2)]
  ]);
  const C = (o.compare || []).filter((c) => c.x && Math.hypot(...c.x.map((v, i) => v - r.x[i])) < 50);
  if (C.length) {
    R.compare = C.map((c) => ({ ...c, ...compareXyz(r.x, c.x) }));
    R.h(M("Öteki hizmetlerle karşılaştırma", "Comparison with other services")).table(
      [
        M("Kaynak", "Source"),
        { h: M("Doğu", "East"), u: "mm" },
        { h: M("Kuzey", "North"), u: "mm" },
        { h: M("Yukarı", "Up"), u: "mm" },
        { h: M("Yatay", "Horizontal"), u: "mm" }
      ],
      R.compare.map((c) => [
        M(...["tr", "en"].map((L) => `${tr(c.source, L)}${c.frame ? ", " + c.frame : ""}`)),
        ...c.enu.map((v) => mm(v)),
        mm(c.h)
      ]),
      {
        caption: M("Geodazi eksi karşılaştırılan sonuç", "Geodazi minus the compared result"),
        note: M(
          "Aynı çerçeve ve epoktaki sonuçlar karşılaştırılır.",
          "Results in the same frame and epoch are compared."
        )
      }
    );
  }
  return R;
}
export function relReport(r, o = {}) {
  const stat = r.mode === "static",
    km = r.len / 1000,
    name = `${r.base} → ${r.rover}`,
    s = [0, 4, 8].map((i) => Math.sqrt(r.Qenu[i])),
    pct = (r.fixRate * 100).toFixed(1),
    R = new Report({
      kind: "rel",
      title: stat
        ? M(`Baz vektörü: ${name}`, `Baseline: ${name}`)
        : M(`Kinematik çözüm (RTK): ${name}`, `Kinematic solution (RTK): ${name}`),
      subtitle: M(
        `Çift fark çözümü, ${fmtGps(r.t0).slice(0, 10)}`,
        `Double-difference solution, ${fmtGps(r.t0).slice(0, 10)}`
      ),
      meta: [
        [M("Sabit istasyon dosyası", "Base file"), r.files[1]],
        [M("Gezici dosyası", "Rover file"), r.files[0]],
        [M("Ortak süre", "Common time"), dur(r.t1 - r.t0)],
        [M("Epok", "Epochs"), r.n],
        [
          M("Yörünge", "Orbits"),
          r.orbit === "sp3" ? M("Hassas (SP3)", "Precise (SP3)") : M("Yayın yörüngesi", "Broadcast")
        ],
        [
          M("Sinyaller", "Signals"),
          Object.entries(r.bands)
            .map(([k, b]) => `${SG[k]} ${b.map((q) => (k === "E" ? "E" : k === "C" ? "B" : "L") + q).join("+")}`)
            .join(", ")
        ]
      ]
    });
  R.h(M("Sonuç", "Result"));
  if (stat) {
    R.note(
      r.fixed ? "ok" : "warn",
      r.fixed
        ? M(
            `Belirsizlikler tamsayıya sabitlendi (oran testi ${r.ratio?.toFixed(1)}). Vektör santimetrenin altında doğruluktadır.`,
            `The ambiguities were fixed to integers (ratio test ${r.ratio?.toFixed(1)}). The vector is good to better than a centimetre.`
          )
        : r.phone
          ? M(
              "Telefon ölçüsü: belirsizlikler bilerek sabitlenmedi. Telefonun iç anteninde faz merkezi yöne göre santimetrelerce oynar; sonuç desimetre–metre düzeyindedir.",
              "Phone data: the ambiguities were left unfixed on purpose. The phase centre of a phone antenna moves by centimetres with direction; the result is at the decimetre to metre level."
            )
          : M(
              "Belirsizlikler tamsayıya sabitlenemedi; yüzer (float) çözüm verildi. Daha uzun ölç, engelleri azalt ya da daha yakın bir istasyon kullan.",
              "The ambiguities could not be fixed; a float solution is given. Measure longer, reduce obstructions or use a closer base station."
            )
    );
    R.table(
      ["", { h: "ΔX", u: "m" }, { h: "ΔY", u: "m" }, { h: "ΔZ", u: "m" }, { h: M("Uzunluk", "Length"), u: "m" }],
      [[M("Vektör", "Vector"), ...r.d.map((v) => num(v, 4)), num(r.len, 4)]],
      { caption: M("Baz vektörü (yer merkezli)", "Baseline vector (geocentric)") }
    ).table(
      ["", { h: M("Doğu", "East") }, { h: M("Kuzey", "North") }, { h: M("Yukarı", "Up") }],
      [
        [M("Fark (m)", "Difference (m)"), ...r.enu.map((v) => num(v, 4))],
        [M("σ (mm)", "σ (mm)"), ...s.map((v) => mm(v))]
      ],
      { caption: M("Sabit istasyonun yerel sisteminde", "In the local system of the base") }
    );
  } else
    R.kv([
      [M("Sabit çözüm oranı", "Fixed solutions"), `${pct} %`],
      [M("Baz uzunluğu", "Baseline length"), num(km, 3, { u: "km" })]
    ]);
  R.table(
    comp,
    [
      ["X", num(r.x[0], 4, { u: "m" }), null],
      ["Y", num(r.x[1], 4, { u: "m" }), null],
      ["Z", num(r.x[2], 4, { u: "m" }), null],
      ...geoRows(r.place.geo, s)
    ],
    {
      caption: stat
        ? M(
            "Yeni noktanın koordinatı (sabit istasyonun çerçevesinde)",
            "Coordinate of the new point (in the frame of the base)"
          )
        : M("Son epoğun koordinatı", "Coordinate of the last epoch")
    }
  ).table(projCols, proj(r.place), { caption: M("Düzlem koordinatlar", "Plane coordinates") });
  R.h(M("Bu nokta ağa nasıl bağlandı?", "How is this point tied to the network?"))
    .p(
      M(
        `İki alıcı aynı uyduları aynı anda ölçtü. Ölçüler önce alıcılar arasında, sonra uydular arasında çıkarıldı (çift fark): uydu saat hatası ve alıcı saat hatası tamamen düştü, ${km < 15 ? "bu kısa bazda atmosferin büyük kısmı da ortak olduğu için azaldı" : "uzun bazda kalan atmosfer etkisi modellenip kestirildi"}. Geriye kalan vektör, ${r.base} noktasının koordinatına eklendi. Yeni nokta bu yüzden ${r.base} hangi datumdaysa o datumdadır; sabit noktadaki hata aynen yeni noktaya geçer.`,
        `Both receivers measured the same satellites at the same time. The observations were subtracted between the receivers and then between the satellites (double difference): the satellite clock error and the receiver clock error cancel completely, and ${km < 15 ? "on this short baseline most of the atmosphere is common and drops out as well" : "on this long baseline the remaining atmosphere was modelled and estimated"}. The remaining vector was added to the coordinate of ${r.base}. The new point is therefore in the datum of ${r.base}; an error of the known point passes straight to the new one.`
      )
    )
    .f(
      "∇Δφ = ∇Δρ + λ·∇ΔN + ε",
      M(
        "∇Δ: iki uydu ve iki alıcı arasındaki çift fark, N: tamsayı belirsizlik. N doğru bulununca faz ölçüsü milimetrelik uzunluk olur.",
        "∇Δ: double difference of two satellites and two receivers, N: integer ambiguity. Once N is right, the phase becomes a length good to millimetres."
      )
    )
    .table(
      [M("Sabit nokta", "Known point"), { h: "X", u: "m" }, { h: "Y", u: "m" }, { h: "Z", u: "m" }],
      [[r.base, ...r.baseX.map((v) => num(v, 4))]],
      {
        note: r.baseGiven
          ? M("Koordinatı sen girdin.", "Entered by you.")
          : M(
              "Koordinat girilmediği için kod ölçüsünden alındı: vektör doğrudur ama mutlak konum birkaç metre kayık olabilir.",
              "No coordinate was given, so it was taken from code ranges: the vector is right but the absolute position may be off by metres."
            )
      }
    );
  if (!r.baseGiven)
    R.note(
      "warn",
      M(
        "Sabit noktanın gerçek koordinatını gir ya da önce “Statik nokta” ile bul.",
        "Enter the true coordinate of the base, or find it first with “Static point”."
      )
    );
  const S = r.series,
    q = (k) => S.filter((e) => e.q === k),
    u = stat || r.len < 1 ? 1000 : 1,
    un = u === 1 ? "m" : "mm";
  if (stat) {
    const L = S.slice(Math.floor(S.length * 0.05));
    const lim =
      Math.max(10, ...L.slice(L.length >> 1).map((e) => Math.max(...e.enu.map((v) => Math.abs(v * 1000))))) * 1.6;
    R.h(M("Çözümün gelişimi", "Progress of the solution")).fig(
      (t) =>
        D.lineChart({
          h: 250,
          x: { type: "time", label: t("GPS zamanı", "GPS time") },
          y: {
            label: t("Son değere göre fark (mm)", "Difference to the final value (mm)"),
            min: -lim,
            max: lim,
            unit: "mm"
          },
          series: [
            { name: t("Doğu", "East"), c: "s1", pts: S.map((e) => [e.t, e.enu[0] * 1000]) },
            { name: t("Kuzey", "North"), c: "s2", pts: S.map((e) => [e.t, e.enu[1] * 1000]) },
            { name: t("Yukarı", "Up"), c: "s3", pts: S.map((e) => [e.t, e.enu[2] * 1000]) }
          ]
        }),
      M("Statik çözümün son değere yakınsaması.", "Convergence of the static solution.")
    );
  } else {
    const T = r.track,
      e0 = T.reduce((a, p) => a + p[1], 0) / T.length,
      n0 = T.reduce((a, p) => a + p[2], 0) / T.length,
      col = { 1: "s1", 2: "s2", 4: "s4", 5: "s4" },
      nm = { 1: ["Sabit (fix)", "Fixed"], 2: ["Yüzer (float)", "Float"], 4: ["Kod (DGNSS)", "Code (DGNSS)"] },
      sets = (t) =>
        [4, 2, 1]
          .map((k) => ({
            name: t(...nm[k]),
            c: col[k],
            r: 1.8,
            op: 0.8,
            pts: T.filter((p) => (p[4] === 5 ? 4 : p[4]) === k).map((p) => [p[1] - e0, p[2] - n0])
          }))
          .filter((x) => x.pts.length);
    R.h(M("İz", "Track"))
      .fig(
        (t) =>
          D.planScatter({ w: 560, h: 560, sets: sets(t), unit: "m", labels: [t("Doğu", "East"), t("Kuzey", "North")] }),
        M(
          `Gezicinin yatay izi, orta nokta TM${r.place.tm.cm}: ${e0.toFixed(2)} , ${n0.toFixed(2)}. Yalnız “sabit” noktalar santimetre doğruluktadır.`,
          `Horizontal track of the rover around TM${r.place.tm.cm}: ${e0.toFixed(2)} , ${n0.toFixed(2)}. Only the “fixed” points are at centimetre level.`
        )
      )
      .fig(
        (t) =>
          D.lineChart({
            h: 200,
            x: { type: "time", label: t("GPS zamanı", "GPS time") },
            y: { label: t("Elipsoit yüksekliği (m)", "Ellipsoidal height (m)") },
            series: [{ name: "", c: "s1", pts: T.map((p) => [p[0], p[3]]), dots: true }],
            legendOn: false
          }),
        M("Yükseklik.", "Height.")
      )
      .table(
        [M("Çözüm türü", "Solution type"), { h: M("Epok", "Epochs") }, { h: "%" }],
        [
          [M("Sabit (fix), santimetre", "Fixed, centimetre"), q(1).length, num((q(1).length / S.length) * 100, 1)],
          [M("Yüzer (float), desimetre", "Float, decimetre"), q(2).length, num((q(2).length / S.length) * 100, 1)],
          [
            M("Kod farkı (DGNSS), metre", "Code difference, metre"),
            S.length - q(1).length - q(2).length,
            num(((S.length - q(1).length - q(2).length) / S.length) * 100, 1)
          ]
        ],
        { caption: M("Epokların dağılımı", "Distribution of the epochs") }
      );
    if (r.agree)
      R.h(M("Sabit çözümler doğru mu?", "Are the fixed solutions right?"))
        .p(
          M(
            "Aynı veri ikinci kez, Doppler ve hareket modeli kullanılmadan, sıfırdan çözüldü. İki çözümün konumu 6 cm içinde uyuşmayan epoklar “sabit” sayılmadı.",
            "The same data were solved a second time from nothing, without Doppler and without a movement model. Epochs whose two positions disagree by more than 6 cm are not counted as fixed."
          )
        )
        .kv([
          [M("İki çözümle doğrulanan epok", "Epochs confirmed by both solutions"), r.agree.ok],
          [M("Uyuşmadığı için yüzere indirilen", "Lowered to float because they disagree"), r.agree.clash],
          [M("Yalnız bir çözümde sabit", "Fixed in one solution only"), r.agree.alone]
        ]);
  }
  return R;
}
export function qualityReport(q, v, o = {}) {
  const R = new Report({
    kind: "quality",
    title: M(`Ölçü kalitesi: ${v.marker || v.name}`, `Data quality: ${v.marker || v.name}`),
    subtitle: v.name,
    meta: [
      [M("Başlangıç", "Start"), fmtGps(q.t0)],
      [M("Bitiş", "End"), fmtGps(q.t1)],
      [M("Epok aralığı", "Interval"), `${q.dt} s`],
      [M("Epok / beklenen", "Epochs / expected"), `${q.epochs} / ${q.expect} (${(q.complete * 100).toFixed(1)} %)`],
      [M("Kesinti", "Gaps"), q.gaps],
      [M("Faz sıçraması", "Cycle slips"), q.slips],
      [M("Epok başına uydu", "Satellites per epoch"), num(q.perEpoch, 1)],
      [
        M("Çift frekanslı takımlar", "Dual-frequency constellations"),
        q.dual.length ? sys(q.dual.join("")) : M("Yok", "None")
      ]
    ]
  });
  R.h(M("Değerlendirme", "Assessment")).note(
    q.dual.length && q.complete > 0.9 ? "ok" : "warn",
    q.dual.length
      ? q.complete > 0.9
        ? M(
            "Dosya hassas çözüme uygun: iki frekansta faz ölçüsü var ve kesinti az.",
            "The file is fit for a precise solution: phase on two frequencies and few gaps."
          )
        : M(
            "Çift frekans var ama kesinti çok; kesintisiz bir aralık seçersen sonuç iyileşir.",
            "Two frequencies are present but there are many gaps; choosing a continuous window improves the result."
          )
      : M(
          "Aynı uyduda iki frekans yok. PPP yapılamaz; yakındaki bir istasyona göre baz çözümü ya da kod konumu kullanılabilir.",
          "No satellite has two frequencies. PPP is not possible; use a baseline to a nearby station or a code position."
        )
  );
  const DR = q.drops.filter((d) => d[1] > d[0]);
  if (DR.length)
    R.note(
      "warn",
      M(
        `Bütün takımların uydu sayısı aynı anda yarıya düştü: ${DR.map((d) => fmtGps(d[0]).slice(11, 16) + "–" + fmtGps(d[1]).slice(11, 16)).join(", ")}. Böyle ortak bir kopma tek uydudan kaynaklanmaz; yakındaki bir karıştırıcı (jamming) ya da alıcı/anten arızası olabilir. Bu saatleri hesaptan çıkarmayı dene.`,
        `The satellite count of every constellation fell to half at the same time: ${DR.map((d) => fmtGps(d[0]).slice(11, 16) + "–" + fmtGps(d[1]).slice(11, 16)).join(", ")}. Such a common loss does not come from one satellite; it points to a nearby jammer or a fault of receiver or antenna. Try leaving these hours out.`
      )
    );
  const SY = Object.keys(D.SYSN).filter((s) => q.count.some((c) => c[s]));
  R.fig(
    (t) =>
      D.lineChart({
        h: 220,
        x: { type: "time", label: t("GPS zamanı", "GPS time") },
        y: { label: t("İzlenen uydu sayısı", "Satellites tracked"), min: 0, dec: 0 },
        series: SY.map((s) => ({ name: D.SYSN[s], c: D.SYSC[s], pts: q.count.map((c) => [c.t, c[s] || 0]) }))
      }),
    M("Takım başına uydu sayısı.", "Number of satellites per constellation.")
  );
  if (q.sky)
    R.fig(
      (t) =>
        D.skyPlot({
          tracks: q.sky,
          w: 420,
          h: 444,
          labels: false,
          compass: t(["K", "D", "G", "B"], ["N", "E", "S", "W"])
        }),
      M(
        "Uyduların gökyüzündeki yolları; merkez başucu, dış çember ufuk.",
        "Paths of the satellites in the sky; the centre is the zenith, the outer circle the horizon."
      )
    );
  R.fig(
    (t) => D.passes({ sats: q.sats, t0: q.t0, t1: q.t1, max: 130, row: q.sats.length > 60 ? 8 : 12 }),
    M("Her uydunun izlendiği aralıklar.", "Tracking periods of every satellite.")
  );
  R.table(
    [
      M("Uydu", "Satellite"),
      { h: M("Epok", "Epochs") },
      { h: M("Sıçrama", "Slips") },
      { h: M("Sinyal gücü", "Signal strength"), u: "dB-Hz" },
      { h: M("Kod yansıması", "Code multipath"), u: "m" }
    ],
    q.sats.map((s) => [s.sat, s.n, s.slips, num(s.snr ?? NaN, 1), num(s.mp ?? NaN, 2)]),
    {
      caption: M("Uydu başına kalite", "Quality per satellite"),
      note: M(
        "Kod yansıması 0.5 m altında iyidir; 1 m üstü yakın duvar, ağaç ya da araç gövdesi gösterir.",
        "Code multipath below 0.5 m is good; above 1 m points to nearby walls, trees or a vehicle body."
      )
    }
  );
  return R;
}
export function epochReport(r, o = {}) {
  // course-style least squares with the matrices written out
  const TN = {
      saas: "Saastamoinen",
      hopfield: "Hopfield",
      hopmod: M("Düzeltilmiş Hopfield", "Modified Hopfield"),
      none: M("Uygulanmadı", "Not applied")
    },
    sub = (i) => "₁₂₃₄₅₆₇₈₉"[i] || String(i + 1),
    hms = (t) => fmtGps(t).slice(11, 19),
    many = new Set(r.clkName.map((c) => c[0])).size > 1,
    ck = r.clkName.map((c) => `c·dt${sub(+c.slice(1))}${many ? " " + c[0] : ""}`),
    un = ["dX", "dY", "dZ", ...ck],
    C0 = 299792458,
    R = new Report({
      kind: "epoch",
      title: M(`Epok dengelemesi: ${o.name || ""}`, `Epoch adjustment: ${o.name || ""}`),
      subtitle: M(
        "Kod ölçüleriyle dolaylı ölçüler dengelemesi, matrisleriyle",
        "Least squares with code ranges, matrices included"
      ),
      meta: [
        [M("Epoklar (GPS zamanı)", "Epochs (GPS time)"), r.epochs.map(hms).join(", ")],
        [
          M("Ölçü / bilinmeyen / serbestlik derecesi", "Observations / unknowns / degrees of freedom"),
          `${r.n} / ${r.nu} / ${r.f}`
        ],
        [M("Troposfer modeli", "Troposphere model"), TN[o.trop || "saas"]],
        [M("Yörünge", "Orbits"), r.orbit === "sp3" ? "SP3" : M("Yayın yörüngesi", "Broadcast")],
        [
          M("Ölçü", "Observable"),
          r.mode === "single"
            ? M("Tek frekanslı kod", "Single-frequency code")
            : M("İyonosfersiz kod birleşimi", "Ionosphere-free code combination")
        ],
        r.met
          ? [
              M("Basınç / sıcaklık / nem", "Pressure / temperature / humidity"),
              `${r.met.P.toFixed(1)} hPa / ${r.met.T.toFixed(1)} °C / ${r.met.RH.toFixed(0)} %`
            ]
          : [
              M("Basınç / sıcaklık / nem", "Pressure / temperature / humidity"),
              M("Standart atmosfer (yüksekliğe göre)", "Standard atmosphere (by height)")
            ]
      ]
    });
  R.h(M("Sonuç", "Result"))
    .table(
      [M("Bilinmeyen", "Unknown"), { h: M("Değer", "Value"), a: "r" }, { h: "σ", u: "m" }],
      [
        ...["X", "Y", "Z"].map((n, i) => [n, num(r.x[i], 3, { u: "m" }), num(r.sxyz[i], 3)]),
        ...r.clk.map((c, i) => [
          M(
            `Alıcı saat hatası, ${hms(r.epochs[+r.clkName[i].slice(1)])}${many ? " " + SG[r.clkName[i][0]] : ""}`,
            `Receiver clock error, ${hms(r.epochs[+r.clkName[i].slice(1)])}${many ? " " + SG[r.clkName[i][0]] : ""}`
          ),
          num((c / C0) * 1e6, 5, { u: "µs" }),
          num(r.s0 * Math.sqrt(r.Q[(3 + i) * r.nu + 3 + i]), 3)
        ])
      ]
    )
    .kv([
      [M("Birim ölçünün karesel ortalama hatası s₀", "Standard deviation of unit weight s₀"), num(r.s0, 3, { u: "m" })],
      [
        M("Enlem / boylam (GRS80)", "Latitude / longitude (GRS80)"),
        `${dms(r.place.geo.lat, 4)}  ${dms(r.place.geo.lon, 4)}`
      ],
      [
        M(`TM${r.place.tm.cm} sağa / yukarı`, `TM${r.place.tm.cm} easting / northing`),
        `${r.place.tm.e.toFixed(3)}  ${r.place.tm.n.toFixed(3)} m`
      ],
      [M("Elipsoit yüksekliği", "Ellipsoidal height"), num(r.place.geo.h, 3, { u: "m" })]
    ])
    .p(
      M(
        "Bu hesap yalnız kod ölçüsü kullanır; doğruluğu metre düzeyindedir. Amacı dengelemenin her adımını göstermektir. Santimetre için “Statik nokta” bölümünü kullan.",
        "This computation uses code ranges only; it is good to metres. Its purpose is to show every step of the adjustment. For centimetres use “Static point”."
      )
    );
  R.h(M("1. Uydu konumları ve düzeltmeler", "1. Satellite positions and corrections"))
    .f(
      "l = P + c·dT − ρ₀ − T − c·dt₀",
      M(
        "P: ölçülen kod uzunluğu, dT: uydu saat hatası (göreli etki dahil), ρ₀: yaklaşık konumdan geometrik uzunluk (Dünya dönmesi dahil), T: troposfer gecikmesi, dt₀: yaklaşık alıcı saati",
        "P: measured code range, dT: satellite clock error with relativity, ρ₀: geometric range from the approximate position including Earth rotation, T: tropospheric delay, dt₀: approximate receiver clock"
      )
    )
    .table(
      [
        M("Epok", "Epoch"),
        M("Uydu", "Sat"),
        { h: "Xˢ", u: "m" },
        { h: "Yˢ", u: "m" },
        { h: "Zˢ", u: "m" },
        { h: "dT", u: "µs" },
        { h: M("Yüks.", "El."), u: "°" },
        { h: M("Az.", "Az."), u: "°" },
        { h: "T", u: "m" },
        { h: "P", u: "m" },
        { h: "ρ", u: "m" }
      ],
      r.rows.map((s) => [
        hms(s.t),
        s.sat,
        ...s.xs.map((v) => num(v, 3)),
        num(s.dts * 1e6, 4),
        num(s.el * R2D, 2),
        num(s.az * R2D, 2),
        num(s.trop, 3),
        num(s.P, 3),
        num(s.r, 3)
      ]),
      {
        caption: M(
          "Uydu konumu yayın anındadır (Yer'e bağlı sistem)",
          "Satellite position at the time of transmission (Earth-fixed)"
        ),
        sheet: M("Uydular", "Satellites")
      }
    );
  R.h(M("2. Düzeltme denklemleri", "2. Observation equations"))
    .f(
      "v = A·x − l",
      M(
        "Son yinelemenin katsayıları. İlk üç sütun, uydudan alıcıya giden birim vektördür; saat sütununda 1 vardır.",
        "Coefficients of the last iteration. The first three columns are the unit vector from the satellite to the receiver; the clock column holds 1."
      )
    )
    .table(
      [M("Ölçü", "Observation"), ...un.map((h) => ({ h })), { h: "l", u: "m" }, { h: "p" }, { h: "v", u: "m" }],
      r.rows.map((q) => [
        `${q.sat} ${hms(q.t).slice(0, 5)}`,
        ...q.h.map((v, j) => num(v, j < 3 ? 6 : 0)),
        num(q.l, 3),
        num(q.w, 3),
        num(q.v, 3)
      ]),
      {
        caption: M(
          "A matrisi, l vektörü, ağırlıklar p ve düzeltmeler v",
          "A matrix, l vector, weights p and residuals v"
        ),
        sheet: "A l p v"
      }
    );
  const mt = (A, d) => un.map((n, i) => [n, ...un.map((_, j) => num(A[i * r.nu + j], d))]),
    hd = ["", ...un.map((h) => ({ h }))];
  R.h(M("3. Normal denklemler ve ters matris", "3. Normal equations and their inverse"))
    .f("N = AᵀPA ,   Q = N⁻¹ ,   x = Q·AᵀPl ,   s₀ = √(vᵀPv / f) ,   σ = s₀·√q")
    .table(
      [...hd, { h: "AᵀPl" }],
      mt(r.N, 5).map((q, i) => [...q, num(r.u[i], 5)]),
      { caption: "N, AᵀPl", sheet: "N" }
    )
    .table(hd, mt(r.Q, 5), { caption: "Q = N⁻¹", sheet: "Q" })
    .table(
      [
        M("Yineleme", "Iteration"),
        { h: "dX", u: "m" },
        { h: "dY", u: "m" },
        { h: "dZ", u: "m" },
        { h: M("Kayma", "Move"), u: "m" }
      ],
      r.iterations.map((q) => [q.n, ...q.dx.map((v) => num(v, 4)), num(q.move, 4)]),
      {
        caption: M(
          "Yinelemeler: hesap Dünya'nın merkezinden başlar",
          "Iterations: the computation starts at the centre of the Earth"
        )
      }
    );
  const C = (o.compare || []).filter((c) => c.x);
  if (C.length)
    R.h(M("4. Hassas sonuçlarla karşılaştırma", "4. Comparison with precise results")).table(
      [
        M("Kaynak", "Source"),
        { h: M("Doğu", "East"), u: "m" },
        { h: M("Kuzey", "North"), u: "m" },
        { h: M("Yukarı", "Up"), u: "m" },
        { h: M("Uzay farkı", "3-D"), u: "m" }
      ],
      C.map((c) => {
        const q = compareXyz(r.x, c.x);
        return [c.source, ...q.enu.map((v) => num(v, 3)), num(q.d3, 3)];
      })
    );
  return R;
}
// ---- the term project: each epoch by itself and all together, once with C/A and once with P(Y) code, every matrix in its own sheet
export function seriesReport(L, o = {}) {
  const ok = L.filter((q) => q.r),
    hm = (t) => fmtGps(t).slice(11, 16),
    nm = (q) =>
      q.t === null
        ? M(`${q.code}, bütün epoklar`, `${q.code}, all epochs`)
        : M(`${q.code}, ${hm(q.t)}`, `${q.code}, ${hm(q.t)}`),
    codes = [...new Set(L.map((q) => q.code))],
    T0 = [...new Set(L.map((q) => q.t))],
    one = T0.filter((t) => t !== null),
    R = new Report({
      kind: "series",
      title: M(`Epok epok kod çözümleri: ${o.name || ""}`, `Code solutions epoch by epoch: ${o.name || ""}`),
      subtitle: M(
        `${ok.length} ayrı dengeleme, matrisleriyle`,
        `${ok.length} separate adjustments with their matrices`
      ),
      meta: [
        [M("Epoklar (GPS zamanı)", "Epochs (GPS time)"), one.map((t) => fmtGps(t).slice(0, 16)).join(", ")],
        [M("Kodlar", "Codes"), codes.join(", ")],
        [
          M("Uydu konumu", "Satellite position"),
          o.simple
            ? M("SP3'ün o epoktaki satırı (basitleştirilmiş)", "The SP3 line of the epoch (simplified)")
            : M("Sinyalin uydudan çıktığı anda", "At the time of transmission")
        ],
        [
          M("Troposfer / iyonosfer", "Troposphere / ionosphere"),
          o.simple
            ? M("Uygulanmadı", "Not applied")
            : `${{ saas: "Saastamoinen", hopfield: "Hopfield", hopmod: "Hopfield (Goad–Goodman)", none: "–" }[o.trop || "saas"]} / ${o.iono ? "Klobuchar" : "–"}`
        ]
      ]
    });
  for (const q of L.filter((x) => x.err))
    R.note(
      "warn",
      M(
        `${q.code} ${q.t === null ? "" : hm(q.t)}: ${q.err.tr}`,
        `${q.code} ${q.t === null ? "" : hm(q.t)}: ${q.err.en}`
      )
    );
  R.h(M("Sonuçlar", "Results"))
    .table(
      [
        M("Çözüm", "Solution"),
        { h: "n" },
        { h: "f" },
        { h: "X", u: "m" },
        { h: "Y", u: "m" },
        { h: "Z", u: "m" },
        { h: "s₀", u: "m" },
        { h: "σ3D", u: "m" },
        { h: "PDOP" }
      ],
      ok.map((q) => [
        nm(q),
        q.r.n,
        q.r.f,
        ...q.r.x.map((v) => num(v, 3)),
        num(q.r.s0, 3),
        num(q.r.s3, 3),
        num(q.r.pdop, 3)
      ]),
      { sheet: M("Sonuçlar", "Results") }
    )
    .f("σ3D = s₀·√(q(XX) + q(YY) + q(ZZ)) ,   PDOP = √(q(XX) + q(YY) + q(ZZ))");
  const bar = (get, tr, en) => (t) =>
    D.bars({
      rows: codes
        .flatMap((c) =>
          one.map((e) => {
            const q = ok.find((x) => x.code === c && x.t === e);
            return q ? { name: `${c} ${hm(e)}`, v: get(q.r), c: c === codes[0] ? "s1" : "s2" } : null;
          })
        )
        .filter(Boolean),
      label: t(tr, en),
      fmt: (v) => v.toFixed(2)
    });
  if (one.length > 1)
    R.fig(
      bar((r) => r.s3, "Üç boyutlu standart sapma (m)", "Three-dimensional standard deviation (m)"),
      M("Epoklara göre 3B standart sapma.", "3-D standard deviation by epoch.")
    ).fig(
      bar((r) => r.pdop, "PDOP", "PDOP"),
      M(
        "Epoklara göre PDOP: uyduların dağılımı ne kadar iyiyse o kadar küçüktür.",
        "PDOP by epoch: the better the satellites are spread, the smaller it is."
      )
    );
  const C = (o.compare || []).filter((c) => c.x);
  if (C.length)
    R.h(M("Hassas sonuçlarla karşılaştırma", "Comparison with precise results")).table(
      [
        M("Çözüm", "Solution"),
        M("Kaynak", "Source"),
        { h: M("Doğu", "East"), u: "m" },
        { h: M("Kuzey", "North"), u: "m" },
        { h: M("Yukarı", "Up"), u: "m" },
        { h: M("Uzay farkı", "3-D"), u: "m" }
      ],
      ok.flatMap((q) =>
        C.map((c) => {
          const d = compareXyz(q.r.x, c.x);
          return [nm(q), c.source, ...d.enu.map((v) => num(v, 3)), num(d.d3, 3)];
        })
      ),
      { sheet: M("Karşılaştırma", "Comparison") }
    );
  if (o.other) {
    const B = o.other.filter((q) => q.r),
      pair = ok.map((q) => [q, B.find((b) => b.code === q.code && b.t === q.t)]).filter((x) => x[1]);
    R.h(M("Basitleştirilmiş hesap neden metrelerce sapar?", "Why is the simplified computation metres off?"))
      .p(
        M(
          "Sinyal uydudan alıcıya yaklaşık 0.07 saniyede gelir. Bu sürede uydu 270 metre kadar yol alır; SP3'ün o epoktaki satırını olduğu gibi kullanmak uzunlukları onlarca metre bozar. Uydu saatindeki göreli etki 15 metreye, troposfer 2–25 metreye varır. Aşağıda aynı ölçüler iki yolla çözüldü.",
          "The signal takes about 0.07 seconds from satellite to receiver. In that time the satellite moves some 270 metres; using the SP3 line of the epoch as it stands changes the ranges by tens of metres. The relativistic effect on the satellite clock reaches 15 metres, the troposphere 2–25 metres. Below, the same observations are solved both ways."
        )
      )
      .table(
        [
          M("Çözüm", "Solution"),
          { h: M("s₀ basit", "s₀ simplified"), u: "m" },
          { h: M("s₀ tam", "s₀ complete"), u: "m" },
          { h: M("σ3D basit", "σ3D simplified"), u: "m" },
          { h: M("σ3D tam", "σ3D complete"), u: "m" },
          { h: M("İki sonucun farkı", "Difference of the two"), u: "m" }
        ],
        pair.map(([q, b]) => {
          const [f, z] = o.simple ? [b, q] : [q, b];
          return [
            nm(q),
            num(z.r.s0, 2),
            num(f.r.s0, 2),
            num(z.r.s3, 2),
            num(f.r.s3, 2),
            num(Math.hypot(...f.r.x.map((v, i) => v - z.r.x[i])), 2)
          ];
        }),
        { sheet: M("Basit ve tam", "Simple and complete") }
      );
  }
  for (const q of ok) {
    const r = q.r,
      un = ["dX", "dY", "dZ", ...r.clkName.map((c) => `c·dt ${hm(r.epochs[+c.slice(1)])}`)],
      tag = `${q.code[1] === "1" ? "C" : "P"}_${q.t === null ? (o.lang === "en" ? "ALL" : "HEPSI") : hm(q.t).replace(":", "")}`,
      mt = (A, d) => un.map((n, i) => [n, ...un.map((_, j) => num(A[i * r.nu + j], d))]),
      all = q.t === null;
    R.h(nm(q))
      .table(
        [
          M("Uydu", "Sat"),
          ...(all ? [M("Epok", "Epoch")] : []),
          { h: "P", u: "m" },
          { h: "ρ", u: "m" },
          ...un.map((h) => ({ h })),
          { h: "l", u: "m" },
          { h: "v", u: "m" },
          { h: "P + v", u: "m" }
        ],
        r.rows.map((s) => [
          s.sat,
          ...(all ? [hm(s.t)] : []),
          num(s.P, 3),
          num(s.r, 3),
          ...s.h.map((v, j) => num(v, j < 3 ? 6 : 0)),
          num(s.l, 3),
          num(s.v, 3),
          num(s.P + s.v, 3)
        ]),
        { caption: "A, l, v", sheet: tag }
      )
      .table(
        ["", ...un.map((h) => ({ h })), { h: "AᵀPl" }],
        mt(r.N, 5).map((z, i) => [...z, num(r.u[i], 4)]),
        { caption: "N = AᵀPA", sheet: tag + " N" }
      )
      .table(["", ...un.map((h) => ({ h }))], mt(r.Q, 6), { caption: "Q = N⁻¹", sheet: tag + " Q" });
    const chk = r.rows.reduce((a, s) => a + s.h[0] * s.w * s.v, 0),
      sv = r.rows.reduce((a, s) => a + s.v, 0);
    R.p(
      M(
        `Denetim: AᵀPv'nin ilk satırı ${chk.toExponential(1)} (sıfır olmalı), Σv = ${sv.toFixed(4)} m.`,
        `Check: the first row of AᵀPv is ${chk.toExponential(1)} (should be zero), Σv = ${sv.toFixed(4)} m.`
      )
    );
  }
  return R;
}
// ---- water vapour and rain
export function pwvReport(P, o = {}) {
  // P: [{t, ztd, zhd, zwd, pwv, P, T, RH}], o: {name, H, rain, zam}
  const hi = P.reduce((a, b) => (b.pwv > a.pwv ? b : a)),
    lo = P.reduce((a, b) => (b.pwv < a.pwv ? b : a)),
    R = new Report({
      kind: "pwv",
      title: M(`Su buharı ve yağış: ${o.name || ""}`, `Water vapour and rain: ${o.name || ""}`),
      subtitle: M("GNSS zenit gecikmesinden yağabilir su miktarı", "Precipitable water from the GNSS zenith delay"),
      meta: [
        [M("Zaman", "Time"), `${fmtGps(P[0].t).slice(0, 16)} – ${fmtGps(P[P.length - 1].t).slice(5, 16)}`],
        [M("En çok", "Highest"), `${hi.pwv.toFixed(1)} mm, ${fmtGps(hi.t).slice(11, 16)}`],
        [M("En az", "Lowest"), `${lo.pwv.toFixed(1)} mm, ${fmtGps(lo.t).slice(11, 16)}`],
        [M("Son değer", "Latest"), `${P[P.length - 1].pwv.toFixed(1)} mm`]
      ]
    });
  const step = Math.max(1, Math.floor(P.length / 48)),
    I = P.filter((_, i) => i % step === 0 || i === P.length - 1)
      .map((q) => ({ t: q.t, ...rainIndex(P, { t: q.t, H: o.H ?? 100 }) }))
      .filter((q) => Number.isFinite(q.score)),
    last = I[I.length - 1];
  R.h(M("Nasıl bulundu?", "How was it found?"))
    .p(
      M(
        "Uydu sinyali atmosferde gecikir. Toplam zenit gecikmesinin kuru kısmı basınçtan Saastamoinen bağıntısıyla milimetre doğrulukta hesaplanır; kalan ıslak kısım su buharıyla orantılıdır. Katsayı yaklaşık 0.15'tir ve hava sıcaklığına az bağlıdır.",
        "The satellite signal is delayed by the atmosphere. The dry part of the total zenith delay follows from the pressure with Saastamoinen's relation to a millimetre; the remaining wet part is proportional to the water vapour. The factor is about 0.15 and depends slightly on air temperature."
      )
    )
    .f(
      "PWV = Π(Tₘ) · (ZTD − ZHD) ,   ZHD = 0.0022768·P / (1 − 0.00266·cos2φ − 0.00000028·H)",
      M(
        "Tₘ = 70.2 + 0.72·T (Bevis ve ark. 1992), P istasyon basıncı (hPa)",
        "Tₘ = 70.2 + 0.72·T (Bevis et al. 1992), P station pressure (hPa)"
      )
    )
    .fig(
      (t) =>
        D.lineChart({
          h: 240,
          x: { type: "time", label: t("GPS zamanı", "GPS time") },
          y: { label: t("Yağabilir su (mm)", "Precipitable water (mm)"), unit: "mm" },
          series: [{ name: "", c: "s3", pts: P.map((q) => [q.t, q.pwv]) }],
          legendOn: false
        }),
      M(
        "Alıcının üstündeki hava sütununda yoğuşsa kaç milimetre su çıkacağı.",
        "Millimetres of water that would appear if the whole column above the receiver condensed."
      )
    )
    .fig(
      (t) =>
        D.lineChart({
          h: 200,
          x: { type: "time", label: t("GPS zamanı", "GPS time") },
          y: { label: t("Basınç (hPa)", "Pressure (hPa)"), dec: 1 },
          series: [{ name: "", c: "s1", pts: P.map((q) => [q.t, q.P]) }],
          legendOn: false
        }),
      M("Ölçülen basınç.", "Measured pressure.")
    );
  if (last)
    R.h(M("Yağış göstergesi", "Rain indicator"))
      .note(
        last.level >= 2 ? "warn" : "info",
        M(
          `Önümüzdeki birkaç saat için yağış göstergesi: ${last.name.tr} (${last.score}/8 puan).`,
          `Rain indicator for the next few hours: ${last.name.en} (${last.score} of 8 points).`
        )
      )
      .table(
        [M("İpucu", "Clue"), { h: M("Puan", "Points") }],
        last.clues.map((c) => [M(c.tr, c.en), c.p]),
        { caption: M("Puan nereden geldi?", "Where do the points come from?") }
      )
      .fig(
        (t) =>
          D.lineChart({
            h: 190,
            x: { type: "time", label: t("GPS zamanı", "GPS time") },
            y: { label: t("Gösterge (puan)", "Indicator (points)"), min: 0, max: 8, dec: 0 },
            series: [{ name: "", c: "s2", pts: I.map((q) => [q.t, q.score]) }],
            refs: [
              { y: 3, label: t("orta", "moderate") },
              { y: 5, label: t("yüksek", "high") }
            ],
            legendOn: false
          }),
        M("Göstergenin gün içindeki değişimi.", "The indicator through the day.")
      )
      .p(
        M(
          "Bu bir hava tahmin modeli değildir: tek noktada, birkaç saat ilerisi için yön gösterir. Yağıştan önce su buharı genellikle artar ve basınç düşer; ama nem yüksek olduğu hâlde yağmur yağmayabilir. Resmî tahmin için Meteoroloji Genel Müdürlüğü'ne bak.",
          "This is not a weather model: it hints a few hours ahead at one point. Water vapour usually rises and pressure falls before rain, but moist air does not always bring rain. For an official forecast consult the national weather service."
        )
      )
      .kv([[M("Yalnız basınca bakan Zambretti kuralı", "The Zambretti rule, pressure only"), last.zam.text]]);
  if (o.rain) {
    const tot = o.rain.reduce((a, q) => a + (q.RI || 0), 0) / 10;
    R.note(
      tot > 0 ? "info" : "ok",
      M(
        `İstasyonun yağmur ölçeri bu süre içinde toplam ${tot.toFixed(1)} mm yağış kaydetti.`,
        `The station's rain gauge recorded ${tot.toFixed(1)} mm in this period.`
      )
    );
  }
  return R;
}
