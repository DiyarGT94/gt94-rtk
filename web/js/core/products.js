// Geodazi core — which files a day needs, what they are called and where they are (addresses checked on 26 December 2026).
import { weekOf, dowOf, doyOf, gps2cal, DAY, unixToGps } from "./time.js";
import { M } from "./msg.js";
const p2 = (n, k = 2) => String(n).padStart(k, "0"),
  BKG = "https://igs.bkg.bund.de/root_ftp/",
  AIUB = "https://www.aiub.unibe.ch/download/",
  CD = "https://cddis.nasa.gov/archive/gnss/";
export function dayInfo(t) {
  const c = gps2cal(t),
    w = weekOf(t),
    doy = doyOf(c.y, c.mo, c.d);
  return {
    y: c.y,
    m: c.mo,
    d: c.d,
    doy,
    week: w,
    dow: dowOf(t),
    yddd: `${c.y}${p2(doy, 3)}`,
    yy: p2(c.y % 100),
    wk: p2(w, 4)
  };
}
// now: GPS seconds; the best product class that should already exist for the day
export function productPlan(t, { station = null, now = unixToGps(Date.now()), met = true } = {}) {
  const d = dayInfo(t),
    age = (now - Math.floor(t / DAY) * DAY) / DAY,
    id = `${d.yddd}0000`,
    out = [],
    add = (kind, name, urls, why, extra = {}) => out.push({ kind, name, urls, why, ...extra }),
    long = d.week >= 2238;
  const cls = age > 21 ? "fin" : age > 1.75 ? "rap" : "ult";
  if (station) {
    const s4 = station.slice(0, 4).toUpperCase(),
      full = station.length >= 9 ? station.toUpperCase() : null,
      n = full ? `${full}_R_${id}_01D_30S_MO.crx.gz` : `${s4.toLowerCase()}${p2(d.doy, 3)}0.${d.yy}d.gz`;
    add(
      "obs",
      n,
      [
        `${BKG}IGS/obs/${d.y}/${p2(d.doy, 3)}/${n}`,
        `${BKG}EUREF/obs/${d.y}/${p2(d.doy, 3)}/${n}`,
        `${CD}data/daily/${d.y}/${p2(d.doy, 3)}/${d.yy}d/${n}`
      ],
      M(`${s4} istasyonunun 30 saniyelik gözlemi`, `30-second observations of station ${s4}`)
    );
    if (met && full) {
      const m = `${full}_R_${id}_01D_30S_MM.rnx.gz`;
      add(
        "met",
        m,
        [`${BKG}IGS/obs/${d.y}/${p2(d.doy, 3)}/${m}`, `${CD}data/daily/${d.y}/${p2(d.doy, 3)}/${d.yy}m/${m}`],
        M(
          "Aynı istasyonun basınç, sıcaklık ve nemi (su buharı için)",
          "Pressure, temperature and humidity of the same station (for water vapour)"
        ),
        { optional: true }
      );
    }
  }
  const nav = `BRDC00WRD_S_${id}_01D_MN.rnx.gz`;
  add(
    "nav",
    nav,
    [
      `${BKG}IGS/BRDC/${d.y}/${p2(d.doy, 3)}/${nav}`,
      `${BKG}IGS/BRDC/${d.y}/${p2(d.doy, 3)}/BRDC00WRD_R_${id}_01D_MN.rnx.gz`,
      `${CD}data/daily/${d.y}/${p2(d.doy, 3)}/${d.yy}p/BRDC00IGS_R_${id}_01D_MN.rnx.gz`
    ],
    M("Bütün takımların yayın yörüngesi", "Broadcast orbits of all constellations")
  );
  if (long) {
    if (cls === "fin") {
      const b = `COD0MGXFIN_${id}`;
      add(
        "sp3",
        `${b}_01D_05M_ORB.SP3.gz`,
        [
          `${AIUB}CODE_MGEX/CODE/${d.y}/${b}_01D_05M_ORB.SP3.gz`,
          `${CD}products/${d.wk}/${b}_01D_05M_ORB.SP3.gz`,
          `${BKG}IGS/products/${d.wk}/IGS0OPSFIN_${id}_01D_15M_ORB.SP3.gz`
        ],
        M(
          "Kesin yörünge: GPS, GLONASS, Galileo, BeiDou, QZSS (CODE)",
          "Final orbits: GPS, GLONASS, Galileo, BeiDou, QZSS (CODE)"
        )
      );
      add(
        "clk",
        `${b}_01D_30S_CLK.CLK.gz`,
        [
          `${AIUB}CODE_MGEX/CODE/${d.y}/${b}_01D_30S_CLK.CLK.gz`,
          `${CD}products/${d.wk}/${b}_01D_30S_CLK.CLK.gz`,
          `${BKG}IGS/products/${d.wk}/IGS0OPSFIN_${id}_01D_30S_CLK.CLK.gz`
        ],
        M("Aynı çözümün 30 saniyelik uydu saatleri", "30-second satellite clocks of the same solution")
      );
      add(
        "erp",
        `${b}_01D_12H_ERP.ERP.gz`,
        [`${AIUB}CODE_MGEX/CODE/${d.y}/${b}_01D_12H_ERP.ERP.gz`, `${CD}products/${d.wk}/${b}_01D_12H_ERP.ERP.gz`],
        M("Dünya dönme parametreleri (kutup gelgiti için)", "Earth rotation parameters (for the pole tide)"),
        { optional: true }
      );
      add(
        "ionex",
        `COD0OPSFIN_${id}_01D_01H_GIM.INX.gz`,
        [`${AIUB}CODE/${d.y}/COD0OPSFIN_${id}_01D_01H_GIM.INX.gz`],
        M("İyonosfer haritası (yalnız tek frekans için)", "Ionosphere map (single frequency only)"),
        { optional: true }
      );
    } else if (cls === "rap") {
      const b = `COD0OPSRAP_${id}`;
      add(
        "sp3",
        `${b}_01D_05M_ORB.SP3`,
        [`${AIUB}CODE/${b}_01D_05M_ORB.SP3`, `${BKG}IGS/products/${d.wk}/IGS0OPSRAP_${id}_01D_15M_ORB.SP3.gz`],
        M(
          "Hızlı yörünge (kesin ürün yaklaşık üç hafta sonra çıkar)",
          "Rapid orbits (the final product appears after about three weeks)"
        )
      );
      add(
        "clk",
        `${b}_01D_30S_CLK.CLK`,
        [`${AIUB}CODE/${b}_01D_30S_CLK.CLK`, `${BKG}IGS/products/${d.wk}/IGS0OPSRAP_${id}_01D_05M_CLK.CLK.gz`],
        M("Hızlı uydu saatleri", "Rapid satellite clocks")
      );
      add(
        "erp",
        `IGS0OPSRAP_${id}_01D_01D_ERP.ERP.gz`,
        [`${BKG}IGS/products/${d.wk}/IGS0OPSRAP_${id}_01D_01D_ERP.ERP.gz`],
        M("Dünya dönme parametreleri", "Earth rotation parameters"),
        { optional: true }
      );
      add(
        "ionex",
        `${b}_01D_01H_GIM.INX.gz`,
        [`${AIUB}CODE/${b}_01D_01H_GIM.INX.gz`],
        M("İyonosfer haritası", "Ionosphere map"),
        { optional: true }
      );
    } else {
      const u = now - 4 * 3600,
        k = Math.floor(u / 21600) * 21600,
        q = dayInfo(k),
        hh = p2(Math.round((k % DAY) / 3600)),
        n = `IGS0OPSULT_${q.yddd}${hh}00_02D_15M_ORB.SP3.gz`;
      add(
        "sp3",
        n,
        [`${BKG}IGS/products/${q.wk}/${n}`, `${AIUB}CODE/COD0OPSULT.SP3`],
        M("Çok hızlı yörünge (yarısı ölçülmüş, yarısı kestirim)", "Ultra-rapid orbits (half observed, half predicted)")
      );
    }
  } else {
    const w = d.wk,
      s = `${w}${d.dow}`;
    add(
      "sp3",
      `igs${s}.sp3.Z`,
      [`${CD}products/${w}/igs${s}.sp3.Z`, `${BKG}IGS/products/${w}/igs${s}.sp3.Z`],
      M("IGS kesin yörünge (eski adlandırma, GPS)", "IGS final orbits (old file names, GPS)")
    );
    add(
      "clk",
      `igs${s}.clk_30s.Z`,
      [`${CD}products/${w}/igs${s}.clk_30s.Z`, `${BKG}IGS/products/${w}/igs${s}.clk_30s.Z`],
      M("IGS 30 saniyelik saatler", "IGS 30-second clocks")
    );
  }
  return {
    ...d,
    cls,
    age,
    files: out,
    note:
      cls === "fin"
        ? M("Kesin ürünler hazır.", "Final products are available.")
        : cls === "rap"
          ? M(
              "Bu gün için şimdilik hızlı ürün var. Üç hafta sonra kesin ürünle bir kez daha hesapla.",
              "Only rapid products exist for this day. Compute again with the final products in three weeks."
            )
          : M(
              "Gün henüz yeni: çok hızlı ürün kullanılır. Ertesi gün hızlı ürün çıkar.",
              "The day is very recent: ultra-rapid orbits are used. Rapid products appear the next day."
            )
  };
}
export const login = (url) => url.startsWith(CD); // CDDIS needs a free Earthdata account; the others are open
// Permanent stations around the first projects: free reference stations for a static phone or receiver session
export const STATIONS = [
  {
    id: "ISTA00TUR",
    name: "İstanbul, İTÜ Ayazağa",
    lat: 41.1044,
    lon: 29.0193,
    x: [4208830.0301, 2334850.5092, 4171267.4109],
    v: [-0.01758, 0.01499, 0.01035],
    frame: "ITRF2020",
    epoch: 2020
  },
  { id: "ANKR00TUR", name: "Ankara", lat: 39.8875, lon: 32.7583 },
  { id: "IZMI00TUR", name: "İzmir", lat: 38.3948, lon: 27.0818 },
  { id: "TUBI00TUR", name: "Gebze, TÜBİTAK", lat: 40.7867, lon: 29.4507 },
  { id: "MERS00TUR", name: "Mersin, Erdemli", lat: 36.5664, lon: 34.2561 }
];
