// Geodazi core — file containers: gzip, Unix compress (.Z), ZIP, and a ZIP writer. No dependencies.
import { fail } from "./msg.js";
const te = new TextEncoder(),
  td = new TextDecoder("utf-8"),
  tl = new TextDecoder("latin1");
export const toText = (u8) => {
  const s = td.decode(u8);
  return s.includes("\uFFFD") ? tl.decode(u8) : s;
};
export const toBytes = (s) => te.encode(s);
async function stream(u8, fmt, C) {
  const s = new C(fmt),
    w = s.writable.getWriter();
  w.write(u8).catch(() => {});
  w.close().catch(() => {});
  const r = s.readable.getReader(),
    parts = [];
  let n = 0;
  for (;;) {
    const { done, value } = await r.read();
    if (done) break;
    parts.push(value);
    n += value.length;
  }
  const o = new Uint8Array(n);
  let p = 0;
  for (const x of parts) {
    o.set(x, p);
    p += x.length;
  }
  return o;
}
export const gunzip = (u8) => stream(u8, "gzip", DecompressionStream);
export const inflateRaw = (u8) => stream(u8, "deflate-raw", DecompressionStream);
export const gzip = (u8) => stream(u8, "gzip", CompressionStream);
export const deflateRaw = (u8) => stream(u8, "deflate-raw", CompressionStream);

export function uncompressZ(b) {
  // LZW as written by Unix compress
  if (b[0] !== 0x1f || b[1] !== 0x9d) fail("Bu dosya .Z sıkıştırması değil.", "This is not a .Z (Unix compress) file.");
  const maxbits = b[2] & 31,
    block = (b[2] & 128) !== 0,
    maxmax = 1 << maxbits;
  const prefix = new Uint16Array(65536),
    suffix = new Uint8Array(65536),
    stack = new Uint8Array(65536);
  let out = new Uint8Array(b.length * 4 + 1024),
    op = 0,
    nbits = 9,
    maxcode = 511,
    free = block ? 257 : 256;
  const put = (v) => {
    if (op === out.length) {
      const t = new Uint8Array(out.length * 2);
      t.set(out);
      out = t;
    }
    out[op++] = v;
  };
  for (let i = 0; i < 256; i++) suffix[i] = i;
  let bit = 0,
    base = 3;
  const end = b.length;
  const next = () => {
    // codes are packed in groups of nbits bytes
    const p = base + (bit >> 3);
    if (p + (nbits > 8 ? 1 : 0) >= end + 0 && p >= end) return -1;
    const v = (b[p] | ((b[p + 1] || 0) << 8) | ((b[p + 2] || 0) << 16)) >>> (bit & 7);
    if (base * 8 + bit + nbits > end * 8) return -1;
    bit += nbits;
    return v & ((1 << nbits) - 1);
  };
  const align = () => {
    const g = nbits * 8;
    base += (Math.ceil(bit / g) * g) >> 3;
    bit = 0;
  };
  let old = next();
  if (old < 0) return out.subarray(0, 0);
  let fin = old;
  put(old);
  for (;;) {
    if (free > maxcode && nbits < maxbits) {
      align();
      nbits++;
      maxcode = nbits === maxbits ? maxmax : (1 << nbits) - 1;
    }
    let code = next();
    if (code < 0) break;
    if (code === 256 && block) {
      align();
      nbits = 9;
      maxcode = 511;
      free = 257;
      prefix.fill(0, 0, 256);
      code = next();
      if (code < 0) break;
      old = fin = code;
      put(code);
      continue;
    }
    const inc = code;
    let sp = 0;
    if (code >= free) {
      if (code > free) fail(".Z dosyası bozuk.", "The .Z file is damaged.");
      stack[sp++] = fin;
      code = old;
    }
    while (code >= 256) {
      stack[sp++] = suffix[code];
      code = prefix[code];
    }
    fin = suffix[code];
    stack[sp++] = fin;
    while (sp > 0) put(stack[--sp]);
    if (free < maxmax) {
      prefix[free] = old;
      suffix[free] = fin;
      free++;
    }
    old = inc;
  }
  return out.slice(0, op);
}
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[i] = c >>> 0;
  }
  return t;
})();
export function crc32(u8) {
  let c = 0xffffffff;
  for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
export async function unzip(u8) {
  // [{name, data}]
  const v = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let e = u8.length - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) fail("ZIP dosyası bozuk ya da eksik inmiş.", "The ZIP file is damaged or incomplete.");
  const n = v.getUint16(e + 10, true);
  let p = v.getUint32(e + 16, true);
  const out = [];
  for (let i = 0; i < n; i++) {
    const m = v.getUint16(p + 10, true),
      cs = v.getUint32(p + 20, true),
      nl = v.getUint16(p + 28, true),
      xl = v.getUint16(p + 30, true),
      cl = v.getUint16(p + 32, true),
      lo = v.getUint32(p + 42, true);
    const name = toText(u8.subarray(p + 46, p + 46 + nl));
    p += 46 + nl + xl + cl;
    if (name.endsWith("/") || name.startsWith("__MACOSX/") || name.endsWith(".DS_Store")) continue;
    const q = lo + 30 + v.getUint16(lo + 26, true) + v.getUint16(lo + 28, true),
      raw = u8.subarray(q, q + cs);
    out.push({ name, data: m === 0 ? raw.slice() : m === 8 ? await inflateRaw(raw) : null });
  }
  return out.filter((f) => f.data);
}
export async function zip(files, when = new Date()) {
  // files: [{name, data: Uint8Array|string}]
  const parts = [],
    dir = [];
  let off = 0;
  const dt = ((when.getFullYear() - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate(),
    tm = (when.getHours() << 11) | (when.getMinutes() << 5) | (when.getSeconds() >> 1);
  for (const f of files) {
    const nm = te.encode(f.name),
      raw = typeof f.data === "string" ? te.encode(f.data) : f.data,
      z = await deflateRaw(raw),
      use = z.length < raw.length,
      d = use ? z : raw,
      crc = crc32(raw);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true);
    h.setUint16(4, 20, true);
    h.setUint16(6, 0x800, true);
    h.setUint16(8, use ? 8 : 0, true);
    h.setUint16(10, tm, true);
    h.setUint16(12, dt, true);
    h.setUint32(14, crc, true);
    h.setUint32(18, d.length, true);
    h.setUint32(22, raw.length, true);
    h.setUint16(26, nm.length, true);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true);
    c.setUint16(4, 20, true);
    c.setUint16(6, 20, true);
    c.setUint16(8, 0x800, true);
    c.setUint16(10, use ? 8 : 0, true);
    c.setUint16(12, tm, true);
    c.setUint16(14, dt, true);
    c.setUint32(16, crc, true);
    c.setUint32(20, d.length, true);
    c.setUint32(24, raw.length, true);
    c.setUint16(28, nm.length, true);
    c.setUint32(42, off, true);
    parts.push(new Uint8Array(h.buffer), nm, d);
    dir.push(new Uint8Array(c.buffer), nm);
    off += 30 + nm.length + d.length;
  }
  const ds = dir.reduce((s, x) => s + x.length, 0),
    e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true);
  e.setUint16(8, files.length, true);
  e.setUint16(10, files.length, true);
  e.setUint32(12, ds, true);
  e.setUint32(16, off, true);
  const all = [...parts, ...dir, new Uint8Array(e.buffer)],
    o = new Uint8Array(off + ds + 22);
  let p = 0;
  for (const x of all) {
    o.set(x, p);
    p += x.length;
  }
  return o;
}
