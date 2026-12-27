// Geodazi core — report of a closed-space survey: result first, then every step of the way with its formula.
import { M } from "./msg.js";
import { Report, num } from "./report.js";
import { netMap } from "./draw.js";
import { testBlock } from "./reports-net.js";
import { localFrame, markers } from "./indoor.js";
const G = 200 / Math.PI,
  CC = 2e6 / Math.PI,
  gon = (v, d = 4) => num(v * G, d),
  mm = (v, d = 1) => (Number.isFinite(v) ? num(v * 1000, d) : "–"),
  m4 = (v, d = 3) => (Number.isFinite(v) ? num(v, d) : "–"),
  Y = M("Sağa Y", "Easting"),
  X = M("Yukarı X", "Northing"),
  P0 = M("Nokta", "Point");
export const TOOLNAME = {
  total: M("Total station (doğrultu, düşey açı, kenar)", "Total station (directions, zenith angles, distances)"),
  theo: M("Teodolit (yalnız açı)", "Theodolite (angles only)"),
  tape: M("Şerit metre ya da lazer metre", "Tape or laser distance meter"),
  rough: M("Pusula, eğim ölçer ve metre (kaba)", "Compass, clinometer and tape (rough)")
};
export function indoorReport(r, o = {}) {
  const K = r.points.filter((p) => p.known),
    N = r.points.filter((p) => !p.known),
    dec = r.tool === "rough" ? 2 : 3,
    R = new Report({
      kind: "indoor",
      title: M(`Kapalı alan: ${o.name || ""}`, `Closed space: ${o.name || ""}`),
      subtitle: M("Uydu görmeyen yere koordinat taşıma", "Carrying coordinates to a place without satellites"),
      meta: [
        [M("Alet", "Instrument"), TOOLNAME[r.tool]],
        [M("Bilinen noktalar", "Known points"), K.map((p) => p.name).join(", ")],
        [M("Yeni nokta", "New points"), N.length],
        [M("Ölçü satırı", "Rows of readings"), r.red.length]
      ]
    });
  R.h(M("Koordinatlar", "Coordinates")).table(
    [
      P0,
      { h: Y, u: "m" },
      { h: X, u: "m" },
      { h: "H", u: "m" },
      { h: "σY", u: "mm" },
      { h: "σX", u: "mm" },
      { h: "σH", u: "mm" },
      M("Denetim", "Check")
    ],
    r.points.map((p) => [
      { v: p.name, b: p.known },
      m4(p.e, dec),
      m4(p.n, dec),
      m4(p.H, dec),
      ...(p.known
        ? [M("sabit", "fixed"), "", "", ""]
        : [
            mm(p.sE),
            mm(p.sN),
            mm(p.sH),
            p.checked
              ? { v: M("Denetimli", "Checked"), c: "ok" }
              : { v: M("Fazla ölçü yok", "No redundancy"), c: "bad" }
          ])
    ]),
    {
      sheet: M("Koordinatlar", "Coordinates"),
      note: M(
        "σ değerleri, alet için verilen doğruluktan ve ölçü geometrisinden gelir.",
        "The σ values follow from the accuracy given for the instrument and from the geometry."
      )
    }
  );
  const lines = r.red.map((q) => ({ from: q.at, to: q.to }));
  R.fig(
    (t) =>
      netMap({
        h: 420,
        points: r.points.map((p) => ({ name: p.name, e: p.e, n: p.n, fixed: p.known, ell: p.known ? null : p.ell })),
        lines,
        note: t("Hata elipsi ölçeği", "Error ellipse scale")
      }),
    M(
      "Ölçülerin planı. Üçgenler dışarıdan taşınan noktalar, elipsler yeni noktaların standart hata elipsleri.",
      "Plan of the measurements. Triangles are the points carried in from outside, ellipses the standard error ellipses of the new points."
    )
  );
  const loose = N.filter((p) => !p.checked);
  if (loose.length)
    R.note(
      "warn",
      M(
        `${loose.map((p) => p.name).join(", ")}: tek yoldan bulundu, bir okuma hatası fark edilmez. İkinci bir duruştan ya da bir uzunluk daha ölçerek denetle.`,
        `${loose.map((p) => p.name).join(", ")}: found in one way only, so a misreading would go unnoticed. Check with a second station or one more distance.`
      )
    );
  if (r.tool === "rough")
    R.note(
      "info",
      M(
        "Pusula ve eğim ölçerle bulunan konum desimetre düzeyindedir. Traktörün yanaşması gibi santimetre isteyen işte kullanma; yalnız yaklaşık yerleştirme içindir.",
        "Positions from compass and clinometer are good to decimetres. Do not use them where centimetres count, such as docking; they are for rough placement only."
      )
    );
  // the way, step by step
  R.h(M("1. Okumaların indirgenmesi", "1. Reducing the readings"));
  if (r.red.some((q) => Number.isFinite(q.z)))
    R.f(
      "D = S·sin z ,   ΔH = S·cos z + i − t + (1 − k)·D² / 2R",
      M(
        "S: eğik uzunluk, z: başucu açısı, i: alet yüksekliği, t: işaret yüksekliği, k = 0.13 kırılma, R = 6373394 m. Birkaç on metrede son terim bir milimetrenin altındadır.",
        "S: slope distance, z: zenith angle, i: instrument height, t: target height, k = 0.13 refraction, R = 6373394 m. Over a few tens of metres the last term is below a millimetre."
      )
    );
  if (r.scale !== 1)
    R.p(
      M(
        `Bilinen noktalar haritadaki (TM) düzlemde olduğu için yer uzunlukları ${r.scale.toFixed(7)} ile çarpıldı: 100 metrede ${((r.scale - 1) * 1e5).toFixed(1)} mm.`,
        `The known points are on the TM map plane, so ground distances were multiplied by ${r.scale.toFixed(7)}: ${((r.scale - 1) * 1e5).toFixed(1)} mm in 100 metres.`
      )
    ).f("D′ = D·(1 − H/R)·(1 + (Y − 500000)² / 2R²)");
  R.table(
    [
      M("Durulan", "At"),
      M("Bakılan", "To"),
      ...(r.tool === "tape"
        ? []
        : [
            { h: r.tool === "rough" ? M("Pusula", "Compass") : M("Doğrultu", "Direction"), u: "g" },
            { h: "z", u: "g" }
          ]),
      { h: "S", u: "m" },
      { h: "D", u: "m" },
      { h: "D′", u: "m" },
      { h: "ΔH", u: "m" }
    ],
    r.red.map((q) => [
      q.at,
      q.to,
      ...(r.tool === "tape" ? [] : [Number.isFinite(q.hz) ? gon(q.hz) : "–", Number.isFinite(q.z) ? gon(q.z) : "–"]),
      m4(q.s),
      m4(q.flat),
      m4(q.d),
      m4(q.dh)
    ]),
    { sheet: M("Okumalar", "Readings") }
  );
  R.h(M("2. Açıklık ve yaklaşık koordinatlar", "2. Azimuths and approximate coordinates"));
  if (r.tool === "rough")
    R.f(
      "t = pusula + δ − c",
      M(
        `δ = ${((r.decl * 180) / Math.PI).toFixed(2)}° manyetik sapma, c = ${((r.conv * 180) / Math.PI).toFixed(2)}° meridyen yakınsaması`,
        `δ = ${((r.decl * 180) / Math.PI).toFixed(2)}° magnetic declination, c = ${((r.conv * 180) / Math.PI).toFixed(2)}° meridian convergence`
      )
    );
  else if (r.net.sets.length)
    R.f(
      "tan t = ΔY / ΔX ,   z₀ = t(bilinen) − r(bilinen) ,   t = z₀ + r",
      M(
        "Bilinen iki nokta arasındaki açıklık, aletin sıfır doğrultusunun (z₀) nereye baktığını verir.",
        "The azimuth between two known points tells where the zero of the horizontal circle (z₀) points."
      )
    ).table(
      [M("Duruş", "Station"), M("Silsile", "Set"), { h: "z₀", u: "g" }, { h: "σ", u: "cc" }],
      r.net.sets.map((s) => [s.at, s.set, gon(s.z), num(s.s * CC, 1)])
    );
  R.f("Y = Y₀ + D·sin t ,   X = X₀ + D·cos t");
  const how = r.net.log || [];
  if (how.length)
    R.p(
      M(
        `Yaklaşık koordinatlar: ${how.map((h) => `${h.name} (${h.how.tr})`).join(", ")}.`,
        `Approximate coordinates: ${how.map((h) => `${h.name} (${h.how.en})`).join(", ")}.`
      )
    );
  else if (r.tool === "tape")
    R.p(
      M(
        "Yeni nokta, bilinen iki noktadan çizilen çemberlerin kesişimidir; iki kesişimden hangisi olduğunu söylediğin taraf belirler.",
        "A new point is where two circles around known points meet; the side you gave tells which of the two crossings is meant."
      )
    ).f(
      "x = (r₁² − r₂² + c²) / 2c ,   y = ±√(r₁² − x²)",
      M(
        "c: bilinen noktalar arası, r₁ ve r₂: ölçülen uzunluklar",
        "c: distance of the known points, r₁ and r₂: measured distances"
      )
    );
  R.h(M("3. Konumun dengelenmesi", "3. Adjusting the plan position"))
    .p(
      M(
        "Bütün okumalar birlikte, en küçük kareler yöntemiyle çözülür: her ölçüye hatası kadar düzeltme düşer ve hatalı ölçü ortaya çıkar.",
        "All readings are solved together by least squares: each receives a correction in proportion to its error, and a wrong reading shows up."
      )
    )
    .f(
      "v(r) = −dz₀ + (cos t / D)·(dYₖ − dYᵢ) − (sin t / D)·(dXₖ − dXᵢ) − l ,   v(D) = sin t·(dYₖ − dYᵢ) + cos t·(dXₖ − dXᵢ) − l ,   p = 1/σ²"
    );
  testBlock(R, r.net);
  R.table(
    [M("Ölçü", "Observation"), M("Tür", "Type"), { h: "v" }, { h: "" }, { h: "r" }, { h: "τ" }],
    r.net.obs.map((q) => {
      const d = q.type === "dist";
      return [
        q.id,
        d ? M("Kenar", "Distance") : q.type === "az" ? M("Açıklık", "Azimuth") : M("Doğrultu", "Direction"),
        num(d ? q.res * 1000 : q.res * CC, 1),
        d ? "mm" : "cc",
        num(q.r, 2),
        Number.isFinite(q.tau) ? num(q.tau, 2, Math.abs(q.tau) > r.net.kT ? { c: "bad" } : {}) : "–"
      ];
    }),
    { sheet: M("Düzeltmeler", "Residuals") }
  );
  if (r.lev) {
    R.h(M("4. Yükseklikler", "4. Heights"))
      .f("H(k) = H(i) + ΔH + v ,   p = 1/σ(ΔH)²")
      .table(
        [M("Ölçü", "Observation"), { h: "ΔH", u: "m" }, { h: "σ", u: "mm" }, { h: "v", u: "mm" }],
        r.lev.obs.map((q) => [q.id, num(q.dh, 4), num(q.sigma, 1), num(q.v * 1000, 1)]),
        { sheet: M("Yükseklik", "Heights") }
      );
    if (r.lev.dof > 0)
      R.p(
        M(
          `Yükseklik ağının s₀ değeri ${r.lev.s0.toFixed(2)}, fazla ölçü sayısı ${r.lev.dof}.`,
          `The height network has s₀ = ${r.lev.s0.toFixed(2)} with ${r.lev.dof} redundant observations.`
        )
      );
  } else
    R.note(
      "info",
      M(
        "Yükseklik hesaplanmadı: bilinen noktalardan en az birinin yüksekliği ve düşey açı ya da kot farkı gerekir.",
        "No heights were computed: at least one known point needs a height, together with zenith angles or height differences."
      )
    );
  const B = markers(r.points);
  if (B.length)
    R.h(M("İşaret levhaları", "Marker boards"))
      .p(
        M(
          "Sol ve sağ kenarı ölçülen levhaların (adı L ve R ile biten noktalar) orta noktası, genişliği ve baktığı yön. Kamera levhayı görünce konumunu ve yönünü buradan bilir.",
          "Centre, width and facing direction of boards measured at their left and right edges (points whose names end in L and R). When the camera sees a board it knows its own position and heading from this."
        )
      )
      .table(
        [
          M("Levha", "Board"),
          { h: Y, u: "m" },
          { h: X, u: "m" },
          { h: "H", u: "m" },
          { h: M("Genişlik", "Width"), u: "m" },
          { h: M("Baktığı yön", "Faces"), u: "°" },
          { h: "σ", u: "°" }
        ],
        B.map((b) => [
          b.id,
          m4(b.e),
          m4(b.n),
          m4(b.H),
          m4(b.width),
          num((b.face * 180) / Math.PI, 1),
          num((b.sFace * 180) / Math.PI, 2)
        ]),
        { sheet: M("Levhalar", "Boards") }
      );
  const F = o.origin && o.axis ? localFrame(r.points, o.origin, o.axis) : null;
  if (F)
    R.h(M("Robotun kendi çerçevesi", "The robot's own frame"))
      .p(
        M(
          `Başlangıç ${F.origin}; x ekseni ${F.axis} noktasına bakar (açıklık ${(F.az * G).toFixed(4)} g), y sola, z yukarı. Robot yazılımlarının (ROS) kullandığı düzen budur.`,
          `Origin ${F.origin}; the x axis points to ${F.axis} (azimuth ${(F.az * G).toFixed(4)} g), y to the left, z up. This is the convention of robot software (ROS).`
        )
      )
      .table(
        [P0, { h: "x", u: "m" }, { h: "y", u: "m" }, { h: "z", u: "m" }],
        F.points.map((p) => [p.name, m4(p.x), m4(p.y), m4(p.z)]),
        { sheet: M("Yerel çerçeve", "Local frame") }
      );
  return R;
}
