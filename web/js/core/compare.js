// Geodazi core — reading results of other services (CSRS-PPP summary, AUSPOS text, plain XYZ, SINEX, ITRF listings) and comparing them with ours.
import { ecef2geo, geo2ecef, enuMat, ecef2enu } from "./geo.js";
import { cal2gps } from "./time.js";
import { fail } from "./msg.js";
const yds = (s) => {
  const [y, d, k] = s.split(":").map(Number);
  return cal2gps(y < 80 ? 2000 + y : y < 100 ? 1900 + y : y, 1, 1) + (d - 1) * 86400 + (k || 0);
};
export function parseResult(text) {
  // -> [{source, frame, t, x, s: [sx, sy, sz] 1-sigma m, name}]
  const out = [],
    L = text.split(/\r?\n/),
    csrs = {};
  for (const l of L) {
    const m = l.match(/^POS\s+([XYZ])\s+(\S+)\s+(\d+:\d+:\d+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+([\d.]+)/);
    if (m) {
      csrs[m[1]] = +m[5];
      csrs["s" + m[1]] = +m[7] / 1.96;
      csrs.frame = m[2];
      csrs.t = yds(m[3]);
    }
  }
  if (csrs.X && csrs.Y && csrs.Z) {
    const arp = L.map((l) => l.match(/^ARP\s+([\d.-]+)\s+([\d.-]+)\s+([\d.-]+)/)).find(Boolean);
    out.push({
      source: "CSRS-PPP",
      frame: csrs.frame,
      t: csrs.t,
      x: [csrs.X, csrs.Y, csrs.Z],
      s: [csrs.sX, csrs.sY, csrs.sZ],
      arp: arp ? +arp[3] : 0,
      name: (text.match(/^MKR\s+(\S+)/m) || [])[1] || ""
    });
    return out;
  }
  // text of the CSRS-PPP report (PDF): latitude, longitude, height and their 95 % sigmas stand on lines of their own
  if (/CSRS-PPP/.test(text) && /Estimated Position/.test(text)) {
    const i = L.findIndex((l) => /^\s*ITRF\d{4}|^\s*NAD83/.test(l) && /\(\d{4}/.test(l)),
      dms = (q) => {
        const m = (q || "").match(/(-?)(\d+)\D+(\d+)\D+([\d.]+)/);
        return m ? ((m[1] ? -1 : 1) * (+m[2] + +m[3] / 60 + +m[4] / 3600) * Math.PI) / 180 : NaN;
      },
      num = (q) => parseFloat((q || "").replace(/[^\d.-]/g, ""));
    if (i > 0) {
      const V = L.slice(i + 1).filter((l) => l.trim()),
        la = dms(V[0]),
        lo = dms(V[1]),
        hh = num(V[2]),
        sg = V.slice(4, 7).map(num);
      if (Number.isFinite(la + lo + hh)) {
        const x = geo2ecef(la, lo, hh),
          d = text.match(/(\d{4})-(\d\d)-(\d\d) \d\d:\d\d/),
          k = L.findIndex((l) => /\.(rnx|crx|obs|\d\d[od])/i.test(l));
        out.push({
          source: "CSRS-PPP",
          frame: L[i].trim().split("/")[0],
          t: d ? cal2gps(+d[1], +d[2], +d[3], 12) : null,
          x,
          enuS: sg.every(Number.isFinite) ? [sg[1] / 1.96, sg[0] / 1.96, sg[2] / 1.96] : null,
          s: null,
          name: (L[k + 1] || "").trim(),
          digits: 5
        });
        return out;
      }
    }
  }
  const sx = {};
  let on = false;
  for (const l of L) {
    if (l.startsWith("+SOLUTION/ESTIMATE")) {
      on = true;
      continue;
    }
    if (l.startsWith("-SOLUTION/ESTIMATE")) on = false;
    if (!on || l[0] === "*") continue;
    const w = l.trim().split(/\s+/);
    if (/^STA[XYZ]$/.test(w[1])) {
      const k = w[2] + w[3],
        o = (sx[k] ||= { source: "SINEX", name: w[2], x: [], s: [], t: yds(w[5]) }),
        i = "XYZ".indexOf(w[1][3]);
      o.x[i] = +w[8];
      o.s[i] = +w[9];
    }
  }
  for (const k in sx) if (sx[k].x.length === 3) out.push(sx[k]);
  if (out.length) return out;
  for (const l of L) {
    const m = l.match(/^\s*([A-Za-z0-9_]{2,12})?\s*(-?\d{5,7}\.\d{2,5})\s+(-?\d{5,7}\.\d{2,5})\s+(-?\d{5,7}\.\d{2,5})/);
    if (m) {
      const x = [+m[2], +m[3], +m[4]],
        r = Math.hypot(...x);
      if (r > 6.3e6 && r < 6.4e6) {
        const aus = /AUSPOS|Geoscience/i.test(text),
          d = l.slice(m[0].length).match(/(\d\d)\/(\d\d)\/(\d{4})/);
        out.push({
          source: aus ? "AUSPOS" : "XYZ",
          frame: aus ? (text.match(/Cartesian,\s*(ITRF\d{4}|GDA\d{4})/) || [])[1] : undefined,
          name: m[1] || "",
          x,
          s: null,
          t: d ? cal2gps(+d[3], +d[2], +d[1], 12) : null
        });
      }
    }
    if (/POSITIONAL|Positional Uncertainty/.test(l))
      for (const q of L.slice(L.indexOf(l) + 1, L.indexOf(l) + 40)) {
        const w = q.trim().split(/\s+/),
          o = out.find((z) => z.name === w[0]);
        if (o && w.length === 4 && w.slice(1).every((z) => /^0?\.\d+$/.test(z)))
          o.enuS = [+w[1] / 1.96, +w[2] / 1.96, +w[3] / 1.96];
      }
  }
  if (!out.length)
    fail(
      "Bu metinde koordinat bulamadım. CSRS-PPP .sum dosyası, SINEX ya da “ad X Y Z” satırları okuyabilirim.",
      "I found no coordinates in this text. I can read a CSRS-PPP .sum file, SINEX, or “name X Y Z” lines."
    );
  return out;
}
export function compareXyz(x, ref) {
  const g = ecef2geo(...ref),
    d = x.map((v, i) => v - ref[i]),
    u = ecef2enu(enuMat(g.lat, g.lon), d);
  return { dx: d, enu: u, h: Math.hypot(u[0], u[1]), d3: Math.hypot(...d) };
}
