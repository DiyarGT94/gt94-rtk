// Geodazi interface — a small map pad in plane coordinates: pan, zoom, draw areas, show plan, base and moving machines. Optional OpenStreetMap background.
import { h, T, btn } from "./core.js";
import { tm3, tmInv, ELL } from "../core/geo.js";
const D = Math.PI / 180,
  css = (n) =>
    getComputedStyle(document.documentElement)
      .getPropertyValue("--g-" + n)
      .trim() || "#888";
export const toGeo = (p, cm) => tmInv(p.n, p.e, cm * D, ELL.GRS80, 1, 500000, 0),
  toTm = (lat, lon, cm) => {
    const z = tm3(lat * D, lon * D, ELL.GRS80, cm ?? Math.round(lon / 3) * 3);
    return { e: z.e, n: z.n, cm: z.cm };
  };
export function mapPad(v, o = {}) {
  // v: view state kept by the page {c:{e,n}, s: px per m, cm, tiles}
  const cv = h("canvas", {
      style: "width:100%;height:100%;display:block;touch-action:none;border-radius:16px;cursor:crosshair",
      tabindex: "0",
      "aria-label": T("Harita", "Map")
    }),
    box = h(
      "div",
      {
        style: `position:relative;height:${o.height || 480}px;border:1px solid var(--line2);border-radius:17px;overflow:hidden;background:var(--g-surface)`
      },
      cv
    ),
    c = cv.getContext("2d"),
    imgs = new Map();
  let W = 0,
    H = 0,
    drag = null,
    moved = false;
  const ptrs = new Map();
  let pinch = 0;
  v.s ||= 2;
  v.cm ??= 30;
  v.c ||= toTm(41.1044, 29.0193, v.cm);
  const at = (p) => [W / 2 + (p.e - v.c.e) * v.s, H / 2 - (p.n - v.c.n) * v.s],
    inv = (x, y) => ({ e: v.c.e + (x - W / 2) / v.s, n: v.c.n - (y - H / 2) / v.s });
  const poly = (P, close) => {
    c.beginPath();
    P.forEach((p, i) => {
      const q = at(p);
      i ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1]);
    });
    if (close) c.closePath();
  };
  const tiles = () => {
    const g = toGeo(v.c, v.cm),
      mpp = 1 / v.s,
      z = Math.max(3, Math.min(19, Math.round(Math.log2((156543.03 * Math.cos(g.lat)) / mpp)))),
      n = 2 ** z,
      tx = (lon) => ((lon / Math.PI + 1) / 2) * n,
      ty = (lat) => ((1 - Math.asinh(Math.tan(lat)) / Math.PI) / 2) * n,
      lonOf = (x) => ((x / n) * 2 - 1) * Math.PI,
      latOf = (y) => Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))),
      A = [
        [0, 0],
        [W, 0],
        [0, H],
        [W, H]
      ].map(([x, y]) => toGeo(inv(x, y), v.cm)),
      X0 = Math.floor(Math.min(...A.map((q) => tx(q.lon)))),
      X1 = Math.floor(Math.max(...A.map((q) => tx(q.lon)))),
      Y0 = Math.floor(Math.min(...A.map((q) => ty(q.lat)))),
      Y1 = Math.floor(Math.max(...A.map((q) => ty(q.lat))));
    if ((X1 - X0 + 1) * (Y1 - Y0 + 1) > 60) return;
    const P = (x, y) => {
      const t = tm3(latOf(y), lonOf(x), ELL.GRS80, v.cm);
      return at(t);
    };
    for (let x = X0; x <= X1; x++)
      for (let y = Y0; y <= Y1; y++) {
        const k = `${z}/${x}/${y}`;
        let im = imgs.get(k);
        if (!im) {
          im = new Image();
          im.onload = () => draw();
          im.onerror = () => {
            im.bad = true;
          };
          im.src = `https://tile.openstreetmap.org/${k}.png`;
          imgs.set(k, im);
        }
        if (!im.complete || im.bad || !im.naturalWidth) continue;
        const a = P(x, y),
          b = P(x + 1, y),
          d = P(x, y + 1);
        c.save();
        c.transform((b[0] - a[0]) / 256, (b[1] - a[1]) / 256, (d[0] - a[0]) / 256, (d[1] - a[1]) / 256, a[0], a[1]);
        c.drawImage(im, 0, 0, 256.6, 256.6);
        c.restore();
      }
  };
  function draw() {
    if (!W) return;
    const dpr = Math.min(2, devicePixelRatio || 1);
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.fillStyle = css("surface");
    c.fillRect(0, 0, W, H);
    if (v.tiles) {
      c.globalAlpha = 0.86;
      tiles();
      c.globalAlpha = 1;
    }
    const st = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000].find((q) => q * v.s > 70) || 1e4;
    if (!v.tiles) {
      c.strokeStyle = css("grid");
      c.lineWidth = 1;
      const a = inv(0, H),
        b = inv(W, 0);
      for (let e = Math.ceil(a.e / st) * st; e < b.e; e += st) {
        const x = at({ e, n: 0 })[0];
        c.beginPath();
        c.moveTo(x, 0);
        c.lineTo(x, H);
        c.stroke();
      }
      for (let n = Math.ceil(a.n / st) * st; n < b.n; n += st) {
        const y = at({ e: 0, n })[1];
        c.beginPath();
        c.moveTo(0, y);
        c.lineTo(W, y);
        c.stroke();
      }
    }
    const L = o.layers?.() || {};
    if (L.field?.length) {
      poly(L.field, L.field.length > 2);
      c.fillStyle = "rgba(47,165,139,.16)";
      c.fill();
      c.strokeStyle = css("s1");
      c.lineWidth = 2;
      c.stroke();
    }
    for (const z of L.zones || []) {
      if (!z.length) continue;
      poly(z, z.length > 2);
      c.fillStyle = "rgba(214,106,85,.38)";
      c.fill();
      c.strokeStyle = css("s4");
      c.lineWidth = 2;
      c.stroke();
    }
    for (const l of L.legs || []) {
      poly(l.pts);
      c.strokeStyle = css(l.type === "work" ? "s1" : "s2");
      c.lineWidth = l.type === "work" ? 1.6 : 1;
      c.setLineDash(l.type === "work" ? [] : [5, 4]);
      c.stroke();
    }
    c.setLineDash([]);
    if (L.near && L.rover) {
      const a = at(L.near),
        b = at(L.rover);
      c.strokeStyle = css("bad");
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(...a);
      c.lineTo(...b);
      c.stroke();
    }
    for (const t of L.trail || []) {
      const p = at(t);
      c.fillStyle = css({ 1: "good", 2: "warn" }[t.q] || "bad");
      c.beginPath();
      c.arc(p[0], p[1], 1.9, 0, 7);
      c.fill();
    }
    for (const g of [L.field || [], ...(L.zones || [])])
      if (o.edit?.())
        g.forEach((p) => {
          const q = at(p);
          c.fillStyle = css("surface");
          c.strokeStyle = css("ink");
          c.lineWidth = 1.6;
          c.beginPath();
          c.arc(q[0], q[1], 5, 0, 7);
          c.fill();
          c.stroke();
        });
    for (const m of L.marks || []) {
      const p = at(m);
      c.save();
      c.translate(p[0], p[1]);
      if (m.kind === "base") {
        c.fillStyle = css("gold");
        c.beginPath();
        c.moveTo(0, -9);
        c.lineTo(8, 6);
        c.lineTo(-8, 6);
        c.fill();
        c.strokeStyle = css("gold");
        c.lineWidth = 1.5;
        c.beginPath();
        c.arc(0, 0, 13, 0, 7);
        c.stroke();
      } else if (m.kind === "point") {
        c.fillStyle = css(m.c || "gold");
        c.strokeStyle = css("surface");
        c.lineWidth = 1.5;
        c.beginPath();
        c.moveTo(0, -7);
        c.lineTo(6, 4.5);
        c.lineTo(-6, 4.5);
        c.closePath();
        c.fill();
        c.stroke();
      } else {
        c.rotate(m.course || 0);
        c.fillStyle = css(m.c || "s3");
        c.beginPath();
        c.moveTo(0, -12);
        c.lineTo(8, 9);
        c.lineTo(0, 5);
        c.lineTo(-8, 9);
        c.closePath();
        c.fill();
        c.strokeStyle = "#fff";
        c.lineWidth = 1.4;
        c.stroke();
      }
      c.restore();
      if (m.name) {
        c.fillStyle = css("ink");
        c.font = "600 13px Archivo, Arial, sans-serif";
        const left = p[0] + 22 + c.measureText(m.name).width > W;
        /* near the right edge the name goes to the other side */ c.textAlign = left ? "right" : "left";
        c.fillText(m.name, p[0] + (left ? -16 : 16), p[1] - 8);
        c.textAlign = "left";
      }
    }
    c.strokeStyle = c.fillStyle = v.tiles ? "#131c3c" : css("ink");
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(16, H - 16);
    c.lineTo(16 + st * v.s, H - 16);
    c.stroke();
    c.font = "550 13px Archivo, Arial, sans-serif";
    c.fillText(st >= 1000 ? st / 1000 + " km" : st + " m", 16, H - 22);
    if (v.tiles) {
      c.font = "12px Archivo, Arial, sans-serif";
      const t = "© OpenStreetMap";
      c.fillStyle = "rgba(255,255,255,.8)";
      c.fillRect(W - 122, H - 20, 122, 20);
      c.fillStyle = "#131c3c";
      c.fillText(t, W - 114, H - 6);
    }
  }
  const zoom = (f, x = W / 2, y = H / 2) => {
      const a = inv(x, y);
      v.s = Math.max(0.005, Math.min(400, v.s * f));
      const b = inv(x, y);
      v.c.e += a.e - b.e;
      v.c.n += a.n - b.n;
      draw();
    },
    hit = (x, y) => {
      const L = o.layers?.() || {};
      for (const g of [L.field || [], ...(L.zones || [])])
        for (const p of g) {
          const q = at(p);
          if (Math.hypot(q[0] - x, q[1] - y) < 11) return p;
        }
      return null;
    };
  const xy = (e) => {
    const r = cv.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  cv.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      zoom(Math.exp(-e.deltaY * 0.0016), ...xy(e));
    },
    { passive: false }
  );
  cv.addEventListener("pointerdown", (e) => {
    cv.setPointerCapture(e.pointerId);
    ptrs.set(e.pointerId, xy(e));
    moved = false;
    const [x, y] = xy(e);
    drag = { x, y, c: { ...v.c }, p: o.edit?.() ? hit(x, y) : null };
  });
  cv.addEventListener("pointermove", (e) => {
    if (!ptrs.has(e.pointerId)) return;
    ptrs.set(e.pointerId, xy(e));
    const [x, y] = xy(e);
    if (ptrs.size === 2) {
      const [a, b] = [...ptrs.values()],
        d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (pinch) zoom(d / pinch, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
      pinch = d;
      moved = true;
      return;
    }
    if (!drag || (Math.hypot(x - drag.x, y - drag.y) < 5 && !moved)) return;
    moved = true;
    if (drag.p) Object.assign(drag.p, inv(x, y));
    else {
      v.c = { e: drag.c.e - (x - drag.x) / v.s, n: drag.c.n + (y - drag.y) / v.s };
    }
    draw();
  });
  const up = (e) => {
    ptrs.delete(e.pointerId);
    pinch = 0;
    if (drag && !moved && e.type === "pointerup" && o.edit?.() && !drag.p) o.onadd?.(inv(...xy(e)));
    if (drag?.p && moved) o.onmove?.();
    drag = ptrs.size ? drag : null;
    draw();
  };
  cv.addEventListener("pointerup", up);
  cv.addEventListener("pointercancel", up);
  cv.addEventListener("keydown", (e) => {
    const k = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
    if (k) {
      v.c.e += (k[0] * 60) / v.s;
      v.c.n += (k[1] * 60) / v.s;
      e.preventDefault();
      draw();
    }
    if (e.key === "+") zoom(1.3);
    if (e.key === "-") zoom(1 / 1.3);
  });
  new ResizeObserver(() => {
    const r = cv.getBoundingClientRect();
    if (!r.width || !cv.isConnected) return;
    const d = Math.min(2, devicePixelRatio || 1);
    W = r.width;
    H = r.height;
    cv.width = Math.round(W * d);
    cv.height = Math.round(H * d);
    if (v.fit) {
      v.fit = false;
      fit();
    } else draw();
  }).observe(cv);
  const fit = () => {
    const L = o.layers?.() || {},
      P = [...(L.field || []), ...(L.zones || []).flat(), ...(L.marks || [])];
    if (!P.length || !W) return draw();
    const e0 = Math.min(...P.map((p) => p.e)),
      e1 = Math.max(...P.map((p) => p.e)),
      n0 = Math.min(...P.map((p) => p.n)),
      n1 = Math.max(...P.map((p) => p.n));
    const top = Math.min(48, H * 0.14);
    /* room for the buttons */ v.s = Math.min(
      60,
      0.88 * Math.min(W / Math.max(4, e1 - e0), (H - top) / Math.max(4, n1 - n0))
    );
    v.c = { e: (e0 + e1) / 2, n: (n0 + n1) / 2 + top / 2 / v.s };
    draw();
  };
  box.append(
    h(
      "div",
      { style: "position:absolute;right:10px;top:10px;display:flex;gap:6px" },
      btn("+", () => zoom(1.5), { sm: true, title: T("Yakınlaş", "Zoom in") }),
      btn("−", () => zoom(1 / 1.5), { sm: true, title: T("Uzaklaş", "Zoom out") }),
      btn(T("Sığdır", "Fit"), fit, { sm: true }),
      btn(
        T("Harita", "Map"),
        () => {
          v.tiles = !v.tiles;
          draw();
        },
        { sm: true, title: T("OpenStreetMap altlığını aç ya da kapat", "Switch the OpenStreetMap background") }
      )
    )
  );
  return { el: box, draw, fit };
}
