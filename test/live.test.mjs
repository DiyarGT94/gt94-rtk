// The live side: messages, the sealed network, and the rover's solution second by second. The machine is moved by calculation over
// real observations, so the true position is known and the error is measured directly.
import test from "node:test";
import assert from "node:assert/strict";
import { day, enuMm, near } from "./day.mjs";
import { RtcmWriter, RtcmReader, ObsStore } from "../web/js/core/rtcm3.js";
import { SecureLink, deriveNet, newPairCode, TYPE } from "../web/js/core/link.js";
import { Rehearsal } from "../web/js/core/demo.js";
import { Fleet } from "../web/js/core/fleet.js";
import { stationMsg, nmea } from "../web/js/core/live.js";
import { gpsToUnix } from "../web/js/core/time.js";
import { plan } from "../web/js/core/mission.js";

test("RTCM 3: observations survive the way through MSM7 messages", async () => {
  const { obs, slot } = await day(),
    e = obs.ep[100],
    sent = ObsStore.list(e, obs.types).filter((o) => o.P && o.L),
    w = new RtcmWriter(7),
    r = new RtcmReader(e.t);
  let got = null;
  // the first epoch only fixes the integer offsets of the phase, the second one is compared
  for (const t of [e.t, e.t + 1]) for (const f of w.msm(t, sent, slot, 7)) for (const m of r.push(f)) if (m.list) got = m;
  assert.ok(got && r.bad === 0, "an epoch came out, no broken frame");
  let n = 0;
  for (const o of sent) {
    const q = got.list.find((x) => x.sat === o.sat && x.code === o.code);
    if (!q) continue;
    n++;
    assert.ok(near(q.P, o.P, 0.002), `${o.sat} ${o.code}: code ${q.P - o.P} m`);
    assert.ok(near((q.L - o.L) % 1, 0, 0.01) || near(Math.abs((q.L - o.L) % 1), 1, 0.01), `${o.sat} ${o.code}: phase`);
  }
  assert.ok(n > 60, `${n} signals compared`);
});

test("RTCM 3: a single wrong bit is noticed", async () => {
  const { obs, slot } = await day(),
    w = new RtcmWriter(7),
    r = new RtcmReader(obs.ep[0].t),
    f = w.msm(obs.ep[0].t, ObsStore.list(obs.ep[0], obs.types), slot, 7)[0].slice();
  f[f.length >> 1] ^= 4;
  assert.equal(r.push(f).length, 0);
  assert.ok(r.bad > 0);
});

test("closed network: only the right code opens a packet, and only once", async () => {
  const code = newPairCode(),
    text = new TextEncoder().encode("position"),
    A = new SecureLink(await deriveNet(code), 1),
    B = new SecureLink(await deriveNet(code.toLowerCase().replace(/-/g, " ")), 2),
    X = new SecureLink(await deriveNet(newPairCode()), 3),
    f = await A.seal(TYPE.SOLUTION, text);
  assert.deepEqual((await B.open(f)).payload, text);
  assert.equal(await B.open(f), null, "a recorded packet is refused");
  assert.equal(await X.open(f), null, "another network cannot read it");
  const g = await A.seal(TYPE.COMMAND, text);
  g[g.length - 1] ^= 1;
  assert.equal(await B.open(g), null, "an altered packet is refused");
  assert.equal(B.stat.forged, 1);
  const late = new SecureLink(A.net, 4, { now: () => Date.now() - 600e3 });
  assert.equal(await B.open(await late.seal(TYPE.COMMAND, text)), null, "an old packet is refused");
  assert.ok(!Buffer.from(f).includes("position"), "nothing readable on the air");
});

const FIELD = [[417760, 4552560], [417905, 4552585], [417930, 4552470], [417850, 4552425], [417745, 4552455]].map(([e, n]) => ({ e, n }));

async function drive(seconds, faults = {}) {
  const { obs, nav } = await day(),
    P = plan(FIELD, { machine: { width: 3, overlap: 0.1, radius: 2.5, speed: 1.2 } }),
    H = new Rehearsal(obs, nav, { path: P.legs, speed: 1.2, ...faults }),
    F = new Fleet({ limit: 0.06, id: 2 }),
    out = { n: 0, fixed: 0, wrong: 0, allowed: 0, worst: 0 };
  F.addNav(nav);
  for (let k = 0; k < seconds; k++) {
    const s = H.step();
    if (!s) break;
    const now = gpsToUnix(s.t);
    if (k % 5 === 0) F.frame(TYPE.STATION, stationMsg(H.station()), now, 1);
    F.frame(TYPE.OBS, s.base, now, 1);
    const r = F.roverBytes(s.rover, now);
    if (!r) continue;
    const d = enuMm(r.x, s.truth.X),
      cm = Math.hypot(d[0], d[1]) / 10;
    out.n++;
    if (r.q === 1) out.fixed++;
    if (r.q === 1 && cm > 10) out.wrong++;
    if (r.drive) {
      out.allowed++;
      out.worst = Math.max(out.worst, cm);
    }
    out.last = r;
  }
  return out;
}

test("RTK while moving: ten minutes, fixed, never wrong, never allowed to drive on a bad position", async () => {
  const r = await drive(600);
  assert.ok(r.n > 580, `${r.n} epochs`);
  assert.ok(r.fixed / r.n > 0.95, `fixed ${((100 * r.fixed) / r.n).toFixed(1)} %`);
  assert.equal(r.wrong, 0);
  assert.ok(r.allowed / r.n > 0.9 && r.worst < 5, `allowed ${r.allowed}, worst ${r.worst.toFixed(2)} cm`);
  // and the line that a control board reads
  const g = nmea(r.last);
  assert.match(Array.isArray(g) ? g.join("\n") : String(g), /\$G[NP]GGA,/);
});

test("RTK with cycle slips that the receiver does not report", async () => {
  const r = await drive(600, { slipEvery: 7 });
  assert.equal(r.wrong, 0);
  assert.ok(r.worst < 5, `worst while allowed ${r.worst.toFixed(2)} cm`);
});

test("RTK with a faulty Doppler: the wrong fixes are caught before they can steer", async () => {
  const r = await drive(600, { badDoppler: true });
  assert.ok(r.worst < 6, `worst while allowed ${r.worst.toFixed(2)} cm`);
});
