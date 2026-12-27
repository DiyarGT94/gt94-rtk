// Start page: the scene, then one question that leads to the right tool.
import { h, T, asset, btn, S, loadExample, addFiles, pick } from "../core.js";
import { hero } from "../hero.js";
export default function home(root) {
  const cap = h("div.cap"),
    top = h(
      "section.hero",
      h(
        "div.hero-in",
        h(
          "h1",
          { style: "margin:0" },
          h("img.word", { src: asset("assets/img/geodazi-dark-hero.webp"), alt: "geodazi", width: 1500, height: 302 })
        ),
        h(
          "p",
          T(
            "Alıcıdan koordinata, koordinattan ağa. Kendi GNSS çözümün, kendi dengelemen.",
            "From receiver to coordinate, from coordinate to network. Your own GNSS solution, your own adjustment."
          )
        ),
        h(
          "div.bar",
          { style: "margin-top:20px" },
          btn(
            T("Ölçü dosyası seç", "Choose observation files"),
            () =>
              pick(async (f) => {
                await addFiles(f);
                location.hash = "data";
              }),
            { go: true }
          ),
          btn(T("Örnek günle dene", "Try the example day"), () => {
            loadExample();
            location.hash = "ppp";
          })
        )
      ),
      cap
    );
  root.append(top);
  hero(top, cap);
  const Q = [
    [
      "ppp",
      T("Tek alıcım var, noktanın koordinatını istiyorum", "I have one receiver and want the point's coordinate"),
      T(
        "En az 1–2 saat, çift frekans. Sonuç CSRS-PPP ve AUSPOS ile aynı türdendir.",
        "At least 1–2 hours, dual frequency. The same kind of result as CSRS-PPP and AUSPOS."
      )
    ],
    [
      "rel",
      T(
        "İki alıcım var: biri sabit, öteki yeni noktada ya da traktörde",
        "I have two receivers: one fixed, one on a new point or a tractor"
      ),
      T(
        "Çift farkla baz vektörü ya da epok epok RTK izi.",
        "Double-difference baseline, or an RTK track epoch by epoch."
      )
    ],
    [
      "gnssnet",
      T("Birkaç bazım var, hepsini tek ağda dengeleyeceğim", "I have several baselines to adjust as one network"),
      T(
        "Bilinen noktalara bağlar, kaba hatayı bulur, hata elipslerini çizer.",
        "Ties to known points, finds gross errors, draws error ellipses."
      )
    ],
    [
      "indoor",
      T("Uydu görmeyen bir yerde koordinat lazım", "I need coordinates where satellites cannot be seen"),
      T(
        "Kapıdan içeri taşı: total station, teodolit, metre ya da pusulayla.",
        "Carry them in through the door: with a total station, theodolite, tape or compass."
      )
    ],
    [
      "plane",
      T("Total station ile ölçtüğüm bir ağ var", "I have a network measured with a total station"),
      T(
        "Doğrultu ve kenar ağı, poligon ya da istasyon dengelemesi.",
        "Direction and distance network, traverse or station adjustment."
      )
    ],
    [
      "level",
      T("Nivelman yaptım ya da geoit yüksekliği gerekiyor", "I levelled, or I need geoid heights"),
      T(
        "Düşey ağ dengelemesi ve kendi yerel geoit yüzeyin.",
        "Vertical network adjustment and your own local geoid surface."
      )
    ],
    [
      "datum",
      T("Koordinatı başka datuma ya da dilime çevireceğim", "I need to convert a coordinate to another datum or zone"),
      T(
        "ITRF, TUREF, ED50, TM, UTM; ortak noktayla Helmert.",
        "ITRF, TUREF, ED50, TM, UTM; Helmert with common points."
      )
    ],
    [
      "vapour",
      T("Atmosferi ve yağış olasılığını merak ediyorum", "I am curious about the atmosphere and the chance of rain"),
      T(
        "GNSS gecikmesinden su buharı, basınçla birlikte yağış göstergesi.",
        "Water vapour from the GNSS delay, and with pressure a rain indicator."
      )
    ],
    [
      "live",
      T("Telefonlarım, traktör ve istasyon birbirine bağlansın", "Connect my phones, the tractor and the base"),
      T(
        "Şifreli kapalı ağ, canlı konum, tarla ve uçuş planı.",
        "Encrypted closed network, live position, field and flight plan."
      )
    ]
  ];
  root.append(
    h("h2.q", T("Elinde ne var, neyi bulmak istiyorsun?", "What do you have, and what do you want to find?")),
    h(
      "div.opts",
      Q.map(([id, t, d]) => h("a.opt", { href: "#" + id }, h("b", t), h("span", d)))
    )
  );
  if (S.points.length)
    root.append(
      h("h2.q", T("Son bulduğun noktalar", "Your latest points")),
      h(
        "section.panel.rep",
        h(
          "div.scroll",
          h(
            "table",
            h(
              "thead",
              h(
                "tr",
                [T("Nokta", "Point"), T("Kaynak", "Source"), "X (m)", "Y (m)", "Z (m)", T("Çerçeve", "Frame")].map(
                  (t, i) => h(`th${i > 1 && i < 5 ? ".n" : ""}`, t)
                )
              )
            ),
            h(
              "tbody",
              S.points.slice(0, 8).map((p) =>
                h(
                  "tr",
                  h("td", p.name),
                  h("td", T(p.src)),
                  p.x.map((v) => h("td.n", v.toFixed(4))),
                  h("td", p.frame || "")
                )
              )
            )
          )
        )
      )
    );
}
