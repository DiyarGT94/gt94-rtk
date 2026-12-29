// Geodazi core — the detailed pages of a static solution: what CSRS-PPP and AUSPOS put into their reports, with an explanation at every chart.
import { M } from "./msg.js";
import { num } from "./report.js";
import * as D from "./draw.js";
import { circlePath } from "./pdf.js";
import { dms, tm3, utm, ecef2geo } from "./geo.js";
import { itrf, shift, plateVelocity } from "./datum.js";
import { decimalYear, fmtGps } from "./time.js";
import { R2D } from "./const.js";
const mm = (v, d = 1) => num(v * 1000, d),
  SN = { G: "GPS", R: "GLONASS", E: "Galileo", C: "BeiDou", J: "QZSS" };

// ---- numbers behind the charts, taken from all residuals before they are thinned out for the screen
export function residualStats(resid, step) {
  // resid: [t, sat, az, el, phase, code] (radians, metres)
  const A = 24,
    E = 9,
    cells = Array.from({ length: A * E }, () => ({ n: 0, s: 0, q: 0 })),
    hist = new Array(41).fill(0),
    hours = new Map(),
    pass = {},
    good = resid.filter((r) => Number.isFinite(r[4])),
    rms = Math.sqrt(good.reduce((s, r) => s + r[4] ** 2, 0) / Math.max(1, good.length)) || 1;
  for (const r of good) {
    const az = (r[2] * R2D + 360) % 360,
      el = Math.max(0, Math.min(89.99, r[3] * R2D)),
      c = cells[Math.floor(el / 10) * A + Math.floor(az / 15)];
    c.n++;
    c.s += r[4];
    c.q += r[4] ** 2;
    const b = Math.round((r[4] / rms) * 5) + 20;
    if (b >= 0 && b < 41) hist[b]++;
    const k = Math.floor(r[0] / 3600),
      h = hours.get(k) || { t: k * 3600 + 1800, n: 0, q: 0 };
    h.n++;
    h.q += r[4] ** 2;
    hours.set(k, h);
  }
  for (const r of resid) {
    const p = (pass[r[1]] ||= []),
      l = p[p.length - 1];
    if (l && r[0] - l[1] < Math.max(300, 5 * step)) l[1] = r[0];
    else p.push([r[0], r[0]]);
  }
  return {
    rms,
    n: good.length,
    cells: cells.map((c) => (c.n > 4 ? [c.n, c.s / c.n, Math.sqrt(c.q / c.n)] : null)),
    hist,
    hours: [...hours.values()].map((h) => [h.t, Math.sqrt(h.q / h.n)]),
    pass
  };
}
// residuals on the sky: 24 × 9 cells; the colour is the mean of a cell, blue below and gold above zero
export function skyCells({ w = 340, cells, lim = 0.012, compass = ["K", "D", "G", "B"], unit = "mm" }) {
  const R = w / 2 - 24,
    H = w + 34,
    g = new D.Draw(w, H),
    c = w / 2,
    at = (az, r) => [c + r * Math.sin(az), c - r * Math.cos(az)];
  const tone = (v) => {
    const k = Math.min(1, Math.abs(v) / lim);
    return { fill: v < 0 ? "s1" : "s2", op: 0.1 + 0.82 * k };
  };
  cells.forEach((q, i) => {
    if (!q) return;
    const e = Math.floor(i / 24),
      a = i % 24,
      r0 = (1 - e / 9) * R,
      r1 = (1 - (e + 1) / 9) * R,
      P = [];
    for (let k = 0; k <= 4; k++) P.push(at(((a + k / 4) * Math.PI) / 12, r0));
    for (let k = 4; k >= 0; k--) P.push(at(((a + k / 4) * Math.PI) / 12, r1));
    g.poly(P, { close: true, ...tone(q[1]) });
  });
  for (const e of [0, 30, 60]) {
    g.path(circlePath(c, c, (1 - e / 90) * R), { stroke: e ? "grid" : "axis", w: 1 });
    if (e) g.text(e + "°", c + 3, c - (1 - e / 90) * R - 3, { size: 10 });
  }
  compass.forEach((t, i) => {
    const p = at((i * Math.PI) / 2, R + 12);
    g.text(t, p[0], p[1] + 4, { align: "c", color: "ink", font: "bold" });
  });
  const y = w + 12,
    bw = Math.min(150, w - 150);
  for (let i = 0; i < 20; i++)
    g.rect(c - bw / 2 + (i * bw) / 20, y, bw / 20 + 0.4, 9, tone(-lim + ((i + 0.5) * 2 * lim) / 20));
  g.text(`−${(lim * 1000).toFixed(0)}`, c - bw / 2 - 6, y + 8, { align: "r", size: 10.5 });
  g.text(`+${(lim * 1000).toFixed(0)} ${unit}`, c + bw / 2 + 6, y + 8, { size: 10.5 });
  return g;
}
function histogram({ w = 340, h = 250, hist, label, foot, normal }) {
  const g = new D.Draw(w, h),
    top = 24,
    bot = h - 34,
    l = 8,
    r = w - 8,
    n = hist.reduce((a, b) => a + b, 0) || 1,
    m = Math.max(...hist, (n * 0.2) / Math.sqrt(2 * Math.PI)) * 1.08,
    bw = (r - l) / hist.length,
    px = (v) => l + ((v + 4.1) / 8.2) * (r - l);
  g.text(label, 0, 12, { color: "ink", font: "bold", size: 11.5 });
  hist.forEach((v, i) => {
    const q = (v / m) * (bot - top);
    if (v) g.rect(l + i * bw + 0.5, bot - q, bw - 1, q, { fill: "s1", op: 0.75 });
  });
  const P = [];
  for (let i = 0; i <= 80; i++) {
    const z = -4.1 + (i * 8.2) / 80;
    P.push([px(z), bot - ((n * 0.2 * Math.exp((-z * z) / 2)) / Math.sqrt(2 * Math.PI) / m) * (bot - top)]);
  }
  g.poly(P, { stroke: "s2", w: 2 });
  g.line(l, bot, r, bot, { stroke: "axis", cap: 0 });
  for (let z = -4; z <= 4; z += 2) {
    g.line(px(z), bot, px(z), bot + 4, { stroke: "axis", cap: 0 });
    g.text((z > 0 ? "+" : z < 0 ? "−" : "") + Math.abs(z), px(z), bot + 15, { align: "c", size: 11 });
  }
  g.text(foot, r, h - 4, { align: "r" });
  g.text(normal, r - 4, top + 12, { align: "r", size: 11, color: "ink" });
  return g;
}
// 95 % ellipse of the point and the scale bar that goes with it
export function pointEllipse({ w = 340, Q, label, unit = "mm", compass = ["K", "D"] }) {
  const a = (Q[0] + Q[4]) / 2,
    b = Math.sqrt(((Q[0] - Q[4]) / 2) ** 2 + Q[1] ** 2),
    s1 = Math.sqrt(a + b),
    s2 = Math.sqrt(Math.max(0, a - b)),
    az = 0.5 * Math.atan2(2 * Q[1], Q[4] - Q[0]),
    K = 2.4477,
    g = new D.Draw(w, w * 0.86),
    c = w / 2,
    cy = w * 0.42,
    R = w * 0.32,
    k = R / (s1 * K),
    st = [0.0005, 0.001, 0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2].find((v) => v * k > w * 0.13) || 5;
  for (let i = -4; i <= 4; i++) {
    const d = i * st * k;
    if (Math.abs(d) > w * 0.4) continue;
    g.line(c + d, cy - w * 0.38, c + d, cy + w * 0.38, { stroke: i ? "grid" : "axis", cap: 0 });
    g.line(c - w * 0.4, cy + d, c + w * 0.4, cy + d, { stroke: i ? "grid" : "axis", cap: 0 });
  }
  for (const [q, op] of [
    [K, 0.16],
    [1, 0.4]
  ])
    D.ellipse(g, c, cy, s1 * q * k, s2 * q * k, az, { fill: "s1", op, stroke: "s1", w: 1.4 });
  g.text(compass[0], c + 4, cy - w * 0.38 + 10, { color: "ink", font: "bold" });
  g.text(compass[1], c + w * 0.4 - 10, cy - 5, { color: "ink", font: "bold" });
  g.line(c - (st * k) / 2, w * 0.84, c + (st * k) / 2, w * 0.84, { stroke: "ink", w: 2, cap: 0 });
  g.text(`${st * 1000} ${unit}`, c + (st * k) / 2 + 6, w * 0.84 + 4, { size: 11, color: "ink" });
  g.text(label, 0, 11, { color: "ink", font: "bold", size: 11.5 });
  return { D: g, s1: s1 * K, s2: s2 * K, az: (az * R2D + 360) % 180 };
}
// is the answer trustworthy? one line per question, each with what to do about it
export function pppChecks(r, cmp = []) {
  const h = (r.t1 - r.t0) / 3600,
    s = [0, 4, 8].map((i) => Math.sqrt(r.Qenu[i])),
    S = r.series,
    ns = S.reduce((a, q) => a + q.n, 0) / Math.max(1, S.length),
    q3 = S[Math.floor(S.length * 0.75)],
    dh = q3 ? Math.hypot(q3.enu[0], q3.enu[1]) : 0,
    dv = q3 ? Math.abs(q3.enu[2]) : 0,
    rej =
      r.sats.reduce((a, q) => a + (q.rej || 0), 0) /
      Math.max(
        1,
        r.sats.reduce((a, q) => a + q.n + (q.rej || 0), 0)
      ),
    L = [];
  const add = (t, v, ok, why) => L.push({ t, v, ok, why });
  add(
    M("Ölçü süresi", "Length of the session"),
    M(`${h.toFixed(1)} saat`, `${h.toFixed(1)} hours`),
    h >= 4 ? "ok" : h >= 1 ? "warn" : "bad",
    h >= 4
      ? M(
          "Uydular gökyüzünde yeterince yol aldı; belirsizlikler oturdu.",
          "The satellites moved far enough across the sky; the ambiguities settled."
        )
      : M(
          "Kısa ölçüde yükseklik ve doğu bileşeni zayıf kalır. Mümkünse en az 2–4 saat ölç.",
          "In a short session height and east stay weak. If you can, measure at least 2–4 hours."
        )
  );
  add(
    M("Epok başına uydu", "Satellites per epoch"),
    ns.toFixed(1),
    ns >= 7 ? "ok" : ns >= 5 ? "warn" : "bad",
    ns >= 7
      ? M("Geometri güçlü.", "The geometry is strong.")
      : M(
          "Az uydu var: engelleri azalt ya da birden çok takımı içeren bir yörünge dosyası kullan.",
          "Few satellites: reduce obstructions, or use an orbit file with several constellations."
        )
  );
  add(
    M("Faz artıkları (rms)", "Phase residuals (rms)"),
    `${(r.rms.L * 1000).toFixed(1)} mm`,
    r.rms.L < 0.016 ? "ok" : r.rms.L < 0.04 ? "warn" : "bad",
    r.rms.L < 0.016
      ? M("Jeodezik alıcı için olağan düzey.", "The usual level for a geodetic receiver.")
      : M(
          "Yansıma, engel ya da zayıf anten olabilir; artık haritasında hangi yönden geldiğine bak.",
          "Reflections, obstructions or a weak antenna are likely; see on the residual map from which direction."
        )
  );
  add(
    M("Atılan ölçü", "Rejected observations"),
    M(`%${(rej * 100).toFixed(1)}`, `${(rej * 100).toFixed(1)} %`),
    rej < 0.03 ? "ok" : rej < 0.1 ? "warn" : "bad",
    rej < 0.03
      ? M("Kaba hata çok az.", "Very few blunders.")
      : M(
          "Kaba hata çok; kesintili saatleri dışarıda bırakmayı dene.",
          "Many blunders; try leaving out the interrupted hours."
        )
  );
  add(
    M("Son çeyrekte oynama", "Movement in the last quarter"),
    M(
      `yatay ${(dh * 1000).toFixed(1)}, düşey ${(dv * 1000).toFixed(1)} mm`,
      `plan ${(dh * 1000).toFixed(1)}, height ${(dv * 1000).toFixed(1)} mm`
    ),
    dh < 0.01 && dv < 0.02 ? "ok" : dh < 0.05 && dv < 0.1 ? "warn" : "bad",
    dh < 0.01 && dv < 0.02
      ? M("Koordinat oturmuş, artık değişmiyor.", "The coordinate has settled and no longer changes.")
      : M(
          "Koordinat hâlâ yürüyor; daha uzun ölçü gerekir.",
          "The coordinate is still moving; a longer session is needed."
        )
  );
  add(
    M("Anten kalibrasyonu", "Antenna calibration"),
    r.antenna ? r.antenna.replace(/\s+/g, " ") : M("yok", "none"),
    r.antenna ? "ok" : "warn",
    r.antenna
      ? M("Faz merkezi IGS20 değerleriyle indirildi.", "The phase centre was reduced with the IGS20 values.")
      : M(
          "Anten listede yok: yükseklik birkaç santimetreden (telefonda) bir iki desimetreye kadar kayabilir.",
          "The antenna is not in the list: the height may be off by centimetres up to a decimetre or two."
        )
  );
  add(
    M("Uydu saatleri", "Satellite clocks"),
    `${r.clkSrc}, ${r.clkDt} s`,
    r.clkDt <= 300 || h >= 6 ? "ok" : "warn",
    r.clkDt <= 300
      ? M("Saatler sık; her epok kullanılabilir.", "The clocks are dense; every epoch can be used.")
      : h >= 6
        ? M(
            "15 dakikalık saatler uzun ölçüde yeterlidir. 30 saniyelik CLK dosyası yakınsamayı hızlandırır.",
            "15-minute clocks are enough for a long session. A 30-second CLK file speeds up the convergence."
          )
        : M(
            "Kısa ölçüde 15 dakikalık saatler yetmez: günün CLK dosyasını ekle.",
            "For a short session 15-minute clocks are not enough: add the CLK file of the day."
          )
  );
  const full = (r.parts || []).filter((p) => p.full);
  if (full.length > 1) {
    const d = Math.max(...full.map((p) => Math.hypot(p.enu[0], p.enu[1]))),
      u = Math.max(...full.map((p) => Math.abs(p.enu[2]))),
      k = full.length,
      ph = h / r.parts.length,
      a = ph >= 5 ? 0.02 : ph >= 2 ? 0.04 : 0.1;
    add(
      M(`Bağımsız ${k} parça`, `${k} independent parts`),
      M(
        `yatay ${(d * 1000).toFixed(0)}, düşey ${(u * 1000).toFixed(0)} mm`,
        `plan ${(d * 1000).toFixed(0)}, height ${(u * 1000).toFixed(0)} mm`
      ),
      d < a && u < 2.5 * a ? "ok" : d < 3 * a ? "warn" : "bad",
      d < a && u < 2.5 * a
        ? M(
            "Ölçünün parçaları ayrı ayrı çözülünce aynı yeri veriyor.",
            "Solved one by one, the parts of the session give the same place."
          )
        : M(
            "Parçalar birbirinden beklenenden çok ayrılıyor; o saatlerdeki kaliteye bak.",
            "The parts differ more than expected; look at the quality of those hours."
          )
    );
  }
  for (const c of cmp) {
    const v = Math.max(c.h, Math.abs(c.enu[2]) / 2);
    add(
      M(
        `Fark: ${typeof c.source === "object" ? c.source.tr : c.source}`,
        `Difference: ${typeof c.source === "object" ? c.source.en : c.source}`
      ),
      M(
        `yatay ${(c.h * 1000).toFixed(1)}, düşey ${(c.enu[2] * 1000).toFixed(1)} mm`,
        `plan ${(c.h * 1000).toFixed(1)}, height ${(c.enu[2] * 1000).toFixed(1)} mm`
      ),
      v < 0.015 ? "ok" : v < 0.05 || c.list ? "warn" : "bad",
      c.list
        ? v < 0.015
          ? M("Yayımlanmış konum ve hız bugün de geçerli.", "The published position and velocity still hold today.")
          : M(
              "Liste, noktanın yayımlandığı günkü yerini sabit hızla bugüne taşır; depremi ve istasyondaki bir değişikliği bilmez. Öteki çözümler ölçüyle uyuşuyorsa ölçüye güven.",
              "The listing carries the published position to today at constant velocity; it knows nothing of an earthquake or a change at the station. If the other solutions agree with the measurement, trust the measurement."
            )
        : v < 0.015
          ? M("İki bağımsız program aynı koordinatı buldu.", "Two independent programs found the same coordinate.")
          : M(
              "Fark beklenenden büyük: çerçeve, epok ve anten yüksekliği iki tarafta aynı mı?",
              "Larger than expected: are frame, epoch and antenna height the same on both sides?"
            )
    );
  }
  const worst = L.some((q) => q.ok === "bad") ? "bad" : L.filter((q) => q.ok === "warn").length > 1 ? "warn" : "ok";
  return { list: L, worst, s95: [(2.4477 * Math.hypot(s[0], s[1])) / Math.SQRT2, 1.96 * s[2]] };
}
const STATE = { ok: M("Uygun", "Fine"), warn: M("Dikkat", "Attention"), bad: M("Sorun var", "Problem") };
export function checkBlock(R, r) {
  const C = (R.checks = pppChecks(r, R.compare || []));
  R.h(M("Sonuç güvenilir mi?", "Can the result be trusted?"))
    .note(
      C.worst === "ok" ? "ok" : C.worst,
      C.worst === "ok"
        ? M(
            `Evet. %95 güvenle yatayda ±${(C.s95[0] * 1000).toFixed(0)} mm, düşeyde ±${(C.s95[1] * 1000).toFixed(0)} mm.`,
            `Yes. With 95 % confidence ±${(C.s95[0] * 1000).toFixed(0)} mm in plan and ±${(C.s95[1] * 1000).toFixed(0)} mm in height.`
          )
        : C.worst === "warn"
          ? M(
              "Kullanılabilir, ama aşağıda “Dikkat” yazan satırları oku.",
              "Usable, but read the lines marked “Attention” below."
            )
          : M(
              "Bu hâliyle kullanma: aşağıda “Sorun var” yazan satır sonucu bozuyor.",
              "Do not use it as it is: a line marked “Problem” below spoils the result."
            )
    )
    .table(
      [M("Soru", "Question"), M("Değer", "Value"), M("Durum", "State"), M("Ne anlama gelir?", "What does it mean?")],
      C.list.map((q) => [
        q.t,
        { v: q.v },
        { v: STATE[q.ok], c: q.ok === "ok" ? "ok" : q.ok === "bad" ? "bad" : undefined, b: 1 },
        q.why
      ]),
      { sheet: M("Denetim", "Checks"), wide: true }
    );
}
export function pppPages(R, r, o = {}, settings = () => {}) {
  const S = r.series,
    z = r.stats;
  R.deep(
    M(
      "Ayrıntılı sayfalar: dosyalar, çerçeveler, grafikler, uydular",
      "Detailed pages: files, frames, charts, satellites"
    )
  );
  if (r.used?.length)
    R.h(M("Hangi dosya nerede kullanıldı?", "Which file was used for what?")).table(
      [M("Ne", "What"), M("Kaynak", "Source"), M("Neden gerekli?", "Why is it needed?")],
      r.used.map((q) => [q.t, q.src, q.why]),
      {
        sheet: M("Dosyalar", "Files"),
        wide: true,
        note: M(
          "Program dosyaları adına göre değil içine göre tanır; ölçünün zamanını kapsayanı seçer.",
          "The program recognises files by content, not by name, and takes the one that covers the time of the observations."
        )
      }
    );
  // coordinates in the systems people ask for
  const ep = decimalYear(r.tMean),
    v = o.vel?.v || plateVelocity(r.x, o.vel?.plate || "EURA"),
    rows = [[r.frame && /20/.test(r.frame) ? "ITRF2020" : "ITRF", ep.toFixed(3), r.x]];
  for (const f of ["ITRF2014", "ITRF2008"]) rows.push([f, ep.toFixed(3), itrf(r.x, "ITRF2020", f, ep, v).x]);
  const a96 = itrf(r.x, "ITRF2020", "ITRF96", ep, v);
  rows.push(["TUREF (ITRF96)", "2005.000", shift(a96.x, a96.v, ep, 2005)]);
  R.h(M("Aynı nokta, dört çerçevede", "The same point in four frames"))
    .p(
      M(
        "Çerçeve ve epok belirtilmeden bir koordinat eksiktir: aynı nokta aşağıdaki satırlarda desimetrelerce farklı sayı alır.",
        "A coordinate without frame and epoch is incomplete: in the lines below the same point takes numbers that differ by decimetres."
      )
    )
    .table(
      [M("Çerçeve", "Frame"), M("Epok", "Epoch"), { h: "X", u: "m" }, { h: "Y", u: "m" }, { h: "Z", u: "m" }],
      rows.map((q) => [q[0], q[1], ...q[2].map((c) => num(c, 4))]),
      { sheet: M("Çerçeveler", "Frames") }
    )
    .table(
      [
        M("Çerçeve", "Frame"),
        M("Enlem", "Latitude"),
        M("Boylam", "Longitude"),
        { h: "h", u: "m" },
        { h: M("TM sağa", "TM east"), u: "m" },
        { h: M("TM yukarı", "TM north"), u: "m" },
        { h: M("UTM sağa", "UTM east"), u: "m" },
        { h: M("UTM yukarı", "UTM north"), u: "m" }
      ],
      rows.map((q) => {
        const g = ecef2geo(...q[2]),
          t = tm3(g.lat, g.lon),
          u = utm(g.lat, g.lon);
        return [q[0], dms(g.lat, 5), dms(g.lon, 5), num(g.h, 4), num(t.e, 3), num(t.n, 3), num(u.e, 3), num(u.n, 3)];
      }),
      { sheet: M("Çerçeveler, düzlem", "Frames, plane") }
    );
  // precision
  const Q = r.Qenu,
    E = pointEllipse({ Q, label: "" }),
    sd = [0, 4, 8].map((i) => Math.sqrt(Q[i])),
    c = (i, j) => Q[i * 3 + j] / sd[i] / sd[j];
  R.h(M("Doğruluk", "Precision"))
    .pair(
      [
        (t) =>
          pointEllipse({
            Q,
            label: t("Yatay hata elipsi", "Horizontal error ellipse"),
            compass: [t("K", "N"), t("D", "E")]
          }).D,
        M(
          `Koyu alan 1σ, açık alan %95. Yarı eksenler ${(E.s1 * 1000).toFixed(1)} ve ${(E.s2 * 1000).toFixed(1)} mm, büyük eksenin yönü ${E.az.toFixed(0)}°.`,
          `Dark: 1σ, light: 95 %. Semi-axes ${(E.s1 * 1000).toFixed(1)} and ${(E.s2 * 1000).toFixed(1)} mm, direction of the major axis ${E.az.toFixed(0)}°.`
        )
      ],
      [
        (t) =>
          D.lineChart({
            w: 340,
            h: 292,
            x: { type: "time" },
            y: {
              label: t("Tahmini σ (mm)", "Estimated σ (mm)"),
              min: 0,
              max: Math.max(6, 6 * Math.max(...sd) * 1000),
              unit: "mm"
            },
            series: [0, 1, 2].map((k) => ({
              name: [t("Doğu", "East"), t("Kuzey", "North"), t("Yukarı", "Up")][k],
              c: ["s1", "s2", "s3"][k],
              pts: S.map((q) => [q.t, q.s[k] * 1000])
            }))
          }),
        M(
          "Ölçü uzadıkça belirsizliğin azalması. Yatay çizgiye yaklaşınca daha uzun ölçmenin kazancı azalır.",
          "The uncertainty falls as the session grows. Once the curves flatten, measuring longer brings little."
        )
      ]
    )
    .table(
      ["", M("Doğu", "East"), M("Kuzey", "North"), M("Yukarı", "Up")],
      [
        [M("σ (mm)", "σ (mm)"), ...sd.map((q) => mm(q, 2))],
        [M("%95 (mm)", "95 % (mm)"), ...sd.map((q) => mm(q * 1.96, 2))],
        [M("Korelasyon: doğu", "Correlation: east"), num(1, 3), num(c(0, 1), 3), num(c(0, 2), 3)],
        [M("Korelasyon: kuzey", "Correlation: north"), num(c(1, 0), 3), num(1, 3), num(c(1, 2), 3)],
        [M("Korelasyon: yukarı", "Correlation: up"), num(c(2, 0), 3), num(c(2, 1), 3), num(1, 3)]
      ],
      {
        caption: M("Bileşenlerin doğruluğu ve korelasyonu", "Precision and correlation of the components"),
        sheet: M("Doğruluk", "Precision")
      }
    );
  if (r.parts?.length > 1)
    R.fig(
      (t) =>
        D.lineChart({
          h: 230,
          x: {
            type: "time",
            label: t("Parçanın ortası (GPS zamanı)", "Middle of the part (GPS time)"),
            min: r.t0,
            max: r.t1
          },
          y: { label: t("Bütün ölçüden fark (mm)", "Difference to the whole session (mm)"), sym: true, unit: "mm" },
          refs: [{ y: 0 }],
          series: [0, 1, 2].map((k) => ({
            name: [t("Doğu", "East"), t("Kuzey", "North"), t("Yukarı", "Up")][k],
            c: ["s1", "s2", "s3"][k],
            dots: true,
            line: true,
            r: 3.6,
            w: 1.2,
            pts: r.parts.map((p) => [(p.t0 + p.t1) / 2, p.enu[k] * 1000])
          }))
        }),
      M(
        `Ölçü ${r.parts.length} eşit parçaya bölünüp her biri sıfırdan çözüldü. Bu fark, formülden gelen σ'dan daha dürüst bir doğruluk ölçüsüdür.`,
        `The session was cut into ${r.parts.length} equal parts and each was solved from scratch. These differences are a more honest measure than the σ from the formulas.`
      )
    ).table(
      [
        M("Parça", "Part"),
        { h: M("Doğu", "East"), u: "mm" },
        { h: M("Kuzey", "North"), u: "mm" },
        { h: M("Yukarı", "Up"), u: "mm" }
      ],
      r.parts.map((p) => [
        M(
          `${fmtGps(p.t0).slice(11, 16)} – ${fmtGps(p.t1).slice(11, 16)}${p.full ? "" : " (kesintili)"}`,
          `${fmtGps(p.t0).slice(11, 16)} – ${fmtGps(p.t1).slice(11, 16)}${p.full ? "" : " (interrupted)"}`
        ),
        ...p.enu.map((q) => mm(q))
      ]),
      {
        caption: M("Parçaların bütünden farkı", "Differences of the parts to the whole"),
        sheet: M("Parçalar", "Parts")
      }
    );
  // satellites
  const tracks = {};
  for (const q of r.resid) (tracks[q[1]] ||= []).push([(q[2] * R2D + 360) % 360, q[3] * R2D]);
  R.h(M("Uydular", "Satellites")).pair(
    [
      (t) =>
        D.skyPlot({
          w: 340,
          h: 364,
          tracks,
          mask: r.opt.mask,
          compass: [t("K", "N"), t("D", "E"), t("G", "S"), t("B", "W")]
        }),
      M(
        "Uyduların gökyüzündeki yolu. Kuzeydeki boşluk, uyduların yörünge eğiminden gelir; kesikli çizgi yükseklik maskesidir.",
        "Paths of the satellites. The hole in the north comes from the inclination of the orbits; the dashed circle is the elevation mask."
      )
    ],
    [
      (t) => skyCells({ cells: z?.cells || [], compass: [t("K", "N"), t("D", "E"), t("G", "S"), t("B", "W")] }),
      M(
        "Faz artıklarının gökyüzündeki ortalaması. Hep aynı yönde koyulaşan bir bölge, o yöndeki yansıtıcıyı (duvar, çatı, tel çit) gösterir.",
        "Mean phase residuals on the sky. A region that is always dark points to a reflector in that direction (wall, roof, wire fence)."
      )
    ]
  );
  R.fig(
    (t) =>
      D.lineChart({
        h: 210,
        x: { type: "time", label: t("GPS zamanı", "GPS time") },
        y: { label: t("Kullanılan uydu ve PDOP", "Satellites used and PDOP"), min: 0 },
        series: [
          {
            name: t("Uydu sayısı", "Satellites"),
            c: "s1",
            pts: S.map((q) => [q.t, q.n]),
            gap: Math.max(900, r.step * 3)
          },
          { name: "PDOP", c: "s2", pts: S.map((q) => [q.t, Math.min(12, q.pdop)]), gap: Math.max(900, r.step * 3) }
        ]
      }),
    M(
      "PDOP geometrinin zayıflığıdır: 2–3 iyi, 6'nın üstü kötü. Uydu sayısı düşünce yükselir.",
      "PDOP is the weakness of the geometry: 2–3 is good, above 6 poor. It rises when satellites drop out."
    )
  );
  if (z?.pass)
    R.fig(
      () =>
        D.passes({
          sats: Object.entries(z.pass)
            .sort((a, b) => a[0].localeCompare(b[0]))
            .map(([sat, arcs]) => ({ sat, arcs })),
          t0: r.t0,
          t1: r.t1
        }),
      M(
        "Her uydunun kullanıldığı saatler. Bütün satırlarda aynı anda oluşan boşluk alıcının sustuğu zamandır.",
        "The hours in which each satellite was used. A gap in all rows at once is a time when the receiver was silent."
      )
    );
  // residuals
  const X = r.resid.filter((q) => Number.isFinite(q[4]));
  R.h(M("Artıklar", "Residuals"))
    .p(
      M(
        "Artık, ölçülenle modelin hesapladığı uzaklığın farkıdır. Rastgele dağılması iyidir; düzenli bir dalga, modele girmeyen bir etki demektir.",
        "A residual is the measured minus the modelled range. Random scatter is good; a regular wave means an effect that is not in the model."
      )
    )
    .fig(
      (t) =>
        D.lineChart({
          h: 220,
          x: { type: "time", label: t("GPS zamanı", "GPS time") },
          y: { label: t("Faz artığı (mm)", "Phase residual (mm)"), sym: true, unit: "mm" },
          series: Object.entries(SN)
            .map(([k, n], i) => ({
              name: n,
              c: D.SYSC[k],
              dots: true,
              op: 0.4,
              r: 1.3,
              pts: X.filter((q) => q[1][0] === k).map((q) => [q[0], q[4] * 1000]),
              i
            }))
            .filter((q) => q.pts.length)
        }),
      M("Zamana göre faz artıkları, takıma göre renkli.", "Phase residuals over time, coloured by constellation.")
    )
    .pair(
      [
        (t) =>
          histogram({
            hist: z?.hist || [],
            label: t("Faz artıklarının dağılımı", "Distribution of the phase residuals"),
            foot: t("standart sapma cinsinden", "in standard deviations"),
            normal: t("çizgi: normal dağılım", "line: normal distribution")
          }),
        M(
          "Çubuklar ölçü, çizgi aynı saçılmadaki normal dağılım. Uygunlukları testlerin geçerli olduğunu gösterir.",
          "Bars: observations, line: normal distribution of the same spread. Their agreement shows that the tests are valid."
        )
      ],
      [
        (t) =>
          D.lineChart({
            w: 340,
            h: 250,
            x: { type: "time" },
            y: { label: t("Saatlik faz artığı (mm)", "Hourly phase residual (mm)"), min: 0, unit: "mm" },
            series: [
              {
                name: "",
                c: "s1",
                dots: true,
                line: true,
                r: 2.6,
                w: 1.4,
                pts: (z?.hours || []).map((q) => [q[0], q[1] * 1000])
              }
            ],
            legendOn: false
          }),
        M(
          "Saatlik karesel ortalama. Yükselen saatlerde hava hızlı değişmiş ya da yansıma artmıştır.",
          "Hourly root mean square. In the high hours the weather changed fast or reflections grew."
        )
      ]
    )
    .fig(
      (t) =>
        D.lineChart({
          h: 210,
          x: { label: t("Yükseklik açısı (°)", "Elevation (°)"), min: 0, max: 90 },
          y: { label: t("Kod artığı (m)", "Code residual (m)"), sym: true, unit: "m" },
          series: [
            {
              name: "",
              c: "s3",
              dots: true,
              op: 0.3,
              r: 1.4,
              pts: r.resid.filter((q) => Number.isFinite(q[5])).map((q) => [q[3] * R2D, q[5]])
            }
          ],
          legendOn: false
        }),
      M(
        `Kod artıkları, rms ${r.rms.P.toFixed(2)} m. Kod fazdan yüz kat gürültülüdür; yalnız belirsizliğin başlangıcını verir.`,
        `Code residuals, rms ${r.rms.P.toFixed(2)} m. The code is a hundred times noisier than the phase; it only starts the ambiguities.`
      )
    );
  // atmosphere and clock
  R.h(M("Atmosfer ve alıcı saati", "Atmosphere and receiver clock"))
    .fig(
      (t) =>
        D.lineChart({
          h: 210,
          x: { type: "time", label: t("GPS zamanı", "GPS time") },
          y: { label: t("Islak zenit gecikmesi (mm)", "Zenith wet delay (mm)"), unit: "mm" },
          series: [{ name: "", c: "s3", pts: S.map((q) => [q.t, q.zwd * 1000]) }],
          bands: [{ c: "s3", pts: S.map((q) => [q.t, (q.zwd - q.szwd) * 1000, (q.zwd + q.szwd) * 1000]) }],
          legendOn: false
        }),
      M(
        "Su buharının geciktirdiği kısım. 6.5 mm gecikme yaklaşık 1 mm yağabilir su demektir.",
        "The part caused by water vapour. A delay of 6.5 mm is about 1 mm of precipitable water."
      )
    )
    .pair(
      [
        (t) =>
          D.lineChart({
            w: 340,
            h: 250,
            x: { type: "time" },
            y: { label: t("Troposfer gradyanı (mm)", "Troposphere gradient (mm)"), sym: true, unit: "mm" },
            series: [
              { name: t("Kuzey", "North"), c: "s2", pts: S.map((q) => [q.t, q.gn * 1000]) },
              { name: t("Doğu", "East"), c: "s1", pts: S.map((q) => [q.t, q.ge * 1000]) }
            ]
          }),
        M(
          "Nemin bir yanda daha çok olması: artı değer o yönün daha nemli olduğunu söyler.",
          "More humidity on one side: a positive value means that side is wetter."
        )
      ],
      [
        (t) =>
          D.lineChart({
            w: 340,
            h: 250,
            x: { type: "time" },
            y: { label: t("Alıcı saati (µs)", "Receiver clock (µs)"), unit: "µs" },
            series: [{ name: "", c: "s5", pts: S.map((q) => [q.t, q.clk * 1e6]), gap: Math.max(900, r.step * 3) }],
            legendOn: false
          }),
        M(
          "Alıcının ucuz saatinin GPS zamanından sapması. Testere dişi, alıcının saatini milisaniye atlatarak düzeltmesidir.",
          "How the cheap clock of the receiver deviates from GPS time. A saw-tooth means the receiver corrects it in steps."
        )
      ]
    );
  // per constellation
  const by = {};
  for (const q of r.sats) {
    const b = (by[q.sat[0]] ||= { n: 0, k: 0, l: 0, p: 0, np: 0, rej: 0 });
    b.k++;
    b.n += q.n;
    b.l += q.l ** 2 * q.n;
    if (Number.isFinite(q.p)) {
      b.p += q.p ** 2 * q.n;
      b.np += q.n;
    }
    b.rej += q.rej || 0;
  }
  R.table(
    [
      M("Takım", "Constellation"),
      M("Uydu", "Satellites"),
      M("Ölçü", "Observations"),
      { h: M("Faz", "Phase"), u: "mm" },
      { h: M("Kod", "Code"), u: "m" },
      M("Atılan", "Rejected")
    ],
    Object.entries(by).map(([k, b]) => [
      SN[k] || k,
      b.k,
      b.n,
      mm(Math.sqrt(b.l / b.n)),
      num(b.np ? Math.sqrt(b.p / b.np) : NaN, 2),
      b.rej
    ]),
    { caption: M("Takım başına artıklar", "Residuals per constellation"), sheet: M("Takımlar", "Constellations") }
  );
  R.table(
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
      sheet: M("Uydular", "Satellites"),
      two: true
    }
  );
  if (r.slips?.length) {
    const at = new Map();
    for (const q of r.slips) at.set(q.t, [...(at.get(q.t) || []), q]);
    const L = [...at.entries()];
    R.table(
      [M("Zaman (GPS)", "Time (GPS)"), M("Uydu sayısı", "Satellites"), M("Uydular", "Which"), M("Neden", "Reason")],
      L.slice(0, 16).map(([t, q]) => [
        fmtGps(t).slice(11, 19),
        q.length,
        q.map((x) => x.s).join(" "),
        WHY[q[0].why] || q[0].why
      ]),
      {
        caption: M(
          "Faz sıçramaları: bu anlarda belirsizlikler yeniden başlatıldı",
          "Cycle slips: the ambiguities were started again at these moments"
        ),
        sheet: M("Sıçramalar", "Slips"),
        wide: true,
        note:
          L.length > 16
            ? M(`İlk 16 an gösterildi; toplam ${L.length}.`, `The first 16 moments are shown; ${L.length} in all.`)
            : null
      }
    );
  }
  settings();
  R.h(M("Okuma kılavuzu", "How to read this report")).kv([
    [
      M("σ (standart sapma)", "σ (standard deviation)"),
      M("Ölçülerin %68'inin düştüğü aralık", "The range that holds 68 % of the cases")
    ],
    [
      M("Çerçeve ve epok", "Frame and epoch"),
      M("Koordinatın hangi sisteme ve hangi güne ait olduğu", "The system and the day a coordinate belongs to")
    ],
    [
      M("Elipsoit yüksekliği", "Ellipsoidal height"),
      M("GRS80 elipsoidinden; deniz düzeyinden değil", "Above the GRS80 ellipsoid, not above the sea")
    ],
    [
      M("Belirsizlik", "Ambiguity"),
      M(
        "Alıcı ile uydu arasındaki bilinmeyen tam dalga sayısı",
        "The unknown whole number of waves between receiver and satellite"
      )
    ],
    [M("ZTD", "ZTD"), M("Troposferin başucundaki toplam gecikmesi", "Total delay of the troposphere at the zenith")],
    [
      M("PDOP", "PDOP"),
      M("Uydu geometrisinin konuma büyütme katsayısı", "How much the satellite geometry magnifies errors")
    ]
  ]);
  return R;
}
const WHY = {
  LLI: M("alıcı bildirdi", "reported by the receiver"),
  GF: M("geometrisiz birleşim sıçradı", "jump of the geometry-free combination"),
  MW: M("geniş aralık birleşimi sıçradı", "jump of the wide-lane combination"),
  gap: M("kesinti", "gap"),
  code: M("sinyal değişti", "signal changed")
};
