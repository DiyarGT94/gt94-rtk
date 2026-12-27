// Networks, datums and heights. The expected numbers were computed apart from this program: with numpy from the normal equations,
// and with PROJ 9.8 for the reference frames.
import test from "node:test";
import assert from "node:assert/strict";
import { json, near } from "./day.mjs";
import * as A from "../web/js/core/adjust.js";
import * as D from "../web/js/core/datum.js";
import { ecef2geo, geo2ecef, tm3, utm } from "../web/js/core/geo.js";
import { geoidModel } from "../web/js/core/geoid.js";

const G = Math.PI / 200,
  CC = G / 1e4,
  R = 180 / Math.PI,
  N = await json("examples/aglar.json"),
  by = (L, n) => L.find((p) => p.name === n),
  xyz = (p) => p.X,
  close = (a, b, tol, what) => a.forEach((v, i) => assert.ok(near(v, b[i], tol), `${what}[${i}]: ${v} instead of ${b[i]}`));

const gnss = (key) =>
  A.gnssNetwork({
    points: N.gnss.points.map((p) => ({ ...p })),
    vectors: N.gnss[key].map((v) => ({ id: v.id, from: v.from, to: v.to, d: [v.dx, v.dy, v.dz], cov: v.cov }))
  });

test("GNSS network of six baselines with full covariances", () => {
  const r = gnss("tbc");
  close(xyz(by(r.points, "2301")), [4208763.0291, 2335198.5013, 4171110.9248], 2e-4, "2301");
  close(xyz(by(r.points, "2302")), [4208845.7221, 2335330.3228, 4170933.2655], 2e-4, "2302");
  close(xyz(by(r.points, "2303")), [4208859.3923, 2335150.3584, 4171028.6891], 2e-4, "2303");
  assert.ok(near(r.s0, 1.0706, 1e-3), `s0 ${r.s0}`);
});

test("the two office programs name the same points in the example", () => {
  const a = gnss("tbc"),
    b = gnss("leica");
  for (const n of ["2301", "2302", "2303"]) close(xyz(by(a.points, n)), xyz(by(b.points, n)), 0.03, n);
});

const plane = (net, sd, mm, ppm) =>
  A.planeNetwork({
    points: net.points.map((p) => ({ ...p })),
    obs: net.obs.map(([type, at, to, set, v]) => ({
      type,
      at,
      to,
      set: set || "1",
      v: type === "dir" ? v * G : v,
      sigma: type === "dir" ? sd * CC : Math.hypot(mm, (ppm * v) / 1000) / 1000
    }))
  });

test("network of directions: the point IŞIK from three stations", () => {
  const r = plane(N.plane, 10, 3, 2),
    p = by(r.points, "IŞIK");
  close([p.e, p.n], [418361.2699, 4552431.859], 2e-4, "IŞIK");
  assert.ok(near(r.s0, 2.6019, 1e-3), `s0 ${r.s0}`);
});

test("network of directions and distances: the course sheet with points 49 and 52", () => {
  const r = plane(N.planeCourse, 10, 3, 2);
  close([by(r.points, "49").e, by(r.points, "49").n], [410508.5823, 4544553.0879], 3e-4, "49");
  close([by(r.points, "52").e, by(r.points, "52").n], [415203.4267, 4548227.0494], 3e-4, "52");
});

test("levelling network between two benchmarks", () => {
  const r = A.levelNetwork(
    {
      points: N.level.points.map((p) => ({ ...p })),
      obs: N.level.obs.map(([from, to, dh, s]) => ({ from, to, dh, s }))
    },
    { mmkm: 3 }
  );
  close(["N1", "N2", "N3"].map((n) => by(r.points, n).H), [102.34469, 104.21677, 101.43088], 2e-5, "H");
});

test("traverse: the corrections close it on the known point", () => {
  const o = N.traverse,
    t = A.traverse({
      A: o.A,
      tA: A.azimuth(o.R, o.A),
      B: o.B,
      tB: A.azimuth(o.B, o.S),
      angles: o.angles.map((v) => v * G),
      dists: o.dists,
      names: o.names
    }),
    last = t.points[t.points.length - 1];
  close([last.e, last.n], [o.B.e, o.B.n], 1e-6, "end");
});

test("Helmert transformation with four common points", () => {
  const r = D.helmert2D(N.helmert.map(([name, e1, n1, e2, n2]) => ({ name, e1, n1, e2, n2 }))),
    p = r.apply(...N.helmertNew[0].slice(1));
  assert.ok(near(r.k, 1.0000044182, 2e-9), `scale ${r.k}`);
  assert.ok(near(r.m0, 0.00226, 2e-5), `m0 ${r.m0}`);
  close([p.e, p.n], [418327.0536, 4552246.0131], 2e-4, "IŞIK");
});

test("local geoid: a plane through nine benchmarks", () => {
  const r = geoidModel(
    N.geoid.map(([name, e, n, h, H, use]) => ({ name, e, n, h, H, use })),
    { method: "poly", degree: 1, prune: false }
  );
  for (const [name, want] of [["2301", 36.75568], ["2302", 36.75725], ["2303", 36.75826]]) {
    const q = N.geoidNew.find((z) => z[0] === name);
    assert.ok(near(r.at(q[1], q[2]).N, want, 2e-5), `${name}: ${r.at(q[1], q[2]).N}`);
  }
});

test("reference frames against PROJ", () => {
  const x = [4208829.9159, 2334850.6575, 4171267.442],
    t = 2025.9794;
  close(D.itrf(x, "ITRF2020", "ITRF96", t).x, [4208829.93923, 2334850.67121, 4171267.35216], 2e-5, "ITRF96");
  close(D.itrf(x, "ITRF2020", "ITRF2014", t).x, [4208829.91273, 2334850.65452, 4171267.44384], 2e-5, "ITRF2014");
  const back = D.itrf(D.itrf(x, "ITRF2020", "ITRF96", t).x, "ITRF96", "ITRF2020", t).x;
  close(back, x, 1e-5, "there and back");
  const w = D.ed50ToWgs(41 / R, 29 / R, 0);
  close([w.lat * R, w.lon * R], [40.999030126, 28.99955637], 1e-8, "ED50 to WGS84");
});

test("ellipsoid and map projection against PROJ", () => {
  const g = ecef2geo(4208829.9159, 2334850.6575, 4171267.442);
  close([g.lat * R, g.lon * R], [41.1044498309, 29.0193462451], 1e-9, "latitude, longitude");
  assert.ok(near(g.h, 147.24336, 1e-4));
  const a = tm3(g.lat, g.lon),
    b = utm(g.lat, g.lon);
  close([a.e, a.n], [417622.3486, 4552636.4559], 2e-4, "TM30");
  close([b.e, b.n], [669566.5554, 4552317.0192], 2e-4, "UTM35");
  close(geo2ecef(g.lat, g.lon, g.h), [4208829.9159, 2334850.6575, 4171267.442], 1e-6, "back");
});
