// Geodazi interface — a very small WebGL 2 layer: solids built in code, one shader for them, one for the ground. No library.
export const V = {
  mul(a, b) {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++)
      for (let r = 0; r < 4; r++) {
        let s = 0;
        for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
        o[c * 4 + r] = s;
      }
    return o;
  },
  move: (x, y, z) => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]),
  size: (x, y = x, z = x) => new Float32Array([x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1]),
  rx(a) {
    const c = Math.cos(a),
      s = Math.sin(a);
    return new Float32Array([1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]);
  },
  ry(a) {
    const c = Math.cos(a),
      s = Math.sin(a);
    return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]);
  },
  rz(a) {
    const c = Math.cos(a),
      s = Math.sin(a);
    return new Float32Array([c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  },
  of: (...m) => m.reduce((a, b) => V.mul(a, b)),
  at: (m, p) => [0, 1, 2].map((r) => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r]),
  // camera at eye, looking at to; x to the right, z up; optical centre shifted by (ox, oy) in clip units
  view(eye, to, fov, aspect, ox = 0, oy = 0, near = 0.1, far = 400) {
    const f = to.map((v, i) => v - eye[i]),
      l = Math.hypot(...f);
    for (let i = 0; i < 3; i++) f[i] /= l;
    const s = [f[1], -f[0], 0],
      sl = Math.hypot(s[0], s[1]);
    s[0] /= sl;
    s[1] /= sl;
    const u = [s[1] * f[2] - s[2] * f[1], s[2] * f[0] - s[0] * f[2], s[0] * f[1] - s[1] * f[0]],
      d = (a) => a[0] * eye[0] + a[1] * eye[1] + a[2] * eye[2],
      E = new Float32Array([s[0], u[0], -f[0], 0, s[1], u[1], -f[1], 0, s[2], u[2], -f[2], 0, -d(s), -d(u), d(f), 1]),
      k = 1 / Math.tan(fov / 2),
      P = new Float32Array([
        k / aspect,
        0,
        0,
        0,
        0,
        k,
        0,
        0,
        -ox,
        -oy,
        (far + near) / (near - far),
        -1,
        0,
        0,
        (2 * far * near) / (near - far),
        0
      ]);
    return V.mul(P, E);
  },
  screen(M, p, w, h) {
    const q = [0, 1, 3].map((r) => M[r] * p[0] + M[4 + r] * p[1] + M[8 + r] * p[2] + M[12 + r]);
    return q[2] <= 0.01 ? null : [(q[0] / q[2] / 2 + 0.5) * w, (0.5 - q[1] / q[2] / 2) * h, q[2]];
  }
};
const hex = (c) => (typeof c === "string" ? [1, 3, 5].map((i) => (parseInt(c.slice(i, i + 2), 16) / 255) ** 2.2) : c);

// ---- solids: triangles with position, normal, colour, gloss (0–1) and glow (0–1)
export class Solid {
  constructor() {
    this.a = [];
    this.m = V.size(1);
  }
  with(m, f) {
    const o = this.m;
    this.m = V.mul(o, m);
    f(this);
    this.m = o;
    return this;
  }
  tri(P, N, c, g = 0.3, e = 0) {
    const q = hex(c);
    for (let i = 0; i < 3; i++) {
      const p = V.at(this.m, P[i]),
        n = N[i] || N[0],
        w = [0, 1, 2].map((r) => this.m[r] * n[0] + this.m[4 + r] * n[1] + this.m[8 + r] * n[2]),
        l = Math.hypot(...w) || 1;
      this.a.push(p[0], p[1], p[2], w[0] / l, w[1] / l, w[2] / l, q[0], q[1], q[2], g, e);
    }
    return this;
  }
  quad(a, b, c, d, n, col, g, e) {
    const N = Array.isArray(n[0]) ? n : [n, n, n, n];
    this.tri([a, b, c], [N[0], N[1], N[2]], col, g, e);
    return this.tri([a, c, d], [N[0], N[2], N[3]], col, g, e);
  }
  // box centred on x and y, standing on z = 0, all edges chamfered by b; top may be narrower (tx, ty)
  box(w, l, h, col, o = {}) {
    const b = Math.min(o.b ?? 0.03, w / 2, l / 2, h / 2),
      tx = o.tx ?? 1,
      ty = o.ty ?? 1,
      X = w / 2,
      Y = l / 2,
      g = o.g ?? 0.3,
      e = o.e ?? 0,
      p = (i, j, k, ax) => {
        /* corner i,j,k = ±1; ax = the axis whose face the point belongs to */ const s = k > 0 ? [tx, ty] : [1, 1],
          x = i * (X * s[0] - (ax === 0 ? 0 : b)),
          y = j * (Y * s[1] - (ax === 1 ? 0 : b)),
          z = k > 0 ? h - (ax === 2 ? 0 : b) : ax === 2 ? 0 : b;
        return [x, y, z];
      },
      nm = (A, B, C) => {
        const u = B.map((v, i) => v - A[i]),
          v = C.map((q, i) => q - A[i]),
          n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]],
          L = Math.hypot(...n) || 1;
        return n.map((q) => q / L);
      },
      Q = (A, B, C, D) => {
        const m = [0, 1, 2].map((i) => (A[i] + B[i] + C[i] + D[i]) / 4);
        let n = nm(A, B, C);
        if (n[0] * m[0] + n[1] * m[1] + n[2] * (m[2] - h / 2) < 0) n = n.map((v) => -v);
        this.quad(A, B, C, D, n, col, g, e);
      };
    for (const s of [-1, 1]) {
      Q(p(s, -1, -1, 0), p(s, 1, -1, 0), p(s, 1, 1, 0), p(s, -1, 1, 0));
      Q(p(-1, s, -1, 1), p(1, s, -1, 1), p(1, s, 1, 1), p(-1, s, 1, 1));
      Q(p(-1, -1, s, 2), p(1, -1, s, 2), p(1, 1, s, 2), p(-1, 1, s, 2));
      for (const r of [-1, 1]) {
        Q(p(s, r, -1, 0), p(s, r, 1, 0), p(s, r, 1, 1), p(s, r, -1, 1));
        Q(p(s, -1, r, 0), p(s, 1, r, 0), p(s, 1, r, 2), p(s, -1, r, 2));
        Q(p(-1, s, r, 1), p(1, s, r, 1), p(1, s, r, 2), p(-1, s, r, 2));
        for (const k of [-1, 1]) {
          const A = p(s, r, k, 0),
            B = p(s, r, k, 1),
            C = p(s, r, k, 2),
            n = [s, r, k].map((v) => v / Math.sqrt(3));
          this.tri([A, B, C], [n], col, g, e);
        }
      }
    }
    return this;
  }
  // body of revolution about z: profile [[r, z], …] from bottom to top; crease keeps edges sharp
  lathe(P, col, o = {}) {
    const n = o.n || 28,
      g = o.g ?? 0.3,
      e = o.e ?? 0;
    for (let i = 1; i < P.length; i++) {
      const [r0, z0] = P[i - 1],
        [r1, z1] = P[i],
        dr = r1 - r0,
        dz = z1 - z0,
        L = Math.hypot(dr, dz) || 1,
        nr = dz / L,
        nz = -dr / L;
      for (let k = 0; k < n; k++) {
        const a = (k / n) * 2 * Math.PI,
          b = ((k + 1) / n) * 2 * Math.PI,
          ca = Math.cos(a),
          sa = Math.sin(a),
          cb = Math.cos(b),
          sb = Math.sin(b),
          na = [nr * ca, nr * sa, nz],
          nb = [nr * cb, nr * sb, nz];
        this.quad(
          [r0 * ca, r0 * sa, z0],
          [r0 * cb, r0 * sb, z0],
          [r1 * cb, r1 * sb, z1],
          [r1 * ca, r1 * sa, z1],
          [na, nb, nb, na],
          col,
          g,
          e
        );
      }
    }
    return this;
  }
  cyl(r, h, col, o = {}) {
    const q = o.r2 ?? r;
    return this.lathe(
      [
        [0, 0],
        [r, 0],
        [q, h],
        [0, h]
      ],
      col,
      o
    );
  }
  ball(r, col, o = {}) {
    const P = [],
      n = 12,
      a0 = o.half ? 0 : -Math.PI / 2;
    for (let i = 0; i <= n; i++) {
      const a = a0 + ((Math.PI / 2 - a0) * i) / n;
      P.push([r * Math.cos(a), r * Math.sin(a)]);
    }
    return this.lathe(P, col, o);
  }
  rod(a, b, r, col, o = {}) {
    const d = b.map((v, i) => v - a[i]),
      l = Math.hypot(...d),
      th = Math.acos(Math.max(-1, Math.min(1, d[2] / l))),
      ph = Math.atan2(d[1], d[0]);
    return this.with(V.of(V.move(...a), V.rz(ph), V.ry(th)), (s) => s.cyl(r, l, col, { n: 10, ...o }));
  }
}
const VS = `#version 300 es
in vec3 p; in vec3 n; in vec3 c; in vec2 g; uniform mat4 VP, M; uniform vec4 T; out vec3 vP, vN, vC; out vec2 vG;
void main(){ vec4 w = M * vec4(p, 1.); vP = w.xyz; vN = mat3(M) * n; vC = c * T.rgb; vG = g; gl_Position = VP * w; }`;
const FS = `#version 300 es
precision highp float; in vec3 vP, vN, vC; in vec2 vG; uniform vec3 E, K, KC, FOG; uniform vec4 T; uniform vec2 FR; uniform vec4 LP; uniform vec3 LD; out vec4 o;
void main(){ vec3 N = normalize(vN), W = normalize(E - vP); if (dot(N, W) < 0.) N = -N; vec3 H = normalize(K + W);
 float d = max(dot(N, K), 0.), up = N.z * .5 + .5, f = pow(1. - max(dot(N, W), 0.), 3.5);
 vec3 amb = mix(vec3(.045, .06, .13), vec3(.2, .28, .56), up) * mix(.55, 1., smoothstep(0., .5, vP.z));
 float sh = mix(14., 180., vG.x * vG.x), sp = pow(max(dot(N, H), 0.), sh) * vG.x * 1.5;
 vec3 q = vP - LP.xyz; float ql = length(q); q /= max(ql, .001); float spot = smoothstep(.86, .97, dot(q, LD)) * LP.w / (1. + ql * ql * .09) * max(dot(N, -q), 0.);
 vec3 col = vC * (amb + KC * d * .95 + vec3(1., .9, .7) * spot) + KC * sp + vec3(.32, .5, 1.) * f * (.16 + .5 * vG.x); col = mix(col, vC * 1.7, vG.y);
 float z = length(E - vP), fg = smoothstep(FR.x, FR.y, z); col = mix(col, FOG, fg); col = col / (col + .72) * 1.55; o = vec4(pow(col, vec3(1. / 2.2)), 1.) * T.a; }`;
// the field: crop rows, worked strips, planned lines and the light of the lamps, computed per pixel
const VG = `#version 300 es
in vec2 p; uniform mat4 VP; out vec2 q; void main(){ q = p; gl_Position = VP * vec4(p, 0., 1.); }`;
const FG = `#version 300 es
precision highp float; in vec2 q; uniform vec3 E, FOG, K, KC; uniform vec4 BOX, LP, SCAN, ROT; uniform vec3 LD; uniform vec2 FR, DONE; uniform float W, t, RV, OLD; uniform vec4 SH[4]; out vec4 o;
float h2(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float ns(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }
float ln(float d, float w){ float a = fwidth(d) * 1.1; return (1. - smoothstep(w, w + a, abs(d))) * min(1., (w * 2. + .004) / (a + .002) + .25); }
float lines(float v, float p, float w){ float f = abs(fract(v / p - .5) - .5) * p, a = fwidth(v) * 1.1; return (1. - smoothstep(w, w + a, f)) * clamp(1.4 - a / p * 2.6, 0., 1.); }
void main(){ vec3 P = vec3(q, 0.); float z = length(E - P); vec2 r = q - ROT.zw; r = vec2(ROT.x * r.x + ROT.y * r.y, -ROT.y * r.x + ROT.x * r.y) + ROT.zw; /* r: along and across the strips */
 vec2 c = (BOX.xy + BOX.zw) * .5, hs = (BOX.zw - BOX.xy) * .5, e = abs(r - c) - hs + .9; float sd = length(max(e, 0.)) + min(max(e.x, e.y), 0.) - .9, aa = fwidth(sd), in_ = 1. - smoothstep(-aa, aa, sd);
 float far = clamp(1. - z / 46., 0., 1.), n = ns(q * .55) * .5 + ns(q * 2.6) * .3 + ns(q * 13.) * .2 * far;
 vec3 grass = mix(vec3(.0032, .0088, .026), vec3(.0085, .0215, .052), n); grass += lines(r.x, 5., .012) * vec3(.02, .045, .13) * .55 + lines(r.y - BOX.y, 5., .012) * vec3(.02, .045, .13) * .55;
 float v = r.y / .4, rr = abs(fract(v) - .5) * 2., wy = fwidth(r.y), rf = clamp(1.25 - wy / .2, 0., 1.), pl = ns(vec2(r.x * 6., floor(v) * 9.3)), crop = smoothstep(.72, .1, rr) * (.45 + .85 * pl);
 crop = mix(.42, crop, rf); vec3 soil = mix(vec3(.0060, .0080, .020), vec3(.0125, .0165, .036), n), leaf = vec3(.0150, .058, .062) * (.6 + .9 * n) * (.8 + .5 * pl); vec3 col = mix(soil, leaf, crop);
 float k0 = floor((r.y - BOX.y) / W), k = RV < 0. ? k0 : RV - k0, dn = k < DONE.x - .5 ? 1. : (abs(k - DONE.x) < .5 ? (mod(DONE.x, 2.) < .5 ? step(r.x, DONE.y) : step(DONE.y, r.x)) : 0.); dn = max(dn, OLD);
 float fr = abs(fract(r.y / .23) - .5) * 2., fw = clamp(1.3 - fwidth(r.y) / .115, 0., 1.); vec3 wk = mix(vec3(.0120, .022, .066), vec3(.0240, .043, .124), mix(.5, smoothstep(.15, .95, fr), fw)) * (.75 + .5 * n); col = mix(col, wk, dn);
 float yl = BOX.y + (k0 + .5) * W, pth = ln(r.y - yl, .014) * step(BOX.x + 1.1, r.x) * step(r.x, BOX.z - 1.1), dash = smoothstep(.42, .5, abs(fract(r.x * .9) - .5)); col = mix(grass, col, in_);
 col += in_ * pth * (1. - dn * .7) * mix(.3, 1., dash) * vec3(.10, .27, .95) * .75; col += in_ * ln(r.y - BOX.y - (k0 + .5) * W - W * .5, .006) * vec3(.05, .1, .3) * .5; col += ln(sd + .06, .02) * vec3(.95, .62, .24) * .62;
 for (int i = 0; i < 4; i++) { vec2 b = q - SH[i].xy; float cs = cos(SH[i].z), sn = sin(SH[i].z); if (i == 0) b = vec2(cs * b.x + sn * b.y, -sn * b.x + cs * b.y) / vec2(1.25, .80); else b /= max(abs(SH[i].w), .05); col *= 1. - .86 * smoothstep(1.35, .35, length(b)) * step(.001, abs(SH[i].w)); }
 vec3 l = P - LP.xyz; float ll = length(l); l /= ll; float spot = smoothstep(.88, .985, dot(l, LD)); col += (col + .006) * vec3(9.5, 8., 5.4) * spot * LP.w * 1.15 / (1. + ll * ll * .20);
 if (SCAN.w > .01) { vec2 s = abs(q - SCAN.xy) - vec2(SCAN.z, SCAN.z * .72); float b = max(s.x, s.y), m = step(b, 0.); col += SCAN.w * (m * vec3(.012, .04, .13) + ln(b, .014) * vec3(.2, .45, 1.) * .8 + m * ln(fract((q.y - SCAN.y) / (SCAN.z * 1.44) + .5 - t * .5) - .5, .01) * vec3(.3, .6, 1.) * .5); }
 float mo = pow(max(dot(normalize(reflect(P - E, vec3(0., 0., 1.))), K), 0.), 6.); col += KC * (.0035 * (1. + n) + .010 * mo); float fg = smoothstep(FR.x, FR.y, z); col = mix(col, FOG, fg); col = col / (col + .72) * 1.55; o = vec4(pow(max(col, 0.), vec3(1. / 2.2)), 1.); }`;
export function stage(cv) {
  const G = cv.getContext("webgl2", {
    alpha: true,
    antialias: true,
    premultipliedAlpha: true,
    powerPreference: "low-power"
  });
  if (!G) return null;
  const prog = (v, f) => {
    const p = G.createProgram();
    for (const [k, s] of [
      [G.VERTEX_SHADER, v],
      [G.FRAGMENT_SHADER, f]
    ]) {
      const q = G.createShader(k);
      G.shaderSource(q, s);
      G.compileShader(q);
      if (!G.getShaderParameter(q, G.COMPILE_STATUS)) throw new Error(G.getShaderInfoLog(q));
      G.attachShader(p, q);
    }
    G.linkProgram(p);
    if (!G.getProgramParameter(p, G.LINK_STATUS)) throw new Error(G.getProgramInfoLog(p));
    const u = {};
    for (let i = 0; i < G.getProgramParameter(p, G.ACTIVE_UNIFORMS); i++) {
      const a = G.getActiveUniform(p, i);
      u[a.name.replace("[0]", "")] = G.getUniformLocation(p, a.name);
    }
    return { p, u };
  };
  let A, B;
  try {
    A = prog(VS, FS);
    B = prog(VG, FG);
  } catch (e) {
    console.warn("geodazi scene:", e.message);
    return null;
  }
  const mesh = (s) => {
    const vao = G.createVertexArray(),
      b = G.createBuffer();
    G.bindVertexArray(vao);
    G.bindBuffer(G.ARRAY_BUFFER, b);
    G.bufferData(G.ARRAY_BUFFER, new Float32Array(s.a), G.STATIC_DRAW);
    for (const [k, n, o] of [
      ["p", 3, 0],
      ["n", 3, 12],
      ["c", 3, 24],
      ["g", 2, 36]
    ]) {
      const l = G.getAttribLocation(A.p, k);
      if (l < 0) continue;
      G.enableVertexAttribArray(l);
      G.vertexAttribPointer(l, n, G.FLOAT, false, 44, o);
    }
    return { vao, n: s.a.length / 11 };
  };
  const plane = G.createVertexArray(),
    pb = G.createBuffer();
  G.bindVertexArray(plane);
  G.bindBuffer(G.ARRAY_BUFFER, pb);
  const F = 160;
  G.bufferData(G.ARRAY_BUFFER, new Float32Array([-F, -20, F, -20, F, F, -F, -20, F, F, -F, F]), G.STATIC_DRAW);
  const l = G.getAttribLocation(B.p, "p");
  G.enableVertexAttribArray(l);
  G.vertexAttribPointer(l, 2, G.FLOAT, false, 0, 0);
  G.enable(G.DEPTH_TEST);
  G.enable(G.BLEND);
  G.blendFunc(G.ONE, G.ONE_MINUS_SRC_ALPHA);
  const set = (P, U) => {
    for (const k in U) {
      const a = P.u[k],
        v = U[k];
      if (!a) continue;
      if (typeof v === "number") G.uniform1f(a, v);
      else if (k === "SH") G.uniform4fv(a, v);
      else if (v.length === 16) G.uniformMatrix4fv(a, false, v);
      else G[`uniform${v.length}fv`](a, v);
    }
  };
  const ONE = V.size(1);
  return {
    mesh,
    lost: () => G.isContextLost(),
    size(w, h, d) {
      cv.width = Math.max(1, Math.round(w * d));
      cv.height = Math.max(1, Math.round(h * d));
      G.viewport(0, 0, cv.width, cv.height);
    },
    draw(U, ground, L) {
      G.clearColor(0, 0, 0, 0);
      G.clear(G.COLOR_BUFFER_BIT | G.DEPTH_BUFFER_BIT);
      if (ground) {
        G.useProgram(B.p);
        set(B, U);
        set(B, ground);
        G.bindVertexArray(plane);
        G.drawArrays(G.TRIANGLES, 0, 6);
      }
      G.useProgram(A.p);
      set(A, U);
      for (const o of L) {
        set(A, { M: o.m || ONE, T: o.t || [1, 1, 1, 1] });
        G.depthMask(!o.thin);
        G.bindVertexArray(o.mesh.vao);
        G.drawArrays(G.TRIANGLES, 0, o.mesh.n);
      }
      G.depthMask(true);
      G.bindVertexArray(null);
    }
  };
}
