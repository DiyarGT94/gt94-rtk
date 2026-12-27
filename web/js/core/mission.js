// Geodazi core — field work plan for the tractor or the drone: boundary, headland, no-go zones, parallel passes, turns with a minimum radius, exports.
// All geometry is on the plane in metres {e, n}; nothing is approximated by a raster.
import { polyArea, inPoly } from "./geoid.js";
import { fail } from "./msg.js";
const { hypot, sin, cos, atan2, PI, abs, max, min, sqrt, ceil, round, acos } = Math,
  mod = (a) => ((a % (2 * PI)) + 2 * PI) % (2 * PI);
export const area = (P) => abs(polyArea(P));
export const perimeter = (P) =>
  P.reduce((s, p, i) => {
    const q = P[(i + 1) % P.length];
    return s + hypot(q.e - p.e, q.n - p.n);
  }, 0);
export const segDist = (p, a, b) => {
  const de = b.e - a.e,
    dn = b.n - a.n,
    L = de * de + dn * dn,
    t = L ? max(0, min(1, ((p.e - a.e) * de + (p.n - a.n) * dn) / L)) : 0;
  return hypot(p.e - a.e - t * de, p.n - a.n - t * dn);
};
export const boundaryDist = (P, p) => {
  let d = Infinity;
  for (let i = 0; i < P.length; i++) d = min(d, segDist(p, P[i], P[(i + 1) % P.length]));
  return d;
};
export function selfCross(P) {
  const n = P.length,
    o = (a, b, c) => (b.e - a.e) * (c.n - a.n) - (b.n - a.n) * (c.e - a.e);
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) {
      if (abs(i - j) < 2 || (i === 0 && j === n - 1)) continue;
      const a = P[i],
        b = P[(i + 1) % n],
        c = P[j],
        d = P[(j + 1) % n];
      if (o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0) return true;
    }
  return false;
}
// The set of parameters s on the line p0 + s u whose distance to segment ab is less than r is one interval (line against a capsule)
function capsule(p0, u, a, b, r) {
  const iv = [],
    disc = (c) => {
      const x = c.e - p0.e,
        y = c.n - p0.n,
        s = x * u.e + y * u.n,
        h2 = r * r - (x * x + y * y - s * s);
      if (h2 > 0) {
        const h = sqrt(h2);
        iv.push([s - h, s + h]);
      }
    };
  disc(a);
  disc(b);
  const L = hypot(b.e - a.e, b.n - a.n);
  if (L > 1e-9) {
    const v = { e: (b.e - a.e) / L, n: (b.n - a.n) / L },
      w = { e: -v.n, n: v.e },
      al = u.e * v.e + u.n * v.n,
      be = u.e * w.e + u.n * w.n,
      x = p0.e - a.e,
      y = p0.n - a.n,
      a0 = x * v.e + y * v.n,
      b0 = x * w.e + y * w.n,
      clip = (lo, hi, c0, c1) => {
        if (abs(c1) < 1e-12) return c0 >= lo && c0 <= hi ? [-Infinity, Infinity] : null;
        const s = [(lo - c0) / c1, (hi - c0) / c1].sort((p, q) => p - q);
        return s;
      },
      A = clip(0, L, a0, al),
      B = clip(-r, r, b0, be);
    if (A && B) {
      const s0 = max(A[0], B[0]),
        s1 = min(A[1], B[1]);
      if (s1 > s0) iv.push([s0, s1]);
    }
  }
  if (!iv.length) return null;
  return [min(...iv.map((i) => i[0])), max(...iv.map((i) => i[1]))];
}
const minus = (L, [a, b]) =>
  L.flatMap(([x, y]) =>
    b <= x || a >= y
      ? [[x, y]]
      : [
          [x, a],
          [b, y]
        ].filter(([p, q]) => q - p > 1e-6)
  );
function inside(P, p0, u) {
  const s = [];
  for (let i = 0; i < P.length; i++) {
    const a = P[i],
      b = P[(i + 1) % P.length],
      da = (a.e - p0.e) * -u.n + (a.n - p0.n) * u.e,
      db = (b.e - p0.e) * -u.n + (b.n - p0.n) * u.e;
    if (da > 0 !== db > 0) {
      const t = da / (da - db);
      s.push((a.e + t * (b.e - a.e) - p0.e) * u.e + (a.n + t * (b.n - a.n) - p0.n) * u.n);
    }
  }
  s.sort((x, y) => x - y);
  const out = [];
  for (let i = 0; i + 1 < s.length; i += 2) out.push([s[i], s[i + 1]]);
  return out;
}
// passes for a heading (azimuth, rad): free intervals after the headland and the no-go zones with their clearance are taken out
export function passes(field, az, { width, headland = 0, clearance = 0, zones = [], minLen = 0, offset = 0.5 }) {
  const u = { e: sin(az), n: cos(az) },
    w = { e: cos(az), n: -sin(az) },
    V = field.map((p) => p.e * w.e + p.n * w.n),
    v0 = min(...V),
    v1 = max(...V),
    lines = [],
    usable = v1 - v0 - 2 * headland;
  if (usable <= 0) return [];
  const n = max(1, ceil(usable / width - 1e-9)),
    pad = (n * width - usable) / 2;
  for (let i = 0; i < n; i++) {
    const v = v0 + headland - pad + (i + offset) * width,
      p0 = { e: w.e * v, n: w.n * v };
    let iv = inside(field, p0, u);
    const cut = (P, r) => {
      for (let k = 0; k < P.length; k++) {
        const c = capsule(p0, u, P[k], P[(k + 1) % P.length], r);
        if (c) iv = minus(iv, c);
      }
    };
    if (headland > 0) cut(field, headland);
    for (const z of zones) {
      for (const q of inside(z, p0, u)) iv = minus(iv, q);
      if (clearance > 0) cut(z, clearance);
    }
    iv = iv.filter(([a, b]) => b - a > max(minLen, 1e-3));
    lines.push(
      iv.map(([a, b]) => ({
        a: { e: p0.e + a * u.e, n: p0.n + a * u.n },
        b: { e: p0.e + b * u.e, n: p0.n + b * u.n },
        i,
        len: b - a
      }))
    );
  }
  return lines;
}
// Dubins path: shortest forward-only curve between two poses with a minimum turning radius
export function dubins(p, q, R) {
  const de = q.e - p.e,
    dn = q.n - p.n,
    D = hypot(de, dn) / R,
    th = PI / 2 - atan2(de, dn),
    a = mod(PI / 2 - p.az - th),
    b = mod(PI / 2 - q.az - th),
    sa = sin(a),
    sb = sin(b),
    ca = cos(a),
    cb = cos(b),
    cab = cos(a - b),
    C = [],
    add = (w, t, s, r) => {
      if ([t, s, r].every((x) => Number.isFinite(x) && x >= 0)) C.push({ w, t, s, r, L: t + s + r });
    };
  let x = 2 + D * D - 2 * cab + 2 * D * (sa - sb);
  if (x >= 0) {
    const t = atan2(cb - ca, D + sa - sb);
    add("LSL", mod(-a + t), sqrt(x), mod(b - t));
  }
  x = 2 + D * D - 2 * cab + 2 * D * (sb - sa);
  if (x >= 0) {
    const t = atan2(ca - cb, D - sa + sb);
    add("RSR", mod(a - t), sqrt(x), mod(-b + t));
  }
  x = -2 + D * D + 2 * cab + 2 * D * (sa + sb);
  if (x >= 0) {
    const s = sqrt(x),
      t = atan2(-ca - cb, D + sa + sb) - atan2(-2, s);
    add("LSR", mod(-a + t), s, mod(-mod(b) + t));
  }
  x = D * D - 2 + 2 * cab - 2 * D * (sa + sb);
  if (x >= 0) {
    const s = sqrt(x),
      t = atan2(ca + cb, D - sa - sb) - atan2(2, s);
    add("RSL", mod(a - t), s, mod(b - t));
  }
  x = (6 - D * D + 2 * cab + 2 * D * (sa - sb)) / 8;
  if (abs(x) <= 1) {
    const s = mod(2 * PI - acos(x)),
      t = mod(a - atan2(ca - cb, D - sa + sb) + s / 2);
    add("RLR", t, s, mod(a - b - t + s));
  }
  x = (6 - D * D + 2 * cab + 2 * D * (sb - sa)) / 8;
  if (abs(x) <= 1) {
    const s = mod(2 * PI - acos(x)),
      t = mod(-a - atan2(ca - cb, D + sa - sb) + s / 2);
    add("LRL", t, s, mod(mod(b) - a - t + mod(s)));
  }
  const run = (c, step) => {
    const pts = [];
    let e = p.e,
      n = p.n,
      h = PI / 2 - p.az;
    [c.t, c.s, c.r].forEach((len, k) => {
      const m = c.w[k],
        tot = len * R,
        N = max(1, ceil(tot / step));
      for (let i = 0; i < N; i++) {
        const d = tot / N;
        if (m === "S") {
          e += d * cos(h);
          n += d * sin(h);
        } else {
          const g = ((m === "L" ? 1 : -1) * d) / R;
          e += 2 * R * sin(abs(g) / 2) * cos(h + g / 2);
          n += 2 * R * sin(abs(g) / 2) * sin(h + g / 2);
          h += g;
        }
        pts.push({ e, n, az: mod(PI / 2 - h) });
      }
    });
    return pts;
  };
  const good = C.sort((c, d) => c.L - d.L).find((c) => {
    const z = run(c, R / 4).at(-1);
    return !z || hypot(z.e - q.e, z.n - q.n) < 1e-3 * max(1, R);
  });
  return good ? { type: good.w, len: good.L * R, points: (step = R / 6) => run(good, step) } : null;
}
// Whole plan. machine: {width, overlap, radius, speed (m/s), turnSpeed}
export function plan(
  field,
  { az = null, zones = [], headland = null, clearance = 0.5, machine = {}, drone = null, minLen = 1, rings = true } = {}
) {
  if (field.length < 3) fail("Alan en az üç köşe ister.", "A field needs at least three corners.");
  if (selfCross(field))
    fail(
      "Alan sınırı kendini kesiyor. Köşe sırasını düzelt.",
      "The boundary crosses itself. Correct the order of the corners."
    );
  const m = { width: 1.2, overlap: 0.05, radius: 1.5, speed: 1.2, turnSpeed: 0.7, ...machine };
  let w = m.width - m.overlap,
    cam = null;
  if (drone) {
    const g = (drone.height * drone.sensorW) / drone.focal,
      f = (drone.height * drone.sensorH) / drone.focal;
    cam = { gsd: g / drone.pxW, foot: [g, f], trigger: f * (1 - drone.front) };
    w = g * (1 - drone.side);
  }
  if (!(w > 0)) fail("İş genişliği bindirmeden büyük olmalı.", "The working width must be larger than the overlap.");
  const hl = headland ?? (drone ? 0 : ceil((2 * m.radius) / w) * w),
    opt = { width: w, headland: hl, clearance, zones, minLen };
  const cost = (L) => {
      const S = L.flat();
      return { n: S.length, len: S.reduce((s, x) => s + x.len, 0) };
    },
    tryAz = (a) => {
      const L = passes(field, a, opt),
        c = cost(L);
      return { a, L, c, t: c.len / m.speed + (c.n * (PI * max(m.radius, w / 2))) / m.turnSpeed };
    };
  let best;
  if (az !== null) best = tryAz(az);
  else {
    const cand = new Set();
    field.forEach((p, i) => {
      const q = field[(i + 1) % field.length];
      if (hypot(q.e - p.e, q.n - p.n) > w) cand.add(round((mod(atan2(q.e - p.e, q.n - p.n)) % PI) * 1e6) / 1e6);
    });
    for (let i = 0; i < 36; i++) cand.add((i * PI) / 36);
    for (const a of cand) {
      const t = tryAz(a);
      if (t.c.n && (!best || t.t < best.t)) best = t;
    }
  }
  if (!best || !best.c.n)
    fail(
      "Bu alana, bu iş genişliği ve dönüş payı ile hiç geçiş sığmıyor.",
      "No pass fits into this field with this width and headland."
    );
  // order: cells of consecutive passes that see each other, swept back and forth; the next cell is the nearest one
  const segs = best.L.flat().map((s, id) => ({ ...s, id })),
    rows = [];
  segs.forEach((s) => (rows[s.i] ||= []).push(s));
  const cells = [];
  for (const s of segs) {
    const up = cells.filter((c) => {
      const t = c.at(-1);
      return t.i === s.i - 1 && overlap(t, s, best.a);
    });
    if (up.length === 1 && (rows[s.i] || []).filter((x) => overlap(up[0].at(-1), x, best.a)).length === 1)
      up[0].push(s);
    else cells.push([s]);
  }
  const left = cells.slice(),
    path = [];
  let cur = null;
  const ends = (c) => [
    [c, 0],
    [c, 1],
    [c.slice().reverse(), 0],
    [c.slice().reverse(), 1]
  ];
  while (left.length) {
    let k = null;
    for (const c of left)
      for (const [L, f] of ends(c)) {
        const s = L[0],
          p = f ? s.b : s.a,
          d = cur ? hypot(p.e - cur.e, p.n - cur.n) : p.e + p.n;
        if (!k || d < k.d) k = { d, c, L, f };
      }
    left.splice(left.indexOf(k.c), 1);
    let f = k.f;
    for (const s of k.L) {
      path.push(f ? { ...s, a: s.b, b: s.a } : s);
      f = 1 - f;
      cur = path.at(-1).b;
    }
  }
  const legs = [];
  let work = 0,
    move = 0,
    warn = 0,
    round2 = 0;
  path.forEach((s, i) => {
    const azs = atan2(s.b.e - s.a.e, s.b.n - s.a.n);
    if (i) {
      const p = path[i - 1],
        az0 = atan2(p.b.e - p.a.e, p.b.n - p.a.n),
        d = drone ? null : dubins({ ...p.b, az: mod(az0) }, { ...s.a, az: mod(azs) }, m.radius),
        pts = d ? [p.b, ...d.points()] : [p.b, s.a],
        len = d ? d.len : hypot(s.a.e - p.b.e, s.a.n - p.b.n),
        out = drone
          ? false
          : pts.some(
              (q) =>
                !inPoly(field, q.e, q.n) ||
                zones.some((z) => inPoly(z, q.e, q.n) || boundaryDist(z, q) < clearance * 0.5)
            );
      let leg = { type: "turn", pts, len, out, kind: d ? d.type : "—" };
      if (out) {
        const r =
          detour(p.b, s.a, field, zones, clearance + m.width / 2, min(m.width / 2, hl / 2)) ||
          detour(p.b, s.a, field, zones, clearance * 0.6, 0.05);
        if (r) {
          leg = { type: "turn", pts: r.pts, len: r.len, out: false, kind: "detour" };
          round2++;
        } else warn++;
      }
      move += leg.len;
      legs.push(leg);
    }
    work += s.len;
    legs.push({ type: "work", pts: [s.a, s.b], len: s.len, az: mod(azs), pass: s.i });
  });
  const net = area(field) - zones.reduce((s, z) => s + area(z), 0),
    done = work * w,
    time = work / m.speed + move / m.turnSpeed;
  return {
    az: best.a,
    width: w,
    headland: hl,
    legs,
    passes: path.length,
    work,
    move,
    time,
    area: net,
    covered: done,
    efficiency: work / (work + move),
    warnings: warn,
    detours: round2,
    cam,
    machine: m,
    zones,
    field,
    photos: cam ? path.reduce((s, x) => s + Math.floor(x.len / cam.trigger) + 1, 0) : 0
  };
}
const overlap = (p, q, az) => {
  const u = [sin(az), cos(az)],
    f = (s) => [s.a.e * u[0] + s.a.n * u[1], s.b.e * u[0] + s.b.n * u[1]].sort((a, b) => a - b),
    [a, b] = f(p),
    [c, d] = f(q);
  return min(b, d) - max(a, c) > 0;
};
// from the charging dock through the door to the first line, and back after the last one; the final metre before the dock is straight and slow
export function withDock(P, { dock, door = null, face = null } = {}) {
  if (!dock || !P.legs.length) return P;
  const first = P.legs[0].pts[0],
    end = P.legs[P.legs.length - 1].pts,
    last = end[end.length - 1],
    A = [dock, first, last, ...(door ? [door] : []), ...P.field],
    b = [
      min(...A.map((q) => q.e)) - 15,
      min(...A.map((q) => q.n)) - 15,
      max(...A.map((q) => q.e)) + 15,
      max(...A.map((q) => q.n)) + 15
    ],
    box = [
      { e: b[0], n: b[1] },
      { e: b[2], n: b[1] },
      { e: b[2], n: b[3] },
      { e: b[0], n: b[3] }
    ],
    mz = P.machine.width / 2 + 0.3,
    way = (p, q, inside) =>
      (inside && detour(p, q, P.field, P.zones, mz, 0.05)?.pts) || detour(p, q, box, P.zones, mz, 0.05)?.pts || [p, q],
    az = face ?? atan2((door || first).e - dock.e, (door || first).n - dock.n),
    gate = { e: dock.e + sin(az), n: dock.n + cos(az) },
    out = [dock, ...(door ? [...way(gate, door), ...way(door, first, true).slice(1)] : way(gate, first))],
    back = [...(door ? [...way(last, door, true), ...way(door, gate).slice(1)] : way(last, gate)), dock],
    len = (L) => L.reduce((s, q, i) => (i ? s + hypot(q.e - L[i - 1].e, q.n - L[i - 1].n) : 0), 0),
    a = len(out),
    c = len(back);
  return {
    ...P,
    legs: [
      { type: "travel", pts: out, len: a, kind: "out" },
      ...P.legs,
      { type: "travel", pts: back, len: c, kind: "home" }
    ],
    move: P.move + a + c,
    time: P.time + (a + c) / P.machine.turnSpeed,
    dock,
    door
  };
}
// ---------------------------------------------------------------- exports; geo: ({e, n}) => {lat, lon} in degrees
export const toGeoJSON = (P, geo) => {
  const c = (p) => {
      const g = geo(p);
      return [+g.lon.toFixed(9), +g.lat.toFixed(9)];
    },
    poly = (L) => [L.concat([L[0]]).map(c)];
  return {
    type: "FeatureCollection",
    name: "geodazi-plan",
    features: [
      {
        type: "Feature",
        properties: { role: "boundary", area_m2: +P.area.toFixed(1) },
        geometry: { type: "Polygon", coordinates: poly(P.field) }
      },
      ...P.zones.map((z, i) => ({
        type: "Feature",
        properties: { role: "no-go", id: i + 1 },
        geometry: { type: "Polygon", coordinates: poly(z) }
      })),
      ...P.legs.map((l, i) => ({
        type: "Feature",
        properties: { role: l.type, order: i + 1, length_m: +l.len.toFixed(2) },
        geometry: { type: "LineString", coordinates: l.pts.map(c) }
      }))
    ]
  };
};
const esc = (s) => String(s).replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" })[c]);
export const toKML = (P, geo, name = "Geodazi") => {
  const c = (L) =>
    L.map((p) => {
      const g = geo(p);
      return `${g.lon.toFixed(9)},${g.lat.toFixed(9)},0`;
    }).join(" ");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${esc(name)}</name><Style id="b"><LineStyle><color>ff70c8ff</color><width>3</width></LineStyle><PolyStyle><color>2070c8ff</color></PolyStyle></Style><Style id="z"><LineStyle><color>ff3030ff</color><width>2</width></LineStyle><PolyStyle><color>603030ff</color></PolyStyle></Style><Style id="work"><LineStyle><color>ff9be87c</color><width>3</width></LineStyle></Style><Style id="turn"><LineStyle><color>ffcfcfcf</color><width>1.5</width></LineStyle></Style><Placemark><name>boundary</name><styleUrl>#b</styleUrl><Polygon><outerBoundaryIs><LinearRing><coordinates>${c(P.field.concat([P.field[0]]))}</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>${P.zones.map((z, i) => `<Placemark><name>no-go ${i + 1}</name><styleUrl>#z</styleUrl><Polygon><outerBoundaryIs><LinearRing><coordinates>${c(z.concat([z[0]]))}</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>`).join("")}${P.legs.map((l, i) => `<Placemark><name>${i + 1} ${l.type}</name><styleUrl>#${l.type}</styleUrl><LineString><tessellate>1</tessellate><coordinates>${c(l.pts)}</coordinates></LineString></Placemark>`).join("")}</Document></kml>`;
};
export const toCSV = (P, geo, sep = ",") => {
  const L = ["seq,type,pass,e_m,n_m,lat_deg,lon_deg,heading_deg,speed_mps"];
  let k = 0;
  for (const l of P.legs) {
    const v = l.type === "work" ? P.machine.speed : P.machine.turnSpeed;
    l.pts.forEach((p, i) => {
      const q = l.pts[min(i + 1, l.pts.length - 1)],
        r = l.pts[max(0, i - (i === l.pts.length - 1 ? 1 : 0))],
        h = p.az ?? mod(atan2(q.e - r.e, q.n - r.n)),
        g = geo(p);
      L.push(
        [
          ++k,
          l.type,
          l.pass !== undefined ? l.pass + 1 : "",
          p.e.toFixed(3),
          p.n.toFixed(3),
          g.lat.toFixed(9),
          g.lon.toFixed(9),
          ((h * 180) / PI).toFixed(2),
          v
        ].join(",")
      );
    });
  }
  return L.join("\n") + "\n";
};
export const toQGC = (P, geo, { height = 40, speed = 5, home = null } = {}) => {
  const it = [];
  let id = 1;
  const wp = (p, cmd = 16, prm = [0, 0, 0, null], alt = height) => {
      const g = geo(p);
      it.push({
        AMSLAltAboveTerrain: null,
        Altitude: alt,
        AltitudeMode: 1,
        autoContinue: true,
        command: cmd,
        doJumpId: id++,
        frame: 3,
        params: [...prm, +g.lat.toFixed(8), +g.lon.toFixed(8), alt],
        type: "SimpleItem"
      });
    },
    cmd = (c, prm) =>
      it.push({ autoContinue: true, command: c, doJumpId: id++, frame: 2, params: prm, type: "SimpleItem" });
  const W = P.legs.filter((l) => l.type === "work"),
    h = geo(home || W[0].pts[0]);
  wp(W[0].pts[0], 22, [0, 0, 0, null]);
  cmd(178, [1, speed, -1, 0, 0, 0, 0]);
  for (const l of W) {
    wp(l.pts[0]);
    if (P.cam) cmd(206, [+P.cam.trigger.toFixed(2), 0, 1, 0, 0, 0, 0]);
    wp(l.pts[1]);
    if (P.cam) cmd(206, [0, 0, 0, 0, 0, 0, 0]);
  }
  cmd(20, [0, 0, 0, 0, 0, 0, 0]);
  const poly = (L) => ({
    inclusion: false,
    polygon: L.map((p) => {
      const g = geo(p);
      return [+g.lat.toFixed(8), +g.lon.toFixed(8)];
    }),
    version: 1
  });
  return {
    fileType: "Plan",
    geoFence: { circles: [], polygons: [{ ...poly(P.field), inclusion: true }, ...P.zones.map(poly)], version: 2 },
    groundStation: "QGroundControl",
    mission: {
      cruiseSpeed: speed,
      firmwareType: 12,
      globalPlanAltitudeMode: 1,
      hoverSpeed: speed,
      items: it,
      plannedHomePosition: [+h.lat.toFixed(8), +h.lon.toFixed(8), 0],
      vehicleType: 2,
      version: 2
    },
    rallyPoints: { points: [], version: 2 },
    version: 1
  };
};
// Shortest way from a to b that stays inside the field and keeps its distance from every no-go zone (visibility graph). Used where a turn with the machine's radius would leave the field or touch a zone.
const segSeg = (a, b, c, d) => {
  const o = (p, q, r) => (q.e - p.e) * (r.n - p.n) - (q.n - p.n) * (r.e - p.e);
  if (o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0) return 0;
  return min(segDist(a, c, d), segDist(b, c, d), segDist(c, a, b), segDist(d, a, b));
};
export function detour(a, b, field, zones, mz, mf) {
  const ring = (P, off, out) => {
    const ccw = polyArea(P) > 0 ? 1 : -1,
      n = (p, q) => {
        const L = hypot(q.e - p.e, q.n - p.n) || 1;
        return [((q.n - p.n) / L) * ccw * out, (-(q.e - p.e) / L) * ccw * out];
      };
    return P.flatMap((v, i) => {
      const u = n(P[(i + P.length - 1) % P.length], v),
        w = n(v, P[(i + 1) % P.length]),
        s = [u[0] + w[0], u[1] + w[1]],
        L = hypot(...s) || 1;
      return [
        [u[0], u[1], 1],
        [w[0], w[1], 1],
        [s[0] / L, s[1] / L, min(2.5, 2 / L)]
      ].map(([x, y, k]) => ({ e: v.e + x * off * k * 1.04, n: v.n + y * off * k * 1.04 }));
    });
  };
  const edges = (P) => P.map((p, i) => [p, P[(i + 1) % P.length]]),
    FE = edges(field),
    ZE = zones.map(edges),
    clear = (p, q, end) => {
      const md = { e: (p.e + q.e) / 2, n: (p.n + q.n) / 2 };
      if (!inPoly(field, md.e, md.n)) return false;
      for (const [c, d] of FE) if (segSeg(p, q, c, d) < (end ? min(mf, 0.02) : mf * 0.98)) return false;
      for (let k = 0; k < zones.length; k++) {
        if (inPoly(zones[k], md.e, md.n)) return false;
        for (const [c, d] of ZE[k]) if (segSeg(p, q, c, d) < (end ? min(mz * 0.5, 0.25) : mz * 0.98)) return false;
      }
      return true;
    };
  const N = [a, b, ...zones.flatMap((z) => ring(z, mz, 1)), ...ring(field, max(mf, 0.1), -1)].filter(
      (q, i) => i < 2 || (inPoly(field, q.e, q.n) && !zones.some((z) => inPoly(z, q.e, q.n)))
    ),
    D = N.map(() => Infinity),
    P = N.map(() => -1),
    done = new Set();
  D[0] = 0;
  for (;;) {
    let k = -1;
    for (let i = 0; i < N.length; i++) if (!done.has(i) && D[i] < Infinity && (k < 0 || D[i] < D[k])) k = i;
    if (k < 0) return null;
    if (k === 1) break;
    done.add(k);
    for (let j = 0; j < N.length; j++) {
      if (done.has(j)) continue;
      const L = hypot(N[j].e - N[k].e, N[j].n - N[k].n);
      if (D[k] + L < D[j] - 1e-9 && clear(N[k], N[j], k === 0 || j === 1)) {
        D[j] = D[k] + L;
        P[j] = k;
      }
    }
  }
  const pts = [];
  for (let i = 1; i >= 0; i = P[i]) pts.unshift(N[i]);
  return { pts, len: D[1] };
}
