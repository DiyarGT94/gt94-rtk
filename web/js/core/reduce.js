// Geodazi core — making big files small without touching a digit: the lines of the wanted epochs are copied as they stand (RINEX observations, SP3, weather, broadcast orbits) and the station's record is found in an ITRF listing.
import { cal2gps, utc2gps, fmtGps, decimalYear } from "./time.js";
import { fail } from "./msg.js";
const y4 = (y) => (y < 80 ? 2000 + y : y < 100 ? 1900 + y : y),
  rows = (t) => t.split(/\r?\n/),
  endHead = (L) => {
    const i = L.findIndex((l) => l.slice(60).trimEnd() === "END OF HEADER");
    if (i < 0)
      fail("Dosyanın başlığı bitmiyor (END OF HEADER yok).", "The file header does not end (no END OF HEADER).");
    return i + 1;
  };
export const SETS = { four: [0, 21600, 43200, 64800], noon: [43200] }; // the epochs of the term project; midday
// nearest existing epoch for every wanted time: {t wanted, got, k, gap s}
function nearest(E, times) {
  const T = E.map((e) => e.t);
  return times.map((t) => {
    let a = 0,
      b = T.length - 1;
    while (b - a > 1) {
      const m = (a + b) >> 1;
      T[m] <= t ? (a = m) : (b = m);
    }
    const k = Math.abs(T[a] - t) <= Math.abs(T[b] - t) ? a : b;
    return { t, got: T[k], k, gap: T[k] - t };
  });
}
const choose = (E, o) => {
  if (o.times?.length) {
    const N = nearest(E, o.times),
      K = [...new Set(N.map((n) => n.k))].sort((a, b) => a - b);
    return { keep: K, picks: N };
  }
  return {
    keep: E.map((_, i) => i).filter(
      (i) =>
        E[i].t >= (o.from ?? -Infinity) - 0.01 &&
        E[i].t <= (o.to ?? Infinity) + 0.01 &&
        (!o.step || Math.abs(E[i].t / o.step - Math.round(E[i].t / o.step)) * o.step < 0.02)
    ),
    picks: []
  };
};
export function cutObs(text, o = {}) {
  // -> {text, n, picks, sats}
  const L = rows(text),
    h = endHead(L),
    v = parseFloat(L[0]),
    E = [];
  let nT = 0;
  if (v < 3) for (let i = 0; i < h; i++) if (/# \/ TYPES OF OBSERV/.test(L[i])) nT ||= parseInt(L[i]);
  for (let i = h; i < L.length;) {
    const l = L[i];
    if (v >= 3) {
      if (l[0] !== ">") {
        i++;
        continue;
      }
      const p = l.slice(1).trim().split(/\s+/).map(Number),
        j = i++;
      while (i < L.length && L[i][0] !== ">" && L[i] !== "") i++;
      if (p[6] <= 1) E.push({ t: cal2gps(p[0], p[1], p[2], p[3], p[4], p[5]), a: j, b: i });
    } else {
      if (!l.trim()) {
        i++;
        continue;
      }
      const fl = +l[28],
        n = parseInt(l.slice(29, 32));
      if (fl > 1) {
        i += 1 + n;
        continue;
      }
      const k = Math.ceil(n / 12) + n * Math.ceil(nT / 5),
        q = [1, 4, 7, 10, 13].map((c) => parseInt(l.slice(c, c + 2)));
      E.push({ t: cal2gps(y4(q[0]), q[1], q[2], q[3], q[4], parseFloat(l.slice(15, 26))), a: i, b: i + k });
      i += k;
    }
  }
  if (!E.length) fail("Gözlem dosyasında epok yok.", "The observation file has no epochs.");
  const { keep, picks } = choose(E, o);
  if (!keep.length) fail("Seçtiğin saatlerde epok yok.", "There are no epochs in the hours you chose.");
  let H = L.slice(0, h);
  const S = new Set();
  if (o.fix) {
    /* a file for other programs: the header must describe what is left */ const d = (t) => {
        const c = fmtGps(t, 7),
          z = [c.slice(0, 4), c.slice(5, 7), c.slice(8, 10), c.slice(11, 13), c.slice(14, 16)]
            .map((q) => String(+q).padStart(6))
            .join("");
        return z + (+c.slice(17)).toFixed(7).padStart(13);
      },
      dt = keep
        .slice(1)
        .map((k, i) => E[k].t - E[keep[i]].t)
        .sort((a, b) => a - b),
      iv = dt.length ? dt[dt.length >> 1] : 0,
      ty = (l) => l.slice(60).trimEnd();
    H = H.filter(
      (l) =>
        !/^(# OF SATELLITES|PRN \/ # OF OBS)$/.test(ty(l)) &&
        !(
          o.sys &&
          v >= 3 &&
          /^SYS \/ (# \/ OBS TYPES|PHASE SHIFT|SCALE FACTOR)/.test(ty(l)) &&
          l[0] !== " " &&
          !o.sys.includes(l[0])
        )
    ).map((l) =>
      ty(l) === "TIME OF FIRST OBS"
        ? d(E[keep[0]].t) + l.slice(43)
        : ty(l) === "TIME OF LAST OBS"
          ? d(E[keep[keep.length - 1]].t) + l.slice(43)
          : ty(l) === "INTERVAL" && iv
            ? iv.toFixed(3).padStart(10) + " ".repeat(50) + "INTERVAL"
            : l
    );
    if (o.sys && v >= 3) {
      let drop = false;
      H = H.length
        ? L.slice(0, h).reduce((a, l) => {
            if (/^SYS \/ (# \/ OBS TYPES|PHASE SHIFT|SCALE FACTOR)/.test(ty(l))) {
              if (l[0] !== " ") drop = !o.sys.includes(l[0]);
              if (drop) return a;
            }
            const q = H.find((x) => ty(x) === ty(l) && (ty(l) === "INTERVAL" || /^TIME OF/.test(ty(l))));
            if (/^(# OF SATELLITES|PRN \/ # OF OBS)$/.test(ty(l))) return a;
            a.push(q || l);
            return a;
          }, [])
        : H;
    }
    H.splice(-1, 0, "Epochs selected with Geodazi, lines unchanged".padEnd(60) + "COMMENT");
  }
  const out = H;
  for (const k of keep) {
    const e = E[k];
    if (v >= 3) {
      let B = L.slice(e.a + 1, e.b);
      if (o.sys) B = B.filter((l) => o.sys.includes(l[0]));
      for (const l of B) S.add(l.slice(0, 3));
      out.push(o.sys ? L[e.a].slice(0, 32) + String(B.length).padStart(3) + L[e.a].slice(35) : L[e.a], ...B);
    } else out.push(...L.slice(e.a, e.b));
  }
  return {
    text: out.join("\n") + "\n",
    n: keep.length,
    picks,
    total: E.length,
    sats: S.size,
    head: H.length,
    t0: E[keep[0]].t,
    t1: E[keep[keep.length - 1]].t
  };
}
export function cutSp3(text, o = {}) {
  // o.side: nodes on each side of the wanted time (4 → nine-point Lagrange)
  const L = rows(text),
    h = L.findIndex((l) => l[0] === "*");
  if (h < 0) fail("SP3 dosyasında epok yok.", "The SP3 file has no epochs.");
  const E = [];
  for (let i = h; i < L.length;) {
    if (L[i][0] !== "*") {
      i++;
      continue;
    }
    const p = L[i].slice(1).trim().split(/\s+/).map(Number),
      a = i++;
    while (i < L.length && L[i][0] !== "*" && !L[i].startsWith("EOF")) i++;
    E.push({ t: cal2gps(p[0], p[1], p[2], p[3], p[4], p[5]), a, b: i });
  }
  const side = o.side ?? 4,
    K = new Set();
  let picks = [];
  if (o.times?.length) {
    picks = nearest(E, o.times);
    for (const p of picks) {
      const exact = Math.abs(p.gap) < 0.5;
      let a, b;
      if (exact) {
        a = p.k - side;
        b = p.k + side;
      } else {
        const l = p.got <= p.t ? p.k : p.k - 1;
        a = l - side + 1;
        b = l + side;
      }
      if (a < 0) {
        b -= a;
        a = 0;
      }
      if (b > E.length - 1) {
        a -= b - E.length + 1;
        b = E.length - 1;
      }
      for (let k = Math.max(0, a); k <= b; k++) K.add(k);
    }
  } else for (const k of choose(E, o).keep) K.add(k);
  const keep = [...K].sort((a, b) => a - b),
    H = L.slice(0, h);
  if (o.fix && keep.length) {
    const f = E[keep[0]];
    H[0] = H[0].slice(0, 3) + L[f.a].slice(3, 31) + " " + String(keep.length).padStart(7) + H[0].slice(39);
  }
  const out = H.concat(
    ...keep.map((k) => L.slice(E[k].a, E[k].b).filter((l) => !o.sys || l[0] === "*" || o.sys.includes(l[1])))
  );
  out.push("EOF");
  return { text: out.join("\n") + "\n", n: keep.length, picks, total: E.length, head: h };
}
const MDATE = /^\s{0,2}(\d{2,4})\s+(\d{1,2})\s+(\d{1,2})\s+(\d{1,2})\s+(\d{1,2})\s+(\d{1,2})(?=\s|$)/;
export function cutMet(text, o = {}) {
  // o.win: seconds around the wanted time (default: that record and the one after it within the same minute)
  const L = rows(text),
    h = endHead(L),
    E = [];
  for (let i = h; i < L.length;) {
    const m = L[i].match(MDATE);
    if (!m) {
      i++;
      continue;
    }
    const a = i++;
    while (i < L.length && L[i].trim() && !MDATE.test(L[i])) i++;
    E.push({ t: cal2gps(y4(+m[1]), +m[2], +m[3], +m[4], +m[5], +m[6]), a, b: i });
  }
  if (!E.length) fail("Hava dosyasında ölçü yok.", "The weather file has no records.");
  let keep,
    picks = [];
  if (o.times?.length) {
    picks = nearest(E, o.times);
    keep = E.map((_, i) => i).filter((i) =>
      picks.some(
        (p) => i === p.k || (o.win !== undefined ? Math.abs(E[i].t - p.t) <= o.win : E[i].t >= p.t && E[i].t < p.t + 60)
      )
    );
  } else keep = choose(E, o).keep;
  return {
    text:
      L.slice(0, h)
        .concat(...keep.map((k) => L.slice(E[k].a, E[k].b)))
        .join("\n") + "\n",
    n: keep.length,
    picks,
    total: E.length,
    head: h
  };
}
export function cutNav(text, o = {}) {
  // o.win: hours around the wanted times; without it the record nearest in time of every satellite
  const L = rows(text),
    h = endHead(L),
    v = parseFloat(L[0]),
    ty = L[0][20],
    E = [],
    s2 = ty === "G" ? "R" : ty === "H" ? "S" : "G";
  let c = null;
  const at = (sys, p) => {
    const t = cal2gps(y4(p[0]), p[1], p[2], p[3], p[4], p[5]);
    return sys === "C" ? t + 14 : sys === "R" ? utc2gps(t) : t;
  };
  for (let i = h; i < L.length; i++) {
    const l = L[i];
    if (v >= 4) {
      if (l[0] === ">") {
        c = /^> EPH/.test(l) ? { sat: l.slice(6, 9), a: i, b: i + 1, t: NaN } : null;
        if (c) E.push(c);
      } else if (c) {
        if (!Number.isFinite(c.t)) c.t = at(c.sat[0], l.slice(4, 23).trim().split(/\s+/).map(Number));
        if (l.trim()) c.b = i + 1;
      }
    } else if (v >= 3 ? /^[GREJCIS]\d\d \d{4}/.test(l) : /^[ \d]\d [ \d]\d [ \d]\d [ \d]\d [ \d]\d/.test(l)) {
      const p = (v >= 3 ? l.slice(4, 23) : l.slice(3, 22)).trim().split(/\s+/).map(Number),
        sat = v >= 3 ? l.slice(0, 3) : s2 + String(parseInt(l)).padStart(2, "0");
      E.push((c = { sat, a: i, b: i + 1, t: at(sat[0], p) }));
    } else if (c && l.trim()) c.b = i + 1;
  }
  const S = E.filter((e) => (!o.sys || o.sys.includes(e.sat[0])) && (!o.sats || o.sats.includes(e.sat))),
    K = new Set();
  if (o.times?.length) {
    if (o.win)
      for (const e of S) {
        if (o.times.some((t) => Math.abs(e.t - t) <= o.win * 3600)) K.add(e);
      }
    else {
      const by = {};
      for (const e of S) (by[e.sat] ||= []).push(e);
      for (const s in by)
        for (const t of o.times) {
          const q = by[s].reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a));
          if (Math.abs(q.t - t) <= (s[0] === "R" ? 3600 : 7200 * 2)) K.add(q);
        }
    }
  } else for (const e of S) if (e.t >= (o.from ?? -Infinity) - 7200 && e.t <= (o.to ?? Infinity) + 7200) K.add(e);
  const keep = E.filter((e) => K.has(e));
  return {
    text:
      L.slice(0, h)
        .concat(...keep.map((e) => L.slice(e.a, e.b)))
        .join("\n") + "\n",
    n: keep.length,
    sats: new Set(keep.map((e) => e.sat)).size,
    total: E.length,
    picks: [],
    head: h
  };
}
// ---- ITRF station listing (SSC), also when TextEdit saved it as RTF
export function rtfText(s) {
  if (!s.startsWith("{\\rtf")) return s;
  let o = "",
    d = 0,
    skip = -1;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "{") {
      d++;
      if (skip < 0 && /^\{\\(\*|fonttbl|colortbl|stylesheet|info|expandedcolortbl)/.test(s.slice(i, i + 20))) skip = d;
      continue;
    }
    if (c === "}") {
      if (d === skip) skip = -1;
      d--;
      continue;
    }
    if (skip >= 0) {
      if (c === "\\") i++;
      continue;
    }
    if (c === "\\") {
      const n = s[i + 1];
      if (n === "\n" || n === "\r") {
        o += "\n";
        i++;
        continue;
      }
      if (n === "'") {
        o += String.fromCharCode(parseInt(s.slice(i + 2, i + 4), 16));
        i += 3;
        continue;
      }
      const m = s.slice(i + 1, i + 40).match(/^([a-z]+)(-?\d+)? ?/i);
      if (m) {
        if (m[1] === "par" || m[1] === "line") o += "\n";
        else if (m[1] === "tab") o += "\t";
        else if (m[1] === "u" && m[2]) {
          o += String.fromCodePoint((+m[2] + 65536) % 65536);
          if (s[i + 1 + m[0].length] === "?") i++;
        }
        i += m[0].length;
        continue;
      }
      o += n;
      i++;
      continue;
    }
    if (c === "\n" || c === "\r") continue;
    o += c;
  }
  return o;
}
const yds = (s) => {
  const [y, d, k] = s.split(":").map(Number);
  return y === 0 && d === 0
    ? null
    : cal2gps(y < 80 ? 2000 + y : y < 100 ? 1900 + y : y, 1, 1) + (d - 1) * 86400 + (k || 0);
};
export const isSsc = (h) =>
  /STATION POSITIONS AT EPOCH/.test(h) || /^\s*\d{5}[MS]\d{3}\s.*\sGNSS\s+\w{4}\s+-?\d+\.\d+/m.test(h);
export function parseSsc(text) {
  const L = rows(rtfText(text)),
    title = (L.find((l) => /STATION POSITIONS AT EPOCH/.test(l)) || "").trim(),
    frame = (title.match(/ITRF\d{4}\S*/) || ["ITRF"])[0],
    ep = +(title.match(/EPOCH\s+(\d{4}\.\d+)/) || [0, 2015])[1],
    st = {},
    head = [];
  for (let i = 0; i < L.length; i++) {
    const m = L[i].match(
      /^(\d{5}[MS]\d{3})\s+(.*?)\s+(GNSS|GPS)\s+(\w{4})\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s+(\d+)\s+(\d+:\d+:\d+)\s+(\d+:\d+:\d+))?/
    );
    if (!m) {
      if (!Object.keys(st).length && L[i].trim() && !/^\d{5}[MS]/.test(L[i])) head.push(L[i]);
      continue;
    }
    const w = (L[i + 1] || "").trim().split(/\s+/);
    if (w[0] !== m[1]) continue;
    const S = (st[m[4]] ||= { id: m[4], domes: m[1], site: m[2], sol: [] });
    S.sol.push({
      soln: +(m[11] || 1),
      from: m[12] ? yds(m[12]) : null,
      to: m[13] ? yds(m[13]) : null,
      x: [+m[5], +m[6], +m[7]],
      sx: [+m[8], +m[9], +m[10]],
      v: w.slice(1, 4).map(Number),
      sv: w.slice(4, 7).map(Number),
      lines: [L[i], L[i + 1]]
    });
    i++;
  }
  if (!Object.keys(st).length)
    fail("Bu listede istasyon kaydı bulamadım.", "I found no station records in this listing.");
  return { title, frame, epoch: ep, st, head: head.slice(-4) };
}
// coordinate of a station on the day of the measurement: the solution valid on that day, carried with its velocity
export function sscAt(D, id, t) {
  const S = D.st[id.slice(0, 4).toUpperCase()];
  if (!S) return null;
  const s =
      S.sol.find((q) => (q.from === null || t >= q.from) && (q.to === null || t < q.to)) || S.sol[S.sol.length - 1],
    y = decimalYear(t),
    dt = y - D.epoch;
  return {
    ...S,
    sol: undefined,
    soln: s.soln,
    n: S.sol.length,
    frame: D.frame,
    epoch: D.epoch,
    year: y,
    dt,
    x0: s.x,
    v: s.v,
    x: s.x.map((q, i) => q + s.v[i] * dt),
    s: s.sx.map((q, i) => Math.hypot(q, s.sv[i] * dt)),
    from: s.from,
    to: s.to
  };
}
export function cutSsc(D, id) {
  const S = D.st[id.slice(0, 4).toUpperCase()];
  return S ? { text: [...D.head, ...S.sol.flatMap((s) => s.lines)].join("\n") + "\n", n: S.sol.length } : null;
}
export const nearSsc = (D, x, max = 3000) => {
  let b = null;
  for (const id in D.st) {
    const p = D.st[id].sol[D.st[id].sol.length - 1].x,
      d = Math.hypot(p[0] - x[0], p[1] - x[1], p[2] - x[2]);
    if (d < max && (!b || d < b.d)) b = { id, d };
  }
  return b;
};
// ---- the whole day in a handful of small files: L = [{kind, name, raw, data}]
export function summary(L, o = {}) {
  const tr = (o.lang || "tr") === "tr",
    F = [],
    info = [],
    pre = tr ? "OZET" : "SUMMARY",
    tag =
      o.times.length === 1
        ? "_" + fmtGps(o.times[0]).slice(11, 16).replace(":", "")
        : o.times.length <= 6
          ? "_" + o.times.length + (tr ? "epok" : "epochs")
          : "",
    hit = (k) => L.filter((q) => q.kind === k && q.raw),
    put = (n, kind, src, r) => {
      F.push({ name: `${pre}_${n}_${kind}${tag}.txt`, text: r.text });
      info.push({ kind, src, n: r.n, total: r.total, picks: r.picks || [], file: F[F.length - 1].name });
    };
  const near = (q, T) => {
      const d = q.data,
        a = Array.isArray(d.t) ? d.t[0] : d.ep?.[0]?.t,
        b = Array.isArray(d.t) ? d.t[d.t.length - 1] : d.ep?.[d.ep.length - 1]?.t;
      return a === undefined || T.some((t) => t >= a - 900 && t <= b + 900);
    },
    one = (k) => {
      const H = hit(k);
      return H.find((q) => near(q, o.times)) || H[0];
    };
  const ob = one("obs");
  if (ob) put(1, "OBS", ob.name, cutObs(ob.raw, { times: o.times, sys: o.sys }));
  const sp = one("sp3");
  if (sp) put(2, "SP3", sp.name, cutSp3(sp.raw, { times: o.times, side: o.side ?? 4, sys: o.sys }));
  const me = one("met");
  if (me) put(3, "MET", me.name, cutMet(me.raw, { times: o.times, win: o.metWin }));
  const nv = one("nav");
  if (nv) put(4, "NAV", nv.name, cutNav(nv.raw, { times: o.times, win: o.navWin, sys: o.sys }));
  const ss = L.find((q) => q.kind === "ssc"),
    id = (o.station || ob?.data?.hdr?.marker || "").toUpperCase();
  let itrf = null;
  if (ss) {
    const x = ob?.data?.hdr?.pos,
      sid = ss.data.st[id.slice(0, 4)] ? id : x ? nearSsc(ss.data, x)?.id : null;
    if (sid) {
      const r = cutSsc(ss.data, sid);
      put(5, "ITRF", ss.name, { ...r, total: Object.keys(ss.data.st).length });
      itrf = sscAt(ss.data, sid, o.times[0]);
    }
  }
  return { files: F, info, itrf };
}
