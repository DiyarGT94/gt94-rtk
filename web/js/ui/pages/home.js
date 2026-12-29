// Start page: the scene, the three parts of the work, and the projects kept in this browser.
import { h, T, S, asset, btn } from "../core.js";
import { hero } from "../hero.js";
import { exampleProject, projectList, proj } from "./project.js";
const P = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`,
  PARTS = () => [
    {
      id: "saha",
      ic: '<path d="M12 11.5 7.5 21M12 11.5 16.500 21M12 11.500V21M4.800 9.500a7.200 7.200 0 0 1 14.400 0M8 9.800a4 4 0 0 1 8 0"/>',
      t: T("Ölç ve paylaş", "Measure and share"),
      d: T(
        "Telefonla ya da jeodezik alıcıyla statik kayıt al, sabit istasyon kur, araçları şifreli ağda birbirine bağla.",
        "Log with a phone or a geodetic receiver, set up a base, connect the machines in a sealed network."
      ),
      L: [
        ["saha", T("Statik kayıt ve sabit istasyon", "Static log and base")],
        ["live", T("Canlı harita", "Live map")]
      ]
    },
    {
      id: "proje",
      ic: '<path d="M6 4v17M6 5h11.500l-2.500 3.800 2.500 3.700H6"/>',
      t: T("Hesapla", "Compute"),
      d: T(
        "Dosyanı bırak; yörünge, saat, troposfer ve anten kendiliğinden eşleşsin. Koordinatı, denetimi ve raporu adım adım al.",
        "Drop your file; orbits, clocks, troposphere and antenna are matched by themselves. Get coordinate, checks and report step by step."
      ),
      L: [
        ["proje", T("Uydu ölçüsü: nokta, baz, RTK", "Satellites: point, baseline, RTK")],
        ["aglar", T("Total station, nivelman, kapalı alan", "Total station, levelling, closed space")]
      ]
    },
    {
      id: "gorev",
      ic: '<path d="M5 6.500h14V20H5zM5 10.500h14M9 4v4M15 4v4M9 15.200l2.200 2.100 4-4.200"/>',
      t: T("Kullan", "Use"),
      d: T(
        "Tarlayı hatlara böl, traktöre ve drone'a görev ver, çalışma saatlerini ve hava sınırlarını belirle.",
        "Divide the field into lines, give the tractor and the drone their missions, set hours and weather limits."
      ),
      L: [
        ["field", T("Tarla ve uçuş planı", "Field and flight plan")],
        ["gorev", T("Otonom görev takvimi", "Schedule of autonomous missions")]
      ]
    }
  ];
export default function home(root, redraw) {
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
            "Alıcıdan koordinata, koordinattan tarladaki traktöre. Kendi GNSS çözümün, kendi ağın.",
            "From receiver to coordinate, from coordinate to the tractor in the field. Your own GNSS solution, your own network."
          )
        ),
        h(
          "div.bar",
          { style: "margin-top:20px" },
          btn(T("Projeye başla", "Start a project"), () => (location.hash = "proje"), { go: true }),
          btn(T("Örnek günle dene", "Try the example day"), exampleProject)
        )
      ),
      cap
    );
  root.append(top);
  hero(top, cap);
  root.append(
    h(
      "div.parts",
      PARTS().map((q) =>
        h(
          "section.panel.part",
          h("i", { html: P(q.ic) }),
          h("h2", q.t),
          h("p", q.d),
          h(
            "div.links",
            q.L.filter(([id]) => S.has(id)).map(([id, t]) => h("a", { href: "#" + id }, t))
          )
        )
      )
    ),
    projectList(redraw)
  );
  void proj;
}
