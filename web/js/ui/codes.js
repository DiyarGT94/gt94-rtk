// Geodazi interface — what a person types as a point code: null while empty, {msg} when it is wrong, otherwise the point.
import { S } from "./core.js";
import { M } from "../core/msg.js";
import { readCode, isShort, isLong, findPoint } from "../core/code.js";
import { ecef2geo } from "../core/geo.js";
export function codePoint(s, more = []) {
  if (!String(s || "").trim()) return null;
  const q = findPoint([...S.points, ...more], s);
  if (q) return { ...q, geo: ecef2geo(...q.x), frame: q.frame || "", year: q.year };
  if (isLong(s))
    try {
      const r = readCode(s);
      return { ...r, geo: ecef2geo(...r.x), name: "", id: r.short, code: r.long };
    } catch (e) {
      return { msg: e.msg || M(e.message, e.message) };
    }
  return {
    msg: isShort(s)
      ? M(
          "Bu kısa kod bu cihazda çözülmüş noktalar arasında yok. Noktanın 30 karakterlik uzun kodunu yaz.",
          "This short code is not among the points solved on this device. Enter the long code of 30 characters."
        )
      : M("Nokta kodu 6 ya da 30 karakterdir.", "A point code has 6 or 30 characters.")
  };
}
