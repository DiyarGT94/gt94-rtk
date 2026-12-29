// Geodazi core — the point code: a solved point written as 30 characters that need no server, and its first six as the short name used inside one's own network.
// The long code holds frame, latitude, longitude, height, epoch, precision and antenna height, with a checksum, so a typing error is noticed.
import { ecef2geo, geo2ecef } from "./geo.js";
import { M, fail } from "./msg.js";
const ABC = "0123456789ABCDEFGHJKMNPQRSTVWXYZ", // no I, L, O, U
  FR = ["ITRF2020", "TUREF", "ITRF2014", "ITRF2008", "ED50", "", "", "?"],
  VER = 1,
  R2D = 180 / Math.PI,
  DAY0 = Date.UTC(2000, 0, 1) / 86400000;
const BITS = [
  ["v", 3],
  ["f", 3],
  ["lat", 35],
  ["lon", 36],
  ["h", 25],
  ["day", 15],
  ["sh", 5],
  ["sv", 5],
  ["ant", 13]
];
const crc10 = (n) => {
  // over the 140 bits, most significant first
  let c = 0x3ff;
  for (let i = 139n; i >= 0n; i--) {
    const b = Number((n >> i) & 1n) ^ (c >> 9);
    c = ((c << 1) & 0x3ff) ^ (b ? 0x233 : 0);
  }
  return c;
};
const text = (n, k) => {
  let s = "";
  for (let i = 0; i < k; i++) {
    s = ABC[Number(n & 31n)] + s;
    n >>= 5n;
  }
  return s;
};
const mix = (n) => {
  // the short name: 30 bits that change completely when any digit of the point changes
  let a = 0x811c9dc5;
  for (let i = 0n; i < 150n; i += 8n) a = Math.imul(a ^ Number((n >> i) & 255n), 0x01000193) >>> 0;
  a ^= a >>> 15;
  a = Math.imul(a, 0x2c1b3c6d) >>> 0;
  a ^= a >>> 13;
  return BigInt(a >>> 2);
};
const sig = (s) =>
    Number.isFinite(s) && s > 0 ? Math.max(1, Math.min(31, Math.round(2 * Math.log2(s / 0.0005)) + 1)) : 0,
  unsig = (k) => (k ? 0.0005 * 2 ** ((k - 1) / 2) : NaN);
// p: {x: [X, Y, Z], frame, year (decimal), s: [horizontal, vertical] in metres, ant (antenna height in metres)}
export function pointCode(p) {
  const g = ecef2geo(...p.x),
    y = Number.isFinite(p.year) ? p.year : 2005,
    y0 = Math.floor(y),
    d0 = Date.UTC(y0, 0, 1) / 86400000,
    d1 = Date.UTC(y0 + 1, 0, 1) / 86400000,
    i = FR.indexOf(p.frame),
    lim = (v, n) => {
      const q = BigInt(Math.round(v)),
        m = (1n << BigInt(n)) - 1n;
      return q < 0n ? 0n : q > m ? m : q;
    };
  if (!(g.h > -1000 && g.h < 10000))
    fail(
      "Bu yükseklik koda sığmaz (−1000 ile 10000 m arası).",
      "This height does not fit into a code (−1000 to 10000 m)."
    );
  const F = {
    v: BigInt(VER),
    f: BigInt(i < 0 ? 7 : i),
    lat: lim(((g.lat * R2D + 90) / 180) * 2 ** 35, 35),
    lon: lim(((g.lon * R2D + 180) / 360) * 2 ** 36, 36),
    h: lim(((g.h + 1000) / 11000) * 2 ** 25, 25),
    day: lim(d0 + (y - y0) * (d1 - d0) - DAY0, 15),
    sh: BigInt(sig(p.s?.[0])),
    sv: BigInt(sig(p.s?.[1])),
    ant: lim((p.ant || 0) * 1000, 13)
  };
  let n = 0n;
  for (const [k, b] of BITS) n = (n << BigInt(b)) | F[k];
  n = (n << 10n) | BigInt(crc10(n));
  return { long: text(n, 30).replace(/(.{5})(?=.)/g, "$1-"), short: text(mix(n), 6).replace(/^(.{3})/, "$1-") };
}
export const cleanPoint = (s) =>
  String(s || "")
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, "")
    .replace(/O/g, "0")
    .replace(/[IL]/g, "1");
export const isShort = (s) => /^[0-9A-HJKMNP-TV-Z]{6}$/.test(cleanPoint(s)),
  isLong = (s) => /^[0-9A-HJKMNP-TV-Z]{30}$/.test(cleanPoint(s));
export function readCode(s) {
  const t = cleanPoint(s);
  if (!isLong(t))
    fail(
      "Nokta kodu 30 karakterdir (kısa hâli 6). Eksik ya da fazla karakter var.",
      "A point code has 30 characters (the short form 6). There are too few or too many."
    );
  let n = 0n;
  for (const c of t) n = (n << 5n) | BigInt(ABC.indexOf(c));
  const whole = n,
    c = Number(n & 1023n);
  n >>= 10n;
  if (crc10(n) !== c)
    fail(
      "Nokta kodunda yazım hatası var: denetim rakamı tutmuyor.",
      "There is a typing error in the point code: the check digits do not match."
    );
  const F = {};
  let q = n;
  for (const [k, b] of [...BITS].reverse()) {
    F[k] = Number(q & ((1n << BigInt(b)) - 1n));
    q >>= BigInt(b);
  }
  if (F.v !== VER)
    fail("Bu kod programın daha yeni bir sürümünden.", "This code comes from a newer version of the program.");
  const lat = (F.lat / 2 ** 35) * 180 - 90,
    lon = (F.lon / 2 ** 36) * 360 - 180,
    h = (F.h / 2 ** 25) * 11000 - 1000,
    d = F.day + DAY0,
    Y = new Date(d * 86400000).getUTCFullYear(),
    a = Date.UTC(Y, 0, 1) / 86400000,
    b = Date.UTC(Y + 1, 0, 1) / 86400000;
  return {
    x: geo2ecef(lat / R2D, lon / R2D, h),
    geo: { lat, lon, h },
    frame: FR[F.f] || "?",
    year: Y + (d - a) / (b - a),
    s: [unsig(F.sh), unsig(F.sv)],
    ant: F.ant / 1000,
    long: t.replace(/(.{5})(?=.)/g, "$1-"),
    short: text(mix(whole), 6).replace(/^(.{3})/, "$1-")
  };
}
// find a point by either form in a list of points that carry their codes
export const findPoint = (L, s) => {
  const t = cleanPoint(s);
  return L.find((p) => p.code && (cleanPoint(p.code) === t || cleanPoint(p.id) === t)) || null;
};
export const codeHelp = M(
  "Kısa kod kendi cihazların arasında geçerlidir. Uzun kod koordinatın kendisini taşır; internet ve sunucu gerekmez.",
  "The short code works among your own devices. The long code carries the coordinate itself; no internet or server is needed."
);
