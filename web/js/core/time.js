// Geodazi core — time scales. GPS time is kept as a double: seconds since 1980-01-06 00:00:00 GPST.
// A double resolves 0.12 microseconds here, which is below 0.5 mm of satellite motion.
export const LEAPS = [
  // [UTC date from which the value holds, GPST-UTC]
  [1981, 7, 1, 1],
  [1982, 7, 1, 2],
  [1983, 7, 1, 3],
  [1985, 7, 1, 4],
  [1988, 1, 1, 5],
  [1990, 1, 1, 6],
  [1991, 1, 1, 7],
  [1992, 7, 1, 8],
  [1993, 7, 1, 9],
  [1994, 7, 1, 10],
  [1996, 1, 1, 11],
  [1997, 7, 1, 12],
  [1999, 1, 1, 13],
  [2006, 1, 1, 14],
  [2009, 1, 1, 15],
  [2012, 7, 1, 16],
  [2015, 7, 1, 17],
  [2017, 1, 1, 18]
];
export const DAY = 86400,
  WEEK = 604800;
export function mjdOf(y, m, d) {
  // proleptic Gregorian date to modified Julian day number
  y -= m <= 2 ? 1 : 0;
  const era = Math.floor(y / 400),
    yoe = y - era * 400,
    doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  return era * 146097 + yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy - 719468 + 40587;
}
export function dateOfMjd(mjd) {
  const z = Math.floor(mjd) - 40587 + 719468,
    era = Math.floor(z / 146097),
    doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100)),
    mp = Math.floor((5 * doy + 2) / 153),
    m = mp < 10 ? mp + 3 : mp - 9;
  return [yoe + era * 400 + (m <= 2 ? 1 : 0), m, doy - Math.floor((153 * mp + 2) / 5) + 1];
}
const MJD_GPS0 = 44244;
export const cal2gps = (y, mo, d, h = 0, mi = 0, s = 0) => (mjdOf(y, mo, d) - MJD_GPS0) * DAY + h * 3600 + mi * 60 + s;
export const ws2gps = (week, sow) => week * WEEK + sow;
export function gps2cal(t) {
  // returns {y,mo,d,h,mi,s}
  const day = Math.floor(t / DAY),
    sod = t - day * DAY,
    [y, mo, d] = dateOfMjd(day + MJD_GPS0);
  const h = Math.min(23, Math.floor(sod / 3600)),
    mi = Math.min(59, Math.floor((sod - h * 3600) / 60));
  return { y, mo, d, h, mi, s: sod - h * 3600 - mi * 60 };
}
export const weekOf = (t) => Math.floor(t / WEEK);
export const sowOf = (t) => t - Math.floor(t / WEEK) * WEEK;
export const sodOf = (t) => t - Math.floor(t / DAY) * DAY;
export const dowOf = (t) => Math.floor(sowOf(t) / DAY);
export const doyOf = (y, mo, d) => mjdOf(y, mo, d) - mjdOf(y, 1, 1) + 1;
export const mjdOfGps = (t) => MJD_GPS0 + t / DAY;
export function decimalYear(t) {
  const c = gps2cal(t),
    a = cal2gps(c.y, 1, 1),
    b = cal2gps(c.y + 1, 1, 1);
  return c.y + (t - a) / (b - a);
}
export function leapAt(t) {
  // GPST-UTC at GPS time t
  let ls = 0;
  for (const [y, m, d, v] of LEAPS) if (t >= cal2gps(y, m, d) + v - 1) ls = v;
  return ls;
}
export const gps2utc = (t) => t - leapAt(t); // seconds on the same (1980) origin, UTC labelled
export const utc2gps = (u) => {
  let t = u + 18;
  for (let i = 0; i < 2; i++) t = u + leapAt(t);
  return t;
};
export const unixToGps = (ms) => utc2gps(ms / 1000 - 315964800);
export const gpsToUnix = (t) => (gps2utc(t) + 315964800) * 1000;
const p2 = (n) => String(n).padStart(2, "0");
export function fmtGps(t, dec = 0, sep = " ") {
  const q = Math.pow(10, dec),
    c = gps2cal(Math.round(t * q) / q),
    s = c.s.toFixed(dec);
  return `${c.y}-${p2(c.mo)}-${p2(c.d)}${sep}${p2(c.h)}:${p2(c.mi)}:${(c.s < 9.9999995 ? "0" : "") + s}`;
}
export function gnssDay(t) {
  // every calendar handle needed to find a product
  const c = gps2cal(t),
    doy = doyOf(c.y, c.mo, c.d),
    week = weekOf(t),
    dow = dowOf(t);
  return {
    ...c,
    doy,
    week,
    dow,
    yy: p2(c.y % 100),
    ddd: String(doy).padStart(3, "0"),
    yyyyddd: `${c.y}${String(doy).padStart(3, "0")}`,
    wwwwd: `${String(week).padStart(4, "0")}${dow}`
  };
}
// Greenwich mean sidereal time (rad) from UT1 given as GPS-origin seconds in UTC/UT1
export function gmst(ut1) {
  const mjd = MJD_GPS0 + ut1 / DAY,
    d0 = Math.floor(mjd),
    sec = (mjd - d0) * DAY,
    t1 = (d0 - 51544.5) / 36525,
    t2 = t1 * t1;
  const g0 = 24110.54841 + 8640184.812866 * t1 + 0.093104 * t2 - 6.2e-6 * t2 * t1,
    g = g0 + 1.002737909350795 * sec;
  return ((((g % DAY) + DAY) % DAY) * Math.PI) / 43200;
}
