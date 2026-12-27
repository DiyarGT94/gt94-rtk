// Geodazi core — messages in both languages. The page picks one when it draws; errors carry both.
export const M = (tr, en) => ({ tr, en });
export class GeoError extends Error {
  constructor(tr, en) {
    super(tr);
    this.name = "GeoError";
    this.msg = { tr, en };
  }
}
export const fail = (tr, en) => {
  throw new GeoError(tr, en);
};
