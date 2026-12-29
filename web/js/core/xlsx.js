// Geodazi core — small XLSX reader and writer (no library): values, formulas with their results, number formats, simple styles, column widths, frozen rows, native charts.
import { zip, unzip, toText, toBytes } from "./bytes.js";
const esc = (s) =>
    String(s)
      .replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c])
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ""),
  un = (s) =>
    s
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
      .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
      .replace(/&amp;/g, "&");
export const colName = (i) => {
  let s = "";
  for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s;
  return s;
};
const colNum = (s) => {
  let n = 0;
  for (const c of s) n = n * 26 + c.charCodeAt(0) - 64;
  return n - 1;
};
// sheets: [{name, rows: [[cell]], widths: [..], freeze: n, charts: [chart]}] ; cell: number | string | null | {v, f, d (decimals), nf (number format), b (bold), h (heading), t (title), c (fill: "key"|"warn"|"ok")}
// chart: {title, x: {col, title, nf, min, max}, y: {title, min, max}, series: [{col, name, c: "2a5fd0", dots}], r0, r1 (rows, from 1), at: [col, row], size: [px, px]}
export function writeXlsx(sheets, meta = {}) {
  const fmts = [],
    fonts = [
      '<font><sz val="11"/><name val="Calibri"/></font>',
      '<font><b/><sz val="11"/><name val="Calibri"/></font>',
      '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>',
      '<font><b/><sz val="15"/><color rgb="FF1B3A94"/><name val="Calibri"/></font>'
    ],
    fills = [
      '<fill><patternFill patternType="none"/></fill>',
      '<fill><patternFill patternType="gray125"/></fill>',
      ...["FF1B3A94", "FFE8EEFC", "FFFBE3D6", "FFDFF3E4"].map(
        (c) => `<fill><patternFill patternType="solid"><fgColor rgb="${c}"/></patternFill></fill>`
      )
    ],
    xf = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>'],
    seen = new Map();
  const style = (c) => {
    if (!c || typeof c !== "object") return 0;
    const k = [c.d ?? "", c.b ? 1 : "", c.h ? 1 : "", c.t ? 1 : "", c.c || "", c.nf || ""].join("|");
    if (k === "|||||") return 0;
    if (seen.has(k)) return seen.get(k);
    let nf = 0;
    if (c.d !== undefined || c.nf) {
      const code = c.nf || (c.d === 0 ? "0" : "0." + "0".repeat(c.d));
      let i = fmts.indexOf(code);
      if (i < 0) {
        fmts.push(code);
        i = fmts.length - 1;
      }
      nf = 164 + i;
    }
    const font = c.t ? 3 : c.h ? 2 : c.b ? 1 : 0,
      fill = c.h ? 2 : c.c === "key" ? 3 : c.c === "warn" ? 4 : c.c === "ok" ? 5 : 0;
    xf.push(
      `<xf numFmtId="${nf}" fontId="${font}" fillId="${fill}" borderId="0" applyNumberFormat="1" applyFont="1" applyFill="1"${c.h ? ' applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>' : "/>"}`
    );
    seen.set(k, xf.length - 1);
    return xf.length - 1;
  };
  const files = {},
    names = [],
    extra = [];
  let nc = 0;
  sheets.forEach((s, k) => {
    let n =
      String(s.name)
        .replace(/[\\/*?:[\]]/g, " ")
        .slice(0, 31)
        .trim() || "Sayfa" + (k + 1);
    while (names.includes(n)) n = n.slice(0, 28) + " " + (k + 1);
    names.push(n);
    const body = s.rows
      .map((r, i) => {
        const cells = r
          .map((c, j) => {
            if (c === null || c === undefined) return "";
            const ref = colName(j) + (i + 1),
              o = typeof c === "object" ? c : { v: c },
              st = style(o),
              at = st ? ` s="${st}"` : "";
            if (o.f) {
              const v = o.v;
              return typeof v === "number"
                ? Number.isFinite(v)
                  ? `<c r="${ref}"${at}><f>${esc(o.f)}</f><v>${v}</v></c>`
                  : `<c r="${ref}"${at}><f>${esc(o.f)}</f></c>`
                : `<c r="${ref}"${at} t="str"><f>${esc(o.f)}</f><v>${esc(v ?? "")}</v></c>`;
            }
            if (typeof o.v === "number")
              return Number.isFinite(o.v)
                ? `<c r="${ref}"${at}><v>${o.v}</v></c>`
                : `<c r="${ref}"${at} t="inlineStr"><is><t>—</t></is></c>`;
            if (o.v === "" || o.v === null || o.v === undefined) return st ? `<c r="${ref}"${at}/>` : "";
            return `<c r="${ref}"${at} t="inlineStr"><is><t xml:space="preserve">${esc(o.v)}</t></is></c>`;
          })
          .join("");
        return `<row r="${i + 1}">${cells}</row>`;
      })
      .join("");
    const w = s.widths || autoWidth(s.rows);
    files[`xl/worksheets/sheet${k + 1}.xml`] =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView workbookViewId="0"${s.freeze ? `><pane ySplit="${s.freeze}" topLeftCell="A${s.freeze + 1}" activePane="bottomLeft" state="frozen"/></sheetView>` : "/>"}</sheetViews><cols>${w.map((x, i) => `<col min="${i + 1}" max="${i + 1}" width="${x}" customWidth="1"/>`).join("")}</cols><sheetData>${body}</sheetData><pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>${s.charts?.length ? '<drawing r:id="rId1"/>' : ""}</worksheet>`;
    if (!s.charts?.length) return;
    const rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
      ids = s.charts.map((c) => {
        files[`xl/charts/chart${++nc}.xml`] = chartXml(c, n);
        extra.push(
          `<Override PartName="/xl/charts/chart${nc}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>`
        );
        return nc;
      });
    files[`xl/worksheets/_rels/sheet${k + 1}.xml.rels`] =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/drawing" Target="../drawings/drawing${k + 1}.xml"/></Relationships>`;
    files[`xl/drawings/_rels/drawing${k + 1}.xml.rels`] =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${ids.map((i, j) => `<Relationship Id="rId${j + 1}" Type="${rel}/chart" Target="../charts/chart${i}.xml"/>`).join("")}</Relationships>`;
    files[`xl/drawings/drawing${k + 1}.xml`] =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">${s.charts
        .map((c, j) => {
          const at = c.at || [s.rows[0]?.length + 1 || 6, 1 + j * 20],
            z = c.size || [760, 360];
          return `<xdr:oneCellAnchor><xdr:from><xdr:col>${at[0]}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${at[1]}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:ext cx="${z[0] * 9525}" cy="${z[1] * 9525}"/><xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="${j + 2}" name="${esc(c.title || "Chart " + (j + 1))}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:r="${rel}" r:id="rId${j + 1}"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:oneCellAnchor>`;
        })
        .join("")}</xdr:wsDr>`;
    extra.push(
      `<Override PartName="/xl/drawings/drawing${k + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>`
    );
  });
  files["xl/styles.xml"] =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${fmts.length ? `<numFmts count="${fmts.length}">${fmts.map((c, i) => `<numFmt numFmtId="${164 + i}" formatCode="${c}"/>`).join("")}</numFmts>` : ""}<fonts count="${fonts.length}">${fonts.join("")}</fonts><fills count="${fills.length}">${fills.join("")}</fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${xf.length}">${xf.join("")}</cellXfs></styleSheet>`;
  files["xl/workbook.xml"] =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`;
  files["xl/_rels/workbook.xml.rels"] =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${names.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${names.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;
  files["_rels/.rels"] =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`;
  files["[Content_Types].xml"] =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${names.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${extra.join("")}</Types>`;
  return zip(Object.entries(files).map(([name, s]) => ({ name, data: toBytes(s) })));
}
// an XY chart that reads its numbers from the sheet it stands on
function chartXml(c, sheet) {
  const q = `'${sheet.replace(/'/g, "''")}'!`,
    ref = (col, a, b) => esc(`${q}$${colName(col)}$${a}:$${colName(col)}$${b}`),
    text = (t, sz, b) =>
      `<c:title><c:tx><c:rich><a:bodyPr/><a:p><a:pPr><a:defRPr sz="${sz}" b="${b}"/></a:pPr><a:r><a:rPr lang="tr-TR" sz="${sz}" b="${b}"/><a:t>${esc(t)}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title>`,
    line = (col) => `<a:ln w="6350"><a:solidFill><a:srgbClr val="${col}"/></a:solidFill></a:ln>`,
    axis = (id, other, pos, o, grid) =>
      `<c:valAx><c:axId val="${id}"/><c:scaling><c:orientation val="minMax"/>${Number.isFinite(o.max) ? `<c:max val="${o.max}"/>` : ""}${Number.isFinite(o.min) ? `<c:min val="${o.min}"/>` : ""}</c:scaling><c:delete val="0"/><c:axPos val="${pos}"/>${grid ? `<c:majorGridlines><c:spPr>${line("DCE2F1")}</c:spPr></c:majorGridlines>` : ""}${o.title ? text(o.title, 1000, 0) : ""}<c:numFmt formatCode="${esc(o.nf || "General")}" sourceLinked="0"/><c:majorTickMark val="out"/><c:minorTickMark val="none"/><c:tickLblPos val="low"/><c:spPr>${line("98A4C4")}</c:spPr><c:crossAx val="${other}"/><c:crosses val="autoZero"/><c:crossBetween val="midCat"/>${o.unit ? `<c:majorUnit val="${o.unit}"/>` : ""}</c:valAx>`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><c:roundedCorners val="0"/><c:chart>${c.title ? text(c.title, 1200, 1) : ""}<c:autoTitleDeleted val="${c.title ? 0 : 1}"/><c:plotArea><c:layout/><c:scatterChart><c:scatterStyle val="lineMarker"/><c:varyColors val="0"/>${c.series
    .map((s, i) => {
      const col = (s.c || ["2A5FD0", "B07A12", "0B8A74", "C2503B", "8450B4"][i % 5]).replace("#", "").toUpperCase();
      return `<c:ser><c:idx val="${i}"/><c:order val="${i}"/><c:tx><c:strRef><c:f>${esc(`${q}$${colName(s.col)}$${c.r0 - 1}`)}</c:f></c:strRef></c:tx><c:spPr><a:ln w="${s.dots ? 9525 : 19050}">${s.dots ? "<a:noFill/>" : `<a:solidFill><a:srgbClr val="${col}"/></a:solidFill><a:round/>`}</a:ln></c:spPr><c:marker>${s.dots ? `<c:symbol val="circle"/><c:size val="3"/><c:spPr><a:solidFill><a:srgbClr val="${col}"/></a:solidFill><a:ln><a:noFill/></a:ln></c:spPr>` : '<c:symbol val="none"/>'}</c:marker><c:xVal><c:numRef><c:f>${ref(c.x.col, c.r0, c.r1)}</c:f></c:numRef></c:xVal><c:yVal><c:numRef><c:f>${ref(s.col, c.r0, c.r1)}</c:f></c:numRef></c:yVal><c:smooth val="0"/></c:ser>`;
    })
    .join(
      ""
    )}<c:axId val="11"/><c:axId val="12"/></c:scatterChart>${axis(11, 12, "b", c.x, false)}${axis(12, 11, "l", c.y || {}, true)}<c:spPr><a:noFill/></c:spPr></c:plotArea>${c.series.length > 1 ? '<c:legend><c:legendPos val="b"/><c:overlay val="0"/></c:legend>' : ""}<c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart><c:spPr><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill>${line("DCE2F1")}</c:spPr></c:chartSpace>`;
}
const autoWidth = (rows) => {
  const w = [];
  for (const r of rows)
    r.forEach((c, j) => {
      if (c && typeof c === "object" && c.t) return;
      const v =
        c && typeof c === "object" ? (typeof c.v === "number" && c.d !== undefined ? c.v.toFixed(c.d) : c.v) : c;
      const n = v === null || v === undefined ? 0 : String(v).length;
      w[j] = Math.max(w[j] || 9, Math.min(46, n + 2.5));
    });
  return Array.from({ length: Math.max(1, w.length) }, (_, i) => w[i] || 9);
};
export async function readXlsx(u8) {
  // [{name, rows: [[value]]}]
  const Z = {};
  for (const f of await unzip(u8)) Z[f.name] = f;
  const get = async (n) => {
      const f = Z[n];
      if (!f) return "";
      const d = typeof f.data === "function" ? await f.data() : f.data;
      return toText(d);
    },
    sst = [];
  const ss = await get("xl/sharedStrings.xml");
  for (const m of ss.matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g))
    sst.push(m[1] ? [...m[1].matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((t) => un(t[1])).join("") : "");
  const wb = await get("xl/workbook.xml"),
    rel = await get("xl/_rels/workbook.xml.rels"),
    T = {};
  for (const m of rel.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = (m[0].match(/\bId="([^"]+)"/) || [])[1],
      t = (m[0].match(/\bTarget="([^"]+)"/) || [])[1];
    if (id && t) T[id] = t.startsWith("/") ? t.slice(1) : "xl/" + t;
  }
  const out = [];
  for (const m of wb.matchAll(/<sheet\b[^>]*>/g)) {
    const name = un((m[0].match(/\bname="([^"]*)"/) || [])[1] || ""),
      id = (m[0].match(/\br:id="([^"]+)"/) || [])[1],
      xml = await get(T[id] || ""),
      rows = [];
    for (const c of xml.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = c[1].match(/\br="([A-Z]+)(\d+)"/) || [];
      if (!ref[1]) continue;
      const t = (c[1].match(/\bt="([^"]+)"/) || [])[1],
        v = c[2] ? (c[2].match(/<v>([\s\S]*?)<\/v>/) || [])[1] : undefined,
        is =
          c[2] && t === "inlineStr"
            ? [...c[2].matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((x) => un(x[1])).join("")
            : undefined;
      let val =
        is !== undefined
          ? is
          : v === undefined
            ? null
            : t === "s"
              ? sst[+v]
              : t === "str" || t === "e"
                ? un(v)
                : t === "b"
                  ? v === "1"
                  : +v;
      const i = +ref[2] - 1,
        j = colNum(ref[1]);
      if (val === null) continue;
      (rows[i] ||= [])[j] = val;
    }
    for (let i = 0; i < rows.length; i++) rows[i] ||= [];
    out.push({ name, rows });
  }
  return out;
}
export const toCsv = (rows, sep = ";") =>
  "\ufeff" +
  rows
    .map((r) =>
      r
        .map((c) => {
          let v =
            c && typeof c === "object" ? (typeof c.v === "number" && c.d !== undefined ? c.v.toFixed(c.d) : c.v) : c;
          v = v === null || v === undefined ? "" : String(v);
          if (sep === ";" && /^-?\d+\.\d+$/.test(v)) v = v.replace(".", ",");
          return /[;"\n,]/.test(v) && !(sep === ";" && /^-?\d+,\d+$/.test(v)) ? `"${v.replace(/"/g, '""')}"` : v;
        })
        .join(sep)
    )
    .join("\r\n"); // semicolon and decimal comma: opens correctly in a Turkish Excel
