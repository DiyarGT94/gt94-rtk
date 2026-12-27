// Geodazi core — reports of the terrestrial and network part: adjustments, transformations, geoid, troposphere models, field plan.
import { M } from "./msg.js";
import { Report, num } from "./report.js";
import * as D from "./draw.js";
import { dms } from "./geo.js";
import { R2D } from "./const.js";
import { geoidGrid } from "./geoid.js";
const mm = (v, d = 1, x) => num(v * 1000, d, x),
  G = 200 / Math.PI,
  CC = 2e6 / Math.PI,
  gon = (r, d = 4) => num(r * G, d),
  Y = M("Sağa Y", "Easting"),
  X = M("Yukarı X", "Northing"),
  P0 = M("Nokta", "Point"),
  OK = (b) =>
    b === null || b === undefined
      ? "–"
      : b
        ? { v: M("Uygun", "Passed"), c: "ok" }
        : { v: M("Aşıldı", "Exceeded"), c: "bad" },
  km = (m) => num(m / 1000, 3);
function test(R, r, unit) {
  const t = r.test,
    pc = (q) => (q * 100).toFixed(0);
  R.h(M("Dengeleme sınandı mı?", "Was the adjustment tested?"));
  if (!(r.dof > 0))
    return R.note(
      "warn",
      M(
        "Fazla ölçü yok (serbestlik derecesi 0): sonuç hesaplandı ama hiçbir hata yakalanamaz. En az bir fazla ölçü ekle.",
        "There are no redundant observations (0 degrees of freedom): the result is computed but no error could be found. Add at least one more observation."
      )
    );
  R.kv([
    [
      M("Ölçü n / bilinmeyen u / serbestlik f", "Observations n / unknowns u / freedom f"),
      `${r.n} / ${r.u} / ${r.dof}${r.defect ? M(` (datum defekti ${r.defect})`, ` (datum defect ${r.defect})`).tr : ""}`
    ],
    [
      M("Birim ölçünün karesel ortalama hatası s₀", "Standard deviation of unit weight s₀"),
      num(r.s0, 4),
      M(
        "Ölçülere verdiğin doğruluklar gerçekçiyse 1 civarında olur.",
        "Close to 1 when the accuracies you gave are realistic."
      )
    ],
    [
      M("Test aralığı s₀²", "Test interval for s₀²"),
      `${t.lo.toFixed(3)} – ${t.hi.toFixed(3)}`,
      M(`%${pc(1 - t.alpha)} güven, iki yönlü χ² testi`, `${pc(1 - t.alpha)} % confidence, two-sided χ² test`)
    ],
    [M("Bulunan s₀²", "Found s₀²"), num(t.value, 3)]
  ]);
  if (t.pass)
    R.note(
      "ok",
      M(
        "Model testi geçti: ölçülerin saçılması verilen doğruluklarla uyumlu.",
        "The model test passed: the scatter of the observations agrees with the accuracies given."
      )
    );
  else if (t.high)
    R.note(
      "bad",
      M(
        `Model testi geçmedi: ölçüler verilen doğruluktan ${r.s0.toFixed(1)} kat kötü. Kaba hata olabilir ya da doğruluklar fazla iyimserdir.`,
        `The model test failed: the observations are ${r.s0.toFixed(1)} times worse than stated. There may be a gross error, or the accuracies are too optimistic.`
      )
    );
  else
    R.note(
      "info",
      M(
        "s₀ beklenenden küçük: ölçüler verdiğin doğruluktan daha iyi çıktı. Sonuç geçerlidir, yalnız başlangıç doğrulukları kötümser.",
        "s₀ is smaller than expected: the observations are better than the accuracies you gave. The result is valid; the assumed accuracies are pessimistic."
      )
    );
  const k = r.top;
  if (k && k.bad)
    R.note(
      "bad",
      M(
        `En şüpheli ölçü ${k.name}: τ = ${k.t.toFixed(2)}, sınır ${r.kT.toFixed(2)}. Ötekilerden belirgin biçimde ayrılıyor; büyük olasılıkla hatalı.`,
        `Most suspicious observation ${k.name}: τ = ${k.t.toFixed(2)}, limit ${r.kT.toFixed(2)}. It stands out clearly from the others and is probably wrong.`
      )
    );
  else if (k && t.high)
    R.note(
      "warn",
      M(
        `Tek bir ölçü öne çıkmıyor (en büyük τ ${k.name} ölçüsünde ${k.t.toFixed(2)}${Number.isFinite(r.kT) ? `, sınır ${r.kT.toFixed(2)}` : ""}). ${r.dof < 4 ? "Fazla ölçü az olduğu için hatalı ölçü ayırt edilemez; ek ölçü yap." : `Bütün ölçüler benzer oranda kötü: verilen doğruluklar iyimser. Standart sapmaları ${r.s0.toFixed(1)} ile çarpıp yeniden dengele.`}`,
        `No single observation stands out (largest τ at ${k.name}: ${k.t.toFixed(2)}${Number.isFinite(r.kT) ? `, limit ${r.kT.toFixed(2)}` : ""}). ${r.dof < 4 ? "With so few redundant observations a wrong one cannot be isolated; measure more." : `All observations are worse by a similar factor: the stated accuracies are too optimistic. Multiply the standard deviations by ${r.s0.toFixed(1)} and adjust again.`}`
      )
    );
  else if (k)
    R.note(
      "ok",
      M(
        `Uyuşumsuz ölçü yok: en büyük τ ${k.name} ölçüsünde ${k.t.toFixed(2)}${Number.isFinite(r.kT) ? `, sınır ${r.kT.toFixed(2)}` : ""}.`,
        `No outlier: the largest τ is ${k.t.toFixed(2)} at ${k.name}${Number.isFinite(r.kT) ? `, limit ${r.kT.toFixed(2)}` : ""}.`
      )
    );
  return R;
}
export { test as testBlock };
const SMALL = M(
  "r: redundans payı (0 = denetlenemez, 1 = tam denetimli). τ: standartlaştırılmış düzeltme. En küçük bulunabilir hata %80 güçle yakalanan hatadır.",
  "r: redundancy number (0 = uncontrolled, 1 = fully controlled). τ: studentised residual. The smallest detectable error is found with 80 % power."
);
export function gnssNetReport(r, o = {}) {
  const fix = r.points.filter((p) => p.fixed),
    neu = r.points.filter((p) => !p.fixed),
    cm = r.points[0].tm.cm,
    R = new Report({
      kind: "gnssnet",
      title: M(`GNSS ağı: ${o.name || ""}`, `GNSS network: ${o.name || ""}`),
      subtitle: r.free
        ? M("Serbest dengeleme", "Free adjustment")
        : M("Bilinen noktalara bağlı dengeleme", "Adjustment tied to known points"),
      meta: [
        [M("Bilinen nokta", "Known points"), fix.map((p) => p.name).join(", ") || M("Yok (serbest)", "None (free)")],
        [M("Yeni nokta", "New points"), neu.length],
        [M("Baz vektörü", "Baselines"), r.vectors.length],
        [M("Datum", "Datum"), o.datum || "TUREF (ITRF96, 2005.0)"]
      ]
    });
  R.h(M("Koordinatlar", "Coordinates"))
    .table(
      [P0, { h: "X", u: "m" }, { h: "Y", u: "m" }, { h: "Z", u: "m" }],
      r.points.map((p) => [{ v: p.name, b: p.fixed }, ...p.X.map((v) => num(v, 4))]),
      { caption: M("Yer merkezli", "Geocentric"), sheet: "XYZ" }
    )
    .table(
      [
        P0,
        { h: Y, u: "m" },
        { h: X, u: "m" },
        { h: "h", u: "m" },
        { h: "σY", u: "mm" },
        { h: "σX", u: "mm" },
        { h: "σh", u: "mm" }
      ],
      r.points.map((p) => [
        { v: p.name, b: p.fixed },
        num(p.tm.e, 4),
        num(p.tm.n, 4),
        num(p.geo.h, 4),
        ...(p.fixed ? [M("sabit", "fixed"), "", ""] : [mm(p.sE), mm(p.sN), mm(p.sU)])
      ]),
      { caption: `TM${cm}`, sheet: `TM${cm}` }
    )
    .table(
      [P0, M("Enlem", "Latitude"), M("Boylam", "Longitude"), { h: "h", u: "m" }],
      r.points.map((p) => [{ v: p.name, b: p.fixed }, dms(p.geo.lat, 5), dms(p.geo.lon, 5), num(p.geo.h, 4)]),
      { caption: "GRS80" }
    );
  R.fig(
    (t) =>
      D.netMap({
        points: r.points.map((p) => ({
          name: p.name,
          e: p.tm.e,
          n: p.tm.n,
          fixed: p.fixed,
          ell: p.fixed ? null : p.ell
        })),
        lines: r.vectors
          .filter((v) => !v.off)
          .map((v) => ({ from: v.from, to: v.to, bad: v.tau && Math.max(...Array.from(v.tau).map(Math.abs)) > r.kT })),
        note: t("Hata elipsi ölçeği", "Error ellipse scale")
      }),
    M(
      "Ağın planı. Üçgenler bilinen noktalar, elipsler yeni noktaların yatay standart hata elipsleridir.",
      "Plan of the network. Triangles are known points; ellipses are the horizontal standard error ellipses of the new points."
    )
  );
  R.h(M("Yeni noktalar ağa nasıl bağlandı?", "How are the new points tied to the network?"))
    .p(
      r.free
        ? M(
            "Hiçbir nokta sabit alınmadı. Ağın biçimi ölçülerden gelir; konumu yaklaşık koordinatların ağırlık merkezine oturtuldu. Bu çözüm ölçüleri denetlemek içindir, ülke koordinatı vermez.",
            "No point was held fixed. The shape of the network comes from the observations; its position is fitted to the centre of the approximate coordinates. This solution checks the observations and gives no national coordinates."
          )
        : M(
            `${fix.map((p) => p.name).join(" ve ")} hatasız kabul edildi; datum bu noktalardan gelir. Her yeni nokta şu bazlarla bağlandı:`,
            `${fix.map((p) => p.name).join(" and ")} ${fix.length > 1 ? "were" : "was"} held fixed and carr${fix.length > 1 ? "y" : "ies"} the datum. Each new point is tied by these baselines:`
          )
    )
    .table(
      [P0, M("Bağlandığı noktalar", "Tied to"), { h: M("Baz", "Baselines") }, M("Durum", "State")],
      neu.map((p) => {
        const L = r.vectors.filter((v) => !v.off && (v.from === p.name || v.to === p.name)),
          T = [...new Set(L.map((v) => (v.from === p.name ? v.to : v.from)))];
        return [
          p.name,
          T.join(", "),
          L.length,
          T.length > 1
            ? { v: M("Denetimli", "Controlled"), c: "ok" }
            : { v: M("Tek noktadan bağlı, denetimsiz", "Tied from one point only, uncontrolled"), c: "bad" }
        ];
      })
    );
  test(R, r);
  if (o.loops && o.loops.length)
    R.h(M("Kapanmalar", "Loop closures")).table(
      [
        M("Halka", "Loop"),
        { h: M("Uzunluk", "Length"), u: "km" },
        { h: "wX", u: "mm" },
        { h: "wY", u: "mm" },
        { h: "wZ", u: "mm" },
        { h: M("Kapanma", "Closure"), u: "mm" },
        { h: "ppm" }
      ],
      o.loops.map((l) => [l.name, km(l.len), ...l.d.map((v) => mm(v)), mm(l.w), num(l.ppm, 1)]),
      {
        note: M(
          "Aynı oturumdan gelen bazların halkası kendiliğinden kapanır; denetim için ayrı oturumların bazlarına bak.",
          "Loops of baselines from one session close by themselves; look at loops of independent sessions for a real check."
        )
      }
    );
  R.h(M("Baz vektörleri ve düzeltmeleri", "Baselines and residuals")).table(
    [
      "Baz",
      { h: M("Uzunluk", "Length"), u: "km" },
      { h: "vY", u: "mm" },
      { h: "vX", u: "mm" },
      { h: "vh", u: "mm" },
      { h: "ppm" },
      { h: "r" },
      { h: "τ" },
      { h: M("Bulunabilir hata", "Detectable error"), u: "mm" }
    ].map((h, i) => (i === 0 ? M("Baz", "Baseline") : h)),
    r.vectors.map((v) => {
      const tm = Math.max(...Array.from(v.tau).map((q) => Math.abs(q) || 0));
      return [
        `${v.id}  ${v.from}–${v.to}`,
        km(v.len),
        ...v.vEnu.map((q) => mm(q)),
        num(v.ppm, 1),
        num(Array.from(v.r).reduce((a, q) => a + q, 0) / 3, 2),
        num(tm, 2, tm > r.kT ? { c: "bad" } : {}),
        mm(Math.max(...Array.from(v.mdb)))
      ];
    }),
    { note: SMALL, sheet: M("Bazlar", "Baselines") }
  );
  if (o.limits !== false) {
    const L = o.cls === "C1" ? [10, 1, 30, 50] : o.cls === "C3" ? [10, 1.5, 50, 60] : [10, 1.5, 40, 50];
    R.h(M(`BÖHHBÜY sınırları (${o.cls || "C2"})`, `Limits of the Turkish regulation (${o.cls || "C2"})`)).table(
      [
        P0,
        { h: "σφ,λ", u: "mm" },
        { h: M("Sınır", "Limit"), u: "mm" },
        "",
        { h: "σh", u: "mm" },
        { h: M("Sınır", "Limit"), u: "mm" },
        ""
      ],
      neu.map((p) => {
        const h = Math.max(p.sE, p.sN) * 1000;
        return [p.name, num(h, 1), L[2], OK(h <= L[2]), mm(p.sU), L[3], OK(p.sU * 1000 <= L[3])];
      }),
      {
        note: M(
          `Baz bileşenlerinde standart sapma sınırı ${L[0]} mm + ${L[1]} ppm.`,
          `Limit for the standard deviation of baseline components: ${L[0]} mm + ${L[1]} ppm.`
        )
      }
    );
  }
  return R;
}
export function stationReport(r, o = {}) {
  const R = new Report({
    kind: "station",
    title: M(`İstasyon dengelemesi: ${o.name || ""}`, `Station adjustment: ${o.name || ""}`),
    subtitle: M("Silsile (dizi) yöntemiyle doğrultu ölçüsü", "Directions measured in sets"),
    meta: [
      [M("Hedef sayısı", "Targets"), r.s],
      [M("Silsile sayısı", "Sets"), r.n],
      [M("Serbestlik derecesi", "Degrees of freedom"), r.f]
    ]
  });
  R.h(M("Sonuç", "Result"))
    .table(
      [M("Hedef", "Target"), { h: M("Dengeli doğrultu", "Adjusted direction"), u: "g" }],
      r.mean.map((m) => [m.to, gon(m.r, 5)])
    )
    .kv([
      [
        M("Bir silsilede bir doğrultunun hatası m₀", "Error of a direction in one set m₀"),
        num(r.m0 * CC, 2, { u: "cc" })
      ],
      [M("Dengeli doğrultunun hatası", "Error of an adjusted direction"), num(r.md * CC, 2, { u: "cc" })],
      [M("Dengeli açının hatası", "Error of an adjusted angle"), num(r.ma * CC, 2, { u: "cc" })]
    ]);
  const rows = [];
  r.sets.forEach((S, k) =>
    S.forEach((q, i) =>
      rows.push([
        i ? "" : k + 1,
        q.to,
        gon(q.I),
        gon(q.II),
        num(q.c2 * CC, 1),
        gon(q.r, 5),
        num(q.d * CC, 1),
        num(q.v * CC, 1)
      ])
    )
  );
  R.h(M("Çizelge", "Table"))
    .table(
      [
        M("Silsile", "Set"),
        M("Hedef", "Target"),
        { h: M("I. durum", "Face I"), u: "g" },
        { h: M("II. durum", "Face II"), u: "g" },
        { h: "2c", u: "cc" },
        { h: M("İndirgenmiş", "Reduced"), u: "g" },
        { h: "d", u: "cc" },
        { h: "v", u: "cc" }
      ],
      rows,
      { sheet: M("Silsileler", "Sets") }
    )
    .f(
      "d = ā − a ,   v = d − [d]/s ,   m₀ = √([vv] / ((n−1)(s−1)))",
      M(
        "s: hedef, n: silsile sayısı. Denetim: [vv] = [dd] − Σ[d]²/s.",
        "s: targets, n: sets. Check: [vv] = [dd] − Σ[d]²/s."
      )
    )
    .kv([
      ["[dd]", num(r.dd * CC * CC, 2, { u: "cc²" })],
      ["[vv]", num(r.vv * CC * CC, 2, { u: "cc²" })],
      [M("Denetim", "Check"), num(r.check * CC * CC, 2, { u: "cc²" })]
    ]);
  const c2 = r.sets
    .flat()
    .map((q) => q.c2 * CC)
    .filter(Number.isFinite);
  if (c2.length && Math.max(...c2) - Math.min(...c2) > 60)
    R.note(
      "warn",
      M(
        "2c değerleri 60 cc'den fazla oynuyor: hedefe tatbik ya da alet ayarı kontrol edilmeli.",
        "The 2c values vary by more than 60 cc: check the pointing or the adjustment of the instrument."
      )
    );
  return R;
}
export function planeReport(r, o = {}) {
  const neu = r.points.filter((p) => !p.fixed),
    fix = r.points.filter((p) => p.fixed),
    nd = r.obs.filter((q) => q.type === "dir").length,
    ns = r.obs.filter((q) => q.type === "dist").length,
    R = new Report({
      kind: "plane",
      title: M(`Doğrultu–kenar ağı: ${o.name || ""}`, `Direction and distance network: ${o.name || ""}`),
      subtitle: r.free
        ? M("Serbest dengeleme", "Free adjustment")
        : M("Dolaylı ölçüler dengelemesi", "Least-squares adjustment by observation equations"),
      meta: [
        [M("Bilinen nokta", "Known points"), fix.map((p) => p.name).join(", ") || "–"],
        [M("Yeni nokta", "New points"), neu.map((p) => p.name).join(", ")],
        [M("Doğrultu / kenar", "Directions / distances"), `${nd} / ${ns}`],
        [M("Yineleme", "Iterations"), r.iterations]
      ]
    });
  R.h(M("Koordinatlar", "Coordinates")).table(
    [
      P0,
      { h: Y, u: "m" },
      { h: X, u: "m" },
      { h: "σY", u: "mm" },
      { h: "σX", u: "mm" },
      { h: M("Konum", "Position"), u: "mm" },
      { h: "A", u: "mm" },
      { h: "B", u: "mm" },
      { h: "θ", u: "g" }
    ],
    r.points.map((p) =>
      p.fixed
        ? [{ v: p.name, b: true }, num(p.e, 4), num(p.n, 4), M("sabit", "fixed"), "", "", "", "", ""]
        : [
            p.name,
            num(p.e, 4),
            num(p.n, 4),
            mm(p.sE),
            mm(p.sN),
            mm(p.sP),
            mm(p.ell.a),
            mm(p.ell.b),
            num((((p.ell.th * G) % 200) + 200) % 200, 2)
          ]
    ),
    {
      note: M(
        "A, B: standart hata elipsinin yarı eksenleri; θ: büyük eksenin kuzeyden açıklığı. %95 güven için eksenleri 2.45 ile çarp.",
        "A, B: semi-axes of the standard error ellipse; θ: azimuth of the major axis from north. Multiply the axes by 2.45 for 95 % confidence."
      )
    }
  );
  R.fig(
    (t) =>
      D.netMap({
        points: r.points.map((p) => ({ name: p.name, e: p.e, n: p.n, fixed: p.fixed, ell: p.fixed ? null : p.ell })),
        lines: [
          ...new Map(
            r.obs.map((q) => [
              [q.at, q.to].sort().join("|") + (q.type === "dist"),
              {
                from: q.at,
                to: q.to,
                c: q.type === "dist" ? "s2" : "s1",
                dash: q.type === "dist" ? [6, 4] : null,
                bad: Math.abs(q.tau) > r.kT
              }
            ])
          ).values()
        ],
        note: t("Hata elipsi ölçeği", "Error ellipse scale")
      }),
    M(
      "Ağın planı. Düz çizgi doğrultu, kesik çizgi kenar ölçüsüdür.",
      "Plan of the network. Solid lines are directions, dashed lines are distances."
    )
  );
  R.h(M("Hesap nasıl yürüdü?", "How did the computation run?"))
    .p(
      M(
        "Önce yeni noktaların yaklaşık koordinatı ölçülerden bulundu. Her ölçü için düzeltme denklemi kuruldu; doğrultuda ayrıca istasyonun yöneltme bilinmeyeni vardır. Çözüm, düzeltmeler değişmeyene kadar yinelendi.",
        "Approximate coordinates of the new points were first found from the observations. An observation equation was set up for each measurement; a direction also carries the orientation unknown of its station. The solution was iterated until it no longer moved."
      )
    )
    .f(
      "v = −dz + (sin t/S)·ρ·(dXᵢ − dXⱼ) − (cos t/S)·ρ·(dYᵢ − dYⱼ) − l",
      M(
        "Doğrultu denklemi: t açıklık açısı, S kenar, ρ = 636620 cc, i duran, j bakılan nokta, dz yöneltme bilinmeyeni.",
        "Direction equation: t azimuth, S side, ρ = 636620 cc, i station, j target, dz orientation unknown."
      )
    );
  if (r.log && r.log.length)
    R.kv(r.log.map((l) => [M(`${l.name} için yaklaşık koordinat`, `Approximate coordinate of ${l.name}`), l.how]));
  test(R, r);
  R.h(M("Ölçüler ve düzeltmeleri", "Observations and residuals")).table(
    [
      M("Tür", "Type"),
      M("Duran", "At"),
      M("Bakılan", "To"),
      { h: M("Ölçü", "Observed") },
      { h: "σ" },
      { h: "v" },
      { h: M("Dengeli", "Adjusted") },
      { h: "r" },
      { h: "τ" }
    ],
    r.obs.map((q) => {
      const a = q.type !== "dist",
        T = {
          dir: M("Doğrultu", "Direction"),
          dist: M("Kenar", "Distance"),
          ang: M("Açı", "Angle"),
          az: M("Açıklık", "Azimuth")
        }[q.type];
      return [
        T,
        q.at,
        q.to + (q.from ? ` (${q.from})` : ""),
        a ? num(q.v0 * G, 5, { u: "g" }) : num(q.v0, 4, { u: "m" }),
        a ? num(q.sigma * CC, 1, { u: "cc" }) : num(q.sigma * 1000, 1, { u: "mm" }),
        a ? num(q.res * CC, 1, { u: "cc" }) : num(q.res * 1000, 1, { u: "mm" }),
        a ? num(q.adj * G, 5, { u: "g" }) : num(q.adj, 4, { u: "m" }),
        num(q.r, 2),
        num(Math.abs(q.tau) || 0, 2, Math.abs(q.tau) > r.kT ? { c: "bad" } : {})
      ];
    }),
    { note: SMALL, sheet: M("Ölçüler", "Observations") }
  );
  if (r.sets.length)
    R.table(
      [M("Duran", "At"), M("Silsile", "Set"), { h: M("Yöneltme açısı", "Orientation"), u: "g" }, { h: "σ", u: "cc" }],
      r.sets.map((q) => [q.at, q.set ?? "", num((((q.z * G) % 400) + 400) % 400, 5), num(q.s * CC, 1)]),
      { caption: M("Yöneltme bilinmeyenleri", "Orientation unknowns") }
    );
  return R;
}
export function traverseReport(t, o = {}) {
  const n = o.angles.length,
    R = new Report({
      kind: "traverse",
      title: M(`Poligon: ${o.A.name} → ${o.B ? o.B.name : ""}`, `Traverse: ${o.A.name} → ${o.B ? o.B.name : ""}`),
      subtitle: o.B
        ? M("Dayalı poligon güzergâhı", "Closed traverse between known points")
        : M("Açık poligon, denetimsiz", "Open traverse without check"),
      meta: [
        [M("Kırılma açısı", "Angles"), n],
        [M("Toplam uzunluk", "Total length"), num(t.S, 3, { u: "m" })]
      ]
    });
  R.h(M("Kapanmalar", "Closures"))
    .table(
      [M("Büyüklük", "Quantity"), { h: M("Bulunan", "Found") }, { h: M("BÖHHBÜY sınırı", "Limit (regulation)") }, ""],
      [
        [
          M("Açı kapanması fβ", "Angular closure fβ"),
          num(t.fb * CC, 1, { u: "cc" }),
          num(t.FB * CC, 1, { u: "cc" }),
          OK(Number.isNaN(t.fb) ? null : Math.abs(t.fb) <= t.FB)
        ],
        [
          M("Enine kapanma fQ", "Cross closure fQ"),
          num(t.fq * 100, 2, { u: "cm" }),
          num(t.FQ * 100, 2, { u: "cm" }),
          OK(o.B ? Math.abs(t.fq) <= t.FQ : null)
        ],
        [
          M("Boyuna kapanma fL", "Longitudinal closure fL"),
          num(t.fl * 100, 2, { u: "cm" }),
          num(t.FL * 100, 2, { u: "cm" }),
          OK(o.B ? Math.abs(t.fl) <= t.FL : null)
        ],
        [M("fY / fX", "fE / fN"), `${(t.fe * 1000).toFixed(1)} / ${(t.fn * 1000).toFixed(1)} mm`, "", ""],
        [M("Bağıl hata", "Relative error"), Number.isFinite(t.rel) ? `1 / ${Math.round(t.rel)}` : "–", "", ""]
      ],
      {
        note: M(
          "Sınırlar: FB = 1.5ᶜ√n, FQ = 0.05 + 0.15√S(km) m, FL = 0.05 + 0.04√(n−1) m.",
          "Limits: FB = 1.5ᶜ√n, FQ = 0.05 + 0.15√S(km) m, FL = 0.05 + 0.04√(n−1) m."
        )
      }
    )
    .note(
      t.ok ? "ok" : "bad",
      t.ok
        ? M(
            "Kapanmalar sınır içinde. Açı hatası eşit, koordinat hatası kenarlarla orantılı dağıtıldı.",
            "The closures are within the limits. The angular error was shared equally, the coordinate error in proportion to the sides."
          )
        : M(
            "Kapanma sınırı aşıldı. Kenar ve açıları tekrar kontrol et; bu güzergâh kullanılmaz.",
            "A limit is exceeded. Check sides and angles; this traverse must not be used."
          )
    );
  R.h(M("Çizelge", "Table")).table(
    [
      P0,
      { h: M("Kırılma açısı", "Angle"), u: "g" },
      { h: M("Açıklık", "Azimuth"), u: "g" },
      { h: M("Kenar", "Side"), u: "m" },
      { h: "ΔY", u: "m" },
      { h: "ΔX", u: "m" },
      { h: Y, u: "m" },
      { h: X, u: "m" }
    ],
    [
      [
        { v: o.A.name, b: true },
        num(o.angles[0] * G, 4),
        num((((t.t[0] * G) % 400) + 400) % 400, 4),
        "",
        "",
        "",
        num(o.A.e, 3),
        num(o.A.n, 3)
      ],
      ...t.points.map((p, i) => [
        { v: p.name, b: i === t.points.length - 1 && !!o.B },
        o.angles[i + 1] !== undefined ? num(o.angles[i + 1] * G, 4) : "",
        num((((p.t * G) % 400) + 400) % 400, 4),
        num(p.s, 3),
        num(p.de, 3),
        num(p.dn, 3),
        num(p.e, 3),
        num(p.n, 3)
      ])
    ]
  );
  const P = [
    { ...o.A, fixed: true },
    ...t.points.map((p, i) => ({ name: p.name, e: p.e, n: p.n, fixed: i === t.points.length - 1 && !!o.B }))
  ];
  if (o.R) P.push({ ...o.R, fixed: true });
  if (o.S) P.push({ ...o.S, fixed: true });
  R.fig(
    () =>
      D.netMap({
        h: 380,
        points: P,
        lines: [
          ...t.points.map((p, i) => ({ from: i ? t.points[i - 1].name : o.A.name, to: p.name })),
          ...(o.R ? [{ from: o.A.name, to: o.R.name, dash: [5, 5], c: "gold" }] : []),
          ...(o.S && o.B ? [{ from: o.B.name, to: o.S.name, dash: [5, 5], c: "gold" }] : [])
        ]
      }),
    M(
      "Güzergâhın planı; kesik çizgiler bağlantı doğrultularıdır.",
      "Plan of the traverse; dashed lines are the tie directions."
    )
  );
  return R;
}
export function levelReport(r, o = {}) {
  const R = new Report({
    kind: "level",
    title: M(`Nivelman ağı: ${o.name || ""}`, `Levelling network: ${o.name || ""}`),
    subtitle: r.free
      ? M("Serbest dengeleme", "Free adjustment")
      : M("Bilinen röperlere bağlı dengeleme", "Adjustment tied to benchmarks"),
    meta: [
      [
        M("Bilinen röper", "Benchmarks"),
        r.points
          .filter((p) => p.fixed)
          .map((p) => p.name)
          .join(", ") || "–"
      ],
      [M("Yeni nokta", "New points"), r.points.filter((p) => !p.fixed).length],
      [M("Yükseklik farkı", "Height differences"), r.obs.length],
      [M("1 km gidiş-dönüş ölçü hatası", "Error of 1 km double run"), num(r.km, 2, { u: "mm" })]
    ]
  });
  R.h(M("Yükseklikler", "Heights")).table(
    [P0, { h: "H", u: "m" }, { h: "σ", u: "mm" }],
    r.points.map((p) => [{ v: p.name, b: p.fixed }, num(p.H, 4), p.fixed ? M("sabit", "fixed") : mm(p.s)])
  );
  if (r.km > 10)
    R.note(
      "bad",
      M(
        "1 km ölçü hatası BÖHHBÜY sınırı olan 10 mm'yi aşıyor.",
        "The error per kilometre exceeds the 10 mm limit of the regulation."
      )
    );
  test(R, r);
  if (o.loops && o.loops.length)
    R.h(M("Luplar", "Loops")).table(
      [
        M("Lup", "Loop"),
        { h: M("Uzunluk", "Length"), u: "km" },
        { h: M("Kapanma", "Closure"), u: "mm" },
        { h: M("Sınır", "Limit"), u: "mm" },
        ""
      ],
      o.loops.map((l) => [l.name, num(l.km, 2), num(l.w, 1), num(l.limit, 1), OK(l.ok)]),
      {
        note: M(
          `Sınır ${o.limit || 15}·√L(km) mm (BÖHHBÜY madde 39: ana 15, ara nivelman 18).`,
          `Limit ${o.limit || 15}·√L(km) mm (regulation article 39: 15 for main, 18 for intermediate levelling).`
        )
      }
    );
  R.h(M("Ölçüler ve düzeltmeleri", "Observations and residuals")).table(
    [
      M("Geçki", "Line"),
      { h: "Δh", u: "m" },
      { h: "S", u: "km" },
      { h: "σ", u: "mm" },
      { h: "v", u: "mm" },
      { h: M("Dengeli", "Adjusted"), u: "m" },
      { h: "r" },
      { h: "τ" }
    ],
    r.obs.map((q) => [
      `${q.from} → ${q.to}`,
      num(q.dh, 4),
      num(q.s ?? NaN, 2),
      num(q.sigma, 2),
      mm(q.v, 2),
      num(q.adj, 4),
      num(q.r, 2),
      num(Math.abs(q.tau) || 0, 2, Math.abs(q.tau) > r.kT ? { c: "bad" } : {})
    ]),
    { note: SMALL }
  );
  return R;
}
export function helmertReport(r, o = {}) {
  const af = o.type === "affine",
    R = new Report({
      kind: "helmert",
      title: af
        ? M("Afin dönüşüm", "Affine transformation")
        : M("Benzerlik (Helmert) dönüşümü", "Similarity (Helmert) transformation"),
      subtitle: M(
        `${o.from || "1. sistem"} → ${o.to || "2. sistem"}`,
        `${o.from || "system 1"} → ${o.to || "system 2"}`
      ),
      meta: [
        [M("Ortak nokta", "Common points"), r.rows.length],
        [M("m₀", "m₀"), mm(r.m0, 2, { u: "mm" })]
      ]
    });
  if (!af)
    R.h(M("Parametreler", "Parameters"))
      .table(
        [M("Parametre", "Parameter"), { h: M("Değer", "Value"), a: "r" }],
        [
          ["a = k·cos ε", num(r.a, 12)],
          ["b = k·sin ε", num(r.b, 12)],
          [M("Ölçek k", "Scale k"), num(r.k ?? Math.hypot(r.a, r.b), 10)],
          [M("Ölçek farkı", "Scale difference"), num(r.ppm, 3, { u: "ppm" })],
          [M("Dönüklük ε", "Rotation ε"), num(Math.atan2(r.b, r.a) * CC, 2, { u: "cc" })]
        ]
      )
      .p(
        M(
          "Hesap, koordinatlar ağırlık merkezine indirgenerek yapıldı. Milyonlarla ifade edilen ham koordinatlarla çalışan bir çizelge 14 anlamlı basamak kaybeder ve m₀'ı yanlış verir.",
          "The computation uses coordinates reduced to the centre of gravity. A spreadsheet that works with raw coordinates in the millions loses 14 significant digits and prints a wrong m₀."
        )
      );
  else
    R.h(M("Parametreler", "Parameters")).table(
      [M("Parametre", "Parameter"), { h: M("Değer", "Value") }],
      [
        [M("Ölçek (X ekseni)", "Scale (X axis)"), num(r.kx, 10)],
        [M("Ölçek (Y ekseni)", "Scale (Y axis)"), num(r.ky, 10)],
        [M("Dönüklük (X ekseni)", "Rotation (X axis)"), num(r.rx * CC, 2, { u: "cc" })],
        [M("Dönüklük (Y ekseni)", "Rotation (Y axis)"), num(r.ry * CC, 2, { u: "cc" })]
      ]
    );
  R.h(M("Ortak noktalardaki farklar", "Residuals at the common points")).table(
    [
      P0,
      { h: "vY", u: "mm" },
      { h: "vX", u: "mm" },
      { h: M("Toplam", "Total"), u: "mm" },
      { h: "F" },
      { h: M("F sınırı", "F limit") },
      ""
    ],
    r.rows.map((q) => [
      q.name,
      mm(q.vE),
      mm(q.vN),
      mm(Math.hypot(q.vE, q.vN)),
      num(q.F ?? NaN, 2),
      num(q.Flim ?? NaN, 2),
      q.off
        ? M("kapalı", "off")
        : q.bad
          ? { v: M("Uyuşumsuz", "Outlier"), c: "bad" }
          : { v: M("Uygun", "Passed"), c: "ok" }
    ])
  );
  if (r.limits)
    R.table(
      [M("BÖHHBÜY koşulu", "Regulation"), { h: M("Bulunan", "Found") }, { h: M("Sınır", "Limit") }, ""],
      [
        [M("Ortak nokta sayısı", "Common points"), r.rows.filter((q) => !q.off).length, "≥ 4", OK(r.limits.count)],
        ["m₀", mm(r.m0, 1, { u: "mm" }), "90 mm", OK(r.limits.m0)],
        [M("En büyük fark", "Largest residual"), mm(r.max, 1, { u: "mm" }), "140 mm", OK(r.limits.max)]
      ]
    );
  if (o.points && o.points.length)
    R.h(M("Dönüştürülen noktalar", "Transformed points")).table(
      [P0, { h: Y, u: "m" }, { h: X, u: "m" }, { h: "σ", u: "mm" }],
      o.points.map((p) => [p.name, num(p.e, 4), num(p.n, 4), Number.isFinite(p.s) ? mm(p.s) : "–"])
    );
  return R;
}
export function geoidReport(r, o = {}) {
  const T = {
      poly: M("Polinom yüzey", "Polynomial surface"),
      mq: M("Multikuadrik", "Multiquadric"),
      krig: "Kriging",
      idw: M("Ters uzaklık ağırlıklı", "Inverse distance")
    },
    R = new Report({
      kind: "geoid",
      title: M(`Yerel geoit: ${o.name || ""}`, `Local geoid: ${o.name || ""}`),
      subtitle: T[r.method || r.model.method] || M("Polinom yüzey", "Polynomial surface"),
      meta: [
        [M("Dayanak nokta", "Control points"), r.ctrl.length],
        [M("Test noktası", "Test points"), r.tests.length],
        [M("Alan", "Area"), num(r.area, 3, { u: "km²" })],
        [
          M("Çapraz doğrulama", "Cross-validation"),
          mm(r.rmsLoo, 1, { u: "mm" }),
          M("Her nokta sırayla dışarıda bırakıldı", "Leaving out one point at a time")
        ]
      ]
    });
  R.h(M("Yüzey", "Surface")).f(
    "N = h − H",
    M(
      "h: GNSS ile bulunan elipsoit yüksekliği, H: nivelmanla bulunan ortometrik yükseklik, N: geoit yüksekliği",
      "h: ellipsoidal height from GNSS, H: orthometric height from levelling, N: geoid height"
    )
  );
  try {
    const g = geoidGrid(r, { clip: true });
    R.fig(
      () =>
        D.surface({
          grid: { ...g, z: g.z },
          points: [...r.ctrl.map((p) => ({ ...p, kind: "ctrl" })), ...r.tests.map((p) => ({ ...p, kind: "test" }))],
          label: "N",
          dec: 3
        }),
      M(
        "Geoit yüksekliği. Üçgenler yüzeyi kuran dayanak noktaları, kareler sınamada kullanılan test noktalarıdır. Yüzey yalnız noktaların çevrelediği alanda geçerlidir.",
        "Geoid height. Triangles are the control points that define the surface, squares are the test points. The surface is valid only inside the area enclosed by the points."
      )
    );
  } catch {
    /* too few points for a map */
  }
  if (r.model.terms)
    R.table(
      [M("Terim", "Term"), { h: M("Katsayı", "Coefficient") }, { h: "σ" }, { h: "t" }],
      [
        ...r.model.terms.map((t) => [
          t.name,
          num(t.a * (t.name === "1" ? 1 : 1000), t.name === "1" ? 5 : 4, { u: t.name === "1" ? "m" : "mm" }),
          num(t.s * 1000, 4, { u: "mm" }),
          num(Math.abs(t.a / t.s), 1)
        ])
      ],
      {
        caption: M(
          "Polinom katsayıları (ağırlık merkezine göre, km birimiyle)",
          "Polynomial coefficients (about the centre of gravity, in km)"
        ),
        note:
          r.model.dropped && r.model.dropped.length
            ? M(
                `Anlamlı çıkmadığı için atılan terimler: ${r.model.dropped.map((t) => t.name || t).join(", ")}.`,
                `Terms dropped because they are not significant: ${r.model.dropped.map((t) => t.name || t).join(", ")}.`
              )
            : null
      }
    );
  R.h(M("Noktalar", "Points")).table(
    [
      P0,
      M("Görev", "Role"),
      { h: "h", u: "m" },
      { h: "H", u: "m" },
      { h: "N", u: "m" },
      { h: M("Model", "Model"), u: "m" },
      { h: M("Fark", "Difference"), u: "mm" },
      ""
    ],
    [
      ...r.ctrl.map((p) => [
        p.name,
        M("Dayanak", "Control"),
        num(p.h, 4),
        num(p.H, 4),
        num(p.N, 4),
        num(p.model, 4),
        mm(p.v),
        p.bad ? { v: M("Uyuşumsuz", "Outlier"), c: "bad" } : ""
      ]),
      ...r.tests.map((p) => [p.name, "Test", num(p.h, 4), num(p.H, 4), num(p.N, 4), num(p.model, 4), mm(p.d), ""])
    ],
    { sheet: M("Noktalar", "Points") }
  );
  R.table(
    [M("BÖHHBÜY koşulu", "Regulation"), { h: M("Bulunan", "Found") }, { h: M("Sınır", "Limit") }, ""],
    [
      [M("Dayanak nokta sayısı", "Control points"), r.ctrl.length, `≥ ${r.need}`, OK(r.limits?.density)],
      ["s₀", mm(r.model.m0 ?? r.rmsLoo, 1, { u: "mm" }), "50 mm", OK(r.limits?.m0)],
      ...(r.tests.length
        ? [
            [
              M("Test noktalarında r.m.s.", "r.m.s. at test points"),
              mm(r.rmsTest, 1, { u: "mm" }),
              "50 mm",
              OK(r.rmsTest <= 0.05)
            ]
          ]
        : [])
    ]
  );
  if (o.compare)
    R.table(
      [
        M("Yöntem", "Method"),
        { h: M("Çapraz doğrulama", "Cross-validation"), u: "mm" },
        { h: M("Test noktaları", "Test points"), u: "mm" }
      ],
      o.compare.map((c) => [T[c.method], mm(c.loo ?? NaN), mm(c.test ?? NaN)]),
      { caption: M("Yöntemlerin karşılaştırması", "Comparison of the methods") }
    );
  if (o.points && o.points.length)
    R.h(M("Yeni noktaların yüksekliği", "Heights of new points")).table(
      [P0, { h: "h", u: "m" }, { h: "N", u: "m" }, { h: "H = h − N", u: "m" }, ""],
      o.points.map((p) => {
        const q = r.at(p.e, p.n),
          inn = p.inside;
        return [
          p.name,
          num(p.h ?? NaN, 4),
          num(q.N, 4),
          num((p.h ?? NaN) - q.N, 4),
          inn === false ? { v: M("Alan dışında", "Outside the area"), c: "bad" } : ""
        ];
      })
    );
  return R;
}
export function missionReport(P, o = {}) {
  const un = (tr, en) => M(tr, en),
    min = P.time / 60,
    R = new Report({
      kind: "mission",
      title: M(`Tarla planı: ${o.name || ""}`, `Field plan: ${o.name || ""}`),
      subtitle: P.cam ? M("Drone tarama uçuşu", "Drone survey flight") : M("Traktör geçişleri", "Tractor passes"),
      meta: [
        [M("Alan", "Area"), num(P.area / 1e4, 3, { u: "ha" })],
        [M("İşlenen alan", "Area covered"), num(P.covered / 1e4, 3, { u: "ha" })],
        [M("Geçiş sayısı", "Passes"), P.passes],
        [M("Hat açısı", "Direction of the lines"), num((((P.az * R2D) % 180) + 180) % 180, 1, { u: "°" })],
        [M("Geçiş aralığı", "Line spacing"), num(P.width, 2, { u: "m" })],
        [M("Çalışma yolu", "Working distance"), num(P.work, 0, { u: "m" })],
        [M("Dönüş yolu", "Turning distance"), num(P.move, 0, { u: "m" })],
        [
          M("Tahmini süre", "Estimated time"),
          M(
            `${Math.floor(min / 60)} sa ${Math.round(min % 60)} dk`,
            `${Math.floor(min / 60)} h ${Math.round(min % 60)} min`
          )
        ],
        [
          M("Verim", "Efficiency"),
          num(P.efficiency * 100, 1, { u: "%" }),
          M("Çalışma yolunun toplam yola oranı", "Share of the working distance in the whole path")
        ],
        P.cam ? [M("Yer örnekleme aralığı", "Ground sampling distance"), num(P.cam.gsd * 100, 2, { u: "cm" })] : null,
        P.cam ? [M("Fotoğraf aralığı", "Photo spacing"), num(P.cam.trigger, 2, { u: "m" })] : null
      ]
    });
  if (o.draw)
    R.fig(
      o.draw,
      M(
        "Mavi çizgiler çalışma hatları, sarı kesikli çizgiler dönüşler, kırmızı alanlar girilmez bölgelerdir. Baş taraftaki boşluk dönüş payıdır.",
        "Blue lines are working lines, dashed yellow lines are turns, red areas are no-go zones. The free strip at the ends is the headland for turning."
      )
    );
  if (P.warnings)
    R.note(
      "bad",
      M(
        `${P.warnings} dönüş için tarla içinde ve engellerden uzak bir yol bulunamadı. Bu geçişler otomatik sürülmemeli; dönüş payını ya da hat açısını değiştir.`,
        `No path inside the field and clear of the obstacles was found for ${P.warnings} turns. They must not be driven automatically; change the headland or the direction of the lines.`
      )
    );
  if (P.detours)
    R.note(
      "info",
      M(
        `${P.detours} dönüş, aracın dönüş yarıçapıyla sığmadığı için engelin çevresinden dolaşan düz parçalı bir yola çevrildi. Araç bu köşelerde yavaşlayıp manevra yapar.`,
        `${P.detours} turns did not fit with the turning radius and were replaced by a path of straight pieces around the obstacle. The machine slows down and shunts at these corners.`
      )
    );
  R.h(M("Bu plan nasıl kullanılır?", "How is this plan used?")).p(
    M(
      "Plan, araçtan bağımsız bir yol tarifidir: GeoJSON ve CSV traktör yazılımına, KML haritaya, .plan dosyası MAVLink kullanan drone yazılımlarına (QGroundControl) verilir. Girilmez bölgeler yolun hesabında kullanılır ama güvenlik sistemi değildir: araç, engeli kendi algılayıcılarıyla görüp durmalıdır.",
      "The plan is a path that does not depend on the machine: GeoJSON and CSV go to the tractor software, KML to a map, and the .plan file to drone software that speaks MAVLink (QGroundControl). No-go zones shape the path but are not a safety system: the machine must still see obstacles with its own sensors and stop."
    )
  );
  return R;
}
