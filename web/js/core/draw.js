// Geodazi core — every drawing is a list of simple shapes, so the same chart goes to the screen as SVG and to the report as vector PDF.
import { circlePath } from "./pdf.js";
import { fmtGps } from "./time.js";
const PI = Math.PI,
  min = Math.min,
  max = Math.max,
  abs = Math.abs,
  fin = Number.isFinite;
export const LIGHT = {
  ink: "#131c3c",
  muted: "#55618a",
  grid: "#dce2f1",
  axis: "#98a4c4",
  surface: "#ffffff",
  s1: "#2a5fd0",
  s2: "#b07a12",
  s3: "#0b8a74",
  s4: "#c2503b",
  s5: "#8450b4",
  gold: "#8a6a1f",
  good: "#0f7a4d",
  warn: "#a3680a",
  bad: "#b3402b",
  soft: "#e9eefa",
  fill: "#cfdcf7",
  r1: "#e8eefc",
  r2: "#bccff5",
  r3: "#84a6e8",
  r4: "#4a78d2",
  r5: "#173f9c"
};
export class Draw {
  constructor(w, h) {
    this.w = w;
    this.h = h;
    this.ops = [];
  }
  path(d, o = {}) {
    this.ops.push({ k: "p", d, ...o });
    return this;
  }
  line(x1, y1, x2, y2, o = {}) {
    return this.path(
      [
        ["M", x1, y1],
        ["L", x2, y2]
      ],
      { stroke: "ink", w: 1, ...o }
    );
  }
  poly(P, o = {}) {
    if (P.length < 2) return this;
    const d = P.map((p, i) => [i ? "L" : "M", p[0], p[1]]);
    if (o.close) d.push(["Z"]);
    return this.path(d, { ...(o.fill && !o.stroke ? {} : { stroke: "ink", w: 1 }), ...o });
  }
  rect(x, y, w, h, o = {}) {
    const r = min(o.r || 0, w / 2, h / 2),
      k = r * 0.4477;
    return this.path(
      r > 0.2
        ? [
            ["M", x + r, y],
            ["L", x + w - r, y],
            ["C", x + w - k, y, x + w, y + k, x + w, y + r],
            ["L", x + w, y + h - r],
            ["C", x + w, y + h - k, x + w - k, y + h, x + w - r, y + h],
            ["L", x + r, y + h],
            ["C", x + k, y + h, x, y + h - k, x, y + h - r],
            ["L", x, y + r],
            ["C", x, y + k, x + k, y, x + r, y],
            ["Z"]
          ]
        : [["M", x, y], ["L", x + w, y], ["L", x + w, y + h], ["L", x, y + h], ["Z"]],
      o
    );
  }
  dot(x, y, r, o = {}) {
    return this.path(circlePath(x, y, r), { fill: "ink", ...o });
  }
  text(t, x, y, o = {}) {
    this.ops.push({ k: "t", t: String(t), x, y, size: 11.5, color: "muted", font: "sans", ...o });
    return this;
  }
}
const f2 = (v) => (Math.round(v * 100) / 100).toString(),
  esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"),
  dStr = (d) => d.map((c) => c[0] + c.slice(1).map(f2).join(" ")).join("");
export function toSvg(D, { pal = null, id = "", title = "", full = false } = {}) {
  // pal = null keeps CSS variables, so the page theme decides
  const c = (n) => (!n ? "none" : n[0] === "#" ? n : pal ? pal[n] || LIGHT[n] || n : `var(--g-${n})`),
    b = [];
  for (const o of D.ops) {
    if (o.k === "p")
      b.push(
        `<path d="${dStr(o.d)}" fill="${c(o.fill)}"${o.stroke ? ` stroke="${c(o.stroke)}" stroke-width="${o.w ?? 1}" stroke-linecap="${o.cap === 0 ? "butt" : "round"}" stroke-linejoin="round"` : ""}${o.dash ? ` stroke-dasharray="${o.dash.join(" ")}"` : ""}${o.op !== undefined && o.op < 1 ? ` opacity="${o.op}"` : ""}/>`
      );
    else
      b.push(
        `<text x="${f2(o.x)}" y="${f2(o.y)}" font-size="${o.size}" fill="${c(o.color)}" class="t-${o.font}"${o.halo ? ` stroke="${c("surface")}" stroke-width="3.4" stroke-linejoin="round" paint-order="stroke"` : ""}${o.align === "r" ? ' text-anchor="end"' : o.align === "c" ? ' text-anchor="middle"' : ""}${o.rot ? ` transform="rotate(${o.rot} ${f2(o.x)} ${f2(o.y)})"` : ""}${full ? ` font-family="Archivo,Arial,sans-serif"${o.font === "bold" ? ' font-weight="600"' : ""}` : ""}>${esc(o.t)}</text>`
      );
  }
  return `<svg${full ? ' xmlns="http://www.w3.org/2000/svg"' : ""} viewBox="0 0 ${D.w} ${D.h}"${full ? ` width="${D.w}" height="${D.h}"` : ""}${id ? ` id="${id}"` : ""} role="img" aria-label="${esc(title)}">${full ? `<rect width="100%" height="100%" fill="${(pal || LIGHT).surface}"/>` : ""}${b.join("")}</svg>`;
}
export function toPdf(D, pdf, x, y, s, pal = LIGHT) {
  const c = (n) => (!n ? null : n[0] === "#" ? n : pal[n] || "#000000");
  for (const o of D.ops) {
    if (o.k === "p")
      pdf.path(
        o.d.map((q) => [q[0], ...q.slice(1).map((v, i) => (i % 2 ? y : x) + v * s)]),
        {
          stroke: c(o.stroke),
          fill: c(o.fill),
          w: (o.w ?? 1) * s,
          dash: o.dash ? o.dash.map((v) => v * s) : null,
          op: o.op,
          cap: o.cap ?? 1
        }
      );
    else {
      const put = (dx, dy, col) =>
        pdf.text(o.t, x + (o.x + dx) * s, y + (o.y + dy) * s, {
          font: o.font === "wide" ? "wide" : o.font === "bold" ? "bold" : o.font === "serif" ? "serif" : "sans",
          size: o.size * s,
          color: col,
          align: o.align || "l",
          rot: o.rot || 0
        });
      if (o.halo)
        for (let k = 0; k < 8; k++) put(1.1 * Math.cos((k * PI) / 4), 1.1 * Math.sin((k * PI) / 4), c("surface"));
      put(0, 0, c(o.color));
    }
  }
}
// ---- scales
export function ticks(a, b, n = 5) {
  if (!(b > a)) return [a];
  const r = (b - a) / n,
    p = 10 ** Math.floor(Math.log10(r)),
    m = r / p,
    s = (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p,
    o = [];
  for (let v = Math.ceil(a / s - 1e-9) * s; v <= b + 1e-9 * s; v += s) o.push(abs(v) < s * 1e-6 ? 0 : v);
  o.step = s;
  return o;
}
const TS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 10800, 21600, 43200, 86400, 172800, 604800];
export function timeTicks(a, b, n = 6) {
  const s = TS.find((q) => (b - a) / q <= n) || 604800 * Math.ceil((b - a) / n / 604800),
    o = [];
  for (let v = Math.ceil(a / s - 1e-9) * s; v <= b + 1e-6; v += s) o.push(v);
  o.step = s;
  return o;
}
export const dec = (s) => max(0, min(6, -Math.floor(Math.log10(s) + 1e-9)));
export const tw = (t, size) => {
  let w = 0;
  for (const c of String(t))
    w += /[il.,:;'|!\s]/.test(c) ? 0.29 : /[mwMW%@]/.test(c) ? 0.86 : /[A-ZĞÜŞİÖÇ0-9]/.test(c) ? 0.62 : 0.52;
  return w * size;
};
const range = (v, pad = 0.06) => {
  let a = Infinity,
    b = -Infinity;
  for (const q of v)
    if (fin(q)) {
      if (q < a) a = q;
      if (q > b) b = q;
    }
  if (a === Infinity) return [0, 1];
  if (a === b) {
    const d = abs(a) * 0.1 || 1;
    return [a - d, b + d];
  }
  const p = (b - a) * pad;
  return [a - p, b + p];
};
export function legend(D, items, x, y, wMax) {
  let cx = x,
    cy = y;
  for (const it of items) {
    const w = 22 + tw(it.name, 11.5) + 16;
    if (cx > x && cx + w > x + wMax) {
      cx = x;
      cy += 17;
    }
    if (it.mark === "dot") D.dot(cx + 8, cy - 4, 4, { fill: it.c });
    else if (it.mark === "box") D.rect(cx + 2, cy - 9, 12, 10, { fill: it.c, r: 2, op: it.op });
    else if (it.mark === "tri") tri(D, cx + 8, cy - 4, 5, it.c);
    else D.line(cx, cy - 4, cx + 16, cy - 4, { stroke: it.c, w: 2.4, dash: it.dash });
    D.text(it.name, cx + 22, cy, { color: "ink" });
    cx += w;
  }
  return cy;
}
export const tri = (D, x, y, r, c, o = {}) =>
  D.poly(
    [
      [x, y - r * 1.15],
      [x + r, y + r * 0.75],
      [x - r, y + r * 0.75]
    ],
    { close: true, fill: c, ...o }
  );
// ---- one x axis, one y axis, any number of lines or dots
export function lineChart({
  w = 720,
  h = 260,
  x = {},
  y = {},
  series = [],
  refs = [],
  bands = [],
  spans = [],
  legendOn = null,
  title = ""
}) {
  const D = new Draw(w, h),
    S = series.filter((s) => s.pts.length),
    show = legendOn ?? S.filter((s) => s.name).length > 1,
    time = x.type === "time";
  const X = [],
    Y = [];
  for (const s of S)
    for (const p of s.pts) {
      X.push(p[0]);
      Y.push(p[1]);
    }
  for (const b of bands)
    if (b.fit)
      for (const p of b.pts) {
        X.push(p[0]);
        Y.push(p[1], p[2]);
      }
  for (const r of refs) if (r.y !== undefined && r.fit !== false) Y.push(r.y);
  let [x0, x1] = range(X, 0),
    [y0, y1] = range(Y);
  if (x.min !== undefined) x0 = x.min;
  if (x.max !== undefined) x1 = x.max;
  if (y.min !== undefined) y0 = y.min;
  if (y.max !== undefined) y1 = y.max;
  if (y.sym) {
    const m = max(abs(y0), abs(y1));
    y0 = -m;
    y1 = m;
  }
  if (y.span && y1 - y0 < y.span) {
    const m = (y0 + y1) / 2;
    y0 = m - y.span / 2;
    y1 = m + y.span / 2;
  }
  const top = 8 + (y.label ? 16 : 0),
    bot = h - 24 - (x.label ? 14 : 0) - (show ? 20 : 0),
    ty = ticks(y0, y1, max(2, Math.round((bot - top) / 42))),
    dy = y.dec ?? dec(ty.step || 1),
    fy = y.fmt || ((v) => v.toFixed(dy).replace("-", "−")),
    L = 10 + max(...ty.map((v) => tw(fy(v), 11))),
    l = max(34, L),
    r = w - 14;
  const px = (v) => l + ((v - x0) / (x1 - x0 || 1)) * (r - l),
    py = (v) => bot - ((v - y0) / (y1 - y0 || 1)) * (bot - top);
  for (const s of spans)
    D.rect(px(max(x0, s.a)), top, max(1, px(min(x1, s.b)) - px(max(x0, s.a))), bot - top, {
      fill: s.c || "soft",
      op: s.op ?? 0.7
    });
  for (const v of ty) {
    D.line(l, py(v), r, py(v), { stroke: v === 0 && y0 < 0 ? "axis" : "grid", w: 1, cap: 0 });
    D.text(fy(v), l - 7, py(v) + 3.8, { align: "r", size: 11 });
  }
  const tx = time
    ? timeTicks(x0, x1, max(3, Math.floor((r - l) / 74)))
    : ticks(x0, x1, max(3, Math.floor((r - l) / 80)));
  const dx = x.dec ?? dec(tx.step || 1),
    days = time && x1 - x0 > 86400 * 1.05;
  tx.forEach((v, i) => {
    const t = time
      ? days && tx.step >= 86400
        ? fmtGps(v).slice(5, 10)
        : tx.step < 60
          ? fmtGps(v).slice(11, 19)
          : fmtGps(v + 0.001).slice(11, 16)
      : x.fmt
        ? x.fmt(v)
        : v.toFixed(dx).replace("-", "−");
    D.line(px(v), bot, px(v), bot + 4, { stroke: "axis", cap: 0 });
    D.text(t, px(v), bot + 16, { align: px(v) > r - 14 ? "r" : "c", size: 11 });
  });
  D.line(l, bot, r, bot, { stroke: "axis", cap: 0 });
  if (y.label) D.text(y.label, 0, 11, { color: "ink", font: "bold", size: 11.5 });
  if (x.label) D.text(x.label, r, bot + 30, { align: "r" });
  for (const b of bands) {
    const P = b.pts.filter((p) => fin(p[1]) && fin(p[2]));
    if (P.length > 1)
      D.poly(
        [
          ...P.map((p) => [px(p[0]), py(min(y1, p[2]))]),
          ...P.slice()
            .reverse()
            .map((p) => [px(p[0]), py(max(y0, p[1]))])
        ],
        { close: true, fill: b.c, op: b.op ?? 0.16 }
      );
  }
  for (const q of refs) {
    if (q.y !== undefined && q.y >= y0 && q.y <= y1) {
      D.line(l, py(q.y), r, py(q.y), { stroke: q.c || "gold", w: 1.4, dash: [5, 4], cap: 0 });
      if (q.label)
        D.text(q.label, r - 2, py(q.y) + (q.below || py(q.y) - top < 14 ? 13 : -5), {
          align: "r",
          size: 11,
          color: "ink"
        });
    }
    if (q.x !== undefined && q.x >= x0 && q.x <= x1) {
      D.line(px(q.x), top, px(q.x), bot, { stroke: q.c || "gold", w: 1.4, dash: [5, 4], cap: 0 });
      if (q.label) D.text(q.label, px(q.x) + 5, top + 11, { size: 11, color: "ink" });
    }
  }
  for (const s of S) {
    if (s.dots) {
      for (const p of s.pts)
        if (fin(p[1]) && p[1] >= y0 && p[1] <= y1)
          D.dot(px(p[0]), py(p[1]), s.r ?? 1.7, { fill: s.c, op: s.op ?? 0.75 });
      if (!s.line) continue;
    }
    let seg = [];
    const gap = s.gap ?? Infinity;
    const flush = () => {
      if (seg.length === 1) D.dot(seg[0][0], seg[0][1], 1.4, { fill: s.c });
      else if (seg.length) D.poly(seg, { stroke: s.c, w: s.w ?? 2, dash: s.dash });
      seg = [];
    };
    let last = null,
      pv = null;
    const cross = (a, b, yy) => [a[0] + ((b[0] - a[0]) * (yy - a[1])) / (b[1] - a[1]), yy];
    for (const p of s.pts) {
      if (!fin(p[1]) || (last !== null && p[0] - last > gap)) {
        flush();
        pv = null;
      }
      last = p[0];
      if (!fin(p[1])) continue;
      const q = [px(p[0]), py(p[1])],
        inn = q[1] >= top - 1 && q[1] <= bot + 1;
      if (pv) {
        const pin = pv[1] >= top - 1 && pv[1] <= bot + 1;
        if (!pin && inn) seg.push(cross(pv, q, pv[1] < top ? top : bot));
        else if (pin && !inn) {
          seg.push(cross(pv, q, q[1] < top ? top : bot));
          flush();
        } else if (!pin && !inn && pv[1] < top !== q[1] < top) {
          seg.push(cross(pv, q, pv[1] < top ? top : bot), cross(pv, q, q[1] < top ? top : bot));
          flush();
        }
      }
      if (inn) seg.push(q);
      pv = q;
    }
    flush();
  }
  if (show)
    legend(
      D,
      S.filter((s) => s.name).map((s) => ({
        name: s.name,
        c: s.c,
        mark: s.dots && !s.line ? "dot" : "line",
        dash: s.dash
      })),
      l,
      h - 6,
      r - l
    );
  D.hit = {
    type: "x",
    x0,
    x1,
    l,
    r,
    top,
    bot,
    px,
    py,
    time,
    series: S.map((s) => ({ name: s.name, c: s.c, pts: s.pts, fmt: s.fmt, dots: !!s.dots && !s.line })),
    xl: x.label || "",
    yl: y.label || "",
    lim: [x.min, x.max, y.min, y.max],
    fy: y.tip || ((v) => v.toFixed(dy + 1).replace("-", "−")),
    unit: y.unit || "",
    fx: x.tip || (time ? (v) => fmtGps(v).slice(days ? 5 : 11, 19) : (v) => v.toFixed(dx + 1))
  };
  D.title = title;
  return D;
}
// ---- horizontal scatter, both axes to the same scale
export function planScatter({
  w = 320,
  h = 320,
  sets = [],
  unit = "mm",
  labels = ["Doğu", "Kuzey"],
  rings = null,
  ell = null,
  lim = null
}) {
  const D = new Draw(w, h),
    P = sets.flatMap((s) => s.pts);
  const m = lim || max(1e-9, ...P.map((p) => max(abs(p[0]), abs(p[1])))) * 1.08,
    l = 40,
    r = w - 12,
    top = 24,
    bot = h - (sets.length > 1 ? 56 : 36),
    S = min(r - l, bot - top) / 2,
    cx = (l + r) / 2,
    cy = (top + bot) / 2,
    T = ticks(-m, m, 4),
    d = dec(T.step);
  for (const v of T) {
    const q = (v / m) * S;
    D.line(cx + q, cy - S, cx + q, cy + S, { stroke: v === 0 ? "axis" : "grid", cap: 0 }).line(
      cx - S,
      cy - q,
      cx + S,
      cy - q,
      { stroke: v === 0 ? "axis" : "grid", cap: 0 }
    );
    D.text(v.toFixed(d).replace("-", "−"), cx + q, cy + S + 14, { align: "c", size: 11 });
    D.text(v.toFixed(d).replace("-", "−"), cx - S - 6, cy - q + 4, { align: "r", size: 11 });
  }
  D.text(`${labels[1]} (${unit})`, 0, 12, { color: "ink", font: "bold" });
  D.text(`${labels[0]} (${unit})`, cx + S, cy + S + 28, { align: "r", color: "ink", font: "bold" });
  if (rings)
    for (const q of rings) D.path(circlePath(cx, cy, (q.r / m) * S), { stroke: q.c || "gold", w: 1.3, dash: [5, 4] });
  for (const s of sets)
    for (const p of s.pts) D.dot(cx + (p[0] / m) * S, cy - (p[1] / m) * S, s.r ?? 2, { fill: s.c, op: s.op ?? 0.6 });
  if (ell)
    ellipse(D, cx + ((ell.e || 0) / m) * S, cy - ((ell.n || 0) / m) * S, (ell.a / m) * S, (ell.b / m) * S, ell.th, {
      stroke: "ink",
      w: 1.6
    });
  if (sets.length > 1)
    legend(
      D,
      sets.map((s) => ({ name: s.name, c: s.c, mark: "dot" })),
      4,
      h - 6,
      w - 8
    );
  return D;
}
export function ellipse(D, x, y, a, b, az, o = {}) {
  const P = [];
  for (let i = 0; i <= 48; i++) {
    const t = (i / 48) * 2 * PI,
      u = a * Math.cos(t),
      v = b * Math.sin(t);
    P.push([x + u * Math.sin(az) + v * Math.cos(az), y - u * Math.cos(az) + v * Math.sin(az)]);
  }
  return D.poly(P, { stroke: "s4", w: 1.5, ...o });
}
// ---- sky plot: north up, zenith in the middle
export const SYSC = { G: "s1", R: "s4", E: "s3", C: "s2", J: "s5", S: "muted", I: "s5" };
export const SYSN = { G: "GPS", R: "GLONASS", E: "Galileo", C: "BeiDou", J: "QZSS", S: "SBAS", I: "NavIC" };
export function skyPlot({
  w = 360,
  h = 384,
  tracks = {},
  now = null,
  mask = null,
  labels = true,
  compass = ["K", "D", "G", "B"]
}) {
  const D = new Draw(w, h),
    sys = [...new Set(Object.keys(tracks).map((s) => s[0]))],
    cx = w / 2,
    R = min(w, h - 24) / 2 - 22,
    cy = R + 22,
    at = (az, el) => {
      const r = ((90 - el) / 90) * R;
      return [cx + r * Math.sin((az * PI) / 180), cy - r * Math.cos((az * PI) / 180)];
    };
  for (const e of [0, 30, 60]) D.path(circlePath(cx, cy, ((90 - e) / 90) * R), { stroke: e ? "grid" : "axis", w: 1 });
  if (mask) D.path(circlePath(cx, cy, ((90 - mask) / 90) * R), { stroke: "gold", w: 1.2, dash: [4, 4] });
  for (let a = 0; a < 180; a += 45) {
    const p = at(a, 0),
      q = at(a + 180, 0);
    D.line(p[0], p[1], q[0], q[1], { stroke: "grid" });
  }
  compass.forEach((t, i) => {
    const a = i * 90,
      p = at(a, -7.5);
    D.text(t, p[0], p[1] + 4, { align: "c", color: "ink", font: "bold" });
  });
  for (const e of [30, 60]) D.text(e + "°", cx + 3, cy - ((90 - e) / 90) * R - 3, { size: 10 });
  for (const s in tracks) {
    const c = SYSC[s[0]] || "muted";
    let seg = [];
    const T = tracks[s];
    for (let i = 0; i < T.length; i++) {
      const p = at(T[i][0], T[i][1]);
      if (i && Math.hypot(p[0] - seg[seg.length - 1]?.[0], p[1] - seg[seg.length - 1]?.[1]) > R * 0.22) {
        D.poly(seg, { stroke: c, w: 1.3, op: 0.75 });
        seg = [];
      }
      seg.push(p);
    }
    D.poly(seg, { stroke: c, w: 1.3, op: 0.75 });
    if (!now && seg.length && labels) {
      const p = seg[seg.length - 1];
      D.dot(p[0], p[1], 2.6, { fill: c });
    }
  }
  if (now)
    for (const q of now) {
      const p = at(q.az, q.el),
        c = SYSC[q.sat[0]] || "muted";
      D.dot(p[0], p[1], q.r || 9, { fill: c, op: q.used === false ? 0.35 : 1 });
      D.text(q.sat, p[0], p[1] + 3.4, { align: "c", size: 8.6, color: "surface", font: "bold" });
    }
  if (sys.length > 1 || (now && now.length)) {
    const L = sys.length ? sys : [...new Set(now.map((q) => q.sat[0]))];
    legend(
      D,
      L.map((s) => ({ name: SYSN[s] || s, c: SYSC[s] || "muted", mark: "dot" })),
      max(2, cx - L.reduce((q, s) => q + 38 + tw(SYSN[s] || s, 11.5), 0) / 2),
      h - 5,
      w
    );
  }
  return D;
}
// ---- satellite passes: one row per satellite
export function passes({ w = 720, sats, t0, t1, row = 13, max: lim = 60 }) {
  const L = sats.slice(0, lim),
    l = 40,
    top = 6,
    h = top + L.length * row + 26,
    D = new Draw(w, h),
    r = w - 12,
    px = (t) => l + ((t - t0) / (t1 - t0 || 1)) * (r - l);
  for (const v of timeTicks(t0, t1, Math.floor((r - l) / 74))) {
    D.line(px(v), top, px(v), h - 22, { stroke: "grid", cap: 0 });
    D.text(fmtGps(v + 0.001).slice(11, 16), px(v), h - 8, { align: px(v) > r - 14 ? "r" : "c", size: 11 });
  }
  L.forEach((s, i) => {
    const y = top + i * row + row / 2;
    D.text(s.sat, l - 8, y + 3.6, { align: "r", size: 10 });
    for (const a of s.arcs)
      D.line(px(a[0]), y, max(px(a[0]) + 0.6, px(a[1])), y, {
        stroke: SYSC[s.sat[0]] || "muted",
        w: row * 0.52,
        cap: 0,
        op: 0.9
      });
  });
  return D;
}
// ---- horizontal bars with an optional limit
export function bars({
  w = 420,
  rows,
  unit = "",
  lim = null,
  limLabel = "",
  row = 20,
  c = "s1",
  fmt = (v) => v.toFixed(1),
  label = "",
  max: mx = null
}) {
  const l = 12 + max(...rows.map((r) => tw(r.name, 11.5))),
    top = label ? 24 : 6,
    h = top + rows.length * row + (lim ? 22 : 6),
    D = new Draw(w, h),
    m = mx || max(lim ? lim * 1.12 : 0, ...rows.map((r) => abs(r.v) || 0)) || 1,
    r = w - 58;
  if (label) D.text(label, 0, 12, { color: "ink", font: "bold" });
  rows.forEach((q, i) => {
    const y = top + i * row + 3,
      b = min(1, abs(q.v) / m) * (r - l);
    D.text(q.name, l - 8, y + row / 2 + 1.5, { align: "r", color: "ink", size: 11.5 });
    D.rect(l, y, max(1.5, b), row - 7, { fill: q.c || c, r: 3 });
    D.text(fmt(q.v) + (unit ? " " + unit : ""), l + max(1.5, b) + 6, y + row / 2 + 1.5, { size: 11, color: "ink" });
  });
  D.line(l, top, l, top + rows.length * row, { stroke: "axis", cap: 0 });
  if (lim) {
    const x = l + (lim / m) * (r - l);
    D.line(x, top - 2, x, top + rows.length * row + 4, { stroke: "gold", w: 1.4, dash: [5, 4], cap: 0 });
    D.text(limLabel, x, h - 5, { align: "c", size: 11, color: "ink" });
  }
  return D;
}
// ---- network map: known points as triangles, new points as circles with their error ellipses
export function netMap({ w = 720, h = 460, points, lines = [], unit = "mm", ellScale = null, title = "", note = "" }) {
  const P = points.filter((p) => fin(p.e) && fin(p.n));
  const D = new Draw(w, h);
  if (!P.length) return D;
  let e0 = min(...P.map((p) => p.e)),
    e1 = max(...P.map((p) => p.e)),
    n0 = min(...P.map((p) => p.n)),
    n1 = max(...P.map((p) => p.n));
  const span = max(e1 - e0, n1 - n0, 1e-3);
  if (e1 - e0 < span * 0.05) {
    e0 -= span * 0.1;
    e1 += span * 0.1;
  }
  if (n1 - n0 < span * 0.05) {
    n0 -= span * 0.1;
    n1 += span * 0.1;
  }
  const pad = 46,
    s = min((w - 2 * pad) / (e1 - e0), (h - 2 * pad - 14) / (n1 - n0)),
    ox = (w - (e1 - e0) * s) / 2,
    oy = (h - 14 - (n1 - n0) * s) / 2,
    at = (p) => [ox + (p.e - e0) * s, h - 14 - oy - (p.n - n0) * s],
    by = new Map(P.map((p) => [p.name, p]));
  for (const L of lines) {
    const a = by.get(L.from),
      b = by.get(L.to);
    if (!a || !b) continue;
    const p = at(a),
      q = at(b);
    D.line(p[0], p[1], q[0], q[1], {
      stroke: L.bad ? "bad" : L.c || "s1",
      w: L.w ?? 1.5,
      dash: L.dash,
      op: L.op ?? 0.85
    });
  }
  const E = P.filter((p) => p.ell && p.ell.a > 0),
    mA = max(0, ...E.map((p) => p.ell.a)),
    k = ellScale || (mA ? 34 / mA : 0);
  for (const p of E) {
    const q = at(p);
    ellipse(D, q[0], q[1], p.ell.a * k, max(0.4, p.ell.b * k), p.ell.th);
  }
  const box = P.map((p) => {
      const q = at(p);
      return [q[0] - 9, q[1] - 9, q[0] + 9, q[1] + 9];
    }),
    hits = (b) =>
      box.reduce(
        (a, c) => a + max(0, min(b[2], c[2]) - max(b[0], c[0])) * max(0, min(b[3], c[3]) - max(b[1], c[1])),
        0
      ) + (b[0] < 0 || b[2] > w || b[1] < 0 || b[3] > h - 24 ? 1e4 : 0);
  for (const p of P) {
    const q = at(p);
    if (p.fixed) {
      tri(D, q[0], q[1], 7, "gold");
      D.path(circlePath(q[0], q[1], 11), { stroke: "gold", w: 1.2 });
    } else D.dot(q[0], q[1], 4.2, { fill: "ink" });
    const lw = tw(p.name, 12) + 2,
      best = [
        [13, -6],
        [-13 - lw, -6],
        [13, 14],
        [-13 - lw, 14],
        [-lw / 2, -14],
        [-lw / 2, 24],
        [20, 4],
        [-20 - lw, 4]
      ]
        .map((o) => [q[0] + o[0], q[1] + o[1]])
        .map((c, i) => ({ c, s: hits([c[0], c[1] - 10, c[0] + lw, c[1] + 2]) + i * 0.5 }))
        .sort((a, b) => a.s - b.s)[0].c;
    box.push([best[0], best[1] - 10, best[0] + lw, best[1] + 2]);
    D.text(p.name, best[0], best[1], { color: "ink", font: "bold", size: 12 });
  }
  const st = ticks(0, e1 - e0 || 1, 4).step || 1,
    sx = 14,
    sy = h - 14;
  D.line(sx, sy, sx + st * s, sy, { stroke: "ink", w: 1.6, cap: 0 })
    .line(sx, sy - 4, sx, sy + 4, { w: 1.6, cap: 0 })
    .line(sx + st * s, sy - 4, sx + st * s, sy + 4, { w: 1.6, cap: 0 });
  D.text(st >= 1000 ? st / 1000 + " km" : +st.toPrecision(3) + " m", sx + st * s + 8, sy + 4, { color: "ink" });
  if (k) {
    const ref = ticks(0, mA, 2).step || mA,
      X = w - 14 - ref * k;
    D.line(X, sy, w - 14, sy, { stroke: "s4", w: 1.6, cap: 0 });
    D.text(`${note} ${+(ref * (unit === "mm" ? 1000 : 1)).toPrecision(3)} ${unit}`.trim(), X - 8, sy + 4, {
      align: "r",
      color: "ink"
    });
  }
  const nx = w - 22;
  D.poly(
    [
      [nx, 14],
      [nx + 6, 34],
      [nx, 29],
      [nx - 6, 34]
    ],
    { close: true, fill: "ink" }
  );
  D.text("N", nx, 48, { align: "c", color: "ink", font: "bold" });
  D.at = at;
  D.hit = { type: "pts", pts: P.map((p) => ({ xy: at(p), p })) };
  return D;
}
// ---- surface: coloured cells, contour lines and the points it came from
export function surface({ w = 720, h = 480, grid, points = [], step = null, label = "", unit = "m", dec: dc = 3 }) {
  // grid: {e0, n0, step, nx, ny, z(row-major, NaN outside)}
  const D = new Draw(w, h),
    { e0, n0, nx, ny, z } = grid,
    g = grid.step,
    e1 = e0 + (nx - 1) * g,
    n1 = n0 + (ny - 1) * g,
    pr = 96,
    s = min((w - pr - 24) / (e1 - e0), (h - 44) / (n1 - n0)),
    ox = 12 + (w - pr - 24 - (e1 - e0) * s) / 2,
    oy = 14 + (h - 44 - (n1 - n0) * s) / 2,
    X = (e) => ox + (e - e0) * s,
    Y = (n) => oy + (n1 - n) * s;
  const V = Array.from(z).filter(fin),
    a = min(...V),
    b = max(...V),
    R = ["r1", "r2", "r3", "r4", "r5"],
    T = ticks(a, b, 7),
    st = step || T.step || 1,
    lv = (v) => R[min(4, max(0, Math.floor(((v - a) / (b - a || 1)) * 5)))];
  for (let j = 0; j < ny; j++) {
    let i = 0;
    while (i < nx) {
      const v = z[j * nx + i];
      if (!fin(v)) {
        i++;
        continue;
      }
      const c = lv(v);
      let k = i;
      while (k + 1 < nx && fin(z[j * nx + k + 1]) && lv(z[j * nx + k + 1]) === c) k++;
      D.rect(X(e0 + (i - 0.5) * g), Y(n0 + (j + 0.5) * g), (k - i + 1) * g * s + 0.4, g * s + 0.4, { fill: c });
      i = k + 1;
    }
  }
  for (let v = Math.ceil(a / st) * st; v <= b; v += st) {
    const S = contour(grid, v);
    for (const L of S) {
      D.poly(
        L.map((p) => [X(p[0]), Y(p[1])]),
        { stroke: "ink", w: 0.9, op: 0.7 }
      );
      if (L.length > 16) {
        const m = L[L.length >> 1];
        D.text(v.toFixed(dec(st)), X(m[0]), Y(m[1]) + 3, {
          size: 10,
          color: "ink",
          align: "c",
          font: "bold",
          halo: true
        });
      }
    }
  }
  for (const p of points) {
    const x = X(p.e),
      y = Y(p.n);
    if (p.kind === "test") D.rect(x - 4, y - 4, 8, 8, { fill: "s4", stroke: "surface", w: 1.4 });
    else tri(D, x, y, 6, "gold", { stroke: "surface", w: 1.2 });
    const tl = tw(p.name, 10.5) * 1.08,
      out = x + 9 + tl > w - pr + 4;
    D.text(p.name, out ? x - 9 : x + 9, y - 5, {
      color: "ink",
      font: "bold",
      size: 10.5,
      halo: true,
      align: out ? "r" : "l"
    });
  }
  const lx = w - pr + 10;
  D.text(label, lx, 22, { color: "ink", font: "bold", size: 11 });
  R.slice()
    .reverse()
    .forEach((c, i) => {
      D.rect(lx, 32 + i * 20, 16, 20, { fill: c });
      D.text((b - ((b - a) * i) / 5).toFixed(dc), lx + 22, 36 + i * 20, { size: 10.5 });
    });
  D.text(a.toFixed(dc), lx + 22, 36 + 100, { size: 10.5 });
  D.text(unit, lx, 154, { size: 10.5 });
  return D;
}
export function contour({ e0, n0, step: g, nx, ny, z }, v) {
  const S = [],
    key = (p) => p[0].toFixed(3) + "," + p[1].toFixed(3);
  for (let j = 0; j < ny - 1; j++)
    for (let i = 0; i < nx - 1; i++) {
      const q = [z[j * nx + i], z[j * nx + i + 1], z[(j + 1) * nx + i + 1], z[(j + 1) * nx + i]];
      if (!q.every(fin)) continue;
      const c = [
          [i, j],
          [i + 1, j],
          [i + 1, j + 1],
          [i, j + 1]
        ],
        P = [];
      for (let k = 0; k < 4; k++) {
        const a = q[k],
          b = q[(k + 1) % 4];
        if (a < v !== b < v) {
          const t = (v - a) / (b - a),
            A = c[k],
            B = c[(k + 1) % 4];
          P.push([e0 + (A[0] + (B[0] - A[0]) * t) * g, n0 + (A[1] + (B[1] - A[1]) * t) * g]);
        }
      }
      if (P.length === 2) S.push(P);
      else if (P.length === 4) S.push([P[0], P[1]], [P[2], P[3]]);
    }
  const M = new Map(),
    out = [],
    used = new Set();
  S.forEach((s, i) => {
    for (const p of s) {
      const k = key(p);
      (M.get(k) || M.set(k, []).get(k)).push(i);
    }
  });
  for (let i = 0; i < S.length; i++) {
    if (used.has(i)) continue;
    used.add(i);
    const L = S[i].slice();
    for (const end of [1, 0]) {
      for (;;) {
        const p = end ? L[L.length - 1] : L[0],
          n = (M.get(key(p)) || []).find((k) => !used.has(k));
        if (n === undefined) break;
        used.add(n);
        const q = key(S[n][0]) === key(p) ? S[n][1] : S[n][0];
        end ? L.push(q) : L.unshift(q);
      }
    }
    out.push(L);
  }
  return out;
}
// ---- field plan: boundary, no-go zones, passes, turns
export function fieldMap({
  w = 720,
  h = 480,
  field,
  zones = [],
  legs = [],
  photos = null,
  start = true,
  extra = null
}) {
  const D = new Draw(w, h),
    P = [...field, ...zones.flat(), ...(extra || [])];
  if (P.length < 2) return D;
  const e0 = min(...P.map((p) => p.e)),
    e1 = max(...P.map((p) => p.e)),
    n0 = min(...P.map((p) => p.n)),
    n1 = max(...P.map((p) => p.n)),
    s = min((w - 56) / max(1e-6, e1 - e0), (h - 70) / max(1e-6, n1 - n0)),
    ox = (w - (e1 - e0) * s) / 2,
    oy = (h - 24 - (n1 - n0) * s) / 2,
    at = (p) => [ox + (p.e - e0) * s, h - 24 - oy - (p.n - n0) * s];
  D.at = at;
  D.inv = (x, y) => ({ e: e0 + (x - ox) / s, n: n0 + (h - 24 - oy - y) / s });
  if (field.length > 2) D.poly(field.map(at), { close: true, fill: "soft", stroke: "ink", w: 1.8 });
  for (const L of legs) if (L.type !== "work") D.poly(L.pts.map(at), { stroke: "s2", w: 1, dash: [4, 3], op: 0.9 });
  for (const L of legs) if (L.type === "work") D.poly(L.pts.map(at), { stroke: "s1", w: 1.7 });
  for (const z of zones) D.poly(z.map(at), { close: true, fill: "s4", stroke: "s4", op: 0.55 });
  if (photos)
    for (const p of photos) {
      const q = at(p);
      D.dot(q[0], q[1], 1.3, { fill: "s3" });
    }
  if (start && legs.length) {
    const a = at(legs[0].pts[0]),
      L = legs[legs.length - 1].pts,
      b = at(L[L.length - 1]);
    D.dot(a[0], a[1], 5, { fill: "good", stroke: "surface", w: 1.5 });
    D.rect(b[0] - 4.5, b[1] - 4.5, 9, 9, { fill: "ink", stroke: "surface", w: 1.5 });
  }
  const st = ticks(0, e1 - e0, 4).step || 1;
  D.line(14, h - 12, 14 + st * s, h - 12, { stroke: "ink", w: 1.6, cap: 0 })
    .line(14, h - 16, 14, h - 8, { w: 1.6, cap: 0 })
    .line(14 + st * s, h - 16, 14 + st * s, h - 8, { w: 1.6, cap: 0 });
  D.text(st >= 1000 ? st / 1000 + " km" : +st.toPrecision(3) + " m", 22 + st * s, h - 8, { color: "ink" });
  D.poly(
    [
      [w - 18, 12],
      [w - 12, 32],
      [w - 18, 27],
      [w - 24, 32]
    ],
    { close: true, fill: "ink" }
  );
  D.text("N", w - 18, 45, { align: "c", color: "ink", font: "bold" });
  return D;
}
// ---- signal strength of every satellite as a column, grouped by system
export function signalBars({ w = 520, h = 250, list, lo = 15, hi = 55 }) {
  const D = new Draw(w, h),
    l = 26,
    r = w - 4,
    top = 10,
    bot = h - 38,
    Y = (v) => bot - ((max(lo, min(hi, v)) - lo) / (hi - lo)) * (bot - top),
    G = "GREJCIS",
    L = list
      .filter((q) => q.S > 0)
      .sort((a, b) => G.indexOf(a.sat[0]) - G.indexOf(b.sat[0]) || (a.sat < b.sat ? -1 : 1)),
    sys = [...new Set(L.map((q) => q.sat[0]))],
    gap = 9,
    cw = L.length ? min(26, (r - l - gap * max(0, sys.length - 1)) / L.length) : 20;
  for (const v of [20, 30, 40, 50]) {
    D.line(l, Y(v), r, Y(v), { stroke: "grid", cap: 0 });
    D.text(v, l - 6, Y(v) + 3.6, { align: "r", size: 10 });
  }
  let x = l + 2,
    p = null;
  for (const q of L) {
    if (p && p !== q.sat[0]) x += gap;
    if (p !== q.sat[0]) {
      const n = L.filter((z) => z.sat[0] === q.sat[0]).length,
        t = SYSN[q.sat[0]] || q.sat[0];
      D.text(tw(t, 10.5) < n * cw + 6 ? t : q.sat[0], x + (n * cw) / 2, h - 6, {
        align: "c",
        size: 10.5,
        color: "ink"
      });
    }
    p = q.sat[0];
    const c = SYSC[p] || "muted",
      b = min(3, cw * 0.14);
    D.rect(x + b, Y(q.S), cw - 2 * b, max(1, bot - Y(q.S)), {
      fill: c,
      op: q.used === false ? 0.32 : 1,
      r: min(4, cw * 0.2)
    });
    if (cw > 9.5) D.text(q.sat.slice(1), x + cw / 2, bot + 12.5, { align: "c", size: min(10, cw * 0.62) });
    x += cw;
  }
  if (!L.length) D.text("–", w / 2, h / 2, { align: "c" });
  return D;
}
// ---- where the receiver itself thinks it is, second by second, around the point it should be on
export function cloud({ w = 300, h = 300, dots, mean = null, known = true, unit = "m" }) {
  const D = new Draw(w, h),
    cx = w / 2,
    cy = h / 2,
    R = min(w, h) / 2 - 20,
    far = dots.map((d) => Math.hypot(d[0], d[1])).sort((a, b) => a - b),
    lim = far.length ? max(1, far[Math.floor(far.length * 0.98)] * 1.15) : 5,
    S = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000].find((v) => v >= lim) || 5000,
    k = R / S;
  for (const q of [0.5, 1]) {
    D.path(circlePath(cx, cy, R * q), { stroke: "grid", w: 1 });
    D.text(`${+(S * q).toFixed(1)} ${unit}`, cx + 4, cy - R * q - 3, { size: 10 });
  }
  D.line(cx - R, cy, cx + R, cy, { stroke: "grid", cap: 0 });
  D.line(cx, cy - R, cx, cy + R, { stroke: "grid", cap: 0 });
  const n = dots.length;
  dots.forEach((d, i) => {
    const r = Math.hypot(d[0], d[1]);
    if (r <= S * 1.02) D.dot(cx + d[0] * k, cy - d[1] * k, 1.7, { fill: "s1", op: 0.25 + (0.6 * (i + 1)) / n });
  });
  if (mean) {
    const x = cx + mean[0] * k,
      y = cy - mean[1] * k;
    D.line(x - 8, y, x + 8, y, { stroke: "ink", w: 2 });
    D.line(x, y - 8, x, y + 8, { stroke: "ink", w: 2 });
  }
  if (known) tri(D, cx, cy, 6.5, "gold");
  return D;
}
