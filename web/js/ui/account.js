// Geodazi interface — the account of the person: sign up with an e-mail address, confirm it with a code, sign in, new password, delete.
// It needs the Geodazi server (sunucu/). Without one every computation still works; only e-mail delivery and the member list are missing.
import { S, load, save, asset } from "./core.js";
const A = { server: null, me: null, token: load("token", null), ready: null };
export const account = () => A.me;
export const server = () => A.server;
export async function api(path, body, method) {
  if (A.server === null) throw new Error("no server");
  const r = await fetch(`${A.server}/api/${path}`, {
      method: method || (body ? "POST" : "GET"),
      headers: {
        ...(body ? { "content-type": "application/json" } : {}),
        ...(A.token ? { authorization: "Bearer " + A.token } : {})
      },
      body: body ? JSON.stringify(body) : undefined
    }),
    j = await r.json().catch(() => ({}));
  if (r.status === 401 && A.me) setSession(null);
  if (!r.ok)
    throw Object.assign(new Error(j.error?.[document.documentElement.lang] || j.error?.tr || String(r.status)), {
      code: j.code,
      next: j.next
    });
  return j;
}
export function setSession(j) {
  A.token = j?.token || null;
  A.me = j?.me || null;
  save("token", A.token);
}
// where the server is: the page's own origin when the helper or the server delivered it, else the address in ayar.json
export const findServer = () =>
  (A.ready ||= (async () => {
    const tryAt = async (base) => {
      try {
        const c = new AbortController(),
          t = setTimeout(() => c.abort(), 4000),
          r = await fetch(base + "/api/status", { signal: c.signal });
        clearTimeout(t);
        const j = r.ok ? await r.json() : null;
        if (j?.app !== "geodazi") return false;
        if (!base) S.helper = j;
        if (j.accounts) {
          A.server = base;
          S.mailReady = j.mail;
        }
        return true;
      } catch {
        return false;
      }
    };
    const own = /^(localhost|127\.|192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.|.*\.local$)/.test(location.hostname);
    let ok = own && !globalThis.GZ ? await tryAt("") : false;
    if (!ok || A.server === null) {
      const c = await fetch(asset("ayar.json"))
        .then((r) => (r.ok ? r.json() : {}))
        .catch(() => ({}));
      S.config = c;
      if (c.sunucu) ok = await tryAt(String(c.sunucu).replace(/\/$/, ""));
    }
    if (A.server !== null && A.token)
      try {
        A.me = (await api("account/me")).me;
      } catch {
        setSession(null);
      }
    return ok;
  })());
