// Geodazi core — RINEX 2/3/4 observation, navigation and meteo files: reading and writing.
import { cal2gps, gps2cal, utc2gps, ws2gps, WEEK } from "./time.js";
import { freqOf } from "./const.js";
import { fail } from "./msg.js";
const num = (s) => {
  const v = parseFloat(s);
  return Number.isFinite(v) ? v : 0;
};
const numD = (s) => {
  const t = s.trim();
  if (!t) return 0;
  const v = Number(t.replace(/[DdE]/g, "e").replace(/e\s+/, "e"));
  return Number.isFinite(v) ? v : 0;
};
const V2 = {
  C1: "C1C",
  P1: "C1W",
  C2: "C2X",
  P2: "C2W",
  C5: "C5X",
  C7: "C7X",
  C8: "C8X",
  C6: "C6X",
  L1: "L1C",
  L2: "L2W",
  L5: "L5X",
  L7: "L7X",
  L8: "L8X",
  L6: "L6X",
  D1: "D1C",
  D2: "D2W",
  D5: "D5X",
  D7: "D7X",
  D8: "D8X",
  D6: "D6X",
  S1: "S1C",
  S2: "S2W",
  S5: "S5X",
  S7: "S7X",
  S8: "S8X",
  S6: "S6X"
};
const V2R = { P1: "C1P", P2: "C2P", C2: "C2C", L2: "L2P", D2: "D2P", S2: "S2P" };

export function parseObs(text, opt = {}) {
  // {hdr, ep:[{t, flag, clk, sat:{id: Float64Array}, lli:{id: Uint8Array}}], types}
  const h = {
    ver: 0,
    sys: "M",
    marker: "",
    number: "",
    obs: "",
    agency: "",
    recNo: "",
    recType: "",
    recVer: "",
    antNo: "",
    antType: "",
    pos: null,
    dHEN: [0, 0, 0],
    types: {},
    interval: 0,
    first: null,
    last: null,
    timeSys: "GPS",
    leap: 0,
    slot: {},
    shift: {},
    comments: [],
    pgm: ""
  };
  let p = 0,
    n = text.length;
  const line = () => {
    if (p >= n) return null;
    let e = text.indexOf("\n", p);
    if (e < 0) e = n;
    let s = text.slice(p, text.charCodeAt(e - 1) === 13 ? e - 1 : e);
    p = e + 1;
    return s;
  };
  let l,
    cs = "",
    v2t = [];
  const v2raw = [];
  while ((l = line()) !== null) {
    const lab = l.slice(60).trim();
    if (lab === "RINEX VERSION / TYPE") {
      h.ver = parseFloat(l);
      h.sys = (l[40] || "G").trim() || "G";
      if (l[20] !== "O" && !/OBS/i.test(l.slice(20, 40)))
        fail("Bu dosya RINEX gözlem dosyası değil.", "This is not a RINEX observation file.");
    } else if (lab === "PGM / RUN BY / DATE") h.pgm = l.slice(0, 20).trim();
    else if (lab === "COMMENT") h.comments.push(l.slice(0, 60).trimEnd());
    else if (lab === "MARKER NAME") h.marker = l.slice(0, 60).trim();
    else if (lab === "MARKER NUMBER") h.number = l.slice(0, 20).trim();
    else if (lab === "OBSERVER / AGENCY") {
      h.obs = l.slice(0, 20).trim();
      h.agency = l.slice(20, 60).trim();
    } else if (lab === "REC # / TYPE / VERS") {
      h.recNo = l.slice(0, 20).trim();
      h.recType = l.slice(20, 40).trim();
      h.recVer = l.slice(40, 60).trim();
    } else if (lab === "ANT # / TYPE") {
      h.antNo = l.slice(0, 20).trim();
      h.antType = l.slice(20, 40).trimEnd();
    } else if (lab === "APPROX POSITION XYZ") h.pos = [num(l.slice(0, 14)), num(l.slice(14, 28)), num(l.slice(28, 42))];
    else if (lab === "ANTENNA: DELTA H/E/N") h.dHEN = [num(l.slice(0, 14)), num(l.slice(14, 28)), num(l.slice(28, 42))];
    else if (lab === "SYS / # / OBS TYPES") {
      if (l[0] !== " ") {
        cs = l[0];
        h.types[cs] = [];
      }
      for (let i = 7; i + 3 <= 60; i += 4) {
        const t = l.slice(i, i + 3).trim();
        if (t) h.types[cs].push(t);
      }
    } else if (lab === "# / TYPES OF OBSERV") {
      for (let i = 10; i + 2 <= 60; i += 6) {
        const t = l.slice(i, i + 2).trim();
        if (t) v2raw.push(t);
      }
    } else if (lab === "INTERVAL") h.interval = num(l);
    else if (lab === "LEAP SECONDS") h.leap = parseInt(l) || 0;
    else if (lab === "TIME OF FIRST OBS") {
      h.first = l.slice(0, 43);
      h.timeSys = l.slice(48, 51).trim() || (h.sys === "R" ? "GLO" : h.sys === "C" ? "BDT" : "GPS");
    } else if (lab === "GLONASS SLOT / FRQ #") {
      for (let i = 4; i + 6 <= 60; i += 7) {
        const s = l.slice(i, i + 3).trim(),
          k = parseInt(l.slice(i + 3, i + 6));
        if (/^R\d\d$/.test(s) && Number.isFinite(k)) h.slot[s] = k;
      }
    } else if (lab === "SYS / PHASE SHIFT" || lab === "SYS / PHASE SHIFTS") {
      const s = l[0],
        c = l.slice(2, 5).trim(),
        v = num(l.slice(6, 14));
      if (c) (h.shift[s] ||= {})[c] = v;
    } else if (lab === "END OF HEADER") break;
  }
  if (l === null)
    fail("RINEX başlığı tamamlanmamış (END OF HEADER yok).", "The RINEX header is incomplete (no END OF HEADER).");
  const v3 = h.ver >= 3;
  if (!v3) {
    const S = h.sys === "M" ? ["G", "R", "E", "S"] : [h.sys];
    for (const s of S) h.types[s] = v2raw.map((t) => (s === "R" && V2R[t]) || V2[t] || t + " ");
    v2t = v2raw;
  }
  const off = h.timeSys === "GLO" || h.timeSys === "UTC" ? "utc" : h.timeSys === "BDT" ? 14 : 0;
  const t0 = opt.from ?? -Infinity,
    t1 = opt.to ?? Infinity,
    ep = [];
  while ((l = line()) !== null) {
    if (l.length < 20 && !l.trim()) continue;
    let t,
      flag,
      ns,
      clk = null,
      sats = null;
    if (v3) {
      if (l[0] !== ">") continue;
      flag = +l[31] || 0;
      ns = parseInt(l.slice(32, 35)) || 0;
      if (flag > 1) {
        for (let i = 0; i < ns; i++) line();
        continue;
      }
      t = cal2gps(
        +l.slice(2, 6),
        +l.slice(7, 9),
        +l.slice(10, 12),
        +l.slice(13, 15),
        +l.slice(16, 18),
        +l.slice(18, 29)
      );
      if (l.length > 41 && l.slice(41, 56).trim()) clk = +l.slice(41, 56);
    } else {
      flag = +l[28] || 0;
      ns = parseInt(l.slice(29, 32)) || 0;
      if (flag > 1) {
        for (let i = 0; i < ns; i++) line();
        continue;
      }
      if (!l.slice(0, 26).trim()) continue;
      const y = +l.slice(1, 3);
      t = cal2gps(
        y < 80 ? 2000 + y : 1900 + y,
        +l.slice(4, 6),
        +l.slice(7, 9),
        +l.slice(10, 12),
        +l.slice(13, 15),
        +l.slice(15, 26)
      );
      if (l.length > 68 && l.slice(68, 80).trim()) clk = +l.slice(68, 80);
      sats = [];
      let q = l;
      for (let i = 0; i < ns; i++) {
        if (i && i % 12 === 0) q = line() || "";
        const k = 32 + 3 * (i % 12);
        let s = q.slice(k, k + 3);
        if (s[0] === " ") s = (h.sys === "M" ? "G" : h.sys) + s.slice(1);
        sats.push(s.replace(" ", "0"));
      }
    }
    if (off === "utc") t = utc2gps(t);
    else t += off;
    const e = { t, flag, clk, sat: {}, lli: {} },
      keep = t >= t0 - 1e-6 && t <= t1 + 1e-6;
    for (let i = 0; i < ns; i++) {
      let s, src;
      const T = v3 ? null : v2t;
      if (v3) {
        src = line();
        if (src === null) break;
        s = src.slice(0, 3).replace(" ", "0");
      } else {
        s = sats[i];
        const rows = Math.ceil(T.length / 5);
        src = "   ";
        for (let r = 0; r < rows; r++) src += (line() || "").padEnd(80).slice(0, 80);
      }
      if (!keep) continue;
      const ty = h.types[s[0]];
      if (!ty) continue;
      const m = ty.length,
        v = new Float64Array(m),
        f = new Uint8Array(m);
      for (let k = 0, q = 3; k < m; k++, q += 16) {
        if (q >= src.length) break;
        const x = parseFloat(src.slice(q, q + 14));
        if (x) v[k] = x;
        const c = src.charCodeAt(q + 14);
        if (c >= 48 && c <= 57) f[k] = c - 48;
      }
      e.sat[s] = v;
      e.lli[s] = f;
    }
    if (keep) ep.push(e);
    else if (t > t1) break;
  }
  if (ep.length > 1) {
    const d = [];
    for (let i = 1; i < Math.min(ep.length, 400); i++) d.push(ep[i].t - ep[i - 1].t);
    d.sort((a, b) => a - b);
    const med = d[d.length >> 1];
    if (med > 0)
      h.interval = Math.abs(med - Math.round(med * 1000) / 1000) < 1e-4 ? Math.round(med * 1000) / 1000 : med;
  }
  h.t0 = ep.length ? ep[0].t : 0;
  h.t1 = ep.length ? ep[ep.length - 1].t : 0;
  return { hdr: h, ep, types: h.types };
}

// ---- navigation ------------------------------------------------------------------------------------------
const KEP = [
  "af0",
  "af1",
  "af2",
  "iode",
  "crs",
  "dn",
  "M0",
  "cuc",
  "e",
  "cus",
  "sqrtA",
  "toe",
  "cic",
  "OM0",
  "cis",
  "i0",
  "crc",
  "om",
  "OMd",
  "idot",
  "code",
  "week",
  "l2p",
  "acc",
  "hlth",
  "tgd",
  "iodc",
  "ttr",
  "fit"
];
export function parseNav(text) {
  // {eph:{G01:[..]}, iono:{}, leap}
  const L = text.split(/\r?\n/),
    out = { eph: {}, iono: {}, leap: 0, ver: 0, sys: "" };
  let i = 0;
  const ver = (out.ver = parseFloat(L[0]));
  const typ = L[0][20],
    v2sys = typ === "G" ? "R" : typ === "H" ? "S" : typ === "L" ? "E" : "G";
  if (!/N|G|H|L|E/.test(typ) && !/NAV/i.test(L[0]))
    fail("Bu dosya RINEX navigasyon dosyası değil.", "This is not a RINEX navigation file.");
  out.sys = ver >= 3 ? L[0][40] : v2sys;
  for (; i < L.length; i++) {
    const l = L[i],
      lab = l.slice(60).trim();
    if (lab === "IONOSPHERIC CORR") {
      const k = l.slice(0, 4).trim(),
        a = [0, 1, 2, 3].map((j) => numD(l.slice(5 + 12 * j, 17 + 12 * j)));
      if (!out.iono[k]) out.iono[k] = a;
    } else if (lab === "ION ALPHA") out.iono.GPSA = [0, 1, 2, 3].map((j) => numD(l.slice(2 + 12 * j, 14 + 12 * j)));
    else if (lab === "ION BETA") out.iono.GPSB = [0, 1, 2, 3].map((j) => numD(l.slice(2 + 12 * j, 14 + 12 * j)));
    else if (lab === "LEAP SECONDS") out.leap = parseInt(l) || 0;
    else if (lab === "END OF HEADER") {
      i++;
      break;
    }
  }
  const pad = ver >= 3 ? 4 : 3,
    first = ver >= 3 ? 23 : 22;
  let kind = "EPH";
  while (i < L.length) {
    let l = L[i];
    if (!l || !l.trim()) {
      i++;
      continue;
    }
    if (l[0] === ">") {
      kind = l.slice(2, 5);
      const msg = l.slice(10, 14).trim();
      i++;
      if (kind !== "EPH") {
        if (kind === "ION") {
          const s = l.slice(6, 7),
            g = [];
          let j = i;
          while (j < L.length && L[j] && L[j][0] !== ">") {
            const x = L[j];
            for (let q = j === i ? 23 : 4; q < 80; q += 19) g.push(numD(x.slice(q, q + 19)));
            j++;
          }
          if (s === "G" && /LNAV/.test(msg) && !out.iono.GPSA) {
            out.iono.GPSA = g.slice(0, 4);
            out.iono.GPSB = g.slice(4, 8);
          }
          if (s === "C" && !out.iono.BDSA) {
            out.iono.BDSA = g.slice(0, 4);
            out.iono.BDSB = g.slice(4, 8);
          }
          if (s === "E" && !out.iono.GAL) out.iono.GAL = g.slice(0, 3);
          i = j;
        } else while (i < L.length && L[i] && L[i][0] !== ">") i++;
        continue;
      }
      if (/CNV|CNAV/.test(msg)) {
        while (i < L.length && L[i] && L[i][0] !== ">") i++;
        continue;
      }
      l = L[i];
    }
    let sat, t;
    if (ver >= 3) {
      sat = l.slice(0, 3).replace(" ", "0");
      t = cal2gps(
        +l.slice(4, 8),
        +l.slice(9, 11),
        +l.slice(12, 14),
        +l.slice(15, 17),
        +l.slice(18, 20),
        +l.slice(21, 23)
      );
    } else {
      sat = v2sys + l.slice(0, 2).trim().padStart(2, "0");
      const y = +l.slice(3, 5);
      t = cal2gps(
        y < 80 ? 2000 + y : 1900 + y,
        +l.slice(6, 8),
        +l.slice(9, 11),
        +l.slice(12, 14),
        +l.slice(15, 17),
        parseFloat(l.slice(17, 22)) || 0
      );
    }
    const s = sat[0],
      rows = s === "R" || s === "S" ? (ver >= 3.05 && s === "R" ? 4 : 3) : 7,
      v = [];
    for (let q = first; q < first + 57; q += 19) v.push(numD(l.slice(q, q + 19)));
    i++;
    let r = 0;
    for (; r < rows && i < L.length; r++, i++) {
      const x = L[i];
      if (!x || (ver >= 3 && /^[A-Z>]/.test(x))) break;
      for (let q = pad; q < pad + 76; q += 19) v.push(numD(x.slice(q, q + 19)));
    }
    if (r < 3) continue;
    let e;
    if (s === "R") {
      const toc = utc2gps(t),
        tk = v[2];
      e = {
        sat,
        toc,
        toe: toc,
        taun: -v[0],
        gamn: v[1],
        tk,
        pos: [v[3] * 1e3, v[7] * 1e3, v[11] * 1e3],
        vel: [v[4] * 1e3, v[8] * 1e3, v[12] * 1e3],
        acc: [v[5] * 1e3, v[9] * 1e3, v[13] * 1e3],
        hlth: v[6],
        frq: v[10] > 128 ? v[10] - 256 : v[10],
        age: v[14]
      };
    } else if (s === "S") {
      e = {
        sat,
        toc: t,
        toe: t,
        af0: v[0],
        af1: v[1],
        pos: [v[3] * 1e3, v[7] * 1e3, v[11] * 1e3],
        vel: [v[4] * 1e3, v[8] * 1e3, v[12] * 1e3],
        acc: [v[5] * 1e3, v[9] * 1e3, v[13] * 1e3],
        hlth: v[6]
      };
    } else {
      e = { sat };
      KEP.forEach((k, j) => {
        e[k] = v[j] ?? 0;
      });
      const bdt = s === "C" ? 14 : 0;
      e.toc = t + bdt;
      e.toes = e.toe;
      let wk = e.week + (s === "C" ? 1356 : 0);
      e.toe = ws2gps(wk, e.toes) + bdt;
      if (Math.abs(e.toe - e.toc) > WEEK / 2) e.toe += Math.round((e.toc - e.toe) / WEEK) * WEEK; // week roll-over repair
      if (s === "E") {
        e.bgdA = v[25];
        e.bgdB = v[26];
        e.tgd = e.bgdA;
        e.src = e.code;
        e.fnav = (e.code & 2) !== 0;
      }
      if (s === "C") {
        e.tgd = v[25];
        e.tgd2 = v[26];
      }
      e.ttx = s === "E" ? v[27] : e.ttr;
      if (!(e.sqrtA > 0)) continue;
    }
    (out.eph[sat] ||= []).push(e);
  }
  for (const k in out.eph) out.eph[k].sort((a, b) => a.toe - b.toe);
  return out;
}
export function mergeNav(list) {
  const o = { eph: {}, iono: {}, leap: 0 };
  for (const n of list) {
    for (const k in n.eph) (o.eph[k] ||= []).push(...n.eph[k]);
    Object.assign(o.iono, { ...n.iono, ...o.iono });
    o.leap ||= n.leap;
  }
  for (const k in o.eph) o.eph[k].sort((a, b) => a.toe - b.toe);
  return o;
}

export function parseMet(text) {
  // {ep:[{t, PR, TD, HR}]}
  const L = text.split(/\r?\n/);
  let ty = [],
    i = 0,
    ver = parseFloat(L[0]),
    h = { marker: "", sensorH: null };
  for (; i < L.length; i++) {
    const l = L[i],
      lab = l.slice(60).trim();
    if (lab === "# / TYPES OF OBSERV") {
      for (let q = l.slice(0, 6).trim() ? 6 : 6; q + 6 <= 60; q += 6) {
        const t = l.slice(q, q + 6).trim();
        if (t) ty.push(t);
      }
    } else if (lab === "MARKER NAME") h.marker = l.slice(0, 60).trim();
    else if (lab === "SENSOR POS XYZ/H" && l.slice(57, 59) === "PR") h.sensorH = num(l.slice(42, 56));
    else if (lab === "END OF HEADER") {
      i++;
      break;
    }
  }
  const ep = [];
  for (; i < L.length; i++) {
    const l = L[i];
    if (l.trim().length < 20) continue;
    const y4 = ver >= 3 ? +l.slice(1, 5) : (+l.slice(1, 3) < 80 ? 2000 : 1900) + +l.slice(1, 3),
      o = ver >= 3 ? 2 : 0;
    const t = cal2gps(
      y4,
      +l.slice(4 + o, 6 + o),
      +l.slice(7 + o, 9 + o),
      +l.slice(10 + o, 12 + o),
      +l.slice(13 + o, 15 + o),
      +l.slice(16 + o, 18 + o)
    );
    const e = { t };
    ty.forEach((k, j) => {
      if (j < 8) e[k] = parseFloat(l.slice(18 + o + 7 * j, 25 + o + 7 * j));
    });
    ep.push(e);
  }
  return { hdr: h, types: ty, ep };
}

// ---- writing RINEX 3.05 ----------------------------------------------------------------------------------
const lab = (body, name) => body.padEnd(60).slice(0, 60) + name + "\n";
const f = (v, w, d) => v.toFixed(d).padStart(w);
export function writeObs(o, meta = {}) {
  // o: {hdr, ep, types}
  const h = { ...o.hdr, ...meta },
    order = "GRECJIS"
      .split("")
      .filter((s) => o.types[s] && o.types[s].length && o.ep.some((e) => Object.keys(e.sat).some((k) => k[0] === s)));
  const now = new Date(),
    z = (n) => String(n).padStart(2, "0"),
    stamp = `${now.getUTCFullYear()}${z(now.getUTCMonth() + 1)}${z(now.getUTCDate())} ${z(now.getUTCHours())}${z(now.getUTCMinutes())}${z(now.getUTCSeconds())} UTC`;
  let s =
    lab(
      `     3.05           OBSERVATION DATA    ${order.length > 1 ? "M: MIXED" : order[0] || "G"}`,
      "RINEX VERSION / TYPE"
    ) + lab("Geodazi 1.0".padEnd(20) + (h.agency || "").slice(0, 20).padEnd(20) + stamp, "PGM / RUN BY / DATE");
  for (const c of (meta.comments || h.comments || []).slice(0, 20)) s += lab(c, "COMMENT");
  s += lab(h.marker || "GDZ1", "MARKER NAME");
  if (h.number) s += lab(h.number, "MARKER NUMBER");
  s += lab(meta.markerType || "GEODETIC", "MARKER TYPE");
  s +=
    lab((h.obs || "").slice(0, 20).padEnd(20) + (h.agency || "").slice(0, 40), "OBSERVER / AGENCY") +
    lab(
      (h.recNo || "").slice(0, 20).padEnd(20) +
        (h.recType || "").slice(0, 20).padEnd(20) +
        (h.recVer || "").slice(0, 20),
      "REC # / TYPE / VERS"
    ) +
    lab((h.antNo || "").slice(0, 20).padEnd(20) + (h.antType || "").slice(0, 20), "ANT # / TYPE");
  const P = h.pos || [0, 0, 0];
  s +=
    lab(f(P[0], 14, 4) + f(P[1], 14, 4) + f(P[2], 14, 4), "APPROX POSITION XYZ") +
    lab(h.dHEN.map((v) => f(v, 14, 4)).join(""), "ANTENNA: DELTA H/E/N");
  for (const y of order) {
    const T = o.types[y];
    for (let i = 0; i < T.length; i += 13)
      s += lab(
        (i === 0 ? y + "  " + String(T.length).padStart(3) : "      ") +
          T.slice(i, i + 13)
            .map((t) => " " + t)
            .join(""),
        "SYS / # / OBS TYPES"
      );
  }
  s += lab("DBHZ", "SIGNAL STRENGTH UNIT");
  if (h.interval) s += lab(f(h.interval, 10, 3), "INTERVAL");
  const T = (t) => {
    const c = gps2cal(Math.round(t * 1e7) / 1e7);
    return [c.y, c.mo, c.d, c.h, c.mi].map((v) => String(v).padStart(6)).join("") + f(c.s, 13, 7);
  };
  if (o.ep.length)
    s +=
      lab(T(o.ep[0].t) + "     GPS", "TIME OF FIRST OBS") +
      lab(T(o.ep[o.ep.length - 1].t) + "     GPS", "TIME OF LAST OBS");
  for (const y of order) {
    const m = h.shift && h.shift[y];
    if (m && Object.keys(m).length)
      for (const c in m) s += lab(`${y} ${c}${m[c] ? f(m[c], 9, 5) : ""}`, "SYS / PHASE SHIFT");
    else s += lab(y, "SYS / PHASE SHIFT");
  }
  const sl = Object.entries(h.slot || {});
  if (order.includes("R")) {
    for (let i = 0; i < Math.max(1, sl.length); i += 8)
      s += lab(
        (i === 0 ? String(sl.length).padStart(3) + " " : "    ") +
          sl
            .slice(i, i + 8)
            .map(([k, v]) => `${k} ${String(v).padStart(2)} `)
            .join(""),
        "GLONASS SLOT / FRQ #"
      );
    s += lab("", "GLONASS COD/PHS/BIS");
  }
  if (h.leap) s += lab(String(h.leap).padStart(6), "LEAP SECONDS");
  s += lab("", "END OF HEADER");
  const out = [s];
  for (const e of o.ep) {
    const ids = Object.keys(e.sat)
      .filter((k) => order.includes(k[0]))
      .sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]) || (a < b ? -1 : 1));
    if (!ids.length) continue;
    const c = gps2cal(Math.round(e.t * 1e7) / 1e7);
    let q = `> ${c.y} ${z(c.mo)} ${z(c.d)} ${z(c.h)} ${z(c.mi)}${f(c.s, 11, 7)}  ${e.flag || 0}${String(ids.length).padStart(3)}\n`;
    for (const k of ids) {
      const v = e.sat[k],
        g = e.lli[k] || [],
        S = o.types[k[0]];
      let r = k;
      for (let i = 0; i < v.length; i++) {
        if (!v[i]) {
          r += " ".repeat(16);
          continue;
        }
        r += f(v[i], 14, 3) + (g[i] ? g[i] : " ");
        const si = S[i][0] === "L" ? S.indexOf("S" + S[i].slice(1)) : -1;
        r += si >= 0 && v[si] ? Math.min(9, Math.max(1, Math.floor(v[si] / 6))) : " ";
      }
      q += r.trimEnd() + "\n";
    }
    out.push(q);
  }
  return out.join("");
}
// Cut, thin out and filter an observation set without touching the original
export function sliceObs(o, { from = -Infinity, to = Infinity, step = 0, sys = null } = {}) {
  const ep = o.ep
    .filter(
      (e) =>
        e.t >= from - 1e-6 && e.t <= to + 1e-6 && (!step || Math.abs(e.t / step - Math.round(e.t / step)) * step < 0.02)
    )
    .map((e) => {
      if (!sys) return e;
      const s = {},
        l = {};
      for (const k in e.sat)
        if (sys.includes(k[0])) {
          s[k] = e.sat[k];
          l[k] = e.lli[k];
        }
      return { ...e, sat: s, lli: l };
    });
  return {
    hdr: { ...o.hdr, t0: ep[0]?.t || 0, t1: ep[ep.length - 1]?.t || 0, interval: step || o.hdr.interval },
    types: o.types,
    ep
  };
}
export function mergeObs(list) {
  // same receiver, consecutive files; observation types are unified
  const a = list.slice().sort((x, y) => x.hdr.t0 - y.hdr.t0),
    types = {};
  for (const o of a)
    for (const s in o.types) for (const t of o.types[s]) if (!(types[s] ||= []).includes(t)) types[s].push(t);
  const ep = [],
    seen = new Set();
  for (const o of a)
    for (const e of o.ep) {
      const k = Math.round(e.t * 1000);
      if (seen.has(k)) continue;
      seen.add(k);
      const n = { ...e, sat: {}, lli: {} };
      for (const id in e.sat) {
        const S = id[0],
          src = o.types[S],
          dst = types[S],
          v = new Float64Array(dst.length),
          g = new Uint8Array(dst.length);
        src.forEach((t, i) => {
          const j = dst.indexOf(t);
          v[j] = e.sat[id][i];
          g[j] = e.lli[id][i];
        });
        n.sat[id] = v;
        n.lli[id] = g;
      }
      ep.push(n);
    }
  ep.sort((x, y) => x.t - y.t);
  return {
    hdr: {
      ...a[0].hdr,
      types,
      t0: ep[0].t,
      t1: ep[ep.length - 1].t,
      slot: Object.assign({}, ...a.map((o) => o.hdr.slot))
    },
    types,
    ep
  };
}
export const glonassK = (hdr, nav) => {
  const k = { ...hdr.slot };
  if (nav) for (const s in nav.eph) if (s[0] === "R" && k[s] === undefined) k[s] = nav.eph[s][0].frq;
  return k;
};
export const bandLambda = (sat, band, slot) => {
  const fr = freqOf(sat[0], band, sat[0] === "R" ? (slot[sat] ?? NaN) : 0);
  return fr ? 299792458 / fr : 0;
};
