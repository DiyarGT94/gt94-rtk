// Documents: formulas, sources and validation; collected reports and the project file.
import {
  h,
  T,
  S,
  st,
  head,
  panel,
  btn,
  field,
  form,
  reportView,
  download,
  toast,
  pick,
  saveFile,
  asset,
  save,
  emit,
  clear,
  note,
  tables,
  setTables
} from "../core.js";
import { M } from "../../core/msg.js";
import { Report, num, bodyHtml } from "../../core/report.js";
import { ui } from "../core.js";
const F = (...a) => new Report({}).f(...a),
  rep = (R) => h("div.rep", { html: bodyHtml(R, ui.lang) }),
  sec = (t, R, open) => h("details", { open }, h("summary", { style: "font-size:18px" }, t), rep(R));
let V = null;
export function theory(root) {
  root.append(
    head(
      T("Formüller ve doğrulama", "Formulas and validation"),
      T(
        "Geodazi'nin kullandığı bağıntılar, sabitlerin nereden geldiği ve sonuçların bağımsız hizmetlerle karşılaştırması.",
        "The relations Geodazi uses, where the constants come from, and how the results compare with independent services."
      )
    )
  );
  const yes = { v: M("düşer", "cancels"), c: "ok" },
    no = M("kalır", "remains"),
    part = M("azalır", "reduced");
  const box = h("div");
  root.append(
    panel(
      T("Doğrulama", "Validation"),
      h(
        "p",
        T(
          "Her satır, Geodazi'nin sonucunun bağımsız bir çözümden ya da bilinen bir değerden farkıdır. Karşılaştırmalar aynı gözlem dosyalarıyla yapıldı.",
          "Each row is the difference between Geodazi and an independent solution or a known value. The comparisons use the same observation files."
        )
      ),
      box
    )
  );
  const paint = () => {
    clear(box);
    V.groups.forEach((g, k) => {
      const rem = g.rows.some((r) => r.n),
        R = new Report({}).table(
          [
            M("Ne karşılaştırıldı?", "What was compared?"),
            ...(g.cols || [M("Doğu", "East"), M("Kuzey", "North"), M("Yukarı", "Up")]).map((c) => ({
              h: c,
              u: g.u || undefined
            })),
            ...(rem ? [M("Açıklama", "Remark")] : [])
          ],
          g.rows.map((r) => [
            r.w,
            ...r.d.map((q, j) => (q === null ? "" : num(q, Array.isArray(g.p) ? g.p[j] : (g.p ?? 1)))),
            ...(rem ? [r.n || ""] : [])
          ]),
          { note: g.n || null }
        );
      box.append(sec(T(g.t), R, k < 2));
    });
  };
  if (V) paint();
  else
    fetch(asset("data/validation.json"))
      .then((r) => r.json())
      .then((j) => {
        V = j;
        paint();
      })
      .catch(() =>
        box.append(note("info", M("Doğrulama tablosu yüklenemedi.", "The validation table could not be loaded.")))
      );
  const A = new Report({})
    .p(
      M(
        "Bir alıcının bir uydudan aldığı ham ölçüde birkaç hata üst üste biner. Aynı anda yapılan ölçüler birbirinden çıkarılınca ortak olanlar düşer. Geodazi'nin baz ve RTK çözümü çift farka, statik nokta çözümü farksız ölçüye dayanır.",
        "A raw observation of one receiver to one satellite carries several errors at once. When observations made at the same time are subtracted, what they share cancels. The baseline and RTK solutions of Geodazi rest on double differences, the static point on undifferenced observations."
      )
    )
    .table(
      [
        M("Kombinasyon", "Combination"),
        M("Uydu saati", "Satellite clock"),
        M("Alıcı saati", "Receiver clock"),
        M("Atmosfer (kısa baz)", "Atmosphere (short baseline)"),
        M("Tamsayı belirsizlik", "Integer ambiguity")
      ],
      [
        [
          M("1 uydu, 1 alıcı: farksız", "1 satellite, 1 receiver: undifferenced"),
          no,
          no,
          no,
          M("korunur (donanım gecikmesiyle)", "kept (with hardware delays)")
        ],
        [
          M("1 uydu, 2 alıcı: alıcılar arası tek fark", "1 satellite, 2 receivers: single difference"),
          yes,
          no,
          part,
          M("korunur", "kept")
        ],
        [
          M("2 uydu, 1 alıcı: uydular arası tek fark", "2 satellites, 1 receiver: single difference"),
          no,
          yes,
          no,
          M("korunur", "kept")
        ],
        [
          M("2 uydu, 2 alıcı: çift fark", "2 satellites, 2 receivers: double difference"),
          yes,
          yes,
          part,
          M("korunur, tamsayı", "kept, integer")
        ],
        [
          M("2 uydu, 2 alıcı, 2 epok: üçlü fark", "2 satellites, 2 receivers, 2 epochs: triple difference"),
          yes,
          yes,
          part,
          M("düşer; faz sıçramasını gösterir", "cancels; reveals cycle slips")
        ]
      ]
    )
    .f(
      "∇Δφ·λ = ∇Δρ + ∇ΔT − ∇ΔI + λ·∇ΔN + ε",
      M(
        "ρ geometrik uzunluk, T troposfer, I iyonosfer, N tamsayı belirsizlik. Belirsizlikler LAMBDA yöntemiyle aranır; en iyi ve ikinci en iyi tamsayı takımının oranı 3'ü aşınca sabitlenir.",
        "ρ geometric range, T troposphere, I ionosphere, N integer ambiguity. The ambiguities are searched with the LAMBDA method and fixed when the ratio of the second best to the best integer set exceeds 3."
      )
    );
  const B = new Report({})
    .f(
      "v = A·x − l ,   N = AᵀPA ,   x = N⁻¹·AᵀPl ,   s₀² = vᵀPv / f",
      M(
        "Ağırlık P = 1/σ². s₀² = 1 çıkması, ölçülere verilen doğrulukların gerçekçi olduğunu gösterir.",
        "Weight P = 1/σ². s₀² = 1 means that the accuracies given to the observations are realistic."
      )
    )
    .table(
      [M("Denetim", "Check"), M("Bağıntı", "Relation"), M("Ne söyler?", "What does it tell?")],
      [
        [
          M("Model testi", "Global test"),
          "χ²(α/2, f)/f < s₀² < χ²(1−α/2, f)/f",
          M("Ölçüler ve model birlikte tutarlı mı", "Whether observations and model agree")
        ],
        [
          M("Uyuşumsuz ölçü testi (Baarda, Pope)", "Outlier test (Baarda, Pope)"),
          "|vᵢ| / (s₀·√qᵥᵢ) < τ(α₀, f)",
          M("Kaba hatalı tek ölçü hangisi", "Which single observation is wrong")
        ],
        [
          M("Redundans payı", "Redundancy number"),
          "rᵢ = (Qᵥ·P)ᵢᵢ , Σrᵢ = f",
          M("Bir ölçünün ne kadar denetlendiği", "How well an observation is controlled")
        ],
        [
          M("En küçük bulunabilir hata", "Smallest detectable error"),
          "∇₀ = δ₀·σᵢ / √rᵢ",
          M("Bu ölçüde bundan küçük hata fark edilmez", "A smaller error here goes unnoticed")
        ]
      ]
    );
  const C = new Report({})
    .p(
      M(
        "Elipsoit kimseden alınmaz: iki sabit sayıdır. Datumu taşıyan şey, bilinen noktaların koordinatlarıdır. Türkiye'de bu noktalar TUTGA ağı ve TUSAGA-Aktif istasyonlarıdır; koordinat ve hızlarını Tapu ve Kadastro Genel Müdürlüğü ile Harita Genel Müdürlüğü yayımlar. Ağını bu noktalardan en az ikisine bağladığında sonucun doğrudan TUREF'te olur.",
        "An ellipsoid does not come from an office: it is two fixed numbers. What carries a datum is the coordinates of known points. In Türkiye these are the TUTGA network and the TUSAGA-Aktif stations; their coordinates and velocities are published by the cadastre (TKGM) and the mapping agency (HGM). Tie your network to at least two of them and the result is directly in TUREF."
      )
    )
    .table(
      [M("Sabit", "Constant"), { h: M("Değer", "Value"), a: "r" }, M("Kaynak", "Source")],
      [
        ["GRS80 a", "6 378 137 m", "IAG 1980 (Moritz)"],
        ["GRS80 1/f", "298.257 222 101", "IAG 1980 (Moritz)"],
        ["WGS84 1/f", "298.257 223 563", "NGA"],
        [
          M("Hayford (International 1924) a, 1/f", "Hayford (International 1924) a, 1/f"),
          "6 378 388 m, 297",
          M("ED50'nin elipsoidi", "Ellipsoid of ED50")
        ],
        ["TUREF", M("ITRF96, epok 2005.0, GRS80, TM 3°", "ITRF96, epoch 2005.0, GRS80, TM 3°"), "BÖHHBÜY 2018"],
        ["ITRF2020 → ITRF96", M("14 parametre", "14 parameters"), "IGN / IERS"],
        [
          M("Levha hızı", "Plate velocity"),
          M("Avrasya kutbu", "Eurasian pole"),
          M("ITRF2020 levha modeli (Altamimi ve ark. 2023)", "ITRF2020 plate model (Altamimi et al. 2023)")
        ],
        [M("Anadolu levhası", "Anatolian plate"), "30.7° N, 32.6° E, 1.2°/Myr", "McClusky et al. 2000"],
        ["ED50 → WGS84", M("7 parametre, yaklaşık 2 m", "7 parameters, about 2 m"), "EPSG:1784"],
        [
          M("Düşey datum", "Vertical datum"),
          "TUDKA-99",
          M("Antalya mareografı, 1936–1971", "Antalya tide gauge, 1936–1971")
        ],
        [
          M("Ülke geoidi", "National geoid"),
          M("TG-20, 5′ ızgara", "TG-20, 5′ grid"),
          M("Harita Genel Müdürlüğü; ISG'den ücretsiz indirilir", "General Directorate of Mapping; free from ISG")
        ]
      ]
    )
    .p(
      M(
        "Geodazi'nin içinde hazır gelen geoit EGM96'dır ve yalnız yaklaşık yükseklik içindir. Santimetre gereken yerde TG-20 ya da kendi nivelman noktalarından kurduğun yerel geoit kullanılır.",
        "The geoid built into Geodazi is EGM96 and serves approximate heights only. Where centimetres matter use TG-20, or a local geoid built from your own levelled points."
      )
    );
  const E = new Report({})
    .f(
      "T = 0.002277/cos z · [P + (1255/T + 0.05)·e − B·tan²z] + δR",
      M(
        "Saastamoinen (1972). Kuru kısım basınçtan milimetre doğrulukta bulunur.",
        "Saastamoinen (1972). The dry part follows from the pressure to a millimetre."
      )
    )
    .f(
      "T = K_d / sin√(E² + 6.25) + K_w / sin√(E² + 2.25)",
      M(
        "Hopfield (1969), kuru ve ıslak katmanlar için ayrı yükseklik.",
        "Hopfield (1969), with separate heights for the dry and wet layers."
      )
    )
    .f(
      "PWV = Π·(ZTD − ZHD) ,   Π = 10⁶ / [ρ·R_v·(k₃/Tₘ + k₂′)] ≈ 0.15",
      M(
        "Yağabilir su: Tₘ = 70.2 + 0.72·T (Bevis ve ark. 1992).",
        "Precipitable water: Tₘ = 70.2 + 0.72·T (Bevis et al. 1992)."
      )
    )
    .f(
      "L₃ = (f₁²·L₁ − f₂²·L₂) / (f₁² − f₂²)",
      M(
        "İyonosfersiz birleşim: iyonosferin birinci derece etkisi iki frekansla tamamen gider.",
        "Ionosphere-free combination: the first-order ionosphere is removed with two frequencies."
      )
    );
  const G = new Report({}).table(
    [
      M("Donanım ve yöntem", "Equipment and method"),
      M("Beklenen yatay doğruluk", "Horizontal accuracy to expect"),
      M("Neden?", "Why?")
    ],
    [
      [
        M("Jeodezik alıcı, 24 saat, PPP", "Geodetic receiver, 24 h, PPP"),
        "2–5 mm",
        M("Kalibre anten, uzun süre", "Calibrated antenna, long session")
      ],
      [
        M("Jeodezik alıcı, kısa baz, 30 dakika", "Geodetic receiver, short baseline, 30 min"),
        "3–10 mm",
        M("Tamsayı belirsizlik çözülür", "Integer ambiguities are solved")
      ],
      [
        M("LC29H ya da u-blox F9P + dış anten, RTK", "LC29H or u-blox F9P + external antenna, RTK"),
        "1–3 cm",
        M("Çift frekans, tamsayı çözüm", "Dual frequency, integer solution")
      ],
      [
        M("İki telefon, açık alan, canlı", "Two phones, open sky, live"),
        "0.5–2 m",
        M("Doğrusal polarize küçük anten, yansıma", "Small linearly polarised antenna, reflections")
      ],
      [
        M("Telefon, saatlerce statik, yakın istasyonla", "Phone, hours of static log, nearby station"),
        M("birkaç desimetre", "a few decimetres"),
        M(
          "Yansımalar ortalanır ama anten merkezi belirsizdir",
          "Reflections average out but the antenna centre stays uncertain"
        )
      ]
    ],
    {
      note: M(
        "Telefon satırları Pixel 4 kayıtlarıyla yapılan denemelere dayanır; S25 Ultra ve Note 9'un kendi değeri, uygulamadaki cihaz testiyle ölçülmelidir.",
        "The phone rows rest on tests with Pixel 4 logs; the values of the S25 Ultra and Note 9 have to be measured with the device test in the app."
      )
    }
  );
  const H = new Report({}).table(
    [M("Hata", "Error"), M("Belirtisi", "Symptom"), M("Geodazi ne yapar?", "What does Geodazi do?")],
    [
      [
        M("Düzeltme vektörünün işareti ters", "Sign of the correction reversed"),
        M(
          "v = A·x + l kurulup x = +Q·Aᵀl alınırsa nokta yaklaşık koordinata göre ters yana gider",
          "If v = A·x + l is set up but x = +Q·Aᵀl is taken, the point moves to the wrong side of the approximate one"
        ),
        M(
          "Yinelemeyle denetler: doğru işarette ikinci adım sıfıra yaklaşır",
          "Checks by iteration: with the right sign the second step goes to zero"
        )
      ],
      [
        M("Milyonluk koordinatla Helmert", "Helmert with coordinates in the millions"),
        M("m₀ milimetre yerine santimetre çıkar", "m₀ comes out in centimetres instead of millimetres"),
        M("Ağırlık merkezine indirger", "Reduces to the centre of gravity")
      ],
      [
        M("İki noktanın yüksekliğini karıştırmak", "Swapping the heights of two points"),
        M("Komşu noktada H metrelerce sıçrar", "H jumps by metres at neighbouring points"),
        M("Uyuşumsuz nokta testi", "Outlier test for the benchmarks")
      ],
      [
        M("Anten yüksekliğini unutmak", "Forgetting the antenna height"),
        M("Yükseklik tam o kadar yanlış", "The height is wrong by exactly that amount"),
        M("2. adımda sorar", "Asks in step 2")
      ],
      [
        M("Epoğu karıştırmak", "Mixing up epochs"),
        M("Koordinatlar 20 yılda yarım metre kayık", "Coordinates off by half a metre after 20 years"),
        M("Çerçeve ve epoğu her sonuçta yazar", "Prints frame and epoch with every result")
      ]
    ]
  );
  const W = new Report({})
    .p(
      M(
        "Çatı altına koordinat, dışarıda GNSS ile ölçülen iki noktadan taşınır. Aşağıdaki bağıntılar ders belgelerindekilerle aynıdır; Geodazi hepsini birlikte dengeler.",
        "Coordinates are carried under a roof from two points measured outside with GNSS. The relations below are those of the course documents; Geodazi adjusts them all together."
      )
    )
    .f(
      "D = S·sin z ,   ΔH = S·cos z + i − t + (1 − k)·D² / 2R",
      M(
        "Eğik uzunluktan yatay uzunluk ve trigonometrik yükseklik farkı",
        "Horizontal distance and height difference from a slope distance"
      )
    )
    .f("Y = Y₀ + D·sin t ,   X = X₀ + D·cos t ,   t = z₀ + r", M("Kutupsal nokta", "Polar point"))
    .f(
      "Y(P) = Y(A) + s·sin t(AP) ,   s = [ΔY·cos t(BP) − ΔX·sin t(BP)] / sin(t(AP) − t(BP))",
      M(
        "Önden kestirme: iki bilinen duruştan yalnız doğrultu",
        "Forward intersection: directions only, from two known stations"
      )
    )
    .f(
      "x = (r₁² − r₂² + c²) / 2c ,   y = ±√(r₁² − x²)",
      M("Yay kestirme: iki bilinen noktadan yalnız uzunluk", "Arc section: distances only, from two known points")
    )
    .f(
      "ΔH = [S·(cos z(AB) − cos z(BA)) + i(A) − t(B) − i(B) + t(A)] / 2",
      M(
        "Karşılıklı gözlem: küresellik ve kırılma birbirini götürür",
        "Reciprocal sights: curvature and refraction cancel"
      )
    )
    .f(
      "t = pusula + δ − c",
      M(
        "Kaba yön: δ manyetik sapma, c meridyen yakınsaması",
        "Rough direction: compass + δ − c, with δ the magnetic declination and c the meridian convergence"
      )
    )
    .table(
      [M("Alet", "Tool"), M("Varsayılan ölçü hatası", "Assumed error of a reading")],
      [
        [
          "Total station",
          M(
            "doğrultu ve düşey açı 10cc, kenar 3 mm + 2 ppm",
            "directions and zenith angles 10cc, distances 3 mm + 2 ppm"
          )
        ],
        [M("Teodolit", "Theodolite"), M("doğrultu 30cc, düşey açı 40cc", "directions 30cc, zenith angles 40cc")],
        [M("Şerit ya da lazer metre", "Tape or laser"), "5 mm + 0.5 mm/m"],
        [M("Pusula, eğim ölçer, metre", "Compass, clinometer, tape"), "3°, 0.5°, 20 mm + 2 mm/m"]
      ]
    );
  const X = new Report({})
    .p(
      M(
        "Her gezici, duyduğu her sabit istasyona göre ayrı bir çözüm yürütür ve sonuçları karşılaştırır. Bir istasyon susarsa öteki kesintisiz devam eder.",
        "Every rover runs a separate solution against each base it hears and compares the results. When one base falls silent the other carries on without a break."
      )
    )
    .table(
      [M("Otomatik sürüş için koşul", "Condition for automatic driving"), M("Sınır", "Limit")],
      [
        [M("Belirsizlikler tamsayıya sabitlenmiş", "Ambiguities fixed to integers"), M("oran testi", "ratio test")],
        [
          M(
            "Baştan ve Doppler'siz başlatılan ikinci çözüm aynı yeri buluyor",
            "A second solution, started from nothing and without Doppler, finds the same place"
          ),
          "4.5 cm"
        ],
        [M("Tahmini yatay hata (%95)", "Estimated horizontal error (95 %)"), "6 cm"],
        [M("Baz verisinin yaşı", "Age of the base data"), "5 s"],
        [
          M("İki istasyondan bulunan konumların farkı", "Difference between the positions from two bases"),
          M("4 cm + 2 ppm + 1.5·(hata₁ + hata₂)", "4 cm + 2 ppm + 1.5·(error₁ + error₂)")
        ],
        [
          M("En yakın aracın uzaklığı", "Distance to the nearest machine"),
          M("3 m + 2 s·(hız₁ + hız₂)", "3 m + 2 s·(speed₁ + speed₂)")
        ],
        [M("Uzaktan durdurma", "Remote stop"), M("verilmemiş ya da kaldırılmış", "not given, or released")]
      ]
    )
    .f(
      "b(AB) = x(B) − x(A) ,   yön = atan2(b(E), b(N))",
      M(
        "Hareketli istasyon: iki alıcı da hareket ederken aralarındaki vektör doğrudan çift farktan çözülür. Aynı araçtaki iki antenle traktörün baktığı yön, drone ile traktör arasında iniş vektörü bulunur.",
        "Moving base: the vector between two moving receivers is solved directly from double differences. Two antennas on one machine give its heading; between drone and tractor it is the landing vector."
      )
    )
    .p(
      M(
        "Cihazlar arasındaki her paket AES-256-GCM ile şifrelenir ve imzalanır. Kodu bilmeyen dinleyemez, araya paket sokamaz, eski paketi tekrar gönderemez. Şifreleme uydu sinyalinin kendisini korumaz: karıştırma ve taklit yalnız fark edilir ve sürüş izni kesilir.",
        "Every packet between the devices is encrypted and authenticated with AES-256-GCM. Without the code nobody can listen, inject a packet or replay an old one. Encryption does not protect the satellite signal itself: jamming and spoofing can only be detected, and then the permission to drive ends."
      )
    );
  const Q = new Report({})
    .p(
      M(
        "Seçilen epok için satırlar özgün dosyadan aynen kopyalanır. O anda kayıt yoksa en yakın epok alınır ve söylenir.",
        "For a chosen epoch the lines are copied as they stand in the original file. If there is no record at that moment the nearest epoch is taken, and the report says so."
      )
    )
    .f(
      "X(t) = Σ Lᵢ(t)·Xᵢ ,   Lᵢ(t) = Π (t − tⱼ) / (tᵢ − tⱼ)",
      M(
        "Lagrange ara değeri: SP3 düğümleri arasında uydu konumu. İki yandan 4–5 düğüm milimetre verir.",
        "Lagrange interpolation of the satellite position between SP3 nodes. Four or five nodes on each side give millimetres."
      )
    )
    .f(
      "X(t) = X₀ + V·(t − t₀)",
      M("ITRF kaydının ölçü gününe taşınması", "Carrying an ITRF record to the day of measurement")
    )
    .f(
      "P = ρ + c·(dt(alıcı) − dt(uydu)) + T + I ,   ρ = |X(uydu, t − τ) − X(alıcı)|",
      M(
        "Kod ölçüsü. τ ≈ 0.07 s; uydu bu sürede yaklaşık 270 m yol alır. Uydunun yerini epok anında almak bu yüzden onlarca metre hata verir.",
        "Code range. τ ≈ 0.07 s, during which the satellite moves about 270 m. Taking its position at the epoch itself is therefore tens of metres off."
      )
    );
  root.append(
    h(
      "section.panel",
      h("h2", T("Bağıntılar ve kaynaklar", "Relations and sources")),
      sec(T("Fark alma: iki alıcı neden daha iyi?", "Differencing: why are two receivers better?"), A, true),
      sec(T("Dengeleme ve sınama", "Adjustment and testing"), B),
      sec(T("Datum, elipsoit ve geoit nereden gelir?", "Where do datum, ellipsoid and geoid come from?"), C),
      sec(T("Atmosfer", "Atmosphere"), E),
      sec(T("Kapalı alan ve trigonometrik ölçü", "Closed spaces and trigonometric measurement"), W),
      sec(T("Birden çok istasyon ve araç", "Several bases and machines"), X),
      sec(T("Epok seçme ve kod ölçüsü", "Choosing epochs, and the code range"), Q),
      sec(T("Hangi donanımla ne kadar doğruluk?", "What accuracy with which equipment?"), G),
      sec(T("Elle yapılan çizelgelerde sık görülen hatalar", "Common errors in hand-made sheets"), H)
    )
  );
}
export function reports(root, redraw) {
  const p = st("reports", () => ({ author: "", title: "" }));
  root.append(
    head(
      T("Raporlar", "Reports"),
      T(
        "Her hesabın kendi raporu vardır. Topladıklarını tek belgede birleştirebilir, projeyi dosya olarak saklayabilirsin.",
        "Every computation has its own report. Combine the ones you collected into one document, or keep the whole project as a file."
      )
    )
  );
  if (!S.reports.length)
    root.append(
      panel(
        T("Henüz rapor eklemedin", "No reports yet"),
        h(
          "p",
          T(
            "Bir sonucun üstündeki “Raporlara ekle” düğmesi onu buraya koyar.",
            "The button “Add to reports” above a result puts it here."
          )
        )
      )
    );
  else
    root.append(
      panel(
        T("Toplanan raporlar", "Collected reports"),
        h(
          "div.files",
          S.reports.map((R, i) =>
            h(
              "div.file",
              h("span.k", String(i + 1)),
              h("span.n", T(R.title), h("div.i", T(R.subtitle))),
              h(
                "span.row",
                { style: "gap:4px" },
                btn("PDF", () => download(R, "pdf"), { sm: true }),
                i
                  ? h(
                      "button",
                      {
                        type: "button",
                        "aria-label": T("Yukarı taşı", "Move up"),
                        onclick: () => {
                          S.reports.splice(i - 1, 0, S.reports.splice(i, 1)[0]);
                          redraw();
                        }
                      },
                      "↑"
                    )
                  : null,
                h(
                  "button",
                  {
                    type: "button",
                    "aria-label": T("Çıkar", "Remove"),
                    onclick: () => {
                      S.reports.splice(i, 1);
                      redraw();
                    }
                  },
                  "×"
                )
              )
            )
          )
        ),
        h("div", { style: "height:14px" }),
        form(
          field({
            label: T("Belgenin başlığı", "Title of the document"),
            value: p.title,
            ph: T("Ölçü ve hesap raporu", "Survey and computation report"),
            on: (v) => (p.title = v)
          }),
          field({ label: T("Hazırlayan", "Prepared by"), value: p.author, on: (v) => (p.author = v) })
        ),
        h(
          "div.bar",
          btn(
            T("Hepsini tek PDF yap", "Make one PDF of all"),
            () => {
              const R = new Report({
                title: p.title || M("Ölçü ve hesap raporu", "Survey and computation report"),
                subtitle: p.author,
                meta: S.reports.map((q, i) => [M(`Bölüm ${i + 1}`, `Part ${i + 1}`), q.title])
              });
              S.reports.forEach((q) => {
                R.brk().h(q.title).p(q.subtitle);
                if (q.meta.filter(Boolean).length) R.kv(q.meta.filter(Boolean));
                R.blocks.push(...q.blocks.map((b) => (b.t === "h" ? { ...b, level: 2 } : b)));
              });
              download(R, "pdf");
            },
            { go: true }
          )
        )
      )
    );
  root.append(
    panel(
      T("Proje dosyası", "Project file"),
      h(
        "p",
        T(
          "Noktaların, bazların ve doldurduğun bütün çizelgeler tek dosyada saklanır. Gözlem dosyaları içine girmez.",
          "Your points, baselines and every table you filled are kept in one file. Observation files are not included."
        )
      ),
      h(
        "div.bar",
        btn(T("Projeyi kaydet", "Save the project"), () =>
          saveFile(
            `geodazi_${new Date().toISOString().slice(0, 10)}.json`,
            JSON.stringify({ app: "geodazi", v: 1, points: S.points, vectors: S.vectors, pages: tables() }),
            "application/json"
          )
        ),
        btn(T("Proje aç", "Open a project"), () =>
          pick(
            async (fs) => {
              try {
                const j = JSON.parse(await fs[0].text());
                if (j.app !== "geodazi") throw new Error("geodazi");
                S.points = j.points || [];
                S.vectors = j.vectors || [];
                save("points", S.points);
                save("vectors", S.vectors);
                setTables(j.pages);
                toast({ tr: "Proje açıldı.", en: "Project opened." });
                emit("reports");
              } catch {
                toast({ tr: "Bu dosya bir Geodazi projesi değil.", en: "This file is not a Geodazi project." });
              }
            },
            { one: true, accept: ".json" }
          )
        ),
        S.points.length || S.vectors.length
          ? btn(
              T("Nokta ve baz listesini boşalt", "Clear the point and baseline lists"),
              () => {
                S.points = [];
                S.vectors = [];
                save("points", []);
                save("vectors", []);
                redraw();
              },
              { quiet: true }
            )
          : null
      )
    )
  );
  const last = S.reports[S.reports.length - 1];
  if (last) root.append(reportView(last, { keep: false }));
}
