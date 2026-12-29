// Geodazi core — any file in, the right reader chosen from its content (never from its name alone); archives are opened, Hatanaka is expanded.
import { toText, gunzip, uncompressZ, unzip } from "./bytes.js";
import { isCrinex, crx2rnx } from "./hatanaka.js";
import { parseObs, parseNav, parseMet } from "./rinex.js";
import { writeObs } from "./rinex.js";
import { parseSp3, parseClk, parseErp, parseIonex, parseAntex } from "./eph.js";
import { parseGnssLog, phoneReport, RawClock } from "./gnsslogger.js";
import { unpackRaw } from "./live.js";
import { RtcmReader, ObsStore } from "./rtcm3.js";
import { parseTro } from "./tropo.js";
import { parseResult } from "./compare.js";
import { parseBlq } from "./models.js";
import { readXlsx } from "./xlsx.js";
import { fmtGps } from "./time.js";
import { M } from "./msg.js";
import { isSsc, parseSsc } from "./reduce.js";
import { pdfText } from "./pdftext.js";
export const KIND = {
  obs: M("Gözlem", "Observations"),
  nav: M("Yayın yörüngesi", "Broadcast orbits"),
  sp3: M("Hassas yörünge", "Precise orbits"),
  clk: M("Uydu saatleri", "Satellite clocks"),
  erp: M("Dünya dönmesi", "Earth rotation"),
  ionex: M("İyonosfer haritası", "Ionosphere map"),
  met: M("Hava ölçüleri", "Weather record"),
  antex: M("Anten kalibrasyonu", "Antenna calibration"),
  tro: M("Troposfer sonucu", "Troposphere result"),
  ssc: M("ITRF koordinat listesi", "ITRF coordinate list"),
  result: M("Koordinat sonucu", "Coordinate result"),
  blq: M("Okyanus yüklemesi", "Ocean loading"),
  table: M("Tablo", "Table"),
  text: M("Metin", "Text"),
  pdf: M("PDF", "PDF"),
  unknown: M("Tanınmadı", "Not recognised")
};
const head = (u) => toText(u.subarray(0, Math.min(u.length, 6000)));
export async function openFile(name, u8, depth = 0) {
  // -> [{name, kind, data, info}]
  if (u8.length > 3 && u8[0] === 0x50 && u8[1] === 0x4b && u8[2] === 3) {
    if (/\.xls[xm]$/i.test(name)) {
      const sheets = await readXlsx(u8);
      return [{ name, kind: "table", data: { sheets }, info: M(`${sheets.length} sayfa`, `${sheets.length} sheets`) }];
    }
    if (depth > 2) return [];
    const out = [];
    for (const f of await unzip(u8)) {
      if (/(^|\/)(__MACOSX|\.DS_Store|\._)/.test(f.name) || f.name.endsWith("/") || !f.data.length) continue;
      try {
        out.push(...(await openFile(f.name.split("/").pop(), f.data, depth + 1)));
      } catch (e) {
        out.push({
          name: f.name.split("/").pop(),
          kind: "unknown",
          data: null,
          info: e.msg || M(e.message, e.message)
        });
      }
    }
    return out;
  }
  if (u8[0] === 0x1f && u8[1] === 0x8b) return openFile(name.replace(/\.gz$/i, ""), await gunzip(u8), depth + 1);
  if (u8[0] === 0x1f && u8[1] === 0x9d) return openFile(name.replace(/\.Z$/i, ""), uncompressZ(u8), depth + 1);
  if (u8[0] === 0x25 && u8[1] === 0x50 && u8[2] === 0x44 && u8[3] === 0x46) {
    let t = "";
    try {
      t = await pdfText(u8);
    } catch {
      /* damaged file */
    }
    try {
      const r = parseResult(t);
      return [
        {
          name,
          kind: "result",
          data: r,
          info: M(
            `${r[0].source} raporu: ${r[0].name || "nokta"}${r.length > 1 ? ` ve ${r.length - 1} dayanak` : ""}`,
            `${r[0].source} report: ${r[0].name || "point"}${r.length > 1 ? ` and ${r.length - 1} reference stations` : ""}`
          )
        }
      ];
    } catch {
      /* no coordinates inside */
    }
    return [
      {
        name,
        kind: "pdf",
        data: null,
        info: /RINEX VERSION/.test(t)
          ? M(
              "RINEX'in PDF çıktısı. Hesap için özgün .rnx ya da .crx dosyasını bırak.",
              "A printout of a RINEX file. Drop the original .rnx or .crx file for computing."
            )
          : M(
              "Bu PDF'te AUSPOS ya da CSRS koordinatı bulunamadı.",
              "No AUSPOS or CSRS coordinate was found in this PDF."
            )
      }
    ];
  }
  if (u8.length > 7 && toText(u8.subarray(0, 7)) === "GZRAW1\n") {
    const g = readRaw(u8),
      r = phoneReport(g);
    if (!g.ep.length)
      return [
        {
          name,
          kind: "unknown",
          data: null,
          info: M("Kayıtta kullanılabilir epok yok", "The recording holds no usable epoch")
        }
      ];
    return [
      {
        name,
        kind: "obs",
        data: g,
        info: M(
          `${fmtGps(g.ep[0].t).slice(0, 16)} – ${fmtGps(g.ep[g.ep.length - 1].t).slice(11, 16)}, ${g.ep.length} epok${g.every > 1 ? `, büyük kayıt: ${g.every} saniyede bir alındı` : ""}`,
          `${fmtGps(g.ep[0].t).slice(0, 16)} – ${fmtGps(g.ep[g.ep.length - 1].t).slice(11, 16)}, ${g.ep.length} epochs${g.every > 1 ? `, large recording: every ${g.every} seconds taken` : ""}`
        ),
        phone: r
      }
    ];
  }
  if (u8[0] === 0xd3 && (u8[1] & 0xfc) === 0) return [fromRtcm(name, u8)];
  const h = head(u8),
    first = h.slice(0, 81),
    one = (kind, data, info) => [
      { name, kind, data, info, ...(/^(obs|nav|sp3|met)$/.test(kind) ? { raw: all() } : {}) }
    ],
    span = (o) =>
      M(
        `${fmtGps(o.ep[0].t).slice(0, 16)} – ${fmtGps(o.ep[o.ep.length - 1].t).slice(o.ep[o.ep.length - 1].t - o.ep[0].t > 80000 ? 0 : 11, 16)}, ${o.ep.length} epok`,
        `${fmtGps(o.ep[0].t).slice(0, 16)} – ${fmtGps(o.ep[o.ep.length - 1].t).slice(o.ep[o.ep.length - 1].t - o.ep[0].t > 80000 ? 0 : 11, 16)}, ${o.ep.length} epochs`
      );
  let whole;
  const all = () => (whole ??= toText(u8));
  if (isSsc(h) || (h.startsWith("{\\rtf") && isSsc(all().slice(0, 40000)))) {
    const d = parseSsc(all()),
      n = Object.keys(d.st).length;
    return one(
      "ssc",
      d,
      M(
        `${d.frame}, epok ${d.epoch.toFixed(1)}, ${n} istasyon`,
        `${d.frame}, epoch ${d.epoch.toFixed(1)}, ${n} stations`
      )
    );
  }
  if (isCrinex(h))
    return openFile(
      name.replace(/\.crx$/i, ".rnx").replace(/\.(\d\d)d$/i, ".$1o"),
      new TextEncoder().encode(crx2rnx(all())),
      depth + 1
    );
  if (/RINEX VERSION \/ TYPE/.test(first)) {
    const ty = first[20].toUpperCase();
    if (ty === "O" || /OBSERVATION/i.test(first)) {
      const o = parseObs(all());
      return o.ep.length
        ? one("obs", o, span(o))
        : one("unknown", null, M("Dosyada epok yok", "The file has no epochs"));
    }
    if (ty === "M" || /METEO/i.test(first)) {
      const m = parseMet(all());
      return one("met", m, M(`${m.ep.length} kayıt`, `${m.ep.length} records`));
    }
    if (ty === "C" || /CLOCK/i.test(first)) {
      const c = parseClk(all());
      return one(
        "clk",
        c,
        M(
          `${Object.keys(c.sat).length} uydu, ${Math.round(c.interval)} s`,
          `${Object.keys(c.sat).length} satellites, ${Math.round(c.interval)} s`
        )
      );
    }
    const n = parseNav(all()),
      k = Object.values(n.eph).reduce((s, L) => s + L.length, 0);
    return one(
      "nav",
      n,
      M(`${Object.keys(n.eph).length} uydu, ${k} efemeris`, `${Object.keys(n.eph).length} satellites, ${k} ephemerides`)
    );
  }
  if (/^#[a-d][PV]/.test(h)) {
    const s = parseSp3(all()),
      S = Object.keys(s.pos || s.sat || {}),
      sys = [...new Set(S.map((x) => x[0]))].join("");
    return one(
      "sp3",
      s,
      M(
        `${S.length} uydu (${sys}), ${Math.round((s.t[1] - s.t[0]) / 60)} dk`,
        `${S.length} satellites (${sys}), ${Math.round((s.t[1] - s.t[0]) / 60)} min`
      )
    );
  }
  if (/IONEX VERSION/.test(first)) return one("ionex", parseIonex(all()), M("Küresel TEC haritası", "Global TEC map"));
  if (/ANTEX VERSION/.test(first)) {
    const a = parseAntex(all());
    return one(
      "antex",
      a,
      M(
        `${a.sat.length} uydu, ${Object.keys(a.rec).length} alıcı anteni`,
        `${a.sat.length} satellite and ${Object.keys(a.rec).length} receiver antennas`
      )
    );
  }
  if (/^%=TRO/.test(h) || /\+TROP\/SOLUTION/.test(h)) {
    const t = parseTro(all());
    return one("tro", t, M(`${t.ep.length} zenit gecikmesi`, `${t.ep.length} zenith delays`));
  }
  if (/# Raw,/.test(h) || /^Raw,/m.test(h)) {
    const g = parseGnssLog(all()),
      r = phoneReport(g);
    return [{ name, kind: "obs", data: g, info: span(g), phone: r }];
  }
  if (/MJD/.test(h) && /X-?P|Xpole|XPO/i.test(h)) {
    const e = parseErp(all());
    if (e.length) return one("erp", e, M(`${e.length} gün`, `${e.length} days`));
  }
  if (/\$\$ Ocean loading|\$\$ COLUMN ORDER/i.test(h))
    return one("blq", parseBlq(all()), M("BLQ katsayıları", "BLQ coefficients"));
  if (/\.(csv|tsv)$/i.test(name) || (/\.txt$/i.test(name) && /[;\t].*[;\t]/.test(first)))
    return one("table", { sheets: [{ name, rows: csv(all()) }] }, M("Tablo", "Table"));
  try {
    const r = parseResult(all());
    return one("result", r, M(`${r[0].source}: ${r.length} nokta`, `${r[0].source}: ${r.length} points`));
  } catch {
    /* not a coordinate list */
  }
  return one(
    u8.subarray(0, 2000).some((b) => b === 0) ? "unknown" : "text",
    { text: u8.length < 2e6 ? all() : "" },
    M("İçeriği tanınmadı", "Content not recognised")
  );
}
export const csv = (t) => {
  const d = [";", "\t", ","]
    .map((c) => [c, (t.slice(0, 2000).match(new RegExp(c === "\t" ? "\\t" : c, "g")) || []).length])
    .sort((a, b) => b[1] - a[1])[0][0];
  return t
    .replace(/^\ufeff/, "")
    .split(/\r?\n/)
    .filter((l) => l.trim())
    .map((l) =>
      l.split(d).map((c) => {
        c = c.trim().replace(/^"|"$/g, "");
        const n = d === ";" ? c.replace(/\.(?=\d{3}(\D|$))/g, (m) => (/,/.test(c) ? "" : m)).replace(",", ".") : c;
        return c !== "" && /^[-+]?\d*\.?\d+(e[-+]?\d+)?$/i.test(n) ? +n : c;
      })
    );
};
function fromRtcm(name, u8) {
  const S = new ObsStore(),
    eph = {};
  let r = new RtcmReader(null),
    t0 = Date.now() / 1000 - 315964800;
  const m = name.match(/(20\d\d)[-_]?(\d\d)[-_]?(\d\d)/);
  if (m) t0 = Date.UTC(+m[1], +m[2] - 1, +m[3], 12) / 1000 - 315964800;
  r = new RtcmReader(t0);
  let sta = null;
  for (const x of r.push(u8)) {
    if (x.type === "obs") S.add(x.t, x.list);
    else if (x.type === "eph") (eph[x.eph.sat] ||= []).push(x.eph);
    else if (x.type === "station") sta = x;
  }
  if (sta) S.hdr.pos = sta.X;
  S.hdr.slot = r.slot;
  return S.ep.length
    ? {
        name,
        kind: "obs",
        data: { hdr: S.hdr, ep: S.ep, types: S.types, eph },
        info: M(`RTCM 3, ${S.ep.length} epok`, `RTCM 3, ${S.ep.length} epochs`)
      }
    : {
        name,
        kind: "unknown",
        data: null,
        info: M("RTCM akışında gözlem yok", "The RTCM stream holds no observations")
      };
}
// Recording of the Geodazi app: "GZRAW1", a line of JSON, then length + packed epoch. A cut-off tail is ignored.
export function eachRaw(u8, on) {
  const d = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let i = 7;
  while (i < u8.length && u8[i] !== 10) i++;
  let head = {};
  try {
    head = JSON.parse(toText(u8.subarray(7, i)));
  } catch {
    /* header damaged: the epochs still stand */
  }
  i++;
  while (i + 4 <= u8.length) {
    const n = d.getUint32(i);
    if (n < 43 || n > 13000 || i + 4 + n > u8.length) break;
    const e = unpackRaw(u8.subarray(i + 4, i + 4 + n));
    if (e) on(e);
    i += 4 + n;
  }
  return head;
}
// Keeps every n-th second. A phase break in an epoch that is left out is carried to the next one that stays.
export class Thin {
  constructor(every = 1) {
    this.every = every;
    this.good = new Map();
    this.n = 0;
    this.first = true;
  }
  pass(q) {
    if (this.every <= 1) return true;
    if (Math.round(q.t) % this.every) {
      this.n++;
      for (const o of q.list)
        if (o.L && !(o.lli & 1)) this.good.set(o.sat + o.code, (this.good.get(o.sat + o.code) || 0) + 1);
      return false;
    }
    if (!this.first && this.n)
      for (const o of q.list) if (o.L && (this.good.get(o.sat + o.code) || 0) < this.n) o.lli = (o.lli || 0) | 1;
    this.good.clear();
    this.n = 0;
    this.first = false;
    return true;
  }
}
// a day at one epoch a second is about 260 MB; for computing, a few seconds between the epochs lose nothing
export const thinFor = (bytes) => (bytes > 3e8 ? 15 : bytes > 6e7 ? 5 : 1);
export function readRaw(u8, { every = thinFor(u8.length) } = {}) {
  const S = new ObsStore(),
    R = new RawClock(),
    F = new Thin(every),
    h = eachRaw(u8, (e) => {
      const q = R.epoch(e.clk, e.list);
      if (q && !(S.ep.length && q.t <= S.ep[S.ep.length - 1].t) && F.pass(q)) S.add(q.t, q.list);
    }),
    d = [];
  for (let i = 1; i < Math.min(300, S.ep.length); i++) d.push(S.ep[i].t - S.ep[i - 1].t);
  d.sort((a, b) => a - b);
  Object.assign(S.hdr, {
    ver: 3.05,
    marker: h.marker || "PHONE",
    recType: [h.man, h.model].filter(Boolean).join(" ") || "ANDROID",
    antType: "",
    interval: Math.round((d[d.length >> 1] || 1) * 10) / 10,
    slot: R.slot,
    phone: true,
    dHEN: [+h.antH || 0, 0, 0],
    program: h.app || "geodazi"
  });
  return { hdr: S.hdr, ep: S.ep, types: S.types, stat: R.stat, fix: [], head: h, every };
}
// ---- the same for recordings too large for the memory of a phone: read and written piece by piece
export async function eachRawStream(chunks, on) {
  let b = new Uint8Array(0),
    head = null;
  for await (const c of chunks) {
    const u = new Uint8Array(b.length + c.length);
    u.set(b);
    u.set(c, b.length);
    b = u;
    let i = 0;
    if (!head) {
      const z = b.indexOf(10, 7);
      if (z < 0) continue;
      try {
        head = JSON.parse(toText(b.subarray(7, z)));
      } catch {
        head = {};
      }
      i = z + 1;
    }
    const d = new DataView(b.buffer);
    while (i + 4 <= b.length) {
      const n = d.getUint32(i);
      if (n < 43 || n > 13000) return head;
      if (i + 4 + n > b.length) break;
      const e = unpackRaw(b.subarray(i + 4, i + 4 + n));
      if (e) on(e);
      i += 4 + n;
    }
    b = b.slice(i);
  }
  return head || {};
}
export async function* streamOf(response) {
  const r = response.body.getReader();
  for (;;) {
    const { value, done } = await r.read();
    if (done) return;
    yield value;
  }
}
// open() gives the recording from its start each time it is called; write(text) receives the RINEX file in pieces
export async function rawToRinex(open, write, { every = 1, on = null } = {}) {
  const T = new ObsStore(),
    run = async (S, use) => {
      const R = new RawClock(),
        F = new Thin(every);
      let last = -1,
        n = 0;
      const h = await eachRawStream(await open(), (e) => {
        const q = R.epoch(e.clk, e.list);
        if (!q || q.t <= last || !F.pass(q)) return;
        last = q.t;
        use(S.add(q.t, q.list), ++n);
      });
      return { h, R, n };
    };
  let first = null,
    end = null,
    prev = null;
  const D = [],
    a = await run(T, (e, n) => {
      first ??= e;
      end = e;
      if (prev !== null && D.length < 300) D.push(e.t - prev);
      prev = e.t;
      T.ep.length = 0;
      if (n % 2000 === 0) on?.(0, n);
    });
  if (!first) return 0;
  D.sort((x, y) => x - y);
  const h = a.h,
    hdr = {
      ...T.hdr,
      marker: h.marker || "PHONE",
      recType: [h.man, h.model].filter(Boolean).join(" ") || "ANDROID",
      interval: Math.round((D[D.length >> 1] || 1) * 10) / 10,
      slot: a.R.slot,
      dHEN: [+h.antH || 0, 0, 0]
    },
    cut = (s) => {
      const i = s.indexOf("END OF HEADER");
      return [s.slice(0, s.indexOf("\n", i) + 1), s.slice(s.indexOf("\n", i) + 1)];
    },
    all = Object.fromEntries(Object.keys(T.types).map((s) => [s + "01", T.types[s].map(() => 0)]));
  // the header lists every signal of the session, whichever epoch it appeared in
  write(cut(writeObs({ hdr, types: T.types, ep: [{ ...first, sat: { ...all, ...first.sat } }, end] }))[0]);
  const S = new ObsStore();
  S.types = T.types;
  let L = [];
  const flush = () => {
    if (L.length) write(cut(writeObs({ hdr, types: T.types, ep: L }))[1]);
    L = [];
  };
  const b = await run(S, (e, n) => {
    L.push(e);
    S.ep.length = 0;
    if (L.length >= 400) flush();
    if (n % 2000 === 0) on?.(n / a.n, n);
  });
  flush();
  return b.n;
}
// the same recording as text for other GNSS software that reads GnssLogger files
export function rawToLogger(u8) {
  const C = [
      "utcTimeMillis",
      "TimeNanos",
      "LeapSecond",
      "TimeUncertaintyNanos",
      "FullBiasNanos",
      "BiasNanos",
      "BiasUncertaintyNanos",
      "DriftNanosPerSecond",
      "DriftUncertaintyNanosPerSecond",
      "HardwareClockDiscontinuityCount",
      "Svid",
      "TimeOffsetNanos",
      "State",
      "ReceivedSvTimeNanos",
      "ReceivedSvTimeUncertaintyNanos",
      "Cn0DbHz",
      "PseudorangeRateMetersPerSecond",
      "PseudorangeRateUncertaintyMetersPerSecond",
      "AccumulatedDeltaRangeState",
      "AccumulatedDeltaRangeMeters",
      "AccumulatedDeltaRangeUncertaintyMeters",
      "CarrierFrequencyHz",
      "CarrierCycles",
      "CarrierPhase",
      "CarrierPhaseUncertainty",
      "MultipathIndicator",
      "SnrInDb",
      "ConstellationType",
      "AgcDb",
      "CodeType"
    ],
    L = [];
  const h = eachRaw(u8, (e) => {
    const utc = String(
      (BigInt(e.clk.TimeNanos) - BigInt(e.clk.FullBiasNanos)) / 1000000n +
        315964800000n -
        BigInt((e.clk.LeapSecond || 18) * 1000)
    );
    for (const m of e.list) {
      const o = { ...e.clk, ...m, utcTimeMillis: utc };
      L.push("Raw," + C.map((c) => o[c] ?? "").join(","));
    }
  });
  return `# \n# Header Description:\n# \n# Version: v3.0.0.1 Platform: ${h.sdk || ""} Manufacturer: ${h.man || ""} Model: ${h.model || ""}\n# \n# Raw,${C.join(",")}\n# \n${L.join("\n")}\n`;
}
