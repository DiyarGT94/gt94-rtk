// Geodazi interface — the start scene: the real night sky of Istanbul as a star chart, and under it a field with a base, a field robot and its drone.
// Three layers: star chart (2D), solids (WebGL), signals and labels (2D). The robot is a stand-in: to change it, replace robotBody() and robotWheel().
import { ui } from "./core.js";
import { V, Solid, stage } from "./gl.js";
import { drawChart, chartPoint, skyAt, skyTrail, loadStars, calm, SKY0 } from "./sky.js";

const PEARL = "#e6ecfb",
  STEEL = "#8f9cc4",
  NAVY = "#17275f",
  INK = "#0a1026",
  RUBBER = "#0c1122",
  GOLD = "#e0b45c",
  BLUE = "#6fa8ff";

function robotBody() {
  const s = new Solid();
  s.with(V.move(0, 0, 0.36), (q) => q.box(2.02, 0.62, 0.16, INK, { b: 0.05, g: 0.3 }));
  s.with(V.move(0, 0, 0.5), (q) => q.box(2.16, 0.92, 0.2, PEARL, { b: 0.07, g: 0.62 }));
  s.with(V.move(-0.06, 0, 0.7), (q) => q.box(1.86, 0.84, 0.17, PEARL, { b: 0.06, tx: 0.93, ty: 0.88, g: 0.62 }));
  s.with(V.move(0.26, 0, 0.865), (q) => q.box(0.98, 0.66, 0.15, NAVY, { b: 0.05, tx: 0.82, ty: 0.86, g: 0.95 }));
  for (const y of [-1, 1]) {
    s.with(V.move(-0.02, y * 0.462, 0.585), (q) => q.box(1.72, 0.02, 0.035, GOLD, { b: 0.008, g: 0.8, e: 0.25 }));
    s.with(V.move(1.075, y * 0.29, 0.555), (q) => q.box(0.03, 0.2, 0.075, "#fff3d0", { b: 0.012, e: 1 }));
  }
  s.with(V.move(1.085, 0, 0.655), (q) => q.box(0.02, 0.66, 0.018, BLUE, { b: 0.005, e: 1 }));
  /* sensors: lidar on a short neck, stereo camera below it */
  s.with(V.move(0.62, 0, 1.0), (q) => {
    q.cyl(0.05, 0.1, STEEL, { n: 16 });
    q.with(V.move(0, 0, 0.1), (r) =>
      r.lathe(
        [
          [0, 0],
          [0.115, 0],
          [0.12, 0.02],
          [0.12, 0.045]
        ],
        INK,
        { g: 0.7 }
      )
    );
    q.with(V.move(0, 0, 0.145), (r) =>
      r.lathe(
        [
          [0.118, 0],
          [0.118, 0.05]
        ],
        BLUE,
        { e: 0.85 }
      )
    );
    q.with(V.move(0, 0, 0.195), (r) =>
      r.lathe(
        [
          [0.12, 0],
          [0.12, 0.03],
          [0.1, 0.05],
          [0, 0.055]
        ],
        INK,
        { g: 0.7 }
      )
    );
  });
  s.with(V.move(0.82, 0, 0.87), (q) => {
    q.box(0.07, 0.34, 0.07, INK, { b: 0.015, g: 0.7 });
    for (const y of [-0.12, 0.12])
      q.with(V.of(V.move(0.034, y, 0.035), V.ry(Math.PI / 2)), (r) =>
        r.cyl(0.024, 0.012, "#9fd0ff", { g: 1, e: 0.35, n: 14 })
      );
  });
  /* two GNSS antennas: position at the back, heading at the front */
  for (const [x, z, k] of [
    [-0.18, 0.62, 1],
    [0.34, 0.18, 0.72]
  ]) {
    s.rod([x, -0.3, 0.86], [x, -0.3, 0.98 + z], 0.016, STEEL, { g: 0.7 });
    s.with(V.of(V.move(x, -0.3, 0.98 + z), V.size(k)), antenna);
  }
  /* landing deck for the drone */
  s.with(V.move(-0.62, 0.04, 0.865), (q) => {
    q.cyl(0.36, 0.045, INK, { n: 36, g: 0.5 });
    q.with(V.move(0, 0, 0.046), (r) =>
      r.lathe(
        [
          [0.3, 0],
          [0.325, 0]
        ],
        GOLD,
        { e: 0.8, n: 36 }
      )
    );
  });
  return s;
}
function antenna(q) {
  q.lathe(
    [
      [0, 0],
      [0.05, 0],
      [0.105, 0.03],
      [0.11, 0.045]
    ],
    STEEL,
    { g: 0.6 }
  );
  q.with(V.move(0, 0, 0.045), (r) =>
    r.lathe(
      [
        [0.112, 0],
        [0.112, 0.014]
      ],
      GOLD,
      { g: 0.9, e: 0.35 }
    )
  );
  q.with(V.move(0, 0, 0.059), (r) =>
    r.lathe(
      [
        [0.11, 0],
        [0.104, 0.03],
        [0.082, 0.055],
        [0.045, 0.068],
        [0, 0.072]
      ],
      PEARL,
      { g: 0.7 }
    )
  );
}
function robotWheel() {
  const s = new Solid(),
    R = 0.335,
    w = 0.13;
  s.lathe(
    [
      [0.2, -w],
      [R - 0.05, -w],
      [R - 0.012, -w + 0.035],
      [R - 0.012, w - 0.035],
      [R - 0.05, w],
      [0.2, w]
    ],
    RUBBER,
    { n: 36, g: 0.22 }
  );
  for (let i = 0; i < 18; i++)
    for (const k of [-1, 1])
      s.with(
        V.of(V.rz(((i + (k > 0 ? 0.5 : 0)) / 18) * 2 * Math.PI), V.move(R - 0.004, 0, k * 0.06), V.rx(k * 0.42)),
        (q) => q.with(V.move(0, 0, -0.06), (r) => r.box(0.034, 0.04, 0.12, RUBBER, { b: 0.008, g: 0.2 }))
      );
  for (const k of [-1, 1]) {
    s.lathe(
      [
        [0, k * 0.055],
        [0.12, k * 0.06],
        [0.2, k * 0.105]
      ],
      STEEL,
      { n: 30, g: 0.75 }
    );
    s.lathe(
      [
        [0.188, k * 0.108],
        [0.204, k * 0.112]
      ],
      GOLD,
      { n: 36, g: 0.9, e: 0.3 }
    );
    for (let i = 0; i < 5; i++)
      s.with(V.of(V.rz((i / 5) * 2 * Math.PI), V.move(0.105, 0, k > 0 ? 0.062 : -0.092)), (q) =>
        q.box(0.15, 0.04, 0.03, INK, { b: 0.008, g: 0.5 })
      );
  }
  return s;
}
function implement() {
  /* toolbar with tines, raised while turning */ const s = new Solid();
  s.with(V.move(0, 0, 0.3), (q) => q.box(0.09, 1.56, 0.08, GOLD, { b: 0.015, g: 0.5 }));
  for (const y of [-0.25, 0.25]) s.rod([0.02, y, 0.35], [0.42, y * 0.8, 0.44], 0.022, STEEL, { g: 0.6 });
  for (let i = 0; i < 7; i++) {
    const y = -0.69 + i * 0.23;
    s.rod([0, y, 0.32], [-0.1, y, 0.14], 0.016, STEEL, { g: 0.6 });
    s.rod([-0.1, y, 0.14], [0.02, y, 0.0], 0.014, STEEL, { g: 0.7 });
  }
  return s;
}
function baseStation() {
  const s = new Solid();
  for (const a of [0.4, 2.5, 4.6]) {
    const x = 0.56 * Math.cos(a),
      y = 0.56 * Math.sin(a);
    s.rod([0.05 * Math.cos(a), 0.05 * Math.sin(a), 1.34], [x * 0.58, y * 0.58, 0.58], 0.026, "#c9a35a", { g: 0.35 });
    s.rod([x * 0.52, y * 0.52, 0.68], [x, y, 0.0], 0.016, STEEL, { g: 0.6 });
  }
  s.with(V.move(0, 0, 1.33), (q) => q.cyl(0.085, 0.035, STEEL, { n: 20, g: 0.7 }));
  s.with(V.move(0, 0, 1.365), (q) => q.cyl(0.055, 0.07, GOLD, { n: 20, g: 0.7 }));
  s.with(V.of(V.move(0, 0, 1.43), V.size(1.75)), antenna);
  /* the telephone that is the receiver, in a holder on the leg facing the viewer */
  s.with(V.of(V.move(0.04, -0.3, 0.86), V.rx(-0.34)), (q) => {
    q.box(0.17, 0.03, 0.32, INK, { b: 0.012, g: 0.8 });
    q.with(V.move(0, -0.0165, 0.02), (r) => r.box(0.145, 0.002, 0.28, "#3f7be8", { b: 0.0005, e: 0.75 }));
  });
  /* radio link to the robot */
  s.rod([-0.06, 0.02, 1.36], [-0.17, 0.05, 1.42], 0.012, STEEL);
  s.rod([-0.17, 0.05, 1.42], [-0.17, 0.05, 1.86], 0.009, INK, { g: 0.4 });
  s.with(V.move(-0.17, 0.05, 1.86), (q) => q.ball(0.022, BLUE, { e: 1, n: 12 }));
  return s;
}
function droneBody() {
  const s = new Solid();
  s.with(V.move(0, 0, 0.09), (q) => q.box(0.3, 0.17, 0.085, PEARL, { b: 0.03, g: 0.7, tx: 0.8, ty: 0.8 }));
  s.with(V.move(0.02, 0, 0.17), (q) => q.box(0.16, 0.09, 0.02, INK, { b: 0.008, g: 0.8 }));
  for (const [x, y] of [
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1]
  ]) {
    s.rod([x * 0.09, y * 0.06, 0.13], [x * 0.24, y * 0.24, 0.15], 0.014, INK, { g: 0.5 });
    s.with(V.move(x * 0.24, y * 0.24, 0.12), (q) => q.cyl(0.026, 0.06, STEEL, { n: 12, g: 0.7 }));
    s.with(V.move(x * 0.24, y * 0.24, 0.105), (q) => q.ball(0.014, x > 0 ? "#7dffb0" : "#ff7d6b", { e: 1, n: 8 }));
  }
  for (const y of [-0.09, 0.09]) {
    s.rod([-0.1, y, 0.01], [0.1, y, 0.01], 0.008, INK);
    for (const x of [-0.07, 0.07]) s.rod([x, y * 0.8, 0.1], [x, y, 0.01], 0.007, INK);
  }
  s.with(V.move(0.1, 0, 0.055), (q) => q.ball(0.034, INK, { g: 1, n: 14 }));
  return s;
}
const propeller = () =>
  new Solid().lathe(
    [
      [0.02, 0],
      [0.135, 0.001]
    ],
    "#c6d6ff",
    { n: 30, g: 0.2 }
  );

const ease = (x) => {
  const q = Math.max(0, Math.min(1, x));
  return q * q * (3 - 2 * q);
};
// ---- the work: strips along x, a turn on the spot, one strip further, back; the whole field lies at an angle to the viewer
const W = 1.6,
  N = 5,
  X0 = 0.9,
  X1 = 6.3,
  Y0 = 4.7,
  SPEED = 0.92,
  TURN = 1.25;
const SKEW = -0.3,
  SC = Math.cos(SKEW),
  SS = Math.sin(SKEW),
  MX = (X0 + X1) / 2,
  MY = Y0 + W * 1.5;
const skew = (x, y) => [MX + SC * (x - MX) - SS * (y - MY), MY + SS * (x - MX) + SC * (y - MY)];
const PLAN = (() => {
  const L = [];
  let t = 0,
    x = X0;
  const add = (o, d) => {
    L.push({ ...o, t0: t, t1: (t += d) });
  };
  for (let k = 0; k < N; k++) {
    const y = Y0 + (k + 0.5) * W,
      r = k % 2 === 0,
      to = r ? X1 : X0,
      a = r ? 0 : Math.PI;
    add({ k, x0: x, x1: to, y0: y, y1: y, a0: a, a1: a, work: 1 }, Math.abs(to - x) / SPEED);
    x = to;
    if (k === N - 1) break;
    const up = Math.PI / 2;
    add({ k, x0: x, x1: x, y0: y, y1: y, a0: a, a1: r ? up : Math.PI - up }, TURN);
    add({ k, x0: x, x1: x, y0: y, y1: y + W, a0: up, a1: up }, W / SPEED);
    add({ k: k + 1, x0: x, x1: x, y0: y + W, y1: y + W, a0: up, a1: r ? Math.PI : 0 }, TURN);
  }
  return { L, T: t };
})();
function robotAt(t) {
  const n = Math.floor(t / PLAN.T),
    back = n % 2 === 1,
    q = t - n * PLAN.T,
    s = PLAN.L.find((p) => q <= p.t1) || PLAN.L[PLAN.L.length - 1],
    u = (q - s.t0) / (s.t1 - s.t0),
    e = s.a0 === s.a1 ? u : ease(u);
  /* the way back works the strips from the far side: mirrored in y */
  let y = s.y0 + (s.y1 - s.y0) * e,
    a = s.a0 + (s.a1 - s.a0) * e;
  const x = s.x0 + (s.x1 - s.x0) * e;
  if (back) {
    y = 2 * Y0 + N * W - y;
    a = -a;
  }
  const d = q * SPEED,
    p = skew(x, y);
  return {
    fx: x,
    x: p[0],
    y: p[1],
    a: a + SKEW,
    k: s.k,
    work: s.work ? Math.min(1, Math.min(u, 1 - u) * 12) : 0,
    back,
    d,
    since: q,
    turning: s.a0 !== s.a1,
    u: s.a1 - s.a0
  };
}
const RATE = 46; /* seconds of one drone round */
function droneAt(t, dock) {
  const q = t % RATE,
    n = 6,
    f0 = 9,
    f1 = 36,
    scan = (z) => {
      const p = Math.max(0, Math.min(0.9999, (z - f0) / (f1 - f0))) * n,
        i = Math.floor(p),
        u = ease(p - i);
      return [
        i % 2 ? X1 - 0.2 - u * (X1 - X0 - 0.6) : X0 + 0.4 + u * (X1 - X0 - 0.6),
        Y0 + 0.9 + (i + (p - i > 0.93 ? (p - i - 0.93) / 0.07 : 0)) * ((N * W - 1.8) / (n - 1)),
        2.75
      ];
    };
  if (q < 5) return { p: dock.p, a: dock.a, on: 0, spin: q > 3.6 ? 1 : 0 };
  const up = ease((q - 5) / 2.2),
    out = ease((q - 6.4) / 2.6),
    home = ease((q - 36) / 3),
    down = ease((q - 39.4) / 3.2),
    f = scan(q),
    s = [...skew(f[0], f[1]), f[2]],
    k = out * (1 - home),
    h = 2.2 * up * (1 - down),
    p = [0, 1].map((i) => dock.p[i] + (s[i] - dock.p[i]) * k);
  return {
    p: [
      p[0],
      p[1],
      dock.p[2] + h * (1 - k) + (s[2] - dock.p[2]) * k + (q > 5 && q < 42.6 ? 0.03 * Math.sin(t * 2.3) : 0)
    ],
    a: dock.a * (1 - k),
    on: q > f0 && q < f1 ? Math.min(1, Math.min(q - f0, f1 - q) * 1.5) : 0,
    spin: q < 43 ? 1 : 0
  };
}
// ---- everything together
export function hero(host, cap) {
  const mk = () => {
      const c = document.createElement("canvas");
      c.setAttribute("aria-hidden", "true");
      host.prepend(c);
      return c;
    },
    fx = mk(),
    gl = mk(),
    bg = mk(),
    S = stage(gl),
    c2 = bg.getContext("2d"),
    f2 = fx.getContext("2d"),
    still = calm(),
    coarse = matchMedia("(pointer: coarse)").matches;
  if (!S) gl.remove();
  const M = S && {
    body: S.mesh(robotBody()),
    wheel: S.mesh(robotWheel()),
    tool: S.mesh(implement()),
    base: S.mesh(baseStation()),
    drone: S.mesh(droneBody()),
    prop: S.mesh(propeller())
  };
  let w = 0,
    h = 0,
    d = 1,
    L = null,
    chartT = -9,
    pair = [null, null],
    since = -99,
    mx = 0,
    my = 0,
    sx = 0,
    sy = 0,
    dirty = true;
  const layout = () => {
    const box = host.querySelector(".hero-in"),
      nar = matchMedia("(max-width: 1130px)").matches,
      top = nar ? box?.offsetHeight || 300 : 0,
      hz = nar ? h - Math.min(210, h * 0.25) : h * 0.685,
      R = nar ? Math.min(w * 0.5 - 30, (hz - top) * 0.54 - 10, 240) : Math.min(w * 0.245, hz * 0.535 - 22),
      cx = nar ? w / 2 : w - R - Math.max(48, w * 0.05),
      cy = nar ? top + R + 26 : R + 40,
      s = nar ? Math.max(36, Math.min(62, w * 0.113)) : Math.max(62, Math.min(88, w * 0.082));
    L = { nar, hz, R, cx, cy, s, fov: 2 * Math.atan(h / 2 / (s * 15)), oy: 1 - (2 * hz) / h, camX: nar ? 2.85 : 0.55 };
  };
  const size = () => {
    const r = host.getBoundingClientRect();
    w = r.width;
    h = r.height;
    if (w < 40) return;
    d = Math.min(coarse ? 1.75 : 2, devicePixelRatio || 1);
    for (const [cv, c] of [
      [bg, c2],
      [fx, f2]
    ]) {
      cv.width = Math.round(w * d);
      cv.height = Math.round(h * d);
      c.setTransform(d, 0, 0, d, 0, 0);
    }
    S?.size(w, h, d);
    layout();
    dirty = true;
  };
  const tr = () => ui.lang === "tr";
  const choose = (sky, now) => {
    if (now - since < 16 && pair.every((p) => sky.some((q) => q.s === p && q.el > 0.35))) return;
    const g = sky.filter((q) => q.el > 0.42);
    let best = null,
      sc = -1;
    for (const a of g)
      for (const b of g) {
        const da = Math.abs(chartPoint(L, a.az, a.el)[0] - chartPoint(L, b.az, b.el)[0]) / L.R,
          k = da > 1.3 ? 0 : da + (a.el + b.el) * 0.35;
        if (a !== b && k > sc) {
          sc = k;
          best = [a, b];
        }
      }
    if (best) {
      pair = [best[0].s, best[1].s];
      since = now;
    }
  };
  // a carrier wave travelling from a satellite to an antenna
  const wave = (c, a, b, col, now, amp) => {
    const dx = b[0] - a[0],
      dy = b[1] - a[1],
      l = Math.hypot(dx, dy),
      nx = -dy / l,
      ny = dx / l,
      n = Math.max(24, Math.round(l / 2.2)),
      g = c.createLinearGradient(a[0], a[1], b[0], b[1]);
    g.addColorStop(0, `rgba(${col},.05)`);
    g.addColorStop(0.14, `rgba(${col},.55)`);
    g.addColorStop(1, `rgba(${col},.42)`);
    c.strokeStyle = g;
    c.lineWidth = 1.1;
    c.beginPath();
    c.moveTo(a[0], a[1]);
    c.lineTo(b[0], b[1]);
    c.stroke();
    /* packets of the wave */
    c.lineWidth = 1.5;
    for (let m = 0; m < 3; m++) {
      const at = (now * 0.24 + m / 3) % 1,
        half = 46 / l;
      c.beginPath();
      let on = false;
      for (let i = 0; i <= n; i++) {
        const u = i / n,
          z = (u - at) / half;
        if (Math.abs(z) > 1) {
          on = false;
          continue;
        }
        const e = Math.cos((z * Math.PI) / 2) ** 2 * amp * Math.min(1, u * 8, (1 - u) * 8),
          o = Math.sin(((u * l) / 9.2) * 2 * Math.PI) * e,
          x = a[0] + dx * u + nx * o,
          y = a[1] + dy * u + ny * o;
        on ? c.lineTo(x, y) : c.moveTo(x, y);
        on = true;
      }
      c.strokeStyle = `rgba(${col},.95)`;
      c.stroke();
    }
  };
  const pill = (c, x, y, a, b, dot, side = 0) => {
    c.font = "600 12.5px Archivo, Arial, sans-serif";
    const wa = c.measureText(a).width;
    c.font = "450 12.5px Archivo, Arial, sans-serif";
    const wb = b ? c.measureText(b).width + 8 : 0,
      W2 = wa + wb + 34,
      X = Math.max(8, Math.min(w - W2 - 8, side ? x : x - W2 / 2));
    c.fillStyle = "rgba(12,22,62,.72)";
    c.strokeStyle = "rgba(200,216,255,.26)";
    c.lineWidth = 1;
    c.beginPath();
    c.roundRect(X, y, W2, 25, 12.5);
    c.fill();
    c.stroke();
    c.fillStyle = dot;
    c.beginPath();
    c.arc(X + 13, y + 12.5, 3.6, 0, 7);
    c.fill();
    c.textAlign = "left";
    c.fillStyle = "#f2f5ff";
    c.font = "600 12.5px Archivo, Arial, sans-serif";
    c.fillText(a, X + 23, y + 16.8);
    if (b) {
      c.fillStyle = "#b9c8f2";
      c.font = "450 12.5px Archivo, Arial, sans-serif";
      c.fillText(b, X + 31 + wa, y + 16.8);
    }
  };
  // the closed network between the devices: sealed packets on an arc
  const link = (c, a, b, now, col, lift, n, back) => {
    const m = [(a[0] + b[0]) / 2, Math.min(a[1], b[1]) - lift],
      P = (u) => [0, 1].map((i) => (1 - u) ** 2 * a[i] + 2 * u * (1 - u) * m[i] + u * u * b[i]);
    c.strokeStyle = `rgba(${col},.38)`;
    c.lineWidth = 1.2;
    c.setLineDash([2, 5]);
    c.beginPath();
    c.moveTo(...a);
    c.quadraticCurveTo(...m, ...b);
    c.stroke();
    c.setLineDash([]);
    for (let i = 0; i < n; i++) {
      let u = (now * 0.42 + i / n) % 1;
      const k = Math.min(1, u * 7, (1 - u) * 7);
      if (back && i % 3 === 2) u = 1 - u;
      const p = P(u),
        q = P(Math.min(1, u + 0.01)),
        an = Math.atan2(q[1] - p[1], q[0] - p[0]);
      c.save();
      c.translate(...p);
      c.rotate(an);
      c.globalAlpha = k;
      c.fillStyle = back && i % 3 === 2 ? "rgba(226,195,131,.95)" : `rgba(${col},.98)`;
      c.shadowColor = `rgba(${col},.9)`;
      c.shadowBlur = 8;
      c.beginPath();
      c.roundRect(-5.5, -2.4, 11, 4.8, 2.4);
      c.fill();
      c.restore();
    }
    return P(0.5);
  };
  const frame = (now) => {
    if (w < 40) return;
    const t = SKY0 + (still ? 0 : (now * 60) % 32400),
      { nar, hz, R, cx, cy, s } = L;
    if (dirty || Math.abs(now - chartT) > 0.24) {
      chartT = now;
      dirty = false;
      c2.clearRect(0, 0, w, h);
      drawChart(c2, L, t);
      const gl0 = c2.createLinearGradient(0, hz - h * 0.2, 0, hz);
      gl0.addColorStop(0, "rgba(74,110,216,0)");
      gl0.addColorStop(0.6, "rgba(74,110,216,.14)");
      gl0.addColorStop(1, "rgba(120,154,246,.42)");
      c2.fillStyle = gl0;
      c2.fillRect(0, hz - h * 0.2, w, h * 0.2 + 2);
      /* hills on the horizon */
      for (const [k, col, a] of [
        [1, "#1b2d6c", 15],
        [2, "#16265e", 8]
      ]) {
        c2.fillStyle = col;
        c2.beginPath();
        c2.moveTo(0, hz + 26);
        for (let x = 0; x <= w + 12; x += 12)
          c2.lineTo(
            x,
            hz + 2 - a * (0.55 + 0.45 * Math.sin(x * 0.0052 * k + k * 1.7) + 0.35 * Math.sin(x * 0.0137 * k + k))
          );
        c2.lineTo(w + 12, hz + 26);
        c2.fill();
      }
      if (!S) {
        const g = c2.createLinearGradient(0, hz, 0, h);
        g.addColorStop(0, "#1c2f6c");
        g.addColorStop(1, "#0a1230");
        c2.fillStyle = g;
        c2.fillRect(0, hz, w, h - hz);
      }
    }
    sx += (mx - sx) * 0.04;
    sy += (my - sy) * 0.04;
    const eye = [L.camX + sx * 0.55, -9.6, 1.92 + sy * 0.16],
      VP = V.view(eye, [L.camX + sx * 0.2, 10, eye[2]], L.fov, w / h, 0, L.oy),
      at = (p) => V.screen(VP, p, w, h),
      rb = robotAt(still ? 3.4 : now),
      bump = still ? 0 : 0.006 * Math.sin(now * 9.1) + 0.004 * Math.sin(now * 14.7),
      RM = V.of(V.move(rb.x, rb.y, bump), V.rz(rb.a), V.ry(0.008 * Math.sin(now * 3.3))),
      BASE = [nar ? 0.15 : -1.35, nar ? 5.6 : 4.4, 0],
      dockP = V.at(RM, [-0.62, 0.04, 0.915]),
      dr = droneAt(still ? 20 : now, { p: dockP, a: rb.a }),
      ca = Math.cos(rb.a),
      sa = Math.sin(rb.a);
    if (S && !S.lost()) {
      const HEAD = V.at(RM, [1.15, 0, 0.62]),
        P = [];
      P.push({ mesh: M.base, m: V.move(...BASE) });
      P.push({ mesh: M.body, m: RM });
      const roll = rb.d / 0.335;
      for (const y of [-1, 1])
        for (const x of [-0.72, 0, 0.72])
          P.push({
            mesh: M.wheel,
            m: V.of(
              RM,
              V.move(x, y * 0.56, 0.335 - bump),
              V.rx(-Math.PI / 2),
              V.rz(rb.turning ? (y * rb.u > 0 ? 1 : -1) * rb.since * 2.2 : roll)
            )
          });
      P.push({ mesh: M.tool, m: V.of(RM, V.move(-1.44, 0, 0.17 * (1 - rb.work) - 0.05 * rb.work)) });
      const DM = V.of(V.move(...dr.p), V.rz(dr.a), V.ry(dr.on * 0.09));
      P.push({ mesh: M.drone, m: DM });
      for (const [x, y] of [
        [1, 1],
        [1, -1],
        [-1, 1],
        [-1, -1]
      ])
        P.push({
          mesh: M.prop,
          m: V.of(DM, V.move(x * 0.24, y * 0.24, 0.188)),
          t: [1, 1, 1, dr.spin ? 0.3 : 0.14],
          thin: true
        });
      const sh = new Float32Array([
        rb.x,
        rb.y,
        rb.a,
        1,
        BASE[0],
        BASE[1],
        0,
        0.55,
        dr.p[0],
        dr.p[1],
        0,
        dr.p[2] > 1.1 ? 0.42 : 0,
        0,
        0,
        0,
        0
      ]);
      const n3 = (v) => v.map((q) => q / Math.hypot(...v));
      S.draw(
        {
          VP,
          E: eye,
          K: n3([0.52, -0.5, 0.72]),
          KC: [0.62, 0.74, 1.12],
          FOG: [0.0021, 0.0068, 0.05],
          FR: [17, 60],
          LP: [...HEAD, still ? 0.8 : 1],
          LD: n3([ca, sa, -0.2])
        },
        {
          BOX: [X0 - 1.3, Y0, X1 + 1.3, Y0 + N * W],
          ROT: [SC, SS, MX, MY],
          DONE: [rb.k, rb.fx],
          SCAN: [dr.p[0], dr.p[1], 0.95, dr.on],
          SH: sh,
          W,
          t: now,
          RV: rb.back ? N - 1 : -1,
          OLD: Math.floor(now / PLAN.T) > 0 ? Math.max(0, 1 - rb.since / 3) : 0
        },
        P
      );
    }
    // signals, links, labels
    const c = f2;
    c.clearRect(0, 0, w, h);
    const sky = skyAt(t);
    choose(sky, now);
    const A = at([BASE[0], BASE[1], 1.62]),
      B = at(V.at(RM, [-0.18, -0.3, 1.68])),
      D = at([dr.p[0], dr.p[1], dr.p[2] + 0.15]),
      far = S ? 1 : 0;
    for (const q of sky) {
      if (q.el < 0.02) continue;
      const T = skyTrail(q.s, t).map((z) => chartPoint(L, z.az, z.el));
      c.lineWidth = 1.3;
      for (let i = 1; i < T.length; i++) {
        c.strokeStyle = `rgba(150,190,255,${(0.5 * i) / T.length})`;
        c.beginPath();
        c.moveTo(...T[i - 1]);
        c.lineTo(...T[i]);
        c.stroke();
      }
    }
    if (A && B)
      pair.forEach((n, i) => {
        const q = sky.find((z) => z.s === n);
        if (!q || q.el < 0.02) return;
        const p = chartPoint(L, q.az, q.el),
          col = i ? "235,200,128" : "132,182,255";
        wave(c, p, A, col, now + i * 0.7, 3.1);
        wave(c, p, B, col, now + i * 0.7 + 0.35, 3.1);
      });
    for (const q of sky) {
      if (q.el < 0.02) continue;
      const p = chartPoint(L, q.az, q.el),
        k = pair.indexOf(q.s),
        z = (k >= 0 ? 1.5 : 1) * (nar ? 0.85 : 1);
      if (k >= 0) {
        const g = c.createRadialGradient(...p, 0, ...p, 26);
        g.addColorStop(0, k ? "rgba(235,200,128,.5)" : "rgba(132,182,255,.55)");
        g.addColorStop(1, "rgba(132,182,255,0)");
        c.fillStyle = g;
        c.fillRect(p[0] - 26, p[1] - 26, 52, 52);
      }
      satellite(
        c,
        p,
        z,
        k === 0 ? "#8fbaff" : k === 1 ? "#ebc880" : "#d3ddf8",
        -0.42 + 0.12 * Math.sin(now * 0.4 + p[0])
      );
      if (k >= 0 || R > 170) {
        c.fillStyle = k >= 0 ? "#fff" : "rgba(220,230,255,.75)";
        c.font = `${k >= 0 ? 650 : 480} ${k >= 0 ? 12.5 : 10.5}px Archivo, Arial, sans-serif`;
        c.strokeStyle = "rgba(9,17,48,.85)";
        c.lineWidth = 3;
        c.lineJoin = "round";
        c.textAlign = "left";
        c.strokeText(q.s, p[0] + 11 * z, p[1] - 8 * z);
        c.fillText(q.s, p[0] + 11 * z, p[1] - 8 * z);
      }
    }
    if (A && B && far) {
      /* radio rings around the mast of the base, lying in the plane of the horizon */
      const tip = at([BASE[0] - 0.17, BASE[1] + 0.05, 1.86]);
      for (let i = 0; i < 3; i++) {
        const u = (now * 0.36 + i / 3) % 1;
        c.strokeStyle = `rgba(132,182,255,${0.55 * (1 - u) ** 1.5})`;
        c.lineWidth = 1.4;
        c.beginPath();
        c.ellipse(tip[0], tip[1], 6 + u * s * 1.05, 2 + u * s * 0.3, 0, 0, 7);
        c.stroke();
      }
      const mid = link(c, tip, B, now, "132,182,255", nar ? 34 : 54, 9, true);
      if (dr.p[2] > 1.3) link(c, B, D, now, "132,182,255", 16, 5, false);
      if (!nar || w > 520)
        pill(
          c,
          mid[0],
          mid[1] - 34,
          tr() ? "Şifreli ağ" : "Closed network",
          tr() ? "düzeltme verisi" : "corrections",
          "#84b6ff"
        );
      const fA = at(BASE),
        fB = at([rb.x, rb.y, 0]);
      pill(c, fA[0], Math.min(h - 32, fA[1] + 9), tr() ? "Sabit istasyon" : "Base", null, "#ebc880");
      pill(
        c,
        fB[0],
        Math.min(h - 32, fB[1] + s * 0.36),
        tr() ? "Otonom traktör" : "Autonomous tractor",
        nar ? null : `±${(1.2 + 0.25 * Math.sin(now * 0.7)).toFixed(1)} cm`,
        "#63d3a4"
      );
      if (dr.p[2] > 1.6 && !nar) pill(c, D[0], D[1] - 40, "Drone", tr() ? "bitki haritası" : "crop map", "#84b6ff");
    }
    if (cap && Math.abs(now - (cap._t ?? -9)) > 0.5) {
      cap._t = now;
      const e = new Date((t + 315964800 - 18 + 10800) * 1000),
        p2 = (v) => String(v).padStart(2, "0");
      cap.textContent = `${tr() ? "İstanbul'un gerçek yıldızları ve GPS uyduları" : "The real stars and GPS satellites above Istanbul"}, ${e.getUTCDate()} ${tr() ? "Aralık" : "December"} 2025, ${p2(e.getUTCHours())}:${p2(e.getUTCMinutes())}`;
    }
  };
  const ro = new ResizeObserver(() => {
    size();
    frame(performance.now() / 1000);
  });
  ro.observe(host);
  let seen = true;
  const io = new IntersectionObserver((e) => (seen = e[e.length - 1].isIntersecting));
  io.observe(host);
  host.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse") return;
    const r = host.getBoundingClientRect();
    mx = ((e.clientX - r.left) / r.width) * 2 - 1;
    my = ((e.clientY - r.top) / r.height) * 2 - 1;
  });
  let last = 0;
  const tick = (ms) => {
    if (!host.isConnected) {
      ro.disconnect();
      io.disconnect();
      return;
    }
    if (seen && !document.hidden && ms - last > (coarse ? 30 : 14)) {
      last = ms;
      frame(ms / 1000);
    }
    requestAnimationFrame(tick);
  };
  if (!still) requestAnimationFrame(tick);
  loadStars().then(() => {
    dirty = true;
    frame(performance.now() / 1000);
  });
}
function satellite(c, p, z, col, rot) {
  c.save();
  c.translate(...p);
  c.rotate(rot);
  c.scale(z, z);
  c.fillStyle = "#0b1639";
  c.fillRect(-12.5, -3.6, 25, 7.2);
  c.fillStyle = col;
  c.beginPath();
  c.roundRect(-2.8, -3, 5.6, 6, 1.2);
  c.fill();
  for (const x of [-11.6, 4.2]) {
    c.fillStyle = col;
    c.fillRect(x, -2.2, 7.4, 4.4);
    c.fillStyle = "rgba(11,22,57,.8)";
    c.fillRect(x + 2.2, -2.2, 0.5, 4.4);
    c.fillRect(x + 4.7, -2.2, 0.5, 4.4);
    c.fillRect(x, -0.25, 7.4, 0.5);
  }
  c.restore();
}
