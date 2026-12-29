// Geodazi interface — shell: navigation, language, theme, page switching.
import { h, T, ui, save, clear, S, listen, addFiles, asset, btn, toast, resume, tables, setTables } from "./core.js";
import { ambient, setOrbits } from "./sky.js";
import { MARK_LIVE } from "../core/mark.js";
import { SecureLink } from "../core/link.js";
import home from "./pages/home.js";
import { data } from "./pages/gnss.js";
import { project, goalPage } from "./pages/project.js";
import { findServer } from "./account.js";
import { hub, gnssnet, station, plane, traverse, level, basic } from "./pages/nets.js";
import { indoor } from "./pages/indoor.js";
import { datum, geoid } from "./pages/surface.js";
import { tropo, vapour } from "./pages/atmos.js";
import { field } from "./pages/field.js";
import { saha, nokta, sabit, gezici, live } from "./pages/saha.js";
import { theory, reports } from "./pages/docs.js";
const P = (d) =>
  `<svg viewBox="0 0 24 24" aria-hidden="true">${d
    .split("|")
    .map((p) =>
      p[0] === "o"
        ? `<circle cx="${p.slice(1).split(",")[0]}" cy="${p.split(",")[1]}" r="${p.split(",")[2]}"/>`
        : `<path d="${p}"/>`
    )
    .join("")}</svg>`;
// The menu: few places, each with its own pages as tabs. A page keeps its address (#ppp, #level …) wherever it lives.
const NAV = [
  {
    t: ["Başlangıç", "Start"],
    ic: "M4 11.500 12 4.500l8 7M6.200 10v9.500h11.600V10M10 19.500v-5h4v5",
    pages: [["home", home, "Başlangıç", "Start"]]
  },
  {
    t: ["Projem", "My project"],
    ic: "M6 4v17M6 5h11.500l-2.500 3.800 2.500 3.700H6",
    pages: [
      ["proje", project, "Proje", "Project"],
      ["data", data, "Dosya araçları", "File tools"]
    ]
  },
  {
    t: ["Saha: ölç ve paylaş", "Field: measure and share"],
    ic: "M12 11.500 7.500 21M12 11.500 16.500 21M12 11.500V21M4.800 9.500a7.200 7.200 0 0 1 14.400 0M8 9.800a4 4 0 0 1 8 0",
    flow: true,
    pages: [
      ["saha", saha, "Ölç", "Measure"],
      ["nokta", nokta, "Koordinat", "Coordinate"],
      ["sabit", sabit, "Sabit istasyon", "Base"],
      ["gezici", gezici, "Araçlar", "Machines"],
      ["live", live, "Canlı izle", "Watch live"]
    ]
  },
  {
    t: ["Görevler", "Missions"],
    ic: "M5 6.500h14V20H5zM5 10.500h14M9 4v4M15 4v4M9 15.200l2.200 2.100 4-4.200",
    pages: [["field", field, "Tarla ve uçuş planı", "Field and flight plan"]]
  },
  {
    t: ["Ağlar ve hesaplar", "Networks and tools"],
    ic: "M6.600 17.600 11 7.200M13 7.200l4.400 10.400M7.500 19h9|o12,5.400,2|o5.700,19,2|o18.300,19,2",
    hub: true,
    pages: [
      ["aglar", hub, "Ne ölçtün?", "What did you measure?"],
      ["indoor", indoor, "Kapalı alan", "Closed space"],
      ["plane", plane, "Doğrultu ve kenar", "Directions and distances"],
      ["traverse", traverse, "Poligon", "Traverse"],
      ["level", level, "Nivelman", "Levelling"],
      ["gnssnet", gnssnet, "GNSS ağı", "GNSS network"],
      ["station", station, "Çok silsile", "Several sets"],
      ["basic", basic, "Küçük hesaplar", "Small computations"],
      ["datum", datum, "Koordinat dönüşümü", "Coordinate conversion"],
      ["geoid", geoid, "Yerel geoit", "Local geoid"],
      ["vapour", vapour, "Su buharı ve yağış", "Water vapour and rain"],
      ["tropo", tropo, "Troposfer modelleri", "Troposphere models"]
    ]
  },
  {
    t: ["Raporlar ve belgeler", "Reports and documents"],
    ic: "M6.500 4h8L18 7.500V20H6.500zM14 4v4h4M9.500 12h5.500M9.500 15.500h5.500",
    pages: [
      ["reports", reports, "Raporlar", "Reports"],
      ["theory", theory, "Formüller ve doğrulama", "Formulas and validation"]
    ]
  }
];
const PAGES = Object.fromEntries(NAV.flatMap((g) => g.pages.map((p) => [p[0], { g, p }])));
// addresses of earlier versions, kept alive
PAGES.statik = PAGES.saha;
S.has = (id) => id in PAGES;
for (const [id, goal] of [
  ["ppp", "ppp"],
  ["rel", "rel"],
  ["rtk", "rtk"],
  ["epoch", "epoch"]
])
  PAGES[id] = { g: NAV[1], p: ["proje", goalPage(goal), "Proje", "Project"] };
let cur = null,
  main,
  side,
  veil;
const word = () => [
    h("img.on-dark", {
      src: asset("assets/img/geodazi-dark@2x.webp"),
      srcset: `${asset("assets/img/geodazi-dark@2x.webp")} 2x, ${asset("assets/img/geodazi-dark@3x.webp")} 3x`,
      alt: "geodazi"
    }),
    h("img.on-light", {
      src: asset("assets/img/geodazi-light@2x.webp"),
      srcset: `${asset("assets/img/geodazi-light@2x.webp")} 2x, ${asset("assets/img/geodazi-light@3x.webp")} 3x`,
      alt: "geodazi"
    })
  ],
  brand = () => {
    const a = h("a.brand", { href: "#home", "aria-label": "geodazi" });
    a.innerHTML = MARK_LIVE;
    a.append(...word());
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) a.querySelector("svg").pauseAnimations?.();
    return a;
  };
// after a click the strip closes again although the pointer still rests on it
const leave = () => {
  shut();
  side.classList.add("rest");
  document.activeElement?.blur?.();
  side.addEventListener("pointerleave", () => side.classList.remove("rest"), { once: true });
};
const shut = () => {
  side.classList.remove("open");
  veil?.remove();
  veil = null;
};
function shell() {
  const root = clear(document.getElementById("app"));
  document.documentElement.lang = ui.lang;
  document.documentElement.dataset.theme = ui.theme;
  const seg = (L, v, on, lab) =>
    h(
      "div.seg",
      { role: "group", "aria-label": lab },
      L.map(([k, t]) => h("button", { type: "button", "aria-pressed": String(k === v), onclick: () => on(k) }, t))
    );
  const flip = () => {
      ui.theme = ui.theme === "light" ? "dark" : "light";
      save("theme", ui.theme);
      shell();
    },
    say = (v) => {
      ui.lang = v;
      save("lang", v);
      shell();
    };
  side = h(
    "aside.side",
    h(
      "div.side-in",
      brand(),
      globalThis.GZ
        ? h("a.btn.sm", { href: "phone.html", style: "margin:2px 14px 12px" }, T("‹ Telefon ekranı", "‹ Phone screen"))
        : null,
      h(
        "nav.nav",
        { "aria-label": T("Bölümler", "Sections") },
        NAV.map((g) =>
          h(
            "div.grp",
            { "data-g": g.pages[0][0] },
            h("a.top", {
              href: "#" + g.pages[0][0],
              html: P(g.ic) + `<span>${T(...g.t)}</span>`,
              title: T(...g.t),
              onclick: leave
            }),
            g.pages.length > 1
              ? h(
                  "div.sub",
                  h(
                    "div",
                    g.pages.map(([id, , t, e]) => h("a", { href: "#" + id, "data-p": id, onclick: leave }, T(t, e)))
                  )
                )
              : null
          )
        )
      ),
      h(
        "div.side-foot",
        h("button.ico", {
          type: "button",
          html:
            ui.theme === "light"
              ? P("M20 14.500A8 8 0 0 1 9.500 4a8 8 0 1 0 10.500 10.500z")
              : P(
                  "o12,12,4|M12 3v2M12 19v2M3 12h2M19 12h2M5.600 5.600 7 7M17 17l1.400 1.400M18.400 5.600 17 7M7 17l-1.400 1.400"
                ),
          title: ui.theme === "light" ? T("Koyu görünüm", "Dark appearance") : T("Açık görünüm", "Light appearance"),
          "aria-label":
            ui.theme === "light" ? T("Koyu görünüm", "Dark appearance") : T("Açık görünüm", "Light appearance"),
          onclick: flip
        }),
        h(
          "div.more",
          seg(
            [
              ["tr", "TR"],
              ["en", "EN"]
            ],
            ui.lang,
            say,
            T("Dil", "Language")
          ),
          h(
            "a",
            { href: "https://diyargt94.github.io/p/2026-12-rtk-gnss/", target: "_blank", rel: "author noopener" },
            "GT94"
          ),
          h("a", { href: "https://github.com/DiyarGT94/gt94-rtk", target: "_blank", rel: "noopener" }, T("Kod", "Code"))
        )
      )
    )
  );
  main = h("main.main", { id: "main", tabindex: "-1" });
  root.append(
    h(
      "div.topbar",
      brand(),
      globalThis.GZ ? h("a.btn.sm", { href: "phone.html", style: "margin-left:auto" }, T("Telefon", "Phone")) : null,
      btn(
        T("Menü", "Menu"),
        () => {
          side.classList.add("open");
          veil = h("div.veil", { onclick: shut });
          document.body.append(veil);
          side.classList.remove("rest");
          side.querySelector("a").focus();
        },
        { sm: true }
      )
    ),
    h("div.app", side, main)
  );
  show();
}
// the last line of every page: a word of caution, and the way back to the portfolio (gt94-link.js fills the span)
const foot = () =>
  h(
    "footer.foot",
    h(
      "p",
      T(
        "Geliştirme sürümü. Resmî bir işte ya da bir aracı yönlendirirken kullanmadan önce sonucu bağımsız denetle.",
        "Development version. Check a result independently before you use it for official work or to guide a machine."
      )
    ),
    h("span", { "data-gt94": true })
  );
export function show() {
  const id = PAGES[location.hash.slice(1)] ? location.hash.slice(1) : "home",
    y = id === cur ? scrollY : 0;
  cur = id;
  const { g, p } = PAGES[id],
    mark = (a, on) => (on ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current"));
  document.title = `geodazi · ${T(p[2], p[3])}`;
  side.querySelectorAll("[data-p]").forEach((a) => mark(a, a.dataset.p === p[0]));
  side.querySelectorAll(".grp").forEach((d) => {
    d.classList.toggle("on", d.dataset.g === g.pages[0][0]);
    mark(d.firstChild, d.dataset.g === g.pages[0][0]);
  });
  const w = h(
    "div.wrap",
    g.flow
      ? null
      : g.hub
        ? id === g.pages[0][0]
          ? null
          : h("a.back", { href: "#" + g.pages[0][0] }, "‹ " + T(...g.pages[0].slice(2)))
        : g.pages.length > 1
          ? h(
              "nav.tabs",
              { "aria-label": T(...g.t) },
              g.pages.map((q) =>
                h("a", { href: "#" + q[0], "aria-current": q[0] === p[0] ? "page" : null }, T(q[2], q[3]))
              )
            )
          : null
  );
  clear(main).append(w, foot());
  try {
    p[1](w, show);
  } catch (e) {
    console.error(e);
    w.append(
      h("div.note.bad", (ui.lang === "tr" ? "Bu bölüm açılamadı: " : "This section could not be opened: ") + e.message)
    );
  }
  scrollTo(0, S.top ? 0 : y);
  S.top = false;
  if (S.jump) {
    S.jump = false;
    const L = w.querySelectorAll("section.rep"),
      r = L[L.length - 1];
    if (r) scrollTo(0, Math.max(0, r.getBoundingClientRect().top + scrollY - (innerWidth < 981 ? 66 : 14)));
  }
  globalThis.GT94Link?.();
}
addEventListener("hashchange", () => {
  show();
  main.focus({ preventScroll: true });
});
addEventListener("keydown", (e) => {
  if (e.key === "Escape") shut();
});
for (const ev of ["dragenter", "dragover"])
  addEventListener(ev, (e) => {
    if ([...(e.dataTransfer?.types || [])].includes("Files")) {
      e.preventDefault();
      document.body.classList.add("drag");
    }
  });
addEventListener("dragleave", (e) => {
  if (!e.relatedTarget) document.body.classList.remove("drag");
});
addEventListener("drop", async (e) => {
  document.body.classList.remove("drag");
  if (!e.dataTransfer?.files.length || e.defaultPrevented) return;
  e.preventDefault();
  const r = await addFiles(e.dataTransfer.files);
  if (r.length) toast({ tr: `${r.length} dosya okundu.`, en: `${r.length} files read.` });
});
listen((w) => {
  if (w === "files" || w === "helper" || w === "reports") show();
});
resume();
globalThis.claude?.hot?.snapshot?.(() => tables());
globalThis.claude?.hot?.ready?.((d) => {
  if (d && Object.keys(d).length) {
    setTables(d);
    if (main) show();
  }
});
fetch(asset("data/orbits.json"))
  .then((r) => r.json())
  .then(setOrbits)
  .catch(() => {})
  .finally(() => {
    ambient(document.querySelector(".sky"));
    shell();
    const rec = new URLSearchParams(location.search).get("olcu");
    if (rec && globalThis.GZ)
      fetch("/olcu/" + encodeURIComponent(rec))
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(rec))))
        .then((buf) => addFiles([{ name: rec, buf }]))
        .catch((e) => toast(e.message));
  });
findServer().then((ok) => ok && main && show());
globalThis.geodazi = { S, SecureLink };
