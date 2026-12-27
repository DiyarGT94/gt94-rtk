// Geodazi core — physical constants and GNSS signal definitions.
// Values: IS-GPS-200, Galileo OS SIS ICD, GLONASS ICD, BeiDou ICDs, IERS Conventions 2010.
export const C = 299792458.0; // speed of light, m/s
export const OMGE = 7.2921151467e-5; // Earth rotation, GPS ICD, rad/s
export const OMGE_GAL = 7.2921151467e-5,
  OMGE_BDS = 7.292115e-5,
  OMGE_GLO = 7.292115e-5;
export const GM_GPS = 3.986005e14,
  GM_GAL = 3.986004418e14,
  GM_BDS = 3.986004418e14,
  GM_GLO = 3.9860044e14;
export const GM_EARTH = 3.986004418e14; // for relativity and geodesy, m^3/s^2
export const J2_GLO = 1.0826257e-3,
  RE_GLO = 6378136.0;
export const F_REL = (-2.0 * Math.sqrt(3.986005e14)) / (C * C);
export const D2R = Math.PI / 180,
  R2D = 180 / Math.PI;
export const G2R = Math.PI / 200,
  R2G = 200 / Math.PI; // gon (grad)
export const AS2R = Math.PI / 648000; // arc second
export const CC2R = Math.PI / 2e6,
  R2CC = 2e6 / Math.PI; // cc (1e-4 gon)
export const AU = 149597870691.0;

export const FREQ = {
  G: { 1: 1575.42e6, 2: 1227.6e6, 5: 1176.45e6 },
  E: { 1: 1575.42e6, 5: 1176.45e6, 7: 1207.14e6, 8: 1191.795e6, 6: 1278.75e6 },
  C: { 1: 1575.42e6, 2: 1561.098e6, 5: 1176.45e6, 7: 1207.14e6, 8: 1191.795e6, 6: 1268.52e6 },
  J: { 1: 1575.42e6, 2: 1227.6e6, 5: 1176.45e6, 6: 1278.75e6 },
  I: { 1: 1575.42e6, 5: 1176.45e6, 9: 2492.028e6 },
  S: { 1: 1575.42e6, 5: 1176.45e6 }
};
// GLONASS FDMA: carrier depends on the frequency channel k (-7..+6)
export function freqOf(sys, band, k = 0) {
  if (sys === "R") {
    if (band === 1) return 1602.0e6 + k * 0.5625e6;
    if (band === 2) return 1246.0e6 + k * 0.4375e6;
    if (band === 3) return 1202.025e6;
    if (band === 4) return 1600.995e6;
    if (band === 6) return 1248.06e6;
    return 0;
  }
  return (FREQ[sys] && FREQ[sys][band]) || 0;
}
export const lambdaOf = (sys, band, k = 0) => {
  const f = freqOf(sys, band, k);
  return f ? C / f : 0;
};

export const SYS_NAME = { G: "GPS", R: "GLONASS", E: "Galileo", C: "BeiDou", J: "QZSS", I: "NavIC", S: "SBAS" };

// Preferred tracking codes per band, best first. L2W carries the IGS clock convention for GPS (C1W/C2W);
// receivers that only log C1C get the C1C-C1W bias corrected when a bias product is loaded.
export const CODE_PRIO = {
  G: { 1: "PYWCMNSLX", 2: "PYWCMNDSLX", 5: "QXI" },
  R: { 1: "PC", 2: "PC", 3: "QXI" },
  E: { 1: "CXABZ", 5: "QXI", 7: "QXI", 8: "QXI", 6: "CXABZ" },
  J: { 1: "CSLXZ", 2: "SLX", 5: "QXI", 6: "SLX" },
  C: { 1: "PXDSLZA", 2: "IQX", 5: "PXD", 7: "IQXDPZ", 6: "IQXA", 8: "XDP" },
  I: { 1: "XPD", 5: "ABCX", 9: "ABCX" },
  S: { 1: "C", 5: "QXI" }
};
export const GPS_EPOCH_JD = 2444244.5;
