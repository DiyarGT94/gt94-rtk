// Geodazi core — a small PDF 1.7 writer: embedded TrueType fonts with real text (searchable, copyable), vector paths, transparency, JPEG, links and bookmarks.
const enc = new TextEncoder(),
  hex = (n, k = 4) => n.toString(16).toUpperCase().padStart(k, "0"),
  f3 = (v) => {
    const s = (Math.round(v * 1000) / 1000).toString();
    return s === "-0" ? "0" : s;
  };
const deflate = async (u) =>
  new Uint8Array(
    await new Response(new Blob([u]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer()
  );
export class Ttf {
  // just what embedding needs: character map, widths and a few metrics
  constructor(u8, name) {
    this.data = u8;
    this.name = name;
    const v = (this.v = new DataView(u8.buffer, u8.byteOffset, u8.byteLength)),
      T = (this.T = {});
    for (let i = 0, n = v.getUint16(4); i < n; i++) {
      const p = 12 + 16 * i;
      T[String.fromCharCode(...u8.subarray(p, p + 4))] = v.getUint32(p + 8);
    }
    this.em = v.getUint16(T.head + 18);
    this.bbox = [36, 38, 40, 42].map((o) => v.getInt16(T.head + o));
    this.asc = v.getInt16(T.hhea + 4);
    this.desc = v.getInt16(T.hhea + 6);
    this.nh = v.getUint16(T.hhea + 34);
    this.ng = v.getUint16(T.maxp + 4);
    this.italic = v.getInt32(T.post + 4) / 65536;
    this.map = new Map();
    this.used = new Map();
    for (let i = 0, n = v.getUint16(T.cmap + 2); i < n; i++) {
      const o = T.cmap + v.getUint32(T.cmap + 8 + 8 * i),
        f = v.getUint16(o);
      if (f === 4) {
        const s = v.getUint16(o + 6) / 2;
        for (let k = 0; k < s; k++) {
          const e = v.getUint16(o + 14 + 2 * k),
            b = v.getUint16(o + 16 + 2 * s + 2 * k),
            d = v.getInt16(o + 16 + 4 * s + 2 * k),
            rp = o + 16 + 6 * s + 2 * k,
            r = v.getUint16(rp);
          for (let c = b; c <= e && c < 0xffff; c++) {
            const g = r ? v.getUint16(rp + r + 2 * (c - b)) : c;
            const q = g || !r ? (g + d) & 0xffff : 0;
            if (q) this.map.set(c, q);
          }
        }
      } else if (f === 12)
        for (let k = 0, m = v.getUint32(o + 12); k < m; k++) {
          const p = o + 16 + 12 * k,
            b = v.getUint32(p),
            e = v.getUint32(p + 4),
            g = v.getUint32(p + 8);
          for (let c = b; c <= e; c++) this.map.set(c, g + c - b);
        }
    }
  }
  adv(g) {
    return this.v.getUint16(this.T.hmtx + 4 * Math.min(g, this.nh - 1));
  }
}
const SUP = { ᵀ: "T", ˢ: "s", "⁻": "−", ⁿ: "n", ⁱ: "i", ʲ: "j", ᵏ: "k", "⁰": "0", ᶜ: "c", ᵍ: "g" },
  SUB = {
    ᵢ: "i",
    ⱼ: "j",
    ₙ: "n",
    ₘ: "m",
    ₐ: "a",
    ₑ: "e",
    ₒ: "o",
    ₓ: "x",
    ᵣ: "r",
    ᵤ: "u",
    ₖ: "k",
    ₜ: "t",
    ₛ: "s",
    ₚ: "p"
  }; // drawn as raised or lowered letters where the font has no such character
export class Pdf {
  constructor(fonts, { w = 595.28, h = 841.89, title = "", author = "", subject = "", lang = "tr" } = {}) {
    this.F = Object.fromEntries(Object.entries(fonts).map(([k, u]) => [k, u instanceof Ttf ? u : new Ttf(u, k)]));
    this.w = w;
    this.h = h;
    this.pages = [];
    this.gs = new Map();
    this.img = [];
    this.marks = [];
    this.info = { title, author, subject, lang };
    this.fid = Object.fromEntries(Object.keys(this.F).map((k, i) => [k, "F" + (i + 1)]));
  }
  page(w = this.w, h = this.h) {
    this.c = { w, h, s: [], links: [] };
    this.pages.push(this.c);
    return this;
  }
  _runs(t, font) {
    t = [...String(t)];
    const F0 = this.F[font];
    const chain = [font, "serif", "sans", ...Object.keys(this.F)],
      out = [];
    for (const ch0 of t) {
      let ch = ch0,
        c = ch.codePointAt(0),
        rs = 0;
      if (!F0.map.has(c) && !(this.F.serif && this.F.serif.map.has(c)) && (SUP[ch] || SUB[ch])) {
        rs = SUP[ch] ? 1 : -1;
        ch = SUP[ch] || SUB[ch];
        c = ch.codePointAt(0);
      }
      let k = chain.find((n) => this.F[n] && this.F[n].map.has(c)),
        g;
      if (!k) {
        k = font;
        g = this.F[font].map.get(0x3f) || 0;
      } else g = this.F[k].map.get(c);
      const L = out[out.length - 1];
      this.F[k].used.set(g, c);
      if (L && L.k === k && L.rs === rs) L.g.push(g);
      else out.push({ k, g: [g], rs });
    }
    return out;
  }
  width(t, font, size) {
    let w = 0;
    for (const r of this._runs(t, font)) {
      const F = this.F[r.k];
      for (const g of r.g) w += (F.adv(g) / F.em) * (r.rs ? 0.66 : 1);
    }
    return w * size;
  }
  _rgb(c, op) {
    const m = String(c).match(/^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
    return m
      ? m
          .slice(1)
          .map((x) => f3(parseInt(x, 16) / 255))
          .join(" ") +
          " " +
          op
      : "0 0 0 " + op;
  }
  _alpha(a) {
    if (a === undefined || a >= 1) a = 1;
    const k = f3(a);
    if (!this.gs.has(k)) this.gs.set(k, "G" + (this.gs.size + 1));
    return "/" + this.gs.get(k) + " gs";
  }
  text(t, x, y, { font = "sans", size = 10, color = "#131c3c", align = "l", op = 1, rot = 0, track = 0 } = {}) {
    if (t === null || t === undefined || t === "") return 0;
    const R = this._runs(t, font),
      w = this.width(t, font, size) + track * String(t).length;
    if (align === "r") {
      x -= rot ? 0 : w;
    } else if (align === "c") x -= rot ? 0 : w / 2;
    const Y = this.c.h - y,
      S = this.c.s;
    S.push("q", this._alpha(op), "BT", this._rgb(color, "rg"));
    if (track) S.push(f3(track) + " Tc");
    if (rot) {
      const a = (-rot * Math.PI) / 180,
        c = Math.cos(a),
        s = Math.sin(a),
        d = align === "r" ? -w : align === "c" ? -w / 2 : 0;
      S.push([c, s, -s, c, x + d * c, Y + d * s].map(f3).join(" ") + " Tm");
    } else S.push(`${f3(x)} ${f3(Y)} Td`);
    for (const r of R)
      S.push(
        `${r.rs ? f3(size * (r.rs > 0 ? 0.36 : -0.16)) + " Ts " : ""}/${this.fid[r.k]} ${f3(r.rs ? size * 0.66 : size)} Tf <${r.g.map((g) => hex(g)).join("")}> Tj${r.rs ? " 0 Ts" : ""}`
      );
    S.push("ET", "Q");
    return w;
  }
  path(d, { stroke = null, fill = null, w = 1, dash = null, op = 1, cap = 1, join = 1, even = false } = {}) {
    const S = this.c.s,
      H = this.c.h;
    S.push("q", this._alpha(op));
    if (stroke) S.push(this._rgb(stroke, "RG"), `${f3(w)} w ${cap} J ${join} j`);
    if (dash) S.push(`[${dash.map(f3).join(" ")}] 0 d`);
    if (fill) S.push(this._rgb(fill, "rg"));
    for (const c of d) {
      const p = c
        .slice(1)
        .map((v, i) => f3(i % 2 ? H - v : v))
        .join(" ");
      S.push(c[0] === "Z" ? "h" : `${p} ${c[0] === "M" ? "m" : c[0] === "L" ? "l" : "c"}`);
    }
    S.push(fill && stroke ? (even ? "B*" : "B") : fill ? (even ? "f*" : "f") : "S", "Q");
    return this;
  }
  line(x1, y1, x2, y2, o = {}) {
    return this.path(
      [
        ["M", x1, y1],
        ["L", x2, y2]
      ],
      { stroke: "#131c3c", w: 0.5, ...o }
    );
  }
  rect(x, y, w, h, o = {}) {
    const r = Math.min(o.r || 0, w / 2, h / 2),
      k = r * 0.4477;
    return this.path(
      r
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
  circle(x, y, r, o = {}) {
    return this.path(circlePath(x, y, r), o);
  }
  clip(x, y, w, h, fn) {
    this.c.s.push("q", `${f3(x)} ${f3(this.c.h - y - h)} ${f3(w)} ${f3(h)} re W n`);
    fn();
    this.c.s.push("Q");
    return this;
  }
  jpeg(u8, x, y, w, h) {
    let i = 2,
      iw = 0,
      ih = 0,
      n = 3;
    while (i < u8.length) {
      if (u8[i] !== 0xff) {
        i++;
        continue;
      }
      const m = u8[i + 1];
      if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) {
        ih = (u8[i + 5] << 8) | u8[i + 6];
        iw = (u8[i + 7] << 8) | u8[i + 8];
        n = u8[i + 9];
        break;
      }
      i += 2 + ((u8[i + 2] << 8) | u8[i + 3]);
    }
    this.img.push({ u8, iw, ih, n });
    this.c.s.push(`q ${f3(w)} 0 0 ${f3(h)} ${f3(x)} ${f3(this.c.h - y - h)} cm /I${this.img.length} Do Q`);
    return this;
  }
  link(x, y, w, h, url) {
    this.c.links.push([x, this.c.h - y - h, x + w, this.c.h - y, url]);
    return this;
  }
  mark(title, y, level = 0) {
    this.marks.push({ title, p: this.pages.length - 1, y: this.c.h - y, level });
    return this;
  }
  async save() {
    const O = [],
      add = (b) => O.push(b),
      n = () => O.length;
    const str = (s) => {
        let r = "FEFF";
        for (let i = 0; i < s.length; i++) r += hex(s.charCodeAt(i));
        return `<${r}>`;
      },
      stream = async (dict, u) => {
        const z = await deflate(typeof u === "string" ? enc.encode(u) : u);
        return { dict: `<< ${dict} /Filter /FlateDecode /Length ${z.length} >>`, z };
      };
    add(null);
    add(null);
    const fr = {};
    for (const [k, F] of Object.entries(this.F)) {
      if (!F.used.size) continue;
      const s = 1000 / F.em,
        g = [...F.used.keys()].sort((a, b) => a - b),
        nm = "GEODAZ+" + k.replace(/[^A-Za-z]/g, "");
      add(await stream(`/Length1 ${F.data.length}`, F.data));
      const ff = n();
      add(
        `<< /Type /FontDescriptor /FontName /${nm} /Flags 4 /FontBBox [${F.bbox.map((v) => Math.round(v * s)).join(" ")}] /ItalicAngle ${f3(F.italic)} /Ascent ${Math.round(F.asc * s)} /Descent ${Math.round(F.desc * s)} /CapHeight ${Math.round(F.asc * s * 0.75)} /StemV 80 /FontFile2 ${ff} 0 R >>`
      );
      const fd = n();
      add(
        `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${nm} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${fd} 0 R /DW 500 /W [${g.map((x) => `${x} [${Math.round(F.adv(x) * s)}]`).join(" ")}] /CIDToGIDMap /Identity >>`
      );
      const cf = n(),
        bf = [];
      for (let i = 0; i < g.length; i += 100) {
        const p = g.slice(i, i + 100);
        bf.push(
          `${p.length} beginbfchar\n${p
            .map((x) => {
              const c = F.used.get(x),
                u = c > 0xffff ? hex(0xd800 + ((c - 0x10000) >> 10)) + hex(0xdc00 + ((c - 0x10000) & 0x3ff)) : hex(c);
              return `<${hex(x)}> <${u}>`;
            })
            .join("\n")}\nendbfchar`
        );
      }
      add(
        await stream(
          "",
          `/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n${bf.join("\n")}\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend`
        )
      );
      const tu = n();
      add(
        `<< /Type /Font /Subtype /Type0 /BaseFont /${nm} /Encoding /Identity-H /DescendantFonts [${cf} 0 R] /ToUnicode ${tu} 0 R >>`
      );
      fr[this.fid[k]] = n();
    }
    const gs = [];
    for (const [a, id] of this.gs) {
      add(`<< /Type /ExtGState /ca ${a} /CA ${a} >>`);
      gs.push(`/${id} ${n()} 0 R`);
    }
    const im = [];
    for (let i = 0; i < this.img.length; i++) {
      const g = this.img[i];
      add({
        dict: `<< /Type /XObject /Subtype /Image /Width ${g.iw} /Height ${g.ih} /ColorSpace /${g.n === 1 ? "DeviceGray" : "DeviceRGB"} /BitsPerComponent 8 /Filter /DCTDecode /Length ${g.u8.length} >>`,
        z: g.u8
      });
      im.push(`/I${i + 1} ${n()} 0 R`);
    }
    add(
      `<< /Font << ${Object.entries(fr)
        .map(([k, v]) => `/${k} ${v} 0 R`)
        .join(" ")} >> /ExtGState << ${gs.join(" ")} >> /XObject << ${im.join(" ")} >> >>`
    );
    const res = n(),
      kids = [];
    for (const p of this.pages) {
      add(await stream("", p.s.join("\n")));
      const cs = n(),
        an = [];
      for (const l of p.links) {
        add(
          `<< /Type /Annot /Subtype /Link /Rect [${l.slice(0, 4).map(f3).join(" ")}] /Border [0 0 0] /A << /S /URI /URI (${l[4].replace(/[()\\]/g, "\\$&")}) >> >>`
        );
        an.push(`${n()} 0 R`);
      }
      add(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${f3(p.w)} ${f3(p.h)}] /Resources ${res} 0 R /Contents ${cs} 0 R${an.length ? ` /Annots [${an.join(" ")}]` : ""} >>`
      );
      kids.push(n());
    }
    let ol = "";
    if (this.marks.length) {
      const root = n() + 1,
        id = this.marks.map((_, i) => root + 1 + i),
        M0 = this.marks,
        par = M0.map((m, i) => {
          for (let j = i - 1; j >= 0; j--) if (M0[j].level < m.level) return j;
          return -1;
        }),
        sib = (i, d) => {
          for (let j = i + d; j >= 0 && j < M0.length; j += d) {
            if (par[j] === par[i]) return j;
            if (M0[j].level < M0[i].level) return -1;
          }
          return -1;
        },
        ch = (p) => M0.map((_, i) => i).filter((i) => par[i] === p),
        top = ch(-1);
      add(`<< /Type /Outlines /First ${id[top[0]]} 0 R /Last ${id[top[top.length - 1]]} 0 R /Count ${top.length} >>`);
      M0.forEach((m, i) => {
        const c = ch(i),
          a = sib(i, -1),
          b = sib(i, 1);
        add(
          `<< /Title ${str(m.title)} /Parent ${par[i] < 0 ? root : id[par[i]]} 0 R${a >= 0 ? ` /Prev ${id[a]} 0 R` : ""}${b >= 0 ? ` /Next ${id[b]} 0 R` : ""}${c.length ? ` /First ${id[c[0]]} 0 R /Last ${id[c[c.length - 1]]} 0 R /Count -${c.length}` : ""} /Dest [${kids[m.p]} 0 R /XYZ 0 ${f3(m.y)} 0] >>`
        );
      });
      ol = ` /Outlines ${root} 0 R /PageMode /UseOutlines`;
    }
    const d = new Date(),
      z = (v) => String(v).padStart(2, "0");
    add(
      `<< /Title ${str(this.info.title)} /Author ${str(this.info.author)} /Subject ${str(this.info.subject)} /Creator (Geodazi) /Producer (Geodazi) /CreationDate (D:${d.getUTCFullYear()}${z(d.getUTCMonth() + 1)}${z(d.getUTCDate())}${z(d.getUTCHours())}${z(d.getUTCMinutes())}${z(d.getUTCSeconds())}Z) >>`
    );
    const inf = n();
    O[0] = `<< /Type /Catalog /Pages 2 0 R /Lang (${this.info.lang}) /ViewerPreferences << /DisplayDocTitle true >>${ol} >>`;
    O[1] = `<< /Type /Pages /Count ${kids.length} /Kids [${kids.map((k) => k + " 0 R").join(" ")}] >>`;
    const parts = [],
      off = [];
    let len = 0;
    const put = (x) => {
      const u = typeof x === "string" ? enc.encode(x) : x;
      parts.push(u);
      len += u.length;
    };
    put("%PDF-1.7\n");
    put(Uint8Array.of(37, 226, 227, 207, 211, 10));
    O.forEach((o, i) => {
      off.push(len);
      put(`${i + 1} 0 obj\n`);
      if (typeof o === "string") put(o);
      else {
        put(o.dict + "\nstream\n");
        put(o.z);
        put("\nendstream");
      }
      put("\nendobj\n");
    });
    const xr = len;
    put(
      `xref\n0 ${O.length + 1}\n0000000000 65535 f \n${off.map((v) => String(v).padStart(10, "0") + " 00000 n \n").join("")}trailer\n<< /Size ${O.length + 1} /Root 1 0 R /Info ${inf} 0 R >>\nstartxref\n${xr}\n%%EOF\n`
    );
    const out = new Uint8Array(len);
    let q = 0;
    for (const p of parts) {
      out.set(p, q);
      q += p.length;
    }
    return out;
  }
}
export const circlePath = (x, y, r, ry = r) => {
  const k = 0.5523,
    a = r * k,
    b = ry * k;
  return [
    ["M", x + r, y],
    ["C", x + r, y + b, x + a, y + ry, x, y + ry],
    ["C", x - a, y + ry, x - r, y + b, x - r, y],
    ["C", x - r, y - b, x - a, y - ry, x, y - ry],
    ["C", x + a, y - ry, x + r, y - b, x + r, y],
    ["Z"]
  ];
};
export const PDF_FONTS = {
  sans: "pdf-sans.ttf",
  bold: "pdf-sans-bold.ttf",
  wide: "pdf-wide.ttf",
  serif: "pdf-serif.ttf",
  italic: "pdf-serif-italic.ttf"
};
