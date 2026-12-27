// The part that turns a recorded day into a coordinate. The references come from other programs, not from this one.
import test from "node:test";
import assert from "node:assert/strict";
import { day, enuMm, near } from "./day.mjs";
import { runPpp } from "../web/js/core/ppp.js";
import { solveCode } from "../web/js/core/spp.js";
import { Picker } from "../web/js/core/signals.js";
import { writeObs, parseObs } from "../web/js/core/rinex.js";
import { Troposphere, solidTide } from "../web/js/core/models.js";
import { lambda } from "../web/js/core/lambda.js";
import { cal2gps, weekOf, dowOf, doyOf, leapAt } from "../web/js/core/time.js";

test("a compressed RINEX file of 24 hours is read whole", async () => {
  const { obs, name } = await day();
  assert.equal(name, "ISTA00TUR_R_20253580000_01D_30S_MO.rnx");
  assert.equal(obs.hdr.marker, "ISTA");
  assert.equal(obs.hdr.antType.trimEnd(), "LEIAR25.R4      LEIT");
  assert.equal(obs.ep.length, 2853);
  const t = obs.ep[0].t;
  assert.equal(t, cal2gps(2025, 12, 24));
  assert.deepEqual([weekOf(t), dowOf(t), doyOf(2025, 12, 24), leapAt(t)], [2398, 3, 358, 18]);
});

test("what is written as RINEX is read back digit by digit", async () => {
  const { obs } = await day(),
    part = { ...obs, ep: obs.ep.slice(0, 40) },
    again = parseObs(writeObs(part));
  assert.equal(again.ep.length, 40);
  for (const [i, e] of part.ep.entries()) {
    assert.equal(again.ep[i].t, e.t);
    assert.deepEqual(again.ep[i].sat, e.sat);
  }
});

test("static point: within a centimetre and a half of CSRS-PPP and AUSPOS", async () => {
  const D = await day(),
    r = runPpp(
      D.obs,
      D.precise,
      { antennas: D.antennas, geoid: D.geoid, met: D.met, slot: D.slot, iono: D.nav.iono },
      { sys: "GRE", mask: 7.5, mode: "static" }
    );
  // CSRS-PPP: the .sum file that Natural Resources Canada returned for the same RINEX file
  const [e, n, u] = enuMm(r.x, D.csrs.x);
  assert.ok(Math.hypot(e, n) < 5 && Math.abs(u) < 10, `CSRS-PPP ${[e, n, u].map((v) => v.toFixed(1))} mm`);
  // AUSPOS: section 3.1 of the report of Geoscience Australia for the same day, ITRF2020 at 24/12/2025
  const a = enuMm(r.x, [4208829.926, 2334850.662, 4171267.447]);
  assert.ok(Math.hypot(a[0], a[1]) < 8 && Math.abs(a[2]) < 15, `AUSPOS ${a.map((v) => v.toFixed(1))} mm`);
  // zenith delay against the .tro file of CSRS-PPP, without the first six hours in which the solution settles
  const ref = new Map(D.tro.ep.map((q) => [Math.round(q.t), q.ztd])),
    t6 = D.obs.ep[0].t + 6 * 3600,
    d = r.series.filter((s) => s.t > t6 && ref.has(Math.round(s.t))).map((s) => (s.zhd + s.zwd - ref.get(Math.round(s.t))) * 1000),
    mean = d.reduce((p, q) => p + q, 0) / d.length;
  assert.ok(d.length > 50 && Math.abs(mean) < 4, `zenith delay, mean ${mean.toFixed(1)} mm over ${d.length} epochs`);
});

test("one epoch of code ranges: metres, not tens of metres", async () => {
  const D = await day(),
    pk = new Picker(D.obs.types, D.slot);
  for (const hour of [0, 6, 12, 18]) {
    const ep = D.obs.ep.find((q) => q.t >= D.obs.ep[0].t + hour * 3600),
      r = solveCode(ep, pk, D.broadcast, { sys: "GE", mask: 10, iono: D.nav.iono }),
      d = enuMm(r.x, D.csrs.x).map((v) => v / 1000);
    assert.ok(Math.hypot(...d) < 8, `${hour}:00 h: ${d.map((v) => v.toFixed(2))} m`);
  }
});

test("integer search: the textbook example of de Jonge and Tiberius (1996)", () => {
  const Q = [6.29, 5.978, 0.544, 5.978, 6.292, 2.34, 0.544, 2.34, 6.288],
    r = lambda([5.45, 3.1, 2.97], Q, 3, 2);
  assert.deepEqual([...r.F[0]], [5, 3, 4]);
  assert.deepEqual([...r.F[1]], [6, 4, 4]);
  assert.ok(near(r.s[0], 0.2183, 1e-4) && near(r.s[1], 0.3073, 1e-4), String(r.s));
});

test("mapping function: the test case printed in GMF.F of the IERS Conventions", () => {
  // MJD 55055, Green Bank, 844.715 m, zenith distance 1.278564131 rad
  const t = (55055 - 44244) * 86400,
    [mh, mw] = new Troposphere(0.6708665767, -1.393397187, 844.715, t, { N: 0 }).map(Math.PI / 2 - 1.278564131);
  assert.ok(near(mh, 3.425245519339138678, 1e-9), `hydrostatic ${mh}`);
  assert.ok(near(mw, 3.449589116182419257, 1e-9), `wet ${mw}`);
});

test("solid Earth tide: the test case printed in DEHANTTIDEINEL.F of the IERS Conventions", () => {
  const utc = cal2gps(2009, 4, 13),
    d = solidTide(
      [4075578.385, 931852.89, 4801570.154],
      utc + leapAt(utc),
      [137859926952.015, 54228127881.435, 23509422341.696],
      [-179996231.920342, -312468450.131567, -169288918.59216]
    ),
    want = [0.07700420357108125891, 0.06304056321824967613, 0.0551656815259724681];
  for (let i = 0; i < 3; i++) assert.ok(near(d[i], want[i], 1e-6), `${"XYZ"[i]} ${d[i]} ${want[i]}`);
});
