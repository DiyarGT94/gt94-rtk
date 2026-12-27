// The example day, read the way the app reads it: ISTA, Istanbul, 24 December 2025, 24 hours at 30 s (IGS).
import { readFile } from "node:fs/promises";
import { openFile } from "../web/js/core/files.js";
import { Antennas, Precise, Broadcast, unpackAntennas } from "../web/js/core/eph.js";
import { Geoid96 } from "../web/js/core/models.js";
import { glonassK } from "../web/js/core/rinex.js";
import { ecef2geo, enuMat, ecef2enu } from "../web/js/core/geo.js";

const web = new URL("../web/", import.meta.url);
export const json = async (f) => JSON.parse(await readFile(new URL(f, web), "utf8"));
export const open = async (f) => (await openFile(f.split("/").pop(), new Uint8Array(await readFile(new URL(f, web)))))[0];

let cache = null;
export const day = () =>
  (cache ||= (async () => {
    const at = (f) => open("examples/ista-2025-358/" + f),
      obs = await at("ISTA00TUR_R_20253580000_01D_30S_MO.crx.gz"),
      nav = (await at("BRDC00IGS_R_20253580000_01D_MN.rnx.gz")).data,
      sp3 = (await at("IGS0OPSFIN_20253580000_01D_15M_ORB.SP3.gz")).data,
      met = (await at("ISTA00TUR_R_20253580000_01D_30S_MM.rnx.gz")).data,
      csrs = (await at("ISTA_2025358_CSRS.sum.gz")).data[0],
      tro = (await at("ISTA_2025358_CSRS.tro.gz")).data,
      antennas = new Antennas(unpackAntennas(await json("data/antennas.json"))),
      geoid = new Geoid96(await json("data/egm96.json"));
    const slot = glonassK(obs.data.hdr, nav);
    return { obs: obs.data, name: obs.name, nav, precise: new Precise([sp3], []), broadcast: new Broadcast(nav), met, csrs, tro, antennas, geoid, slot };
  })());

// x − ref in millimetres: [east, north, up]
export const enuMm = (x, ref) => {
  const g = ecef2geo(...ref);
  return ecef2enu(
    enuMat(g.lat, g.lon),
    x.map((v, i) => v - ref[i])
  ).map((v) => v * 1000);
};
export const near = (a, b, tol) => Math.abs(a - b) <= tol;
