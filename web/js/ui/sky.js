// Geodazi interface — the night behind the pages and the star map on the start page: real stars and real GPS orbits above Istanbul on the horizontal circle of a total station, drawn by hero.js above the field.
import { ui, asset } from "./core.js";
const D2 = Math.PI / 180,
  still = matchMedia("(prefers-reduced-motion: reduce)");
export const calm = () => still.matches;
// Keplerian orbits of the GPS satellites on 24 December 2025 (from the broadcast file of the example day), enough for a drawing
let K = null;
export const setOrbits = (o) => {
  K = o;
};
const MU = 3.986005e14,
  OM = 7.2921151467e-5;
function satPos(k, t) {
  const dt = t - k[1],
    n = Math.sqrt(MU / k[2] ** 3),
    M = k[3] + n * dt;
  let E = M;
  for (let i = 0; i < 6; i++) E = M + k[4] * Math.sin(E);
  const v = Math.atan2(Math.sqrt(1 - k[4] ** 2) * Math.sin(E), Math.cos(E) - k[4]),
    u = v + k[5],
    r = k[2] * (1 - k[4] * Math.cos(E)),
    O = k[6] + (k[7] - OM) * dt - OM * k[9],
    x = r * Math.cos(u),
    y = r * Math.sin(u),
    ci = Math.cos(k[8]),
    si = Math.sin(k[8]);
  return [x * Math.cos(O) - y * ci * Math.sin(O), x * Math.sin(O) + y * ci * Math.cos(O), y * si];
}
const LAT = 41.1044 * D2,
  LON = 29.0193 * D2,
  RX = 6369e3,
  RP = [RX * Math.cos(LAT) * Math.cos(LON), RX * Math.cos(LAT) * Math.sin(LON), RX * Math.sin(LAT)],
  EN = [
    [-Math.sin(LON), Math.cos(LON), 0],
    [-Math.sin(LAT) * Math.cos(LON), -Math.sin(LAT) * Math.sin(LON), Math.cos(LAT)],
    [Math.cos(LAT) * Math.cos(LON), Math.cos(LAT) * Math.sin(LON), Math.sin(LAT)]
  ];
export function skyAt(t) {
  if (!K) return [];
  const o = [];
  for (const k of K) {
    const p = satPos(k, t),
      d = [p[0] - RP[0], p[1] - RP[1], p[2] - RP[2]],
      r = Math.hypot(...d),
      e = EN.map((v) => (v[0] * d[0] + v[1] * d[1] + v[2] * d[2]) / r),
      el = Math.asin(e[2]);
    if (el > -0.06) o.push({ s: k[0], az: Math.atan2(e[0], e[1]), el });
  }
  return o;
}
// ---- the stars: right ascension and declination to azimuth and elevation at Istanbul
let Z = null;
export const loadStars = () =>
  Z
    ? Promise.resolve(Z)
    : fetch(asset("data/stars.json"))
        .then((r) => r.json())
        .then((j) => (Z = j))
        .catch(() => null);
const gmstOf = (t) => (280.46061837 + 360.98564736629 * ((t - 18) / 86400 + 2444244.5 - 2451545)) * D2;
const SL = Math.sin(LAT),
  CL = Math.cos(LAT);
function toAzEl(ra, de, lst) {
  const h = lst - ra * D2,
    d = de * D2,
    sd = Math.sin(d),
    cd = Math.cos(d),
    se = SL * sd + CL * cd * Math.cos(h);
  return [Math.atan2(-cd * Math.sin(h), sd * CL - cd * SL * Math.cos(h)), Math.asin(Math.max(-1, Math.min(1, se)))];
}
const tint = (bv) =>
  bv < 0
    ? "178,202,255"
    : bv < 0.35
      ? "222,232,255"
      : bv < 0.7
        ? "255,250,238"
        : bv < 1.2
          ? "255,230,196"
          : "255,205,160";
const loops = new Set();
function loop(cv, fps, draw) {
  const c = cv.getContext("2d");
  let last = 0,
    on = true,
    w = 0,
    hh = 0;
  const size = () => {
    const r = cv.getBoundingClientRect(),
      d = Math.min(2, devicePixelRatio || 1);
    w = r.width;
    hh = r.height;
    cv.width = Math.max(1, Math.round(w * d));
    cv.height = Math.max(1, Math.round(hh * d));
    c.setTransform(d, 0, 0, d, 0, 0);
    draw(c, w, hh, performance.now() / 1000, true);
  };
  const ro = new ResizeObserver(size);
  ro.observe(cv);
  const tick = (t) => {
    if (!on) return;
    if (!cv.isConnected) {
      on = false;
      ro.disconnect();
      loops.delete(tick);
      return;
    }
    if (!document.hidden && t - last > 1000 / fps - 4) {
      last = t;
      draw(c, w, hh, t / 1000, false);
    }
    requestAnimationFrame(tick);
  };
  loops.add(tick);
  if (!calm()) requestAnimationFrame(tick);
  return () => draw(c, w, hh, performance.now() / 1000, true);
}
// ---- behind every page: the real sky turning slowly about the celestial pole, three satellites crossing it
export function ambient(host) {
  const cv = document.createElement("canvas");
  host.append(cv);
  const slow = matchMedia("(pointer: coarse)").matches,
    again = loop(cv, slow ? 0.2 : 10, (c, w, h, t) => {
      const lt = ui.theme === "light",
        px = w * 0.66,
        py = h * 0.24,
        R = Math.hypot(Math.max(px, w - px), Math.max(py, h - py)),
        rot = t * 0.0011 + 1.1;
      c.clearRect(0, 0, w, h);
      if (!Z) return;
      const at = (ra, de) => {
        const r = ((90 - de) / 118) * R,
          a = ra * D2 + rot;
        return [px + r * Math.cos(a), py + r * Math.sin(a)];
      };
      if (!lt)
        for (const m of Z.w) {
          const p = at(m[0], m[1]);
          if (p[0] < -30 || p[1] < -30 || p[0] > w + 30 || p[1] > h + 30) continue;
          c.fillStyle = `rgba(150,176,255,${0.012 + 0.008 * m[2]})`;
          c.beginPath();
          c.arc(p[0], p[1], R * 0.022, 0, 7);
          c.fill();
        }
      c.strokeStyle = lt ? "rgba(38,58,128,.085)" : "rgba(160,186,255,.075)";
      c.lineWidth = 1;
      for (const L of Z.l) {
        c.beginPath();
        for (let i = 0; i < L.length; i += 2) {
          const p = at(L[i], L[i + 1]);
          i ? c.lineTo(...p) : c.moveTo(...p);
        }
        c.stroke();
      }
      for (const s of Z.s) {
        const p = at(s[0], s[1]);
        if (p[0] < -4 || p[1] < -4 || p[0] > w + 4 || p[1] > h + 4) continue;
        const r = Math.max(0.45, 0.5 + (4.6 - s[2]) * 0.3);
        c.fillStyle = lt
          ? `rgba(28,44,104,${s[2] < 3 ? 0.42 : 0.2})`
          : `rgba(${tint(s[3])},${s[2] < 2.2 ? 0.85 : s[2] < 3.6 ? 0.55 : 0.32})`;
        c.beginPath();
        c.arc(p[0], p[1], r, 0, 7);
        c.fill();
      }
      if (!slow)
        for (let k = 0; k < 3; k++) {
          const q = (t * (0.0042 + k * 0.0011) + k * 0.37) % 1,
            y0 = h * (0.15 + k * 0.31),
            x = -60 + q * (w + 120),
            f = (z) => y0 - Math.sin(z * Math.PI) * h * 0.16;
          for (let i = 22; i >= 0; i--) {
            const z = q - i * 0.0035;
            if (z < 0) continue;
            c.fillStyle = i
              ? `rgba(${lt ? "60,84,170" : "170,196,255"},${0.3 * (1 - i / 23)})`
              : lt
                ? "rgba(125,95,29,.9)"
                : "rgba(226,195,131,.95)";
            c.beginPath();
            c.arc(-60 + z * (w + 120), f(z), i ? 1 : 2.1, 0, 7);
            c.fill();
          }
          void x;
        }
    });
  loadStars().then(again);
  return again;
}
// ---- the star chart of the start page: 24 December 2025, 19:00 GPS time, the winter sky over Istanbul
export const SKY0 = 1450638000;
const tr = () => ui.lang === "tr",
  seen = {};
// zenith in the middle, east on the left, as in a star atlas; L holds the centre (cx, cy) and the radius R
export const chartPoint = (g, az, el) => {
  const r = g.R * Math.tan((Math.PI / 2 - el) / 2);
  return [g.cx - r * Math.sin(az), g.cy - r * Math.cos(az)];
};
const pt = chartPoint;
export function drawChart(c, g, t) {
  const lst = gmstOf(t) + LON,
    { R, cx, cy } = g;
  c.save();
  c.beginPath();
  c.arc(cx, cy, R, 0, 7);
  const f = c.createRadialGradient(cx, cy, 0, cx, cy, R);
  f.addColorStop(0, "#0a1436");
  f.addColorStop(0.72, "#0e1c49");
  f.addColorStop(1, "#1a2e6b");
  c.fillStyle = f;
  c.fill();
  c.clip();
  if (Z) {
    for (const m of Z.w) {
      const [a, e] = toAzEl(m[0], m[1], lst);
      if (e < 0) continue;
      const p = pt(g, a, e),
        q = R * 0.075;
      const gr = c.createRadialGradient(p[0], p[1], 0, p[0], p[1], q);
      gr.addColorStop(0, `rgba(158,184,255,${0.03 + 0.022 * m[2]})`);
      gr.addColorStop(1, "rgba(158,184,255,0)");
      c.fillStyle = gr;
      c.fillRect(p[0] - q, p[1] - q, 2 * q, 2 * q);
    }
    c.lineWidth = 1;
    c.strokeStyle = "rgba(170,194,255,.17)";
    for (const e of [30, 60]) {
      c.beginPath();
      c.arc(cx, cy, R * Math.tan(((90 - e) / 2) * D2), 0, 7);
      c.stroke();
    }
    c.beginPath();
    c.moveTo(cx, cy - R);
    c.lineTo(cx, cy + R);
    c.moveTo(cx - R, cy);
    c.lineTo(cx + R, cy);
    c.stroke();
    const ring = (fn, col, dash) => {
      c.strokeStyle = col;
      c.setLineDash(dash);
      c.beginPath();
      let on = false;
      for (let i = 0; i <= 180; i++) {
        const [a, e] = toAzEl(...fn(i * 2), lst);
        if (e < -0.01) {
          on = false;
          continue;
        }
        const p = pt(g, a, Math.max(0, e));
        on ? c.lineTo(...p) : c.moveTo(...p);
        on = true;
      }
      c.stroke();
      c.setLineDash([]);
    };
    ring((x) => [x, 0], "rgba(140,180,255,.34)", []);
    ring(
      (x) => {
        const l = x * D2,
          e = 23.44 * D2;
        return [Math.atan2(Math.sin(l) * Math.cos(e), Math.cos(l)) / D2, Math.asin(Math.sin(e) * Math.sin(l)) / D2];
      },
      "rgba(226,195,131,.5)",
      [5, 5]
    );
    c.strokeStyle = "rgba(168,194,255,.42)";
    c.lineWidth = 1;
    for (const L of Z.l) {
      c.beginPath();
      let on = false;
      for (let i = 0; i < L.length; i += 2) {
        const [a, e] = toAzEl(L[i], L[i + 1], lst);
        if (e < -0.15) {
          on = false;
          continue;
        }
        const p = pt(g, a, e);
        on ? c.lineTo(...p) : c.moveTo(...p);
        on = true;
      }
      c.stroke();
    }
    for (const s of Z.s) {
      const [a, e] = toAzEl(s[0], s[1], lst);
      if (e < 0) continue;
      const p = pt(g, a, e),
        r = Math.max(0.5, 0.55 + (4.7 - s[2]) * 0.4),
        col = tint(s[3]);
      if (s[2] < 1.7) {
        const gr = c.createRadialGradient(p[0], p[1], 0, p[0], p[1], r * 4.4);
        gr.addColorStop(0, `rgba(${col},.42)`);
        gr.addColorStop(1, `rgba(${col},0)`);
        c.fillStyle = gr;
        c.beginPath();
        c.arc(p[0], p[1], r * 4.4, 0, 7);
        c.fill();
      }
      c.fillStyle = `rgba(${col},${s[2] < 3 ? 1 : 0.78})`;
      c.beginPath();
      c.arc(p[0], p[1], r, 0, 7);
      c.fill();
    }
    c.textAlign = "center";
    const used = [];
    for (const q of skyAt(t))
      if (q.el > 0.02) {
        const p = pt(g, q.az, q.el);
        used.push([p[0], p[1] + 5, 13], [p[0] + 24, p[1] - 6, 15]);
      }
    /* names give way to the satellites, and fade instead of blinking */ const put = (s, a, e, font, col, dy = 0) => {
      if (e < 0.12) return;
      const p = pt(g, a, e),
        wd = s.length * 3.3 + 4,
        y = p[1] + dy,
        free =
          Math.hypot(p[0] - cx, y - cy) + wd * 0.6 <= R - 6 &&
          !used.some((u) => Math.abs(u[0] - p[0]) < wd + u[2] && Math.abs(u[1] - y) < 13),
        q = calm() || !(s in seen) ? +free : Math.min(1, Math.max(0, seen[s] + (free ? 0.17 : -0.17)));
      seen[s] = q;
      if (free) used.push([p[0], y, wd]);
      if (q <= 0) return;
      c.globalAlpha = q;
      c.font = font;
      c.fillStyle = col;
      c.fillText(s, p[0], y);
      c.globalAlpha = 1;
    };
    for (const n of Z.b)
      put(
        n[tr() ? 2 : 3],
        ...toAzEl(n[0], n[1], lst),
        "500 10.5px Archivo, Arial, sans-serif",
        "rgba(236,241,255,.82)",
        16
      );
    for (const n of Z.n)
      if (n[4] === 1 || R > 190)
        put(
          n[tr() ? 2 : 3],
          ...toAzEl(n[0], n[1], lst),
          `italic 400 ${R > 190 ? 12.5 : 11}px "Source Serif 4", Georgia, serif`,
          n[4] === 1 ? "rgba(190,208,255,.72)" : "rgba(190,208,255,.45)"
        );
  }
  c.restore();
  /* the limb: horizontal circle graduated in degrees */ c.strokeStyle = "rgba(226,195,131,.75)";
  c.lineWidth = 1.4;
  c.beginPath();
  c.arc(cx, cy, R, 0, 7);
  c.stroke();
  c.lineWidth = 1;
  c.strokeStyle = "rgba(226,195,131,.4)";
  c.beginPath();
  c.arc(cx, cy, R + 19, 0, 7);
  c.stroke();
  for (let a = 0; a < 360; a += R > 170 ? 2 : 5) {
    const l = a % 30 === 0 ? 19 : a % 10 === 0 ? 9 : 5,
      x = -Math.sin(a * D2),
      y = -Math.cos(a * D2);
    if (a % 30 === 0) continue;
    c.strokeStyle = `rgba(226,195,131,${a % 10 ? 0.42 : 0.75})`;
    c.beginPath();
    c.moveTo(cx + x * R, cy + y * R);
    c.lineTo(cx + x * (R + l), cy + y * (R + l));
    c.stroke();
  }
  const N = tr() ? { 0: "K", 90: "D", 180: "G", 270: "B" } : { 0: "N", 90: "E", 180: "S", 270: "W" };
  c.textAlign = "center";
  c.textBaseline = "middle";
  for (let a = 0; a < 360; a += 30) {
    const x = cx - Math.sin(a * D2) * (R + 9.5),
      y = cy - Math.cos(a * D2) * (R + 9.5);
    c.fillStyle = N[a] ? "#f3deb0" : "rgba(226,195,131,.9)";
    c.font = N[a] ? "650 13px Archivo, Arial, sans-serif" : "500 9.5px Archivo, Arial, sans-serif";
    c.fillText(N[a] || String(a), x, y + 0.5);
  }
  c.textBaseline = "alphabetic";
}
// where a satellite has been in the last forty minutes
export const skyTrail = (s, t) => {
  const o = [];
  for (let k = -12; k <= 0; k++) {
    const q = skyAt1(s, t + k * 200);
    if (q.el > 0) o.push(q);
  }
  return o;
};
const skyAt1 = (s, t) => {
  const k = K.find((q) => q[0] === s),
    p = satPos(k, t),
    d = [p[0] - RP[0], p[1] - RP[1], p[2] - RP[2]],
    r = Math.hypot(...d),
    e = EN.map((v) => (v[0] * d[0] + v[1] * d[1] + v[2] * d[2]) / r);
  return { az: Math.atan2(e[0], e[1]), el: Math.asin(e[2]) };
};
