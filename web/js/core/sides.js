// Geodazi core — what the side files say at the chosen epochs: precise and broadcast orbits against each other, clocks, weather, the station's ITRF record.
import { R2D } from "./const.js";
import { sunMoon, bodyAxes, antFreq, Broadcast } from "./eph.js";
import { ecef2geo, enuMat } from "./geo.js";
import { azel } from "./spp.js";
import { compareModels, metAt, pwvSurface } from "./tropo.js";
import { fmtGps } from "./time.js";
import { M } from "./msg.js";
import { Report, num } from "./report.js";
import * as D from "./draw.js";
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  unit = (a) => {
    const n = Math.hypot(...a);
    return a.map((v) => v / n);
  },
  OM = 7.2921151467e-5,
  med = (L) => {
    const s = L.slice().sort((a, b) => a - b);
    return s.length ? s[s.length >> 1] : NaN;
  };
const F = {
  G: [1575.42, 1227.6, 1, 2],
  E: [1575.42, 1176.45, 1, 5],
  C: [1561.098, 1268.52, 2, 6],
  J: [1575.42, 1227.6, 1, 2]
};
// o: {obs, precise, nav, met, itrf, antennas, times, sys, x, N}
export function sideData(o) {
  const B = o.nav ? new Broadcast(o.nav) : null,
    g = o.x ? ecef2geo(...o.x) : null,
    R = g && enuMat(g.lat, g.lon),
    out = [];
  for (const t of o.times) {
    const e = o.obs?.ep.length ? o.obs.ep.reduce((b, q) => (Math.abs(q.t - t) < Math.abs(b.t - t) ? q : b)) : null,
      seen = e ? Object.keys(e.sat) : [],
      S = new Set([...(o.precise ? o.precise.sats : []), ...(o.nav ? Object.keys(o.nav.eph) : [])]),
      sats = [];
    const sun = sunMoon(t).sun;
    for (const s of [...S].sort()) {
      if (!(o.sys || "GREC").includes(s[0])) continue;
      const p = o.precise ? o.precise.orbit(s, t) && o.precise.state(s, t) : null,
        b = B ? B.state(s, t) : null;
      if (!p && !b) continue;
      const q = (p || b).p,
        az = R ? azel(unit(q.map((v, i) => v - o.x[i])), R) : null;
      let rac = null,
        dc = null;
      if (p && b) {
        let c = p.p;
        const f = F[s[0]],
          a = f && o.antennas ? o.antennas.satellite(s, t) : null;
        if (a) {
          const A = antFreq(a, s[0], f[2]),
            Q = antFreq(a, s[0], f[3]);
          if (A && Q) {
            const k = f[0] ** 2 / (f[0] ** 2 - f[1] ** 2),
              of = [0, 1, 2].map((i) => k * A.o[i] - (k - 1) * Q.o[i]),
              x = bodyAxes(c, sun);
            c = c.map((v, i) => v + x.ex[i] * of[0] + x.ey[i] * of[1] + x.ez[i] * of[2]);
          }
        }
        const v = [p.v[0] - OM * p.p[1], p.v[1] + OM * p.p[0], p.v[2]],
          ur = unit(p.p),
          uc = unit(cross(p.p, v)),
          ua = cross(uc, ur),
          d = b.p.map((w, i) => w - c[i]);
        rac = [dot(d, ur), dot(d, ua), dot(d, uc)];
        dc = (b.clk - p.clk) * 1e9;
      }
      const v = e?.sat[s],
        T = v && o.obs.types[s[0]],
        cn = T ? Math.max(...T.map((c, i) => (c[0] === "S" ? v[i] || 0 : 0))) : 0;
      sats.push({
        s,
        p: p?.p || null,
        clk: p ? p.clk - p.rel : null,
        b: b?.p || null,
        bclk: b ? b.clk - (b.rel || 0) : null,
        age: b?.e ? t - (b.e.toe ?? t) : null,
        iode: b?.e?.iode,
        rac,
        dc,
        az: az?.az ?? null,
        el: az?.el ?? null,
        seen: seen.includes(s),
        cn0: cn || null,
        codes: T ? T.filter((c, i) => v[i] && (c[0] === "C" || c[0] === "L")).join(" ") : ""
      });
    }
    for (const k of new Set(sats.map((q) => q.s[0]))) {
      const L = sats.filter((q) => q.s[0] === k && Number.isFinite(q.dc)),
        m = med(L.map((q) => q.dc));
      for (const q of L) q.dc -= m;
    }
    const m = o.met ? metAt(o.met, t) : null,
      z = m && g ? compareModels(m, Math.PI / 2, { lat: g.lat, lon: g.lon, h: g.h, t, N: o.N || 0 }) : null;
    out.push({
      t,
      got: e?.t ?? null,
      sats,
      met: m,
      zen: z,
      pwv: m ? pwvSurface(m.T, m.RH) : null,
      slant:
        m && g
          ? [60, 45, 30, 15, 10].map((el) => {
              const c = compareModels(m, el / R2D, { lat: g.lat, lon: g.lon, h: g.h, t, N: o.N || 0 });
              return { el, saas: c.saas, hop: c.hop, mod: c.hopMod, ok: c.saasOk };
            })
          : []
    });
  }
  return {
    times: o.times,
    epochs: out,
    itrf: o.itrf || null,
    geo: g,
    frame: o.precise?.frame,
    agency: o.precise?.agency
  };
}
const NM = { G: "GPS", R: "GLONASS", E: "Galileo", C: "BeiDou", J: "QZSS" },
  rms = (L) => Math.sqrt(L.reduce((s, v) => s + v * v, 0) / Math.max(1, L.length)),
  hm = (t) => fmtGps(t).slice(11, 19);
export function sideReport(d, o = {}) {
  const R = new Report({
    kind: "side",
    title: M(`Epok ve yan dosya özeti: ${o.name || ""}`, `Epoch and side-file summary: ${o.name || ""}`),
    subtitle: M(
      "Seçilen epoklarda yörünge, saat, hava ve ITRF kaydı",
      "Orbits, clocks, weather and the ITRF record at the chosen epochs"
    ),
    meta: [
      [M("Epoklar (GPS zamanı)", "Epochs (GPS time)"), d.times.map((t) => fmtGps(t)).join(", ")],
      [M("Kaynak dosyalar", "Source files"), (o.files || []).join(", ")]
    ]
  });
  const late = d.epochs.filter((e) => e.got !== null && Math.abs(e.got - e.t) > 0.5);
  if (late.length)
    R.note(
      "warn",
      M(
        `Gözlem dosyasında istenen anda epok yok; en yakını alındı: ${late.map((e) => `${hm(e.t)} yerine ${hm(e.got)}`).join(", ")}.`,
        `The observation file has no epoch at the wanted time; the nearest was taken: ${late.map((e) => `${hm(e.got)} instead of ${hm(e.t)}`).join(", ")}.`
      )
    );
  if (d.itrf) {
    const q = d.itrf;
    R.h(M("İstasyonun ITRF koordinatı", "ITRF coordinate of the station"))
      .p(
        M(
          `${q.id} (${q.site}) için listede ${q.n} çözüm dönemi var; ölçü günü ${q.soln}. döneme düşüyor. Koordinat, hızla ${q.epoch.toFixed(1)} epoğundan ölçü gününe taşındı.`,
          `The listing holds ${q.n} solution intervals for ${q.id} (${q.site}); the day of measurement falls into interval ${q.soln}. The coordinate was carried from epoch ${q.epoch.toFixed(1)} to that day with the velocity.`
        )
      )
      .f(
        "X(t) = X₀ + V·(t − t₀)",
        M(
          `t₀ = ${q.epoch.toFixed(1)}, t = ${q.year.toFixed(6)}, t − t₀ = ${q.dt.toFixed(6)} yıl`,
          `t₀ = ${q.epoch.toFixed(1)}, t = ${q.year.toFixed(6)}, t − t₀ = ${q.dt.toFixed(6)} years`
        )
      )
      .table(
        [
          M("Bileşen", "Component"),
          { h: M(`${q.epoch.toFixed(1)} epoğunda`, `At ${q.epoch.toFixed(1)}`), u: "m" },
          { h: M("Hız", "Velocity"), u: M("mm/yıl", "mm/yr") },
          { h: M("Ölçü gününde", "On the day"), u: "m" },
          { h: "σ", u: "mm" }
        ],
        ["X", "Y", "Z"].map((n, i) => [
          n,
          num(q.x0[i], 4),
          num(q.v[i] * 1000, 2),
          num(q.x[i], 4),
          num(q.s[i] * 1000, 1)
        ]),
        { sheet: "ITRF" }
      );
  }
  for (const e of d.epochs) {
    const k = d.epochs.length > 1 ? hm(e.t).slice(0, 5) : "",
      P = e.sats.filter((q) => q.el === null || q.el > 0),
      C2 = P.filter((q) => q.rac);
    R.h(M(`${hm(e.t)} epoğu`, `Epoch ${hm(e.t)}`));
    if (!e.sats.length) R.p(M("Bu epok için yörünge dosyası yüklü değil.", "No orbit file is loaded for this epoch."));
    else
      R.table(
        [
          M("Uydu", "Sat"),
          { h: M("Yüks.", "El."), u: "°" },
          { h: M("Az.", "Az."), u: "°" },
          { h: "X", u: "m" },
          { h: "Y", u: "m" },
          { h: "Z", u: "m" },
          { h: M("Saat", "Clock"), u: "µs" },
          { h: "C/N₀", u: "dB-Hz" }
        ],
        P.filter((q) => q.seen || !e.got)
          .concat(P.filter((q) => !q.seen && e.got))
          .map((q) => [
            q.s + (e.got && !q.seen ? " ·" : ""),
            q.el === null ? "" : num(q.el * R2D, 1),
            q.az === null ? "" : num(q.az * R2D, 1),
            ...(q.p || q.b).map((v) => num(v, 3)),
            num(((q.p ? q.clk : q.bclk) ?? NaN) * 1e6, 4),
            q.cn0 ? num(q.cn0, 1) : ""
          ]),
        {
          caption: M(
            "Ufkun üstündeki uydular. Konum bu epoktaki değerdir (SP3 varsa 11 noktalı ara değer). Yanında nokta olan uydu bu epokta alıcıda yok.",
            "Satellites above the horizon. Positions are for this epoch (11-point interpolation of the SP3 file if loaded). A dot marks satellites the receiver did not record at this epoch."
          ),
          sheet: M(`Uydular ${k}`, `Satellites ${k}`)
        }
      );
    if (C2.length) {
      R.p(
        M(
          `Yayın yörüngesi ile hassas yörünge arasındaki fark, navigasyon dosyasının ne kadar iyi olduğunu gösterir. SP3 uydunun kütle merkezini, yayın yörüngesi antenini verir; anten kaçıklığı karşılaştırmadan önce giderildi. Saat farkından takımın ortak kayması çıkarıldı.`,
          `The difference between broadcast and precise orbits shows how good the navigation file is. SP3 refers to the satellite's centre of mass, the broadcast orbit to its antenna; the antenna offset was removed before comparing. The common shift of each constellation was taken out of the clock difference.`
        )
      ).table(
        [
          M("Takım", "System"),
          { h: M("Uydu", "Satellites") },
          { h: M("Uçuş yönüne dik, düşey", "Radial"), u: "m" },
          { h: M("Uçuş yönünde", "Along"), u: "m" },
          { h: M("Yanal", "Cross"), u: "m" },
          { h: M("Saat", "Clock"), u: "ns" }
        ],
        [...new Set(e.sats.filter((q) => q.rac).map((q) => q.s[0]))].map((c) => {
          const L = e.sats.filter((q) => q.s[0] === c && q.rac);
          return [
            NM[c] || c,
            L.length,
            ...[0, 1, 2].map((i) => num(rms(L.map((q) => q.rac[i])), 2)),
            num(rms(L.map((q) => q.dc)), 2)
          ];
        }),
        {
          caption: M(
            "Yayın eksi hassas: karesel ortalama, bütün uydular",
            "Broadcast minus precise: root mean square over all satellites"
          ),
          sheet: M(`Yayın-hassas ${k}`, `Broadcast-precise ${k}`)
        }
      );
    }
    if (e.met) {
      R.kv([
        [M("Basınç", "Pressure"), num(e.met.P, 1, { u: "hPa" })],
        [M("Sıcaklık", "Temperature"), num(e.met.T, 1, { u: "°C" })],
        [M("Bağıl nem", "Relative humidity"), num(e.met.RH, 1, { u: "%" })],
        [
          M("Yerdeki nemden tahmin edilen su buharı", "Water vapour estimated from surface humidity"),
          num(e.pwv, 1, { u: "mm" })
        ]
      ]);
      if (e.zen)
        R.table(
          [
            M("Gecikme", "Delay"),
            { h: "Saastamoinen", u: "m" },
            { h: "Hopfield", u: "m" },
            { h: M("Fark", "Difference"), u: "mm" }
          ],
          [
            [M("Kuru, zenit", "Dry, zenith"), e.zen.zhd.saas, e.zen.zhd.hop],
            [M("Islak, zenit", "Wet, zenith"), e.zen.zwd.saas, e.zen.zwd.hop],
            [M("Toplam, zenit", "Total, zenith"), e.zen.zhd.saas + e.zen.zwd.saas, e.zen.zhd.hop + e.zen.zwd.hop],
            ...e.slant.map((s) => [M(`Toplam, ${s.el}° yükseklik açısı`, `Total at ${s.el}° elevation`), s.saas, s.hop])
          ].map((r) => [r[0], num(r[1], 4), num(r[2], 4), num((r[2] - r[1]) * 1000, 1)]),
          {
            caption: M(
              "Bu epoğun hava değerleriyle troposfer gecikmesi. Saastamoinen'in düzeltme çizelgesi 10°'ye kadar geçerlidir.",
              "Tropospheric delay with the weather of this epoch. Saastamoinen's correction table is valid down to 10°."
            ),
            sheet: M(`Troposfer ${k}`, `Troposphere ${k}`)
          }
        );
    }
  }
  const one = d.epochs[0],
    see = one.sats.filter((q) => q.el > 0 && q.seen);
  if (see.length > 3)
    R.fig(
      (t) =>
        D.skyPlot({
          compass: [t("K", "N"), t("D", "E"), t("G", "S"), t("B", "W")],
          now: see.map((q) => ({ sat: q.s, az: (q.az * 180) / Math.PI, el: (q.el * 180) / Math.PI }))
        }),
      M(
        `${hm(one.t)} anında alıcının gördüğü uydular (merkez başucu, kenar ufuk).`,
        `Satellites the receiver saw at ${hm(one.t)} (centre is the zenith, rim the horizon).`
      )
    );
  return R;
}
