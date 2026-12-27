// Was a wrong position ever allowed to steer? A machine moved by calculation over the real observations of the example day.
// The true position is known, so the error is measured directly. In the field, reflections and shading come on top.
//   node tools/rehearsal.mjs            every case, 2,400 seconds each
//   node tools/rehearsal.mjs 600        shorter
import { day, enuMm } from "../test/day.mjs";
import { Rehearsal } from "../web/js/core/demo.js";
import { Fleet } from "../web/js/core/fleet.js";
import { stationMsg } from "../web/js/core/live.js";
import { TYPE } from "../web/js/core/link.js";
import { gpsToUnix } from "../web/js/core/time.js";
import { plan } from "../web/js/core/mission.js";

const FIELD = [[417760, 4552560], [417905, 4552585], [417930, 4552470], [417850, 4552425], [417745, 4552455]].map(
  ([e, n]) => ({ e, n })
);
export const CASES = {
  "Healthy data": {},
  "A cycle slip every 7 s that the receiver does not report": { slipEvery: 7 },
  "Stop and start every 20 s, 1.2 m/s": { stop: 20 },
  "Stop and start every 20 s, 5 m/s": { stop: 20, speed: 5 },
  "Faulty Doppler": { badDoppler: true },
  "Slips and three times the noise (code 0.75 m, phase 9 mm)": { slipEvery: 7, noiseP: 0.75, noiseL: 0.009 },
  "Slips and five times the noise (code 1.25 m, phase 15 mm)": { slipEvery: 7, noiseP: 1.25, noiseL: 0.015 }
};
export async function drive(seconds, { stop = 0, speed = 1.2, ...faults } = {}) {
  const { obs, nav } = await day(),
    P = plan(FIELD, { machine: { width: 3, overlap: 0.1, radius: 2.5, speed: 1.2 } }),
    H = new Rehearsal(obs, nav, { path: P.legs, speed, ...faults }),
    F = new Fleet({ limit: 0.06, id: 2 }),
    out = { n: 0, fixed: 0, wrong: 0, allowed: 0, wrongAllowed: 0, worst: 0, last: null };
  F.addNav(nav);
  for (let k = 0; k < seconds; k++) {
    const s = H.step();
    if (!s) break;
    const now = gpsToUnix(s.t);
    if (k % 5 === 0) F.frame(TYPE.STATION, stationMsg(H.station()), now, 1);
    F.frame(TYPE.OBS, s.base, now, 1);
    const r = F.roverBytes(s.rover, now);
    if (stop && k % stop === stop - 1) H.speed = H.speed ? 0 : speed;
    if (!r) continue;
    const d = enuMm(r.x, s.truth.X),
      cm = Math.hypot(d[0], d[1]) / 10;
    out.n++;
    out.last = r;
    if (r.q === 1) out.fixed++;
    if (r.q === 1 && cm > 10) out.wrong++;
    if (!r.drive) continue;
    out.allowed++;
    if (cm > 10) out.wrongAllowed++;
    out.worst = Math.max(out.worst, cm);
  }
  return out;
}
if (process.argv[1]?.endsWith("rehearsal.mjs")) {
  const seconds = +process.argv[2] || 2400,
    pc = (a, b) => ((100 * a) / b).toFixed(1);
  console.log("| Case | Fixed % | Fixed, but over 10 cm wrong | Allowed to steer % | of these over 10 cm wrong | Largest error while allowed |");
  console.log("|---|---|---|---|---|---|");
  for (const [name, o] of Object.entries(CASES)) {
    const r = await drive(seconds, o);
    console.log(`| ${name} | ${pc(r.fixed, r.n)} | ${r.wrong} | ${pc(r.allowed, r.n)} | ${r.wrongAllowed} | ${r.worst.toFixed(1)} cm |`);
  }
}
