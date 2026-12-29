// The base: the code that carries a point, and the watch that notices a pushed tripod.
import test from "node:test";
import assert from "node:assert/strict";
import { day, enuMm } from "./day.mjs";
import { pointCode, readCode, isLong } from "../web/js/core/code.js";
import { Rehearsal } from "../web/js/core/demo.js";
import { Fleet } from "../web/js/core/fleet.js";
import { LiveRover, stationMsg } from "../web/js/core/live.js";
import { TYPE } from "../web/js/core/link.js";
import { gpsToUnix } from "../web/js/core/time.js";
import { plan } from "../web/js/core/mission.js";

const ISTA = { x: [4208830.3303, 2334850.311, 4171267.2047], frame: "TUREF", year: 2005, s: [0.004, 0.009], ant: 1.234 };

test("point code: 30 characters bring the point back to a millimetre", () => {
  const { long, short } = pointCode(ISTA),
    q = readCode(long);
  assert.ok(isLong(long) && /^[0-9A-Z]{3}-[0-9A-Z]{3}$/.test(short));
  assert.ok(enuMm(q.x, ISTA.x).every((v) => Math.abs(v) < 1), `off by ${enuMm(q.x, ISTA.x).map((v) => v.toFixed(2))} mm`);
  assert.equal(q.frame, "TUREF");
  assert.equal(q.short, short);
  assert.ok(Math.abs(q.year - 2005) < 0.003 && Math.abs(q.ant - 1.234) < 0.0006);
  assert.ok(q.s[0] / 0.004 < 1.2 && q.s[0] / 0.004 > 0.83 && q.s[1] / 0.009 < 1.2 && q.s[1] / 0.009 > 0.83);
  assert.deepEqual(readCode(long.toLowerCase().replace(/-/g, " ")).x, q.x, "small letters and spaces do not matter");
});

test("point code: every single wrong character is noticed", () => {
  const ABC = "0123456789ABCDEFGHJKMNPQRSTVWXYZ",
    t = pointCode(ISTA).long.replace(/-/g, "");
  let n = 0;
  for (let i = 0; i < t.length; i++)
    for (const c of ABC)
      if (c !== t[i]) {
        assert.throws(() => readCode(t.slice(0, i) + c + t.slice(i + 1)), `position ${i + 1}: ${t[i]} → ${c}`);
        n++;
      }
  assert.equal(n, 930);
});

// one drive of the rehearsal; push = {at: seconds after the start, d: [east, north, up] in metres}
async function drive(seconds, push) {
  const { obs, nav } = await day(),
    F0 = [[417760, 4552560], [417905, 4552585], [417930, 4552470], [417850, 4552425], [417745, 4552455]].map(([e, n]) => ({ e, n })),
    H = new Rehearsal(obs, nav, { path: plan(F0, { machine: { width: 3, overlap: 0.1, radius: 2.5, speed: 1.2 } }).legs, speed: 1.2, push }),
    F = new Fleet({ limit: 0.06, id: 2 }),
    out = [];
  F.addNav(nav);
  for (let k = 0; k < seconds; k++) {
    const s = H.step(),
      now = gpsToUnix(s.t);
    if (k % 5 === 0) F.frame(TYPE.STATION, stationMsg(H.station()), now, 1);
    F.frame(TYPE.OBS, s.base, now, 1);
    const r = F.roverBytes(s.rover, now);
    if (r) out.push({ k, drive: r.drive, why: (r.why || []).map((w) => w.en || w).join("; ") });
  }
  return out;
}

test("a base that is pushed by 9 cm: the permission to drive ends within seconds and stays away", async () => {
  const at = 120,
    L = await drive(420, { at, d: [0.07, 0.056, 0] }),
    before = L.filter((r) => r.k > 30 && r.k < at),
    first = L.find((r) => r.k >= at && !r.drive);
  assert.ok(before.filter((r) => r.drive).length > 0.95 * before.length, "driving before the push");
  assert.ok(first && first.k - at <= 5, `noticed after ${first?.k - at} s`);
  assert.equal(L.filter((r) => r.k > at + 5 && r.drive).length, 0, "never allowed again");
  assert.match(L[L.length - 1].why, /base was moved/i);
});

test("a base that stands still: no false alarm around the full hours at which the satellites get new orbits", async () => {
  const { obs, nav } = await day();
  for (const hour of [1, 7, 9]) {
    const H = new Rehearsal(obs, nav, { from: hour * 3600 - 420 }),
      F = new LiveRover();
    F.addNav(nav);
    for (let k = 0; k < 840; k++) {
      const s = H.step(),
        now = gpsToUnix(s.t);
      if (k % 5 === 0) F.frame(TYPE.STATION, stationMsg(H.station()), now);
      F.frame(TYPE.OBS, s.base, now);
      assert.ok(!F.still?.moved, `${hour} h, second ${k}: ${(F.still?.moved?.len * 100).toFixed(1)} cm`);
    }
  }
});

test("the rehearsal ends where the recording ends: no second is invented", async () => {
  const { obs, nav } = await day(),
    last = obs.ep[obs.ep.length - 1].t,
    H = new Rehearsal(obs, nav, { from: 85320 });
  let t = 0,
    n = 0;
  for (let s = H.step(); s && n < 3600; s = H.step(), n++) t = s.t;
  assert.ok(n > 60 && t <= last, `${n} seconds, the last one ${t - last} s after the recording`);
});
