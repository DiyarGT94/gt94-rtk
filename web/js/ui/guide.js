// Geodazi interface — the opening of every tool: a picture of the measurement, what it is for, what you need, how to measure and where to write it.
import { h, T, S, btn } from "./core.js";
// ---- small vocabulary of the pictures, 360 × 210 units
const f1 = (v) => +v.toFixed(1),
  ln = (a, b, c = "s") => `<path class="${c}" d="M${f1(a[0])} ${f1(a[1])}L${f1(b[0])} ${f1(b[1])}"/>`,
  pl = (L, c = "s") => `<path class="${c}" d="M${L.map((p) => p.map(f1).join(" ")).join("L")}"/>`,
  tx = (x, y, t, c = "", a = "middle") => `<text x="${x}" y="${y}" class="${c}" text-anchor="${a}">${t}</text>`,
  // a known point is a triangle, a new one a circle
  kn = (x, y, t, dy = 20, dx = 0) =>
    `<path class="kn" d="M${x} ${y - 8}l8 13.500h-16z"/>` + (t ? tx(x + dx, y + dy, t, "b") : ""),
  nw = (x, y, t, dy = 20, dx = 0) =>
    `<circle class="nw" cx="${x}" cy="${y}" r="6"/>` + (t ? tx(x + dx, y + dy, t, "b") : ""),
  // arc between two directions seen from a point, clockwise on the page
  arc = (o, r, a, b, c = "ar") => {
    const p = (t) => [o[0] + r * Math.cos(t), o[1] + r * Math.sin(t)],
      [x, y] = p(a),
      [u, v] = p(b),
      d = (((b - a) % 6.2832) + 6.2832) % 6.2832;
    return `<path class="${c}" d="M${f1(x)} ${f1(y)}A${r} ${r} 0 ${d > Math.PI ? 1 : 0} 1 ${f1(u)} ${f1(v)}"/>`;
  },
  dir = (o, p) => Math.atan2(p[1] - o[1], p[0] - o[0]),
  // line with an arrow head
  ve = (a, b, c = "ve", g = 11) => {
    const t = dir(a, b),
      e = [b[0] - g * Math.cos(t), b[1] - g * Math.sin(t)],
      s = [a[0] + g * Math.cos(t), a[1] + g * Math.sin(t)],
      w = (q) => [e[0] - 9 * Math.cos(t + q), e[1] - 9 * Math.sin(t + q)];
    return ln(s, e, c) + pl([w(0.42), e, w(-0.42)], c);
  },
  sat = (x, y) =>
    `<g transform="translate(${x} ${y}) rotate(-24)"><rect class="bd" x="-5" y="-5" width="10" height="10" rx="2"/><path class="wg" d="M-20 -4h12v8h-12zM8 -4h12v8h-12zM-14 -4v8M14 -4v8"/></g>`,
  tri = (x, y, k = 1) =>
    `<path class="tp" d="M${x} ${y - 20 * k}l${-10 * k} ${26 * k}M${x} ${y - 20 * k}l${10 * k} ${26 * k}M${x} ${y - 20 * k}v${26 * k}"/>`,
  // receiver on a tripod and total station on a tripod
  rx = (x, y) => tri(x, y) + `<path class="bd" d="M${x - 9} ${y - 24}a9 6 0 0 1 18 0z"/>`,
  ts = (x, y) =>
    tri(x, y) +
    `<rect class="bd" x="${x - 6}" y="${y - 36}" width="12" height="15" rx="3"/><circle class="gl" cx="${x}" cy="${y - 28}" r="3"/>`;
const PIC = {
  gnssnet: () => {
    const A = [52, 150],
      B = [308, 132],
      C = [150, 92],
      D = [206, 172],
      E = [246, 74];
    return (
      ln([112, 34], C, "sg") +
      ln([112, 34], A, "sg") +
      ln([268, 28], E, "sg") +
      ln([268, 28], B, "sg") +
      ve(A, C) +
      ve(A, D) +
      ve(B, E) +
      ve(B, D) +
      ve(C, E) +
      ve(C, D) +
      sat(112, 30) +
      sat(268, 24) +
      kn(...A, T("bilinen", "known"), 24) +
      kn(...B, T("bilinen", "known"), 24) +
      nw(...C, "1", -12, -8) +
      nw(...D, "2", 22) +
      nw(...E, "3", -11, 10)
    );
  },
  plane: () => {
    const O = [92, 150],
      K = [58, 52],
      P = [214, 56],
      Q = [312, 128];
    return (
      ln(O, K, "ga") +
      ln(O, P, "ve") +
      ln(O, Q, "ve") +
      ln(Q, P, "s") +
      arc(O, 44, dir(O, K), dir(O, P)) +
      arc(O, 62, dir(O, K), dir(O, Q)) +
      tx(104, 96, "1") +
      tx(150, 112, "2") +
      ts(O[0], O[1] + 8) +
      tx(92, 180, T("duran", "at"), "b") +
      kn(...K, T("bilinen, açı 0", "known, angle 0"), -16, 14) +
      nw(...P, T("bakılan", "to"), -14) +
      nw(...Q, T("bakılan", "to"), 22) +
      tx(170, 102, T("uzunluk", "distance"), "", "start")
    );
  },
  traverse: () => {
    const R = [26, 62],
      A = [62, 150],
      a = [134, 92],
      b = [206, 146],
      B = [286, 96],
      F = [334, 164];
    return (
      ln(A, R, "ga") +
      pl([A, a, b, B], "ve") +
      ln(B, F, "ga") +
      arc(A, 24, dir(A, R), dir(A, a)) +
      arc(a, 22, dir(a, A) + Math.PI * 2, dir(a, b)) +
      arc(b, 22, dir(b, a), dir(b, B)) +
      arc(B, 22, dir(B, b) + Math.PI * 2, dir(B, F)) +
      kn(...R, T("bakış", "backsight"), -14, 8) +
      kn(...A, T("başlangıç", "start"), 24) +
      nw(...a, "1", 30) +
      nw(...b, "2", 24) +
      kn(...B, T("bitiş", "end"), 26, -6) +
      kn(...F, T("bakış", "foresight"), 24, -8) +
      tx(84, 112, T("kenar", "side")) +
      tx(266, 146, "")
    );
  },
  level: () => {
    const g = [
      [16, 176],
      [70, 170],
      [130, 160],
      [180, 152],
      [236, 138],
      [292, 122],
      [344, 116]
    ];
    const staff = (x, y, n) =>
      `<rect class="st" x="${x - 5}" y="${y - 112}" width="10" height="112" rx="2"/>` +
      Array.from({ length: 9 }, (_, i) => `<path class="tk" d="M${x - 5} ${y - 10 - i * 11}h${i % 2 ? 5 : 8}"/>`).join(
        ""
      ) +
      tx(x, y + 20, n, "b");
    return (
      pl(g, "gr") +
      staff(76, 169, T("röper", "benchmark")) +
      staff(286, 124, T("yeni nokta", "new point")) +
      ln([81, 72], [281, 72], "ve") +
      tri(180, 146, 1.2) +
      `<rect class="bd" x="164" y="66" width="32" height="13" rx="4"/><path class="tp" d="M180 79v44"/>` +
      `<circle class="dt" cx="81" cy="72" r="3.500"/><circle class="dt" cx="281" cy="72" r="3.500"/>` +
      tx(122, 62, T("geri", "back"), "b") +
      tx(238, 62, T("ileri", "fore"), "b") +
      ln([326, 169], [326, 124], "ar") +
      ln([92, 169], [332, 169], "ga") +
      tx(334, 151, "Δh", "b", "start")
    );
  },
  indoor: () => {
    const D1 = [46, 168],
      D2 = [92, 40],
      K = [150, 118],
      a = [214, 56],
      b = [306, 60],
      c = [304, 160],
      d = [212, 160];
    return (
      `<path class="wl" d="M134 92V28H336V186H134V140"/>` +
      ln(K, D1, "ga") +
      ln(K, D2, "ga") +
      [a, b, c, d].map((q) => ln(K, q, "ve")).join("") +
      ln(D1, D2, "s") +
      rx(D1[0], D1[1] - 6) +
      rx(D2[0], D2[1] + 16) +
      ts(K[0], K[1] + 14) +
      [a, b, c]
        .map((q) => `<rect class="bo" x="${q[0] - 6}" y="${q[1] - 6}" width="12" height="12" rx="2"/>`)
        .join("") +
      `<path class="bd" d="M${d[0] - 11} ${d[1] - 6}h22v12h-22z"/>` +
      tx(212, 182, T("şarj yeri", "dock"), "b") +
      tx(258, 46, T("işaret", "marker"), "b") +
      tx(46, 196, T("uydu var", "satellites"), "b") +
      tx(236, 112, T("çatı altı", "under a roof"))
    );
  },
  station: () => {
    const O = [170, 150],
      t = [
        [70, 70],
        [176, 34],
        [296, 84]
      ];
    return (
      t.map((q) => ln(O, q, "ve")).join("") +
      [38, 54, 70].map((r) => arc(O, r, dir(O, t[0]), dir(O, t[2]))).join("") +
      ts(O[0], O[1] + 10) +
      t.map((q, i) => kn(...q, T("hedef ", "target ") + (i + 1), -15)).join("") +
      tx(238, 172, T("aynı tur, birkaç kez", "the same round, several times"), "", "start").replace(
        'x="238"',
        'x="204"'
      )
    );
  },
  basic: () => {
    const A = [70, 158],
      B = [290, 158],
      P = [196, 44];
    return (
      ln(A, B, "ve") +
      ln(A, P, "ga") +
      ln(B, P, "ga") +
      arc(A, 34, dir(A, P), 0) +
      arc(B, 34, Math.PI, dir(B, P) + Math.PI * 2) +
      tx(118, 146, "α", "b") +
      tx(244, 146, "β", "b") +
      kn(...A, "A", 24) +
      kn(...B, "B", 24) +
      nw(...P, "P", -13)
    );
  },
  datum: () => {
    const g = (x, y, a, c) =>
      `<g transform="translate(${x} ${y}) rotate(${a})">${[0, 1, 2, 3, 4]
        .map((i) => `<path class="${c}" d="M${i * 34 - 68} -62V62M-68 ${i * 31 - 62}H68"/>`)
        .join("")}</g>`;
    const P = [
      [130, 70],
      [170, 126],
      [96, 140]
    ];
    return (
      g(128, 106, 0, "gd") +
      g(232, 104, 14, "ge") +
      P.map((p) => ve(p, [p[0] + 112, p[1] - 12], "ve", 9)).join("") +
      P.map((p) => kn(...p)).join("") +
      P.map((p) => nw(p[0] + 112, p[1] - 12)).join("") +
      tx(104, 196, T("eldeki sistem", "the system you have"), "b") +
      tx(262, 196, T("istenen sistem", "the system you want"), "b")
    );
  },
  geoid: () =>
    `<path class="gr" d="M14 86C60 40 96 62 128 74s52 40 92 22 70-52 126-34"/><path class="ge" d="M14 138c50-14 90-10 140 2s120 14 192-8"/><path class="ga" d="M14 176h332"/>` +
    kn(196, 98, T("nokta", "point"), -18) +
    ln([196, 104], [196, 144], "ve") +
    ln([210, 100], [210, 176], "ar") +
    ln([196, 146], [196, 176], "s") +
    tx(186, 128, "H", "b", "end") +
    tx(186, 166, "N", "b", "end") +
    tx(220, 140, "h", "b", "start") +
    tx(20, 158, T("geoit (deniz yüzeyi)", "geoid (sea level)"), "", "start") +
    tx(20, 194, T("elipsoit (GNSS)", "ellipsoid (GNSS)"), "", "start"),
  tropo: () =>
    `<path class="la" d="M0 150Q180 118 360 150V210H0z"/><path class="la" d="M0 112Q180 78 360 112V210H0z"/><path class="la" d="M0 76Q180 40 360 76V210H0z"/>` +
    `<path class="ve" d="M296 34Q206 92 132 160"/>` +
    ln([296, 34], [132, 160], "ga") +
    sat(304, 28) +
    rx(132, 182) +
    tx(248, 128, T("sinyal gecikir", "the signal is late"), "b", "start") +
    tx(20, 62, T("hava", "air"), "", "start"),
  vapour: () =>
    `<path class="cl" d="M112 92h84a24 24 0 0 0 4-47 38 38 0 0 0-73-9 29 29 0 0 0-15 56z"/>` +
    [128, 150, 172, 194].map((x) => ln([x, 102], [x - 6, 122], "ar")).join("") +
    rx(154, 178) +
    `<path class="s" d="M232 170h112M232 170V62"/><path class="ve" d="M234 150c14-6 20-10 32-14s16-34 34-38 22-18 42-24"/>` +
    tx(288, 190, T("saat", "time")) +
    tx(240, 58, T("su buharı, mm", "water vapour, mm"), "", "start")
};
export const pic = (id) =>
  PIC[id] ? `<svg class="pic" viewBox="0 0 360 210" role="img" aria-hidden="true">${PIC[id]()}</svg>` : "";
// ---- the words of every tool
export const TOOLS = () => ({
  gnssnet: {
    t: T("GNSS ağı", "GNSS network"),
    q: T("İkiden çok uydu alıcısı noktası", "Several points with satellite receivers"),
    lead: T(
      "Birkaç alıcının aynı anda ölçtüğü vektörleri tek bir ağda birleştirir, bilinen noktalara bağlar ve hatalı vektörü bulur.",
      "Joins the vectors that several receivers measured at the same time into one network, ties it to known points and finds the bad vector."
    ),
    need: T(
      "Koordinatı bilinen en az iki nokta ve her yeni noktaya en az iki vektör.",
      "At least two points with known coordinates, and at least two vectors to every new point."
    ),
    how: [
      T(
        "Bir alıcıyı bilinen noktaya, ötekini yeni noktaya kur; ikisi aynı anda 20–60 dakika dursun.",
        "Set one receiver on a known point and the other on a new one; both stand still together for 20–60 minutes."
      ),
      T(
        "Dosya çiftini Projem bölümünde “Yeni nokta, iki alıcıyla” ile çöz. Vektör bu sayfaya kendiliğinden gelir.",
        "Solve the pair of files under My project with “A new point with two receivers”. The vector comes to this page by itself."
      ),
      T("Alıcıları öteki noktalara taşı ve aynısını yap.", "Move the receivers to the other points and do the same.")
    ],
    write: T(
      "Bilinen koordinatlar 1. çizelgeye, vektörler 2. çizelgeye.",
      "Known coordinates go into table 1, vectors into table 2."
    )
  },
  plane: {
    t: T("Doğrultu ve kenar ağı", "Directions and distances"),
    q: T("Total station ile açı ve uzunluk", "Angles and distances with a total station"),
    lead: T(
      "Uydunun iyi görülmediği yerde, total station ile okunan açı ve uzunluklardan koordinat bulur. Fazladan her ölçü bir denetimdir.",
      "Finds coordinates from the angles and distances of a total station where satellites are hard to see. Every extra observation is a check."
    ),
    need: T(
      "Koordinatı bilinen iki nokta ve her yeni noktaya en az iki yerden bakış.",
      "Two points with known coordinates, and a sight to every new point from at least two places."
    ),
    how: [
      T(
        "Aleti bir noktaya kur, bilinen bir noktaya bak ve yatay açıyı 0 yap.",
        "Set up on a point, sight a known point and set the horizontal circle to 0."
      ),
      T(
        "Öteki noktalara sırayla bak; okunan yatay açıyı ve varsa uzunluğu yaz. Bu tur bir silsiledir.",
        "Sight the other points one after another; note the horizontal angle and the distance if there is one. This round is one set."
      ),
      T("Aleti öteki noktalara taşı ve aynısını yap.", "Move the instrument to the other points and do the same.")
    ],
    write: T(
      "Her bakış bir satırdır: “duran” aletin noktası, “bakılan” hedef, “ölçü” okunan açı ya da uzunluk.",
      "Each sight is one row: “at” is the point of the instrument, “to” the target, “value” the angle or distance you read."
    )
  },
  traverse: {
    t: T("Poligon", "Traverse"),
    q: T("Yol boyunca, köşeden köşeye", "Along a road, from corner to corner"),
    lead: T(
      "Ağaç ya da yapı arasından koordinat taşır: her köşede bir açı, her adımda bir uzunluk ölçersin.",
      "Carries coordinates between trees or buildings: one angle at every corner, one distance at every step."
    ),
    need: T(
      "Başta ve sonda birer bilinen nokta, onların her birinden görünen birer bilinen nokta daha.",
      "A known point at the start and at the end, and one more known point visible from each of them."
    ),
    how: [
      T(
        "Başlangıç noktasında bilinen öteki noktaya bak, sonra saat yönünde ilk köşeye dön: aradaki fark kırılma açısıdır.",
        "At the start sight the other known point, then turn clockwise to the first corner: the difference is the angle."
      ),
      T(
        "Sonraki köşeye uzunluğu ölç, aleti oraya taşı ve sürdür.",
        "Measure the distance to the next corner, move there and go on."
      ),
      T(
        "Bilinen noktada bitir. Kapanma, yoldaki hatanın toplamını gösterir.",
        "End at the known point. The closure shows the sum of the errors on the way."
      )
    ],
    write: T(
      "Dört bilinen nokta 1. bölüme; her köşenin açısı ve bir sonrakine uzunluğu 2. çizelgeye.",
      "The four known points go into part 1; the angle of each corner and the distance to the next one into table 2."
    )
  },
  level: {
    t: T("Nivelman", "Levelling"),
    q: T("Nivo ile yükseklik farkı", "Height differences with a level"),
    lead: T(
      "Yüksekliği milimetre duyarlığında taşır. GNSS yüksekliği 1–3 cm oynar; su akışı, temel ve rampa için nivelman gerekir.",
      "Carries heights at the millimetre level. GNSS heights vary by 1–3 cm; drainage, foundations and ramps need levelling."
    ),
    need: T(
      "Nivo, mira ve yüksekliği bilinen en az bir röper. İkinci röper sonucu denetler.",
      "A level, a staff and at least one benchmark of known height. A second benchmark checks the result."
    ),
    how: [
      T(
        "Nivoyu iki miranın ortasına kur. Geri okuma eksi ileri okuma, yükseklik farkıdır.",
        "Set the level midway between the two staffs. The back reading minus the fore reading is the height difference."
      ),
      T(
        "Röperden noktaya kadar farkları topla; aynı yolu geri dön ve ikisinin ortalamasını al.",
        "Add the differences from the benchmark to the point; run back the same way and take the mean of both."
      ),
      T(
        "Noktaları halka yapacak biçimde ölç: halka sıfıra kapanmalıdır.",
        "Measure so that the points form loops: a loop must close to zero."
      )
    ],
    write: T(
      "Röperin yüksekliği 1. çizelgeye; iki nokta arasındaki toplam fark ve yolun uzunluğu 2. çizelgeye.",
      "The height of the benchmark goes into table 1; the total difference between two points and the length of the line into table 2."
    )
  },
  indoor: {
    t: T("Kapalı alan", "Closed space"),
    q: T("Ahır, depo, sera içi", "Inside a barn, store or greenhouse"),
    lead: T(
      "Çatı altında uydu yoktur. Kapının önünde ölçülen iki noktadan koordinatı içeri taşır; traktör içerideki işaretlere bakarak yerini bulur.",
      "There are no satellites under a roof. This carries the coordinate inside from two points in front of the door; the tractor finds itself by looking at the markers inside."
    ),
    need: T(
      "Kapı önünde birbirini gören iki GNSS noktası ve elindeki alet: total station, teodolit, metre ya da pusula.",
      "Two GNSS points in front of the door that see each other, and what you have: total station, theodolite, tape or compass."
    ),
    how: [
      T(
        "Kapının önünde, aralarında en az 10 metre olan iki noktayı GNSS ile ölç.",
        "Measure two points in front of the door with GNSS, at least 10 metres apart."
      ),
      T(
        "Aleti kapıda, iki noktayı da görecek yere kur. Önce onlara, sonra içerideki işaretlere bak.",
        "Set up at the door where you see both points. Sight them first, then the markers inside."
      ),
      T(
        "Her işaretin iki kenarını da oku: böylece hangi yöne baktığı da bilinir.",
        "Read both edges of every marker: then the way it faces is known too."
      )
    ],
    write: T(
      "Dışarıdaki noktalar 1. çizelgeye, aletten okudukların 3. çizelgeye.",
      "The points outside go into table 1, your readings into table 3."
    )
  },
  station: {
    t: T("Bir noktadan çok silsile", "Several sets from one station"),
    q: T("Aynı hedeflere birkaç tur", "The same targets, several rounds"),
    lead: T(
      "Aynı noktadan aynı hedeflere birkaç kez bakıldığında en doğru yönleri ve aletin gerçek duyarlığını verir.",
      "When the same targets are sighted several times from one station, gives the best directions and the real precision of the instrument."
    ),
    need: T(
      "Teodolit ya da total station, en az iki tur ve her turda iki dürbün durumu.",
      "A theodolite or total station, at least two rounds and both faces in every round."
    ),
    how: [
      T(
        "Hedeflere hep aynı sırayla bak; birinci dürbün durumunda oku.",
        "Sight the targets always in the same order and read on face I."
      ),
      T(
        "Dürbünü ters çevir, aynı hedefleri ikinci durumda oku. Aletin eksen hataları böyle yok olur.",
        "Turn the telescope over and read the same targets on face II. This cancels the axis errors of the instrument."
      ),
      T("Daireyi biraz kaydırıp turu yinele.", "Shift the circle a little and repeat the round.")
    ],
    write: T(
      "Her satır bir hedef: tur numarası, hedefin adı, birinci ve ikinci durumdaki okuma.",
      "Each row is a target: number of the round, name of the target, reading on face I and on face II."
    )
  },
  basic: {
    t: T("Küçük hesaplar", "Small computations"),
    q: T("Kestirme, yükseklik, alan", "Intersections, heights, area"),
    lead: T(
      "Elle yapılan tek adımlık hesaplar: iki noktadan açıklık, kestirme, ulaşılamayan bir yükseklik, alan.",
      "One-step computations usually done by hand: azimuth of two points, intersections, a height out of reach, area."
    ),
    need: T(
      "Hesaba göre iki üç koordinat ve birkaç ölçü.",
      "Two or three coordinates and a few readings, depending on the task."
    ),
    how: [
      T("Aşağıdan hesabı seç.", "Choose the computation below."),
      T(
        "“Örnek sayıları yaz” ile nasıl doldurulduğunu gör.",
        "See how it is filled in with “Fill in example numbers”."
      ),
      T("Kendi sayılarını yaz ve hesapla.", "Write your own numbers and compute.")
    ],
    write: T(
      "Her sayının yeri seçtiğin hesabın altında adıyla durur.",
      "Every number has its named place under the computation you chose."
    )
  },
  datum: {
    t: T("Koordinat dönüşümü", "Coordinate conversion"),
    q: T("ITRF, TUREF, ED50, TM, UTM", "ITRF, TUREF, ED50, TM, UTM"),
    lead: T(
      "Aynı noktayı başka bir sistemde, başka bir yılda ya da başka bir izdüşümde yazar ve her adımda ne kadar değiştiğini gösterir.",
      "Writes the same point in another system, another year or another projection, and shows how much each step changed it."
    ),
    need: T(
      "Koordinatın hangi sisteme ve hangi yıla ait olduğu. Eski paftadan (ED50) geliyorsan iki sistemde de bilinen en az dört nokta.",
      "The system and the year of the coordinate. Coming from old maps (ED50) you need at least four points known in both systems."
    ),
    how: [
      T(
        "Uydu çözümü (PPP) ITRF'dedir ve ölçü gününe aittir; Türkiye haritası TUREF'tedir ve 2005 yılına aittir.",
        "A satellite solution (PPP) is in ITRF at the day of measurement; Turkish maps are in TUREF, which belongs to 2005."
      ),
      T(
        "Arada levha hareketi vardır: Türkiye yılda 2–3 cm kayar, yirmi yılda yarım metre eder.",
        "Between them lies the motion of the plates: Türkiye moves 2–3 cm a year, half a metre in twenty years."
      ),
      T(
        "ED50 paftalar için tek formül yoktur; bölgendeki ortak noktalarla dönüşüm yapılır.",
        "There is no single formula for ED50 maps; the conversion is done with common points of your area."
      )
    ],
    write: T(
      "Önce işini seç; sonra elindeki koordinatı ve istediğin sistemi yaz.",
      "Choose the task first, then enter the coordinate you have and the system you want."
    )
  },
  geoid: {
    t: T("Yerel geoit", "Local geoid"),
    q: T("GNSS yüksekliğinden harita yüksekliğine", "From GNSS height to map height"),
    lead: T(
      "GNSS elipsoitten yüksekliği (h) verir, harita ve su ise deniz yüzeyinden yüksekliği (H) ister. İkisinin farkı olan geoit yüzeyini kendi bölgen için kurar.",
      "GNSS gives the height above the ellipsoid (h); maps and water need the height above sea level (H). This builds the surface between them, the geoid, for your own area."
    ),
    need: T(
      "Hem GNSS hem nivelman yapılmış noktalar: düz yüzey için en az 3, eğri yüzey için en az 6. Alanı çepeçevre sarsınlar.",
      "Points with both GNSS and levelling: at least 3 for a plane, at least 6 for a curved surface. They should surround the area."
    ),
    how: [
      T(
        "Nivelman röperlerinin üstünde GNSS ile statik ölç: h.",
        "Measure the levelling benchmarks with static GNSS: h."
      ),
      T("Röperlerin nivelman yüksekliğini al: H.", "Take the levelled height of the benchmarks: H."),
      T(
        "Birkaç noktayı “test” yap: yüzey onlardan habersiz kurulur ve onlarda sınanır.",
        "Mark a few points as “test”: the surface is built without them and tested on them."
      )
    ],
    write: T(
      "Her nokta bir satır: yeri, h ve H. H'si aranan noktalar 2. çizelgeye.",
      "One row per point: position, h and H. Points whose H you need go into table 2."
    )
  },
  tropo: {
    t: T("Troposfer modelleri", "Troposphere models"),
    q: T("Saastamoinen ve Hopfield", "Saastamoinen and Hopfield"),
    lead: T(
      "Havanın uydu sinyalini ne kadar geciktirdiğini iki klasik modelle hesaplar ve karşılaştırır.",
      "Computes with two classical models how much the air delays the satellite signal, and compares them."
    ),
    need: T(
      "Basınç, sıcaklık, nem, noktanın yüksekliği ve uydunun ufuktan açısı.",
      "Pressure, temperature, humidity, the height of the point and the elevation of the satellite."
    ),
    how: [
      T(
        "Basıncı alıcının yanında ölç ya da en yakın istasyondan al. 1 hPa hata 2.3 mm gecikmedir.",
        "Measure the pressure next to the receiver or take it from the nearest station. An error of 1 hPa is 2.3 mm of delay."
      ),
      T(
        "Değerleri bilmiyorsan “standart atmosfer”i seç; yükseklikten hesaplanır.",
        "If you do not know the values choose “standard atmosphere”; they are computed from the height."
      ),
      T(
        "Projendeki hesap bunu kendiliğinden yapar; bu sayfa ders ve denetim içindir.",
        "Your project does this by itself; this page is for study and for checking."
      )
    ],
    write: T(
      "Aşağıdaki kutulara; örnek değerler zaten yazılı.",
      "Into the boxes below; example values are already there."
    )
  },
  vapour: {
    t: T("Su buharı ve yağış", "Water vapour and rain"),
    q: T("GNSS alıcısıyla hava gözlemi", "Watching the weather with a GNSS receiver"),
    lead: T(
      "Sinyalin gecikmesinden alıcının üstündeki su buharını bulur; basınçla birlikte birkaç saatlik yağış göstergesi verir.",
      "Finds the water vapour above the receiver from the delay of the signal and, with the pressure, gives an indicator of rain for the next hours."
    ),
    need: T(
      "Bir günlük nokta çözümü (ya da CSRS'nin .tro dosyası) ve alıcının yanında ölçülmüş basınç, sıcaklık (MET dosyası).",
      "A one-day point solution (or the .tro file of CSRS), and pressure and temperature measured next to the receiver (MET file)."
    ),
    how: [
      T(
        "Sabit istasyon zaten gece gündüz ölçer; ek bir alet gerekmez.",
        "The base station measures day and night anyway; no further instrument is needed."
      ),
      T(
        "Kuru havanın payı basınçtan hesaplanıp çıkarılır; kalan gecikme su buharıdır.",
        "The part of the dry air is computed from the pressure and removed; what remains is water vapour."
      ),
      T(
        "Buhar hızla artar ve basınç düşerse yağış olasılığı yükselir. Tahminin yerini tutmaz, onu destekler.",
        "When vapour rises fast and pressure falls, rain becomes more likely. It supports a forecast and does not replace it."
      )
    ],
    write: T(
      "Dosyaları bırakman yeter; elle yazılan bir şey yok.",
      "Dropping the files is enough; nothing is typed by hand."
    )
  }
});
// ---- the opening block of a tool
export function guide(id, o = {}) {
  const g = TOOLS()[id] || o,
    k = "guide:" + id,
    open = S.page[k] ?? true;
  const box = h(
    "section.panel.guide" + (open ? "" : ".shut"),
    h("div.g-pic", { html: pic(o.pic || id) }),
    h(
      "div.g-txt",
      h("h1", g.t),
      h("p.lead", g.lead),
      open
        ? [
            h(
              "dl",
              h("div", h("dt", T("Ne gerekir?", "What do you need?")), h("dd", g.need)),
              h(
                "div",
                h("dt", T("Nasıl ölçülür?", "How is it measured?")),
                h(
                  "dd",
                  h(
                    "ol",
                    g.how.map((q) => h("li", q))
                  )
                )
              ),
              h("div", h("dt", T("Nereye yazılır?", "Where does it go?")), h("dd", g.write))
            )
          ]
        : null,
      h(
        "div.bar",
        (o.ex || []).map(([label, f], i) => btn(label, f, { go: !i && !o.filled })),
        o.filled
          ? btn(T("Temizle, kendi ölçümü yazacağım", "Clear it, I will enter my own"), o.clear, { go: true })
          : null,
        h(
          "button.quiet",
          {
            type: "button",
            onclick: () => {
              S.page[k] = !open;
              o.redraw?.();
            }
          },
          open
            ? T("Anlatımı gizle", "Hide the explanation")
            : T("Nasıl ölçülür, nereye yazılır?", "How to measure, where to write?")
        )
      )
    )
  );
  return box;
}
// settings that few people need stay folded; the line shows what they are now
export const more = (label, now, ...body) =>
  h(
    "details.more-set",
    h("summary", h("b", label), now ? h("span", now) : null),
    h("div", { style: "padding-top:14px" }, body)
  );
