// Geodazi core — the words of a PDF, enough to find coordinates in the reports of AUSPOS and CSRS-PPP. Not a viewer: pictures, forms and unusual encodings are passed over.
import { toText } from "./bytes.js";
async function inflate(u8) {
  const s = new Response(new Blob([u8]).stream().pipeThrough(new DecompressionStream("deflate"))),
    r = s.body.getReader(),
    P = [];
  let n = 0;
  try {
    for (;;) {
      const { done, value } = await r.read();
      if (done) break;
      P.push(value);
      n += value.length;
      if (n > 2e7) break;
    }
  } catch {
    /* trailing bytes after the stream: what came out is kept */
  }
  const o = new Uint8Array(n);
  let i = 0;
  for (const p of P) {
    o.set(p, i);
    i += p.length;
  }
  return o;
}
const esc = { n: "\n", r: "\n", t: " ", b: "", f: "" };
function words(s) {
  let out = "",
    i = 0,
    st = [],
    y = 0,
    ly = null;
  const n = s.length,
    str = () => {
      let d = 1,
        r = "";
      i++;
      while (i < n && d) {
        const c = s[i];
        if (c === "\\") {
          const q = s[++i];
          if (/[0-7]/.test(q)) {
            let o = q;
            while (o.length < 3 && /[0-7]/.test(s[i + 1])) o += s[++i];
            r += String.fromCharCode(parseInt(o, 8));
          } else r += esc[q] ?? q;
        } else if (c === "(") {
          d++;
          r += c;
        } else if (c === ")") {
          if (--d) r += c;
        } else r += c;
        i++;
      }
      return r;
    },
    hex = () => {
      const e = s.indexOf(">", i),
        h = s.slice(i + 1, e).replace(/\s/g, "");
      i = e + 1;
      let r = "";
      for (let k = 0; k < h.length; k += 2) r += String.fromCharCode(parseInt(h.slice(k, k + 2).padEnd(2, "0"), 16));
      return r;
    },
    nl = () => {
      if (out && !out.endsWith("\n")) out += "\n";
    },
    sp = () => {
      if (out && !/\s$/.test(out)) out += " ";
    };
  while (i < n) {
    const c = s[i];
    if (c === "(") {
      st.push(str());
      continue;
    }
    if (c === "<" && s[i + 1] !== "<") {
      st.push(hex());
      continue;
    }
    if (c === "[") {
      i++;
      let r = "";
      while (i < n && s[i] !== "]") {
        if (s[i] === "(") r += str();
        else if (s[i] === "<") r += hex();
        else {
          const m = /^-?\d*\.?\d+/.exec(s.slice(i, i + 16));
          if (m) {
            if (+m[0] < -220) r += " ";
            i += m[0].length;
          } else i++;
        }
      }
      i++;
      st.push(r);
      continue;
    }
    if (c === "%") {
      const e = s.indexOf("\n", i);
      i = e < 0 ? n : e;
      continue;
    }
    if (/[\s\]>]/.test(c)) {
      i++;
      continue;
    }
    let e = i + 1;
    while (e < n && !/[\s([<\]>/%]/.test(s[e])) e++;
    const w = s.slice(i, e);
    i = e;
    if (/^[-+]?\d*\.?\d+$/.test(w)) {
      st.push(+w);
      continue;
    }
    if (w[0] === "/") {
      st.push(w);
      continue;
    }
    const a = st;
    st = [];
    if (w === "Tj" || w === "TJ") out += a[a.length - 1] ?? "";
    else if (w === "'" || w === '"') {
      nl();
      out += a[a.length - 1] ?? "";
    } else if (w === "Td" || w === "TD") {
      const dy = a[a.length - 1];
      if (Math.abs(dy) > 1.5) nl();
      else sp();
    } else if (w === "T*") nl();
    else if (w === "Tm") {
      y = a[5];
      if (ly !== null && Math.abs(y - ly) > 1.5) nl();
      else sp();
      ly = y;
    } else if (w === "ET") sp();
    else if (w === "BI") {
      const k = s.indexOf("EI", i);
      i = k < 0 ? n : k + 2;
    }
  }
  return out;
}
export async function pdfText(u8, max = 4e5) {
  const T = toText(u8);
  let i = 0,
    out = "";
  while (out.length < max) {
    const a = T.indexOf("stream", i);
    if (a < 0) break;
    if (T.slice(a - 3, a) === "end") {
      i = a + 6;
      continue;
    }
    let s = a + 6;
    if (T[s] === "\r") s++;
    if (T[s] === "\n") s++;
    const d = T.slice(Math.max(0, a - 700), a),
      k = d.lastIndexOf("<<", d.lastIndexOf("obj") >= 0 ? undefined : undefined),
      D = d.slice(Math.max(0, d.lastIndexOf(" obj")));
    let e = T.indexOf("endstream", s);
    if (e < 0) e = T.length;
    i = e + 9;
    void k;
    if (/\/Subtype\s*\/(Image|Type1C|CIDFontType0C|OpenType)|\/FontFile|\/ObjStm|\/XRef|\/Length1|\/DCTDecode/.test(D))
      continue;
    let b = u8.subarray(s, e);
    try {
      if (/FlateDecode/.test(D)) {
        if (/DecodeParms/.test(D)) continue;
        b = await inflate(b);
      } else if (/Filter/.test(D)) continue;
    } catch {
      continue;
    }
    if (b.length > 3e6) continue;
    const t = toText(b);
    if (!/\bBT\b/.test(t) || !/T[jJ]/.test(t)) continue;
    out += words(t) + "\n";
  }
  return out;
}
