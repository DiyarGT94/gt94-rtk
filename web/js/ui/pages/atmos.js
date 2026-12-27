// Atmosphere pages: textbook troposphere models side by side, and water vapour with a rain indicator.
import {
  h,
  T,
  S,
  st,
  head,
  step,
  panel,
  btn,
  field,
  form,
  options,
  reportView,
  note,
  errNote,
  byKind,
  fileBox,
  run,
  link,
  clear
} from "../core.js";
import { M } from "../../core/msg.js";
import { Report, num } from "../../core/report.js";
import { compareModels, standardAtm } from "../../core/tropo.js";
import { lineChart } from "../../core/draw.js";
import { pwvReport } from "../../core/reports-gnss.js";
import { cal2gps, fmtGps } from "../../core/time.js";
const D2 = Math.PI / 180;
export function tropo(root, redraw) {
  const p = st("tropo", () => ({ P: 1007, T: 13.3, RH: 73, lat: 41.1044, lon: 29.0193, h: 147, el: 30, auto: false }));
  root.append(
    head(
      T("Troposfer modelleri", "Troposphere models"),
      T(
        "Sinyalin havada ne kadar geciktiğini Saastamoinen ve Hopfield modelleriyle hesapla, birbiriyle karşılaştır.",
        "Compute how much the air delays the signal with the Saastamoinen and Hopfield models, and compare them."
      )
    )
  );
  const go = () => {
    const m = p.auto ? standardAtm(p.h) : { P: p.P, T: p.T, RH: p.RH },
      s = {
        lat: p.lat * D2,
        lon: p.lon * D2,
        h: p.h,
        t: cal2gps(new Date().getFullYear(), new Date().getMonth() + 1, 15)
      };
    if (![m.P, m.T, m.RH, s.lat, s.h, p.el].every(Number.isFinite) || m.P < 300 || m.P > 1100 || p.el < 3 || p.el > 90)
      throw {
        msg: M(
          "Değerleri kontrol et: basınç 300–1100 hPa, yükseklik açısı 3–90° arasında olmalı.",
          "Check the values: pressure 300–1100 hPa, elevation angle 3–90°."
        )
      };
    const at = (el) => compareModels(m, el * D2, s),
      q = at(p.el),
      R = new Report({
        kind: "tropo",
        title: M("Troposfer gecikmesi", "Tropospheric delay"),
        subtitle: M("Saastamoinen, Hopfield ve düzeltilmiş Hopfield", "Saastamoinen, Hopfield and modified Hopfield"),
        meta: [
          [M("Basınç", "Pressure"), num(m.P, 1, { u: "hPa" })],
          [M("Sıcaklık", "Temperature"), num(m.T, 1, { u: "°C" })],
          [M("Bağıl nem", "Relative humidity"), num(m.RH, 0, { u: "%" })],
          [M("Enlem / yükseklik", "Latitude / height"), `${p.lat.toFixed(4)}° / ${p.h} m`]
        ]
      });
    R.h(M(`Yükseklik açısı ${p.el}°`, `Elevation angle ${p.el}°`))
      .table(
        [
          M("Model", "Model"),
          { h: M("Gecikme", "Delay"), u: "m" },
          { h: M("Saastamoinen'den fark", "Difference to Saastamoinen"), u: "mm" }
        ],
        [
          ["Saastamoinen", num(q.saas, 4), num(0, 1)],
          ["Hopfield", num(q.hop, 4), num((q.hop - q.saas) * 1000, 1)],
          [M("Düzeltilmiş Hopfield", "Modified Hopfield"), num(q.hopMod, 4), num((q.hopMod - q.saas) * 1000, 1)],
          [
            M("GMF ile izdüşüm (hassas çözümde kullanılan)", "GMF mapping (used in the precise solution)"),
            num(q.gmf, 4),
            num((q.gmf - q.saas) * 1000, 1)
          ]
        ]
      )
      .kv([
        [M("Kuru zenit gecikmesi, Saastamoinen", "Dry zenith delay, Saastamoinen"), num(q.zhd.saas, 4, { u: "m" })],
        [M("Kuru zenit gecikmesi, Hopfield", "Dry zenith delay, Hopfield"), num(q.zhd.hop, 4, { u: "m" })],
        [M("Islak zenit gecikmesi, Saastamoinen", "Wet zenith delay, Saastamoinen"), num(q.zwd.saas, 4, { u: "m" })],
        [M("Islak zenit gecikmesi, Hopfield", "Wet zenith delay, Hopfield"), num(q.zwd.hop, 4, { u: "m" })]
      ]);
    const E = [90, 80, 70, 60, 50, 40, 30, 25, 20, 15, 10, 7, 5],
      X = Array.from({ length: 87 }, (_, i) => 4 + i),
      V = X.map((e) => [e, at(e)]);
    R.h(M("Yükseklik açısına göre", "By elevation angle"))
      .table(
        [
          { h: M("Yükseklik", "Elevation"), u: "°" },
          { h: "Saastamoinen", u: "m" },
          { h: "Hopfield", u: "m" },
          { h: M("Düz. Hopfield", "Mod. Hopfield"), u: "m" },
          { h: "GMF", u: "m" }
        ],
        E.map((e) => {
          const c = at(e);
          return [num(e, 0), num(c.saas, 3), num(c.hop, 3), num(c.hopMod, 3), num(c.gmf, 3)];
        })
      )
      .fig(
        (t) =>
          lineChart({
            h: 260,
            x: { label: t("Yükseklik açısı (°)", "Elevation angle (°)"), min: 0, max: 90 },
            y: { label: t("Gecikme (m)", "Delay (m)"), min: 0, unit: "m" },
            series: [{ name: "Saastamoinen", c: "s1", pts: V.map(([e, c]) => [e, c.saas]) }]
          }),
        M(
          "Ufka yaklaştıkça sinyal havada daha uzun yol alır; 5° yükseklikte gecikme başucundakinin on katıdır.",
          "Near the horizon the signal travels longer through the air; at 5° the delay is ten times that at the zenith."
        )
      )
      .fig(
        (t) =>
          lineChart({
            h: 230,
            x: { label: t("Yükseklik açısı (°)", "Elevation angle (°)"), min: 0, max: 90 },
            y: { label: t("GMF'den fark (mm)", "Difference to GMF (mm)"), unit: "mm" },
            series: [
              {
                name: "Saastamoinen",
                c: "s1",
                pts: V.filter((v) => v[0] >= 7).map(([e, c]) => [e, (c.saas - c.gmf) * 1000])
              },
              {
                name: "Hopfield",
                c: "s2",
                pts: V.filter((v) => v[0] >= 7).map(([e, c]) => [e, (c.hop - c.gmf) * 1000])
              },
              {
                name: t("Düzeltilmiş Hopfield", "Modified Hopfield"),
                c: "s3",
                pts: V.filter((v) => v[0] >= 7).map(([e, c]) => [e, (c.hopMod - c.gmf) * 1000])
              }
            ]
          }),
        M(
          "Modellerin birbirinden farkı. 20° üstünde birkaç santimetreyi geçmez; alçak uydularda büyür.",
          "How the models differ. Above 20° they agree to a few centimetres; for low satellites the difference grows."
        )
      );
    R.h(M("Formüller", "Formulas"))
      .f(
        "T = 0.002277/cos z · [P + (1255/(T+273.15) + 0.05)·e − B·tan²z] + δR",
        M(
          "Saastamoinen. z başucu açısı, e su buharı basıncı (hPa), B ve δR yükseklik için çizelgeden alınan düzeltmeler.",
          "Saastamoinen. z zenith angle, e water vapour pressure (hPa), B and δR corrections tabulated by height."
        )
      )
      .f(
        "T = K_d / sin√(E² + 6.25) + K_w / sin√(E² + 2.25) ,   K = 10⁻⁶/5 · N·h",
        M(
          "Hopfield. N kırılma indisi, h_d = 40136 + 148.72·T(°C) m, h_w = 11000 m, E derece.",
          "Hopfield. N refractivity, h_d = 40136 + 148.72·T(°C) m, h_w = 11000 m, E in degrees."
        )
      )
      .p(
        M(
          "Bu modeller yer ölçülerinden bütün hava sütununu tahmin eder. Kuru kısım milimetre doğrulukta çıkar; ıslak kısım yer neminden tahmin edildiği için birkaç santimetre yanılabilir. Bu yüzden hassas çözümde ıslak kısım ölçülerden bilinmeyen olarak kestirilir.",
          "These models estimate the whole air column from surface values. The dry part is good to millimetres; the wet part is guessed from surface humidity and may err by centimetres. That is why the precise solution estimates the wet part from the observations."
        )
      );
    return R;
  };
  const met = byKind("met")[0];
  root.append(
    panel(
      T("Hava ve konum", "Weather and position"),
      form(
        field({
          type: "check",
          label: T(
            "Hava değerini bilmiyorum, standart atmosfer kullan",
            "I do not know the weather, use the standard atmosphere"
          ),
          value: p.auto,
          on: (v) => {
            p.auto = v;
            redraw();
          }
        })
      ),
      form(
        p.auto
          ? null
          : [
              field({ label: T("Basınç", "Pressure"), unit: "hPa", type: "num", value: p.P, on: (v) => (p.P = v) }),
              field({ label: T("Sıcaklık", "Temperature"), unit: "°C", type: "num", value: p.T, on: (v) => (p.T = v) }),
              field({
                label: T("Bağıl nem", "Relative humidity"),
                unit: "%",
                type: "num",
                value: p.RH,
                on: (v) => (p.RH = v)
              })
            ],
        field({ label: T("Enlem", "Latitude"), unit: "°", type: "num", value: p.lat, on: (v) => (p.lat = v) }),
        field({ label: T("Yükseklik", "Height"), unit: "m", type: "num", value: p.h, on: (v) => (p.h = v) }),
        field({
          label: T("Uydunun yükseklik açısı", "Elevation angle of the satellite"),
          unit: "°",
          type: "num",
          value: p.el,
          on: (v) => (p.el = v)
        })
      ),
      met
        ? h(
            "p.mut",
            { style: "margin-top:10px;font-size:14.5px" },
            T(
              "Yüklü hava dosyan var; gerçek ölçülerle su buharını “Su buharı ve yağış” bölümünde görebilirsin.",
              "You have a weather file loaded; see the water vapour from real data under “Water vapour and rain”."
            )
          )
        : null,
      h(
        "div.bar",
        btn(
          T("Hesapla", "Compute"),
          () => {
            p.err = null;
            try {
              p.out = go();
              S.jump = true;
            } catch (e) {
              p.err = e;
              p.out = null;
            }
            redraw();
          },
          { go: true }
        )
      )
    )
  );
  if (p.err) root.append(errNote(p.err));
  if (p.out) root.append(reportView(p.out));
}
export function vapour(root, redraw) {
  const p = st("vapour", () => ({ src: "ppp" })),
    P = S.page.ppp?.out?.r,
    tro = byKind("tro")[0],
    met = byKind("met")[0];
  if (p.src === "ppp" && !P?.pwv && tro && met) p.src = "tro";
  root.append(
    head(
      T("Su buharı ve yağış", "Water vapour and rain"),
      T(
        "GNSS alıcısı aynı zamanda bir hava algılayıcısıdır: sinyalin gecikmesinden üstündeki su buharı bulunur, basınçla birlikte birkaç saatlik yağış göstergesi verir.",
        "A GNSS receiver is also a weather sensor: the delay of the signal gives the water vapour above it, and with the pressure an indicator of rain for the next hours."
      )
    )
  );
  const box = h("div");
  const make = async () => {
    p.err = null;
    try {
      let L,
        name,
        H = 100;
      if (p.src === "ppp") {
        if (!P?.pwv)
          throw {
            msg: M(
              "Önce “Statik nokta” bölümünde bu günün çözümünü yap; hava ölçüsü (MET) dosyası da yüklü olsun.",
              "First solve the day under “Static point”, with the weather (MET) file loaded."
            )
          };
        L = P.pwv;
        name = P.marker;
        H = P.place.H;
      } else {
        const o = byKind("obs")[0];
        L = (await run("vapour", { lat: 41.1044, h: 147.2 })).pwv;
        name = o?.marker || "ISTA";
        H = 110;
      }
      if (!L || L.length < 6)
        throw {
          msg: M(
            "Hava ölçüsü ile gecikme serisi aynı saatleri kapsamıyor.",
            "The weather record and the delay series do not cover the same hours."
          )
        };
      const rain = await run("rain");
      p.out = pwvReport(L, { name, H, rain: rain?.ep });
      p.last = L[L.length - 1];
      S.jump = true;
    } catch (e) {
      p.err = e;
      p.out = null;
    }
    redraw();
  };
  root.append(
    step(
      1,
      T("Gecikme serisi nereden gelsin?", "Where does the delay series come from?"),
      T(
        "Su buharı için iki şey gerekir: zenit gecikmesi ve alıcının yanındaki basınç, sıcaklık.",
        "Water vapour needs two things: the zenith delay, and pressure and temperature next to the receiver."
      ),
      [
        options(
          [
            [
              "ppp",
              T("Kendi PPP çözümümden", "From my own PPP solution"),
              P?.pwv
                ? T(`${P.marker}, ${fmtGps(P.t0).slice(0, 10)}`, `${P.marker}, ${fmtGps(P.t0).slice(0, 10)}`)
                : T("Henüz çözüm yok.", "No solution yet.")
            ],
            [
              "tro",
              T(".tro dosyasından (CSRS-PPP, IGS)", "From a .tro file (CSRS-PPP, IGS)"),
              tro ? tro.name : T("Dosya yüklenmedi.", "No file loaded.")
            ]
          ],
          p.src,
          (v) => {
            p.src = v;
            redraw();
          }
        ),
        !met || (p.src === "tro" && !tro)
          ? h("div", { style: "margin-top:14px" }, fileBox({ kinds: ["met", "tro"] }))
          : null,
        !P && p.src === "ppp"
          ? h("div.bar", link(T("Statik nokta bölümüne git", "Go to Static point"), "#ppp", { btn: true, sm: true }))
          : null
      ],
      { done: !!(p.src === "ppp" ? P?.pwv : tro && met) }
    ),
    step(
      2,
      T("Hesapla", "Compute"),
      null,
      [btn(T("Su buharını hesapla", "Compute the water vapour"), make, { go: true })],
      { done: !!p.out }
    )
  );
  if (p.err) root.append(errNote(p.err));
  if (p.out) root.append(reportView(p.out));
  root.append(
    panel(
      T("Şu an için sayısal tahminle karşılaştır", "Compare with a numerical forecast for now"),
      h(
        "p",
        T(
          "Düğmeye basınca bir noktanın saatlik tahmini Open-Meteo'dan alınır (ücretsiz, anahtarsız). Yalnız aşağıdaki enlem ve boylam gönderilir.",
          "The button fetches the hourly forecast of a point from Open-Meteo (free, no key). Only the latitude and longitude below are sent."
        )
      ),
      form(
        field({ label: T("Enlem", "Latitude"), type: "num", unit: "°", value: p.la ?? 41.1044, on: (v) => (p.la = v) }),
        field({
          label: T("Boylam", "Longitude"),
          type: "num",
          unit: "°",
          value: p.lo ?? 29.0193,
          on: (v) => (p.lo = v)
        })
      ),
      h(
        "div.bar",
        btn(T("Tahmini getir", "Fetch the forecast"), async (e) => {
          e.currentTarget.disabled = true;
          clear(box);
          try {
            const r = await fetch(
                `https://api.open-meteo.com/v1/forecast?latitude=${(p.la ?? 41.1044).toFixed(3)}&longitude=${(p.lo ?? 29.0193).toFixed(3)}&hourly=precipitation_probability,precipitation,surface_pressure,temperature_2m,relative_humidity_2m&forecast_days=2&timezone=GMT`
              ),
              j = await r.json(),
              H = j.hourly,
              t = H.time.map((s) => {
                const m = s
                  .match(/(\d+)-(\d+)-(\d+)T(\d+)/)
                  .slice(1)
                  .map(Number);
                return cal2gps(m[0], m[1], m[2], m[3]) + 18;
              }),
              R = new Report({
                kind: "fc",
                title: M("Sayısal hava tahmini", "Numerical weather forecast"),
                subtitle: M("Open-Meteo, saatlik", "Open-Meteo, hourly")
              });
            R.fig(
              (q) =>
                lineChart({
                  h: 210,
                  x: { type: "time", label: "UTC" },
                  y: { label: q("Yağış olasılığı (%)", "Chance of precipitation (%)"), min: 0, max: 100 },
                  series: [{ name: "", c: "s3", pts: t.map((x, i) => [x, H.precipitation_probability[i]]) }],
                  legendOn: false
                }),
              M("Gelecek iki gün.", "The next two days.")
            ).fig(
              (q) =>
                lineChart({
                  h: 190,
                  x: { type: "time", label: "UTC" },
                  y: { label: q("Yer basıncı (hPa)", "Surface pressure (hPa)") },
                  series: [{ name: "", c: "s1", pts: t.map((x, i) => [x, H.surface_pressure[i]]) }],
                  legendOn: false
                }),
              M("Basınç.", "Pressure.")
            );
            box.append(reportView(R, { keep: false }));
          } catch (er) {
            box.append(
              note(
                "warn",
                M(
                  "Tahmin alınamadı. Claude içindeki önizleme dış sitelere bağlanamaz; sayfayı kendi adresinde ya da Mac yardımcısıyla açınca çalışır.",
                  "The forecast could not be fetched. The preview inside Claude cannot reach other sites; it works when the page is opened at its own address or with the Mac helper."
                )
              )
            );
          }
          e.target.disabled = false;
        })
      ),
      box
    )
  );
}
