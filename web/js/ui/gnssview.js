// Geodazi interface — a receiver while it measures: sky, signal strength, history and scatter of the position. Used by the phone application and by the site.
import { h, T, S } from "./core.js";
import { skyPlot, signalBars, cloud, lineChart, toSvg } from "../core/draw.js";
const W = {
  sky: () => T("Gökyüzü", "Sky"),
  sig: () => T("Sinyal gücü (dB-Hz)", "Signal strength (dB-Hz)"),
  time: () => T("Uydu sayısı ve ortalama sinyal", "Satellites and mean signal"),
  pos: () => T("Alıcının kendi konumu", "The receiver's own position")
};
// one: show a single picture with buttons above it (phone); otherwise all four side by side
export function gnssView({ one = false, id = "gv" } = {}) {
  const box = {},
    el = h("div.gv" + (one ? ".one" : "")),
    sel = () => S.page[id] || "sky";
  const seg = h("div.seg", { role: "group" }),
    pane = {};
  for (const k in W) {
    box[k] = h("div.gv-in");
    pane[k] = h("figure.gv-" + k, one ? null : h("figcaption", W[k]()), box[k]);
  }
  const show = () => {
    seg.replaceChildren(
      ...Object.entries({
        sky: T("Gökyüzü", "Sky"),
        sig: T("Sinyal", "Signal"),
        time: T("Zaman", "Time"),
        pos: T("Konum", "Position")
      }).map(([k, t]) =>
        h(
          "button",
          {
            type: "button",
            "aria-pressed": String(k === sel()),
            onclick: () => {
              S.page[id] = k;
              show();
              last = {};
              if (cur) el.paint(cur);
            }
          },
          t
        )
      )
    );
    for (const k in pane) pane[k].hidden = k !== sel();
  };
  if (one) {
    el.append(seg);
    show();
  }
  el.append(...Object.values(pane));
  let last = {},
    cur = null;
  el.paint = (w) => {
    cur = w;
    if (!el.isConnected && !el.first) {
      el.first = true;
    }
    const now = performance.now(),
      due = (k, ms) =>
        (!one || k === sel()) && (last[k] === undefined || now - last[k] >= ms) && ((last[k] = now), true),
      L = w.now().map((q) => ({ ...q, used: q.used !== false }));
    if (due("sky", 900))
      box.sky.innerHTML = toSvg(
        skyPlot({
          w: 360,
          h: 384,
          now: L.filter((q) => q.el > 0),
          compass: T({ tr: "KDGB", en: "NESW" }).split("")
        }),
        { title: W.sky() }
      );
    if (due("sig", 900))
      box.sig.innerHTML = toSvg(signalBars({ w: one ? 380 : 560, h: one ? 300 : 300, list: L }), { title: W.sig() });
    if (due("pos", 2000)) {
      const p = w.place();
      box.pos.innerHTML =
        toSvg(cloud({ w: 340, h: 340, dots: w.P.dots, mean: p.enu, known: !!w.x }), { title: W.pos() }) +
        `<p>${
          p.ok === "wait"
            ? T("Konum toplanıyor…", "Collecting positions…")
            : w.x
              ? T(
                  `Üçgen yazılan koordinat, artı ölçülenlerin ortalaması: ${p.d.toFixed(1)} m fark.`,
                  `Triangle: the coordinate entered. Cross: mean of the measured positions, ${p.d.toFixed(1)} m apart.`
                )
              : T(
                  `Her nokta bir saniye. Saçılma doğu ${p.sd[0].toFixed(1)}, kuzey ${p.sd[1].toFixed(1)}, yükseklik ${p.sd[2].toFixed(1)} m.`,
                  `Each dot is one second. Scatter east ${p.sd[0].toFixed(1)}, north ${p.sd[1].toFixed(1)}, height ${p.sd[2].toFixed(1)} m.`
                )
        }</p>`;
    }
    if (due("time", w.n < 120 ? 2000 : 6000)) {
      const s = w.series();
      if (s.n.length > 1) {
        const x = { type: "time", label: T("GPS zamanı", "GPS time") };
        box.time.innerHTML =
          toSvg(
            lineChart({
              w: one ? 380 : 560,
              h: 150,
              x: { ...x, label: "" },
              y: { label: T("uydu", "satellites"), min: 0 },
              series: [{ name: "", c: "s3", pts: s.n }],
              legendOn: false
            }),
            { title: T("Uydu sayısı", "Satellites") }
          ) +
          toSvg(
            lineChart({
              w: one ? 380 : 560,
              h: 150,
              x,
              y: { label: "dB-Hz" },
              series: [{ name: "", c: "s1", pts: s.S }],
              legendOn: false
            }),
            { title: T("Ortalama sinyal", "Mean signal") }
          );
      } else
        box.time.innerHTML = `<p>${T("Grafik birkaç saniye sonra başlar.", "The chart starts in a few seconds.")}</p>`;
    }
  };
  return el;
}
// lines of a check with coloured dots, the same look everywhere
export const checkLines = (L) =>
  h(
    "div.needs",
    L.map((q) => h("div.need", h("i.dot." + q.ok), h("div", h("b", T(q.t)), h("span", T(q.v)), h("small", T(q.why)))))
  );
