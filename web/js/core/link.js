// Geodazi core — closed radio group: every packet between base, rover, tractor and drone is encrypted and authenticated (AES-256-GCM).
// Header 20 bytes: "GZ" | version | type | network id (4) | sender (4) | counter (8). The header is authenticated, the nonce is sender + counter.
// The counter is the send time in microseconds and never goes back, so a recorded packet cannot be replayed later.
import { fail } from "./msg.js";
const sub = () =>
    globalThis.crypto?.subtle ||
    fail(
      "Bu sayfa güvenli bağlamda açılmadı; şifreleme kullanılamıyor. Sayfayı https ya da localhost üzerinden aç.",
      "This page was not opened in a secure context, so encryption is unavailable. Open it over https or localhost."
    ),
  te = new TextEncoder(),
  A32 = "ABCDEFGHJKMNPQRSTVWXYZ23456789";
export const TYPE = {
  OBS: 1,
  STATION: 2,
  EPH: 3,
  SOLUTION: 4,
  PING: 5,
  PONG: 6,
  MISSION: 7,
  STATUS: 8,
  COMMAND: 9,
  POINTS: 10,
  CODES: 11
};
export function newPairCode() {
  const r = new Uint8Array(25),
    out = [];
  while (out.length < 25) {
    crypto.getRandomValues(r);
    for (const b of r) if (b < 240 && out.length < 25) out.push(A32[b % 30]);
  }
  return out.join("").replace(/(.{5})(?=.)/g, "$1-");
} // 25 symbols, 122 bits
export const cleanCode = (s) =>
  String(s)
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .replace(/0/g, "O")
    .replace(/O/g, "Q")
    .replace(/[I1L]/g, "J")
    .replace(/U/g, "V");
export async function deriveNet(code) {
  // pair code -> network id and key; the code itself never travels
  const c = cleanCode(code);
  if (c.length < 25) fail("Eşleme kodu 25 karakter olmalı.", "The pairing code must have 25 characters.");
  const s = sub(),
    base = await s.importKey("raw", te.encode(c), "HKDF", false, ["deriveBits"]),
    hk = (info, n) =>
      s.deriveBits(
        { name: "HKDF", hash: "SHA-256", salt: te.encode("geodazi-link-v1"), info: te.encode(info) },
        base,
        n * 8
      ),
    raw = new Uint8Array(await hk("key", 32)),
    id = new Uint8Array(await hk("net", 4));
  return {
    id,
    raw,
    key: await s.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]),
    name: Array.from(id, (b) => b.toString(16).padStart(2, "0")).join("")
  };
}
const put64 = (d, o, v) => {
    d.setUint32(o, Math.floor(v / 2 ** 32));
    d.setUint32(o + 4, v >>> 0);
  },
  get64 = (d, o) => d.getUint32(o) * 2 ** 32 + d.getUint32(o + 4);
export class SecureLink {
  constructor(net, sender, { maxAge = 120, now = () => Date.now() } = {}) {
    this.net = net;
    this.sender = sender >>> 0;
    this.now = now;
    this.maxAge = maxAge;
    this.c = 0;
    this.seen = new Map();
    this.stat = { sent: 0, ok: 0, foreign: 0, forged: 0, replay: 0, late: 0 };
  }
  async seal(type, payload) {
    const h = new Uint8Array(20),
      d = new DataView(h.buffer);
    this.c = Math.max(this.c + 1, this.now() * 1000);
    h[0] = 71;
    h[1] = 90;
    h[2] = 1;
    h[3] = type;
    h.set(this.net.id, 4);
    d.setUint32(8, this.sender);
    put64(d, 12, this.c);
    const ct = new Uint8Array(
        await sub().encrypt(
          { name: "AES-GCM", iv: h.slice(8, 20), additionalData: h, tagLength: 128 },
          this.net.key,
          payload
        )
      ),
      f = new Uint8Array(20 + ct.length);
    f.set(h);
    f.set(ct, 20);
    this.stat.sent++;
    return f;
  }
  async open(f) {
    // {type, sender, time, payload} or null; anything foreign, altered, repeated or old is dropped and counted
    if (
      f.length < 36 ||
      f[0] !== 71 ||
      f[1] !== 90 ||
      f[2] !== 1 ||
      f[4] !== this.net.id[0] ||
      f[5] !== this.net.id[1] ||
      f[6] !== this.net.id[2] ||
      f[7] !== this.net.id[3]
    ) {
      this.stat.foreign++;
      return null;
    }
    const d = new DataView(f.buffer, f.byteOffset, f.length),
      s = d.getUint32(8),
      c = get64(d, 12),
      w = this.seen.get(s);
    if (s === this.sender) return null;
    if (Math.abs(this.now() - c / 1000) > this.maxAge * 1000) {
      this.stat.late++;
      return null;
    }
    if (w && (c <= w.top - 5e6 || w.set.has(c))) {
      this.stat.replay++;
      return null;
    }
    let p;
    try {
      p = new Uint8Array(
        await sub().decrypt(
          { name: "AES-GCM", iv: f.slice(8, 20), additionalData: f.slice(0, 20), tagLength: 128 },
          this.net.key,
          f.slice(20)
        )
      );
    } catch {
      this.stat.forged++;
      return null;
    }
    const q = w || { top: 0, set: new Set() };
    if (q.set.has(c)) {
      this.stat.replay++;
      return null;
    }
    q.set.add(c);
    q.top = Math.max(q.top, c);
    if (q.set.size > 256)
      for (const x of q.set) {
        if (x < q.top - 5e6 || q.set.size > 256) q.set.delete(x);
        else break;
      }
    this.seen.set(s, q);
    this.stat.ok++;
    return { type: f[3], sender: s, time: c / 1000, payload: p };
  }
}
// length-prefixed packets for a TCP byte stream
export const pack = (f) => {
  const b = new Uint8Array(f.length + 4);
  new DataView(b.buffer).setUint32(0, f.length);
  b.set(f, 4);
  return b;
};
export class Unpacker {
  constructor(max = 1 << 20) {
    this.b = new Uint8Array(0);
    this.max = max;
  }
  push(u) {
    const n = new Uint8Array(this.b.length + u.length);
    n.set(this.b);
    n.set(u, this.b.length);
    const out = [];
    let i = 0;
    while (i + 4 <= n.length) {
      const L = new DataView(n.buffer).getUint32(i);
      if (L > this.max) {
        this.b = new Uint8Array(0);
        return out;
      }
      if (i + 4 + L > n.length) break;
      out.push(n.slice(i + 4, i + 4 + L));
      i += 4 + L;
    }
    this.b = n.slice(i);
    return out;
  }
}
