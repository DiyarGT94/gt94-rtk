// Geodazi core — one report description, four outputs: on the page, as a single HTML file, as PDF and as XLSX. All in Turkish or English.
import { Pdf, PDF_FONTS, circlePath } from "./pdf.js";
import { toSvg, toPdf, LIGHT } from "./draw.js";
import { writeXlsx } from "./xlsx.js";
import { MARK, MARK_CORE } from "./mark.js";
import { M } from "./msg.js";
export const tr = (m, L) =>
  m === null || m === undefined ? "" : typeof m === "object" && "tr" in m ? (m[L] ?? m.tr) : String(m);
export const num = (v, d = 4, x = {}) => ({ v, d, ...x });
export const cellText = (c, L) => {
  if (c === null || c === undefined) return "";
  if (typeof c === "number") return Number.isFinite(c) ? String(c) : "–";
  if (typeof c === "object" && "v" in c) {
    if (typeof c.v === "number") {
      if (!Number.isFinite(c.v)) return "–";
      const s = c.d === undefined ? String(c.v) : c.v.toFixed(c.d);
      return (/^-0\.?0*$/.test(s) ? s.slice(1) : s) + (c.u ? " " + c.u : "");
    }
    return tr(c.v, L);
  }
  return tr(c, L);
};
export class Report {
  constructor(o) {
    Object.assign(this, { title: "", subtitle: "", kind: "", meta: [], blocks: [], date: Date.now() }, o);
  }
  h(text, level = 1) {
    this.blocks.push({ t: "h", text, level });
    return this;
  }
  p(text) {
    this.blocks.push({ t: "p", text });
    return this;
  }
  note(kind, text) {
    this.blocks.push({ t: "note", kind, text });
    return this;
  }
  f(text, where = null) {
    this.blocks.push({ t: "f", text, where });
    return this;
  }
  kv(rows, caption = null) {
    this.blocks.push({ t: "kv", rows: rows.filter(Boolean), caption });
    return this;
  }
  table(cols, rows, o = {}) {
    this.blocks.push({
      t: "table",
      cols: cols.map((c) => (typeof c === "object" && "h" in c ? c : { h: c })),
      rows,
      ...o
    });
    return this;
  }
  fig(draw, caption) {
    if (draw) this.blocks.push({ t: "fig", draw, caption });
    return this;
  }
  add(r) {
    this.blocks.push(...r.blocks);
    return this;
  }
  brk() {
    this.blocks.push({ t: "brk" });
    return this;
  }
  // two charts side by side: [draw, caption], [draw, caption]
  pair(a, b) {
    this.blocks.push({ t: "pair", figs: [a, b].map(([draw, caption]) => ({ t: "fig", draw, caption })) });
    return this;
  }
  // from here on: the detailed pages, folded on the screen, a new page in the PDF
  deep(text) {
    this.blocks.push({ t: "deep", text });
    return this;
  }
}
export const figsOf = (R) => R.blocks.flatMap((b) => (b.t === "fig" ? [b] : b.t === "pair" ? b.figs : []));
export const drawOf = (b, L) =>
  typeof b.draw === "function" ? ((b.cache ||= {})[L] ||= b.draw((a, e) => (L === "tr" ? a : e))) : b.draw;
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"),
  isNum = (c) => typeof c === "number" || (c && typeof c === "object" && typeof c.v === "number"),
  right = (c, col) => (col.a ? col.a === "r" : isNum(c));
export function bodyHtml(R, L, { pal = null, figs = true, full = false } = {}) {
  const T = (m) => esc(tr(m, L)),
    cell = (c, col, tag = "td") => {
      const o = c && typeof c === "object" ? c : {},
        x = cellText(c, L),
        long = !right(c, col) && x.length > 34;
      return `<${tag} class="${right(c, col) ? "n" : long ? "w" : ""}${o.c ? " c-" + o.c : ""}${o.b ? " b" : ""}">${esc(x)}</${tag}>`;
    };
  const one = (b) =>
    `<figure class="fig" style="--mw:${Math.round(drawOf(b, L).w * 1.35)}px">${toSvg(drawOf(b, L), { pal, full, title: tr(b.caption, L) })}${b.caption ? `<figcaption>${T(b.caption)}</figcaption>` : ""}</figure>`;
  let open = false;
  const body = R.blocks
    .map((b) => {
      if (b.t === "deep") {
        const end = open ? "</details>" : "";
        open = true;
        return `${end}<details class="deep"><summary>${T(b.text)}</summary>`;
      }
      if (b.t === "pair") return figs ? `<div class="pair">${b.figs.map(one).join("")}</div>` : "";
      if (b.t === "h") return `<h${b.level + 1}>${T(b.text)}</h${b.level + 1}>`;
      if (b.t === "p") return `<p>${T(b.text)}</p>`;
      if (b.t === "f")
        return `<div class="formula"><span>${T(b.text)}</span>${b.where ? `<small>${T(b.where)}</small>` : ""}</div>`;
      if (b.t === "note") return `<div class="note ${b.kind}">${T(b.text)}</div>`;
      if (b.t === "kv")
        return `<dl class="kv">${b.rows.map((r) => `<div><dt>${T(r[0])}</dt><dd>${esc(cellText(r[1], L))}${r[2] ? `<small>${T(r[2])}</small>` : ""}</dd></div>`).join("")}</dl>`;
      if (b.t === "table") {
        const al = b.cols.map((c, j) => (c.a ? c.a === "r" : b.rows.some((r) => isNum(r[j]))));
        return `<figure class="tab">${b.caption ? `<figcaption>${T(b.caption)}</figcaption>` : ""}<div class="scroll"><table><thead><tr>${b.cols.map((c, j) => `<th class="${al[j] ? "n" : ""}${(tr(c.h, L) + (c.u ? tr(c.u, L) : "")).length > 17 ? " w" : ""}">${T(c.h)}${c.u ? ` <small>${T(c.u)}</small>` : ""}</th>`).join("")}</tr></thead><tbody>${b.rows.map((r) => `<tr>${b.cols.map((c, j) => cell(r[j], { a: al[j] ? "r" : "l" })).join("")}</tr>`).join("")}</tbody></table></div>${b.note ? `<small>${T(b.note)}</small>` : ""}</figure>`;
      }
      if (b.t === "fig") return figs ? one(b) : "";
      return "";
    })
    .join("\n");
  return body + (open ? "</details>" : "");
}
const day = (ms, L) =>
  new Date(ms).toLocaleString(L === "tr" ? "tr-TR" : "en-GB", { dateStyle: "long", timeStyle: "short" });
export const htmlFile = (R, L) => `<!DOCTYPE html>
<html lang="${L}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(tr(R.title, L))} · geodazi</title><style>
body{margin:0;background:#eef2fb;color:#131c3c;font:16px/1.55 "Source Serif 4",Georgia,serif}main{max-width:900px;margin:0 auto;background:#fff;padding:48px clamp(20px,6vw,64px) 64px}header{display:flex;gap:14px;align-items:center;color:#1b3a94;font:600 20px Archivo,Arial,sans-serif;border-bottom:2px solid #1b3a94;padding-bottom:14px}header svg{width:42px;height:42px}h1,h2,h3,h4{font-family:Archivo,Arial,sans-serif;font-stretch:115%;line-height:1.2;margin:1.6em 0 .5em}h1{font-size:30px;margin-top:1em}h2{font-size:21px;color:#1b3a94}h3{font-size:17px}table{border-collapse:collapse;width:100%;font:13px/1.35 Archivo,Arial,sans-serif;font-variant-numeric:tabular-nums}th,td{padding:6px 9px;border-bottom:1px solid #dce2f1;text-align:left;white-space:nowrap}th{border-bottom:1.5px solid #131c3c;vertical-align:bottom}.n{text-align:right}.b{font-weight:650}.c-bad{color:#a3331f;font-weight:600}.c-ok{color:#0f7a4d}.scroll{overflow-x:auto}figure{margin:1.4em 0}figcaption{font:600 13px Archivo,Arial,sans-serif;margin:.4em 0}small{color:#55618a;font-weight:400}.kv{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:0 28px;margin:1em 0;font-family:Archivo,Arial,sans-serif}.kv div{border-bottom:1px solid #dce2f1;padding:7px 0}.kv dt{font-size:12.5px;color:#55618a}.kv dd{margin:0;font-size:15px;font-variant-numeric:tabular-nums}.kv small{display:block}.note{border-left:4px solid #2a5fd0;background:#eef2fb;padding:10px 14px;margin:1em 0}.note.ok{border-color:#0f7a4d;background:#e8f5ee}.note.warn{border-color:#b07a12;background:#fbf4e3}.note.bad{border-color:#b3402b;background:#fbece8}.formula{font-size:18px;margin:1em 0;padding-left:16px;border-left:2px solid #d6b978}.formula small{display:block;font-size:14px}.pair{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr));gap:0 24px;align-items:start}.deep>summary{font:600 17px Archivo,Arial,sans-serif;color:#1b3a94;cursor:pointer;margin:1.6em 0 .6em}svg{max-width:100%;height:auto}.meta{color:#55618a;font:14px Archivo,Arial,sans-serif}@media print{body{background:#fff}main{padding:0}}
</style></head><body><main><header>${MARK}<span>geodazi</span></header><h1>${esc(tr(R.title, L))}</h1><p class="meta">${esc(tr(R.subtitle, L))}</p>${
  R.meta.length
    ? `<dl class="kv">${R.meta
        .filter(Boolean)
        .map((m) => `<div><dt>${esc(tr(m[0], L))}</dt><dd>${esc(cellText(m[1], L))}</dd></div>`)
        .join("")}</dl>`
    : ""
}
${bodyHtml(R, L, { pal: LIGHT })}<p class="meta">${esc(tr(M("Hazırlandı", "Prepared"), L))}: ${day(R.date, L)}</p></main></body></html>`;
export function xlsxFile(R, L) {
  const T = (m) => tr(m, L),
    first = { name: T(M("Özet", "Summary")), rows: [[{ v: T(R.title), t: 1 }], [T(R.subtitle)], []] };
  for (const m of R.meta.filter(Boolean))
    first.rows.push([
      T(m[0]),
      typeof m[1] === "object" && m[1] && "v" in m[1] && typeof m[1].v === "number"
        ? { v: m[1].v, d: m[1].d }
        : cellText(m[1], L)
    ]);
  const sheets = [first];
  let head = "";
  for (const b of R.blocks) {
    if (b.t === "h") head = T(b.text);
    if (b.t === "kv") {
      first.rows.push([], [{ v: head, b: 1 }]);
      for (const r of b.rows)
        first.rows.push([
          T(r[0]),
          isNum(r[1]) && typeof r[1] === "object" ? { v: r[1].v, d: r[1].d } : isNum(r[1]) ? r[1] : cellText(r[1], L),
          r[2] ? T(r[2]) : null
        ]);
    }
    if (b.t === "note" || b.t === "p") first.rows.push([T(b.text)]);
    if (b.t === "table")
      sheets.push({
        name: T(b.sheet || b.caption || head),
        freeze: 1,
        rows: [
          b.cols.map((c) => ({ v: T(c.h) + (c.u ? ` (${T(c.u)})` : ""), h: 1 })),
          ...b.rows.map((r) =>
            b.cols.map((_, j) => {
              const c = r[j];
              return c === null || c === undefined
                ? null
                : isNum(c)
                  ? typeof c === "object"
                    ? { v: c.v, d: c.d, b: c.b, ...(c.f ? { f: c.f } : {}) }
                    : c
                  : cellText(c, L);
            })
          )
        ]
      });
  }
  first.widths = [44, 24, 40];
  /* every curve of the report: its numbers on a sheet of their own, with a native chart beside them */
  let g = 0;
  for (const b of figsOf(R)) {
    const D = drawOf(b, L),
      H = D?.hit;
    if (H?.type !== "x" || !H.series.some((q) => q.pts.length > 3)) continue;
    const Q = H.series.slice(0, 8),
      many = Q.some(
        (q) => new Set(q.pts.map((p) => p[0])).size < q.pts.length
      ) /* several points at one x: a line each */,
      m = Q.map((q) => new Map(q.pts.map((p) => [p[0], p[1]]))),
      N = (
        many
          ? Q.flatMap((q, j) => q.pts.map((p) => [p[0], ...Q.map((_, k) => (k === j ? p[1] : undefined))]))
          : [...new Set(Q.flatMap((q) => q.pts.map((p) => p[0])))].map((x) => [x, ...m.map((q) => q.get(x))])
      )
        .sort((p, q) => p[0] - q[0])
        .slice(0, 12000),
      X = N.map((p) => p[0]),
      cap = T(b.caption),
      yl = T(b.sheet) || H.yl || T(M("Grafik", "Chart")),
      xl = H.time ? T(M("GPS zamanı", "GPS time")) : H.xl || "x",
      at = Q.length + 2,
      top = 3;
    g++;
    sheets.push({
      name: `${g} ${yl.replace(/\s*\([^)]*\)\s*$/, "")}`,
      freeze: top,
      widths: [H.time ? 21 : 14, ...Q.map((q) => Math.max(12, Math.min(28, (q.name || yl).length + 2))), 3],
      rows: [
        [{ v: yl, t: 1 }],
        [cap],
        [{ v: xl, h: 1 }, ...Q.map((q) => ({ v: q.name || yl, h: 1 }))],
        ...N.map(([x, ...v]) => [
          H.time ? { v: x / 86400 + 29226, nf: "yyyy-mm-dd hh:mm:ss" } : { v: x, d: 4 },
          ...v.map((q) => (q === undefined || !Number.isFinite(q) ? null : { v: q, d: 4 }))
        ])
      ],
      charts: [
        {
          title: yl,
          x: {
            col: 0,
            title: xl,
            nf: H.time ? (X[X.length - 1] - X[0] > 172800 ? "dd.mm hh:mm" : "hh:mm") : "General",
            ...(H.time ? clock(X[0] / 86400 + 29226, X[X.length - 1] / 86400 + 29226) : round(H.lim[0], H.lim[1]))
          },
          y: { title: yl, ...round(H.lim[2], H.lim[3]) },
          series: Q.map((q, i) => ({ col: i + 1, name: q.name || yl, c: LIGHT[q.c], dots: q.dots })),
          r0: top + 1,
          r1: top + X.length,
          at: [at, 3],
          size: [820, 400]
        }
      ]
    });
  }
  return writeXlsx(sheets, { title: T(R.title) });
}
// limits and steps of a chart axis that fall on round numbers
function round(a, b) {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return { min: a, max: b };
  const q = (b - a) / 6 || 1,
    p = 10 ** Math.floor(Math.log10(q)),
    unit = [1, 2, 5, 10].map((k) => k * p).find((k) => k >= q * 0.999);
  return {
    min: +(Math.floor(a / unit + 1e-9) * unit).toPrecision(10),
    max: +(Math.ceil(b / unit - 1e-9) * unit).toPrecision(10),
    unit
  };
}
function clock(a, b) {
  const unit =
    [1 / 1440, 1 / 288, 1 / 144, 1 / 96, 1 / 48, 1 / 24, 1 / 12, 1 / 8, 1 / 4, 1 / 2, 1, 2, 7].find(
      (u) => (b - a) / u <= 9
    ) || 30;
  return { min: Math.floor(a / unit + 1e-6) * unit, max: Math.ceil(b / unit - 1e-6) * unit, unit };
}
// ---- PDF
const markOps = MARK_CORE.match(/class="ring" d="([^"]+)"/)[1]
  .trim()
  .split(/(?=[MLZ])/)
  .map((s) => {
    const v = s
      .slice(1)
      .trim()
      .split(/[\s,]+/)
      .filter(Boolean)
      .map(Number);
    return [s[0], ...v];
  });
export function pdfMark(P, x, y, s, c = "#1b3a94") {
  const k = s / 64,
    t = (o) => o.map((q) => [q[0], ...q.slice(1).map((v, i) => (i % 2 ? y : x) + v * k)]);
  P.path(t(markOps), { stroke: c, w: 2.3 * k });
  P.path(circlePath(x + 32 * k, y + 32.8 * k, 10.6 * k), { stroke: c, w: 1.9 * k });
  P.path(t([["M", 32, 25.2], ["L", 38.58, 36.6], ["L", 25.42, 36.6], ["Z"]]), { stroke: c, w: 2.1 * k });
  P.path(circlePath(x + 32 * k, y + 32.8 * k, 1.75 * k), { fill: c });
}
export async function pdfFile(R, L, fonts, { author = "" } = {}) {
  const T = (m) => tr(m, L),
    P = new Pdf(fonts, { title: T(R.title), author, subject: T(R.subtitle), lang: L }),
    W = 595.28,
    H = 841.89,
    x0 = 56,
    x1 = W - 56,
    w = x1 - x0,
    bot = H - 58,
    ink = "#131c3c",
    mut = "#55618a",
    grn = "#1b3a94";
  let y = 0;
  const page = (first) => {
      P.page();
      pdfMark(P, x0 - 2, 26, 24);
      P.text("geodazi", x0 + 28, 42, { font: "wide", size: 12, color: grn });
      if (!first) P.text(T(R.title), x1, 42, { font: "sans", size: 8.5, color: mut, align: "r" });
      P.line(x0, 56, x1, 56, { stroke: grn, w: first ? 1.4 : 0.6 });
      y = 80;
    },
    need = (h) => {
      if (y + h > bot) {
        page(false);
        return true;
      }
      return false;
    };
  const wrap = (t, font, size, width) => {
    const out = [];
    for (const par of String(t).split("\n")) {
      let line = "",
        lw = 0;
      const sp = P.width(" ", font, size);
      for (const word of par.split(" ")) {
        let q = word,
          ww = P.width(q, font, size);
        while (ww > width) {
          let k = q.length - 1;
          while (k > 1 && P.width(q.slice(0, k), font, size) > width) k--;
          if (line) {
            out.push(line);
            line = "";
            lw = 0;
          }
          out.push(q.slice(0, k));
          q = q.slice(k);
          ww = P.width(q, font, size);
        }
        if (line && lw + sp + ww > width) {
          out.push(line);
          line = q;
          lw = ww;
        } else {
          lw += (line ? sp : 0) + ww;
          line = line ? line + " " + q : q;
        }
      }
      out.push(line);
    }
    return out;
  };
  const para = (t, { font = "serif", size = 10.4, lead = 14.6, color = ink, x = x0, width = w } = {}) => {
    for (const l of wrap(t, font, size, width)) {
      need(lead);
      P.text(l, x, y + size * 0.82, { font, size, color });
      y += lead;
    }
  };
  page(true);
  y = 84;
  for (const l of wrap(T(R.title), "wide", 19, w)) {
    P.text(l, x0, y + 14, { font: "wide", size: 19, color: ink });
    y += 24;
  }
  if (T(R.subtitle)) {
    y += 2;
    para(T(R.subtitle), { font: "sans", size: 10, lead: 14, color: mut });
  }
  y += 8;
  const kv = (rows) => {
    const cw = (w - 24) / 2;
    for (let i = 0; i < rows.length; i += 2) {
      const two = [rows[i], rows[i + 1]].map((r) =>
          r
            ? {
                k: wrap(T(r[0]), "sans", 8, cw),
                v: wrap(cellText(r[1], L), "sans", 10, cw),
                n: r[2] ? wrap(T(r[2]), "sans", 8, cw) : []
              }
            : null
        ),
        hh = Math.max(...two.map((q) => (q ? q.k.length * 10.5 + q.v.length * 13 + q.n.length * 10.5 + 7 : 0)));
      need(hh);
      two.forEach((q, j) => {
        if (!q) return;
        let yy = y;
        const x = x0 + j * (cw + 24);
        for (const l of q.k) {
          P.text(l, x, yy + 7.5, { size: 8, color: mut });
          yy += 10.5;
        }
        for (const l of q.v) {
          P.text(l, x, yy + 9, { size: 10, color: ink });
          yy += 13;
        }
        for (const l of q.n) {
          P.text(l, x, yy + 7.5, { size: 8, color: mut });
          yy += 10.5;
        }
        P.line(x, y + hh - 3, x + cw, y + hh - 3, { stroke: "#dce2f1", w: 0.6 });
      });
      y += hh;
    }
    y += 6;
  };
  if (R.meta.filter(Boolean).length) kv(R.meta.filter(Boolean));
  const room = (b) => {
    if (!b) return 0;
    if (b.t === "fig") {
      const D = drawOf(b, L);
      return D.h * Math.min(w / D.w, 0.72, (bot - 90) / D.h) + 58;
    }
    if (b.t === "pair")
      return Math.max(...b.figs.map((q) => drawOf(q, L).h * Math.min((w - 18) / 2 / drawOf(q, L).w, 0.72))) + 56;
    return b.t === "table" ? 96 : b.t === "note" ? 50 : 44;
  };
  for (let ib = 0; ib < R.blocks.length; ib++) {
    const b = R.blocks[ib];
    if (b.t === "brk" || b.t === "deep") page(false);
    else if (b.t === "pair") {
      const G = 18,
        cw = (w - G) / 2,
        Q = b.figs.map((q) => {
          const D = drawOf(q, L),
            s = Math.min(cw / D.w, 0.72);
          return { D, s, cap: q.caption ? wrap(T(q.caption), "sans", 8.4, cw) : [] };
        }),
        fh = Math.max(...Q.map((q) => q.D.h * q.s)),
        ch = Math.max(...Q.map((q) => q.cap.length)) * 11.2;
      y += 4;
      need(fh + ch + 10);
      Q.forEach((q, i) => {
        const x = x0 + i * (cw + G);
        toPdf(q.D, P, x + (cw - q.D.w * q.s) / 2, y, q.s);
        q.cap.forEach((l, k) => P.text(l, x, y + fh + 13 + k * 11.2, { size: 8.4, color: mut }));
      });
      y += fh + ch + 18;
    } else if (b.t === "h") {
      const s = b.level === 1 ? 14 : 11.5,
        L1 = wrap(T(b.text), b.level === 1 ? "wide" : "bold", s, w);
      y += b.level === 1 ? 14 : 8;
      need(L1.length * s * 1.3 + room(R.blocks[ib + 1]));
      P.mark(T(b.text), y - 6, b.level - 1);
      for (const l of L1) {
        P.text(l, x0, y + s * 0.8, {
          font: b.level === 1 ? "wide" : "bold",
          size: s,
          color: b.level === 1 ? grn : ink
        });
        y += s * 1.32;
      }
      y += 4;
    } else if (b.t === "p") {
      para(T(b.text));
      y += 5;
    } else if (b.t === "f") {
      const L1 = wrap(T(b.text), "italic", 12, w - 20),
        L2 = b.where ? wrap(T(b.where), "serif", 9, w - 20) : [],
        hh = L1.length * 17 + L2.length * 12.5 + 6;
      need(hh);
      P.line(x0 + 4, y, x0 + 4, y + hh - 5, { stroke: "#d6b978", w: 1.6 });
      for (const l of L1) {
        P.text(l, x0 + 16, y + 11, { font: "italic", size: 12, color: ink });
        y += 17;
      }
      for (const l of L2) {
        P.text(l, x0 + 16, y + 8, { font: "serif", size: 9, color: mut });
        y += 12.5;
      }
      y += 8;
    } else if (b.t === "note") {
      const c = { ok: ["#0f7a4d", "#e8f5ee"], warn: ["#b07a12", "#fbf4e3"], bad: ["#b3402b", "#fbece8"] }[b.kind] || [
          "#2a5fd0",
          "#eef2fb"
        ],
        L1 = wrap(T(b.text), "serif", 9.8, w - 28),
        hh = L1.length * 13.4 + 14;
      need(hh + 6);
      P.rect(x0, y, w, hh, { fill: c[1], r: 4 });
      P.rect(x0, y, 3, hh, { fill: c[0] });
      let yy = y + 8;
      for (const l of L1) {
        P.text(l, x0 + 14, yy + 8, { font: "serif", size: 9.8, color: ink });
        yy += 13.4;
      }
      y += hh + 9;
    } else if (b.t === "kv") kv(b.rows);
    else if (b.t === "fig") {
      const D = drawOf(b, L),
        s = Math.min(w / D.w, 0.72, (bot - 90) / D.h),
        cap = b.caption ? wrap(T(b.caption), "sans", 8.6, w) : [];
      y += 4;
      need(D.h * s + cap.length * 11.5 + 8);
      toPdf(D, P, x0 + (w - D.w * s) / 2, y, s);
      y += D.h * s + 6;
      for (const l of cap) {
        P.text(l, x0, y + 8, { size: 8.6, color: mut });
        y += 11.5;
      }
      y += 9;
    } else if (b.t === "table") {
      const al = b.cols.map((c, j) => (c.a ? c.a === "r" : b.rows.some((r) => isNum(r[j])))),
        txt = b.rows.map((r) => b.cols.map((_, j) => cellText(r[j], L))),
        hd = b.cols.map((c) => T(c.h) + (c.u ? " (" + T(c.u) + ")" : ""));
      let fs = 8.6;
      const nat = (s) =>
        b.cols.map(
          (c, j) =>
            Math.max(
              ...hd[j].split(" ").map((q) => P.width(q, "bold", s)),
              Math.min(P.width(hd[j], "bold", s), 70),
              ...txt.map((r) => P.width(r[j], "sans", s))
            ) + 10
        );
      let cw = nat(fs);
      if (b.wide && cw.reduce((a, q) => a + q, 0) > w) {
        /* text columns wrap, short ones keep their natural width */
        const short = cw.map((q) => q < 96),
          rest = w - cw.reduce((a, q, j) => a + (short[j] ? q : 0), 0),
          tot = cw.reduce((a, q, j) => a + (short[j] ? 0 : Math.min(q, 420)), 0);
        cw = cw.map((q, j) => (short[j] ? q : Math.max(70, (rest * Math.min(q, 420)) / tot)));
        const over = cw.reduce((a, q) => a + q, 0) - w;
        if (over > 0) cw[cw.indexOf(Math.max(...cw))] -= over;
      } else
        while (cw.reduce((a, q) => a + q, 0) > w && fs > 6.2) {
          fs -= 0.3;
          cw = nat(fs);
        }
      const sum = cw.reduce((a, q) => a + q, 0);
      if (sum > w) {
        const lx = b.cols.map((_, j) => j).filter((j) => !al[j]),
          over = sum - w,
          tot = lx.reduce((a, j) => a + cw[j], 0);
        if (tot) lx.forEach((j) => (cw[j] = Math.max(34, cw[j] - (over * cw[j]) / tot)));
        const s2 = cw.reduce((a, q) => a + q, 0);
        if (s2 > w) cw = cw.map((q) => (q * w) / s2);
      } else if (sum > w * 0.72 || b.wide) {
        const ex = (w - sum) / cw.length;
        cw = cw.map((q) => q + ex);
      }
      const lh = fs * 1.34,
        H1 = b.cols.map((_, j) => wrap(hd[j], "bold", fs, cw[j] - 8)),
        hh = Math.max(...H1.map((q) => q.length)) * lh + 7;
      let ox = 0;
      const head = () => {
        let x = x0 + ox;
        b.cols.forEach((_, j) => {
          H1[j].forEach((l, i) =>
            P.text(l, al[j] ? x + cw[j] - 4 : x + 4, y + hh - 6 - (H1[j].length - 1 - i) * lh, {
              font: "bold",
              size: fs,
              color: ink,
              align: al[j] ? "r" : "l"
            })
          );
          x += cw[j];
        });
        y += hh;
        P.line(x0 + ox, y - 1.5, x0 + ox + cw.reduce((a, q) => a + q, 0), y - 1.5, { stroke: ink, w: 0.9 });
      };
      if (b.caption) {
        need(hh + lh * 3 + 20);
        for (const l of wrap(T(b.caption), "bold", 9.4, w)) {
          P.text(l, x0, y + 8, { font: "bold", size: 9.4 });
          y += 13;
        }
        y += 1;
      }
      const row = (r, i) => {
        const C = txt[i].map((t, j) => wrap(t, "sans", fs, cw[j] - 7)),
          rh = Math.max(...C.map((q) => q.length)) * lh + 4.6;
        if (y + rh > bot) {
          page(false);
          head();
        }
        let x = x0 + ox;
        C.forEach((q, j) => {
          const o = r[j] && typeof r[j] === "object" ? r[j] : {};
          q.forEach((l, k) =>
            P.text(l, al[j] ? x + cw[j] - 4 : x + 4, y + fs + 1.4 + k * lh, {
              font: o.b ? "bold" : "sans",
              size: fs,
              color: o.c === "bad" ? "#a3331f" : o.c === "ok" ? "#0f7a4d" : ink,
              align: al[j] ? "r" : "l"
            })
          );
          x += cw[j];
        });
        y += rh;
        P.line(x0 + ox, y - 0.6, x, y - 0.6, { stroke: "#dce2f1", w: 0.5 });
      };
      const half = Math.ceil(b.rows.length / 2),
        tall = hh + half * (lh + 4.6);
      if (b.two && b.rows.length > 12 && cw.reduce((a, q) => a + q, 0) * 2 + 24 <= w && tall < bot - 100) {
        /* a long narrow table stands in two columns */
        need(tall);
        const top = y;
        let end = y;
        for (const [a, z] of [
          [0, half],
          [half, b.rows.length]
        ]) {
          y = top;
          head();
          for (let i = a; i < z; i++) row(b.rows[i], i);
          end = Math.max(end, y);
          ox = (w + 24) / 2;
        }
        y = end;
      } else {
        need(hh + lh * 2.6);
        head();
        b.rows.forEach(row);
      }
      y += 4;
      if (b.note) para(T(b.note), { font: "sans", size: 8, lead: 11, color: mut });
      y += 9;
    }
  }
  const n = P.pages.length;
  P.pages.forEach((p, i) => {
    P.c = p;
    P.line(x0, H - 42, x1, H - 42, { stroke: "#dce2f1", w: 0.6 });
    P.text(day(R.date, L), x0, H - 28, { size: 8, color: mut });
    P.text(`${i + 1} / ${n}`, x1, H - 28, { size: 8, color: mut, align: "r" });
  });
  return P.save();
}
export { PDF_FONTS };
