// Geodazi interface — shared pieces: language, elements, storage, worker, files, tables, charts, report view.
import { tr, bodyHtml, htmlFile, xlsxFile, pdfFile, drawOf, figsOf, PDF_FONTS } from "../core/report.js";
import { toCsv } from "../core/xlsx.js";
import { toText, toBytes, zip } from "../core/bytes.js";
import { fmtGps, decimalYear } from "../core/time.js";
import { pointCode } from "../core/code.js";
import { geo2ecef, ecef2geo, tmInv, ELL, parseAngle } from "../core/geo.js";
const KEY = "geodazi.",
  BASE = new URL("../../", import.meta.url);
export const asset = (p) => new URL(p, BASE).href;
export const load = (k, d = null) => {
    try {
      const v = localStorage.getItem(KEY + k);
      return v === null ? d : JSON.parse(v);
    } catch {
      return d;
    }
  },
  save = (k, v) => {
    try {
      localStorage.setItem(KEY + k, JSON.stringify(v));
      return true;
    } catch {
      return false;
    }
  };
export const ui = {
  lang: load("lang", (navigator.language || "tr").startsWith("tr") ? "tr" : "en"),
  theme: load("theme", "dark")
};
export const T = (a, b) =>
  a && typeof a === "object" && "tr" in a ? (a[ui.lang] ?? a.tr) : ui.lang === "tr" ? a : (b ?? a);
export function h(sel, props, ...kids) {
  if (props && (typeof props !== "object" || props instanceof Node || Array.isArray(props))) {
    kids.unshift(props);
    props = null;
  }
  const m = sel.match(/^([a-z0-9-]*)((?:[.#][\w-]+)*)$/i),
    el = document.createElement(m[1] || "div");
  for (const c of m[2].match(/[.#][\w-]+/g) || []) c[0] === "." ? el.classList.add(c.slice(1)) : (el.id = c.slice(1));
  for (const k in props || {}) {
    const v = props[k];
    if (v === null || v === undefined || v === false) continue;
    if (k === "html") el.innerHTML = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className += " " + v;
    else if (k === "value" || k === "checked" || k === "disabled" || k === "hidden") el[k] = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  add(el, kids);
  return el;
}
const add = (el, k) => {
  for (const c of k)
    if (Array.isArray(c)) add(el, c);
    else if (c !== null && c !== undefined && c !== false) el.append(c instanceof Node ? c : String(c));
};
export const clear = (el) => {
  el.replaceChildren();
  return el;
};
export const parseNum = (s) => {
  if (typeof s === "number") return s;
  let t = String(s ?? "")
    .trim()
    .replace(/[\s\u00a0]/g, "")
    .replace(/−/g, "-");
  if (!t) return NaN;
  const c = t.lastIndexOf(","),
    d = t.lastIndexOf(".");
  if (c >= 0 && d >= 0) t = c > d ? t.replace(/\./g, "").replace(",", ".") : t.replace(/,/g, "");
  else if (c >= 0) t = t.replace(",", ".");
  return /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(t) ? +t : NaN;
};
export const btn = (label, on, o = {}) =>
  h(
    `button.btn${o.go ? ".go" : ""}${o.sm ? ".sm" : ""}${o.quiet ? ".quiet" : ""}`,
    { type: "button", onclick: on, disabled: !!o.off, title: o.title },
    label
  );
export const link = (label, href, o = {}) =>
  h(
    `a${o.btn ? ".btn" : ""}${o.sm ? ".sm" : ""}${o.go ? ".go" : ""}`,
    { href, target: href.startsWith("http") ? "_blank" : null, rel: href.startsWith("http") ? "noopener" : null },
    label
  );
export function toast(m) {
  document.querySelector(".toast")?.remove();
  const t = h("div.toast", { role: "status" }, T(m));
  document.body.append(t);
  setTimeout(() => t.remove(), 3600);
}
export const note = (kind, m) =>
  h(`div.note.${kind}`, { role: kind === "bad" ? "alert" : null }, m instanceof Node ? m : T(m));
export const errNote = (e) =>
  note(
    "bad",
    e.msg || e.err || { tr: "Hesap durdu: " + (e.message || e), en: "The computation stopped: " + (e.message || e) }
  );
// ---- fields
let uid = 0;
export function field(o) {
  const id = "f" + ++uid;
  if (o.type === "check")
    return h(
      "div.fld",
      h(
        "label.chk",
        h("input", { type: "checkbox", checked: !!o.value, onchange: (e) => o.on(e.target.checked) }),
        h("span", { style: "color:var(--ink);font-size:15px" }, o.label, o.help ? h("small", o.help) : null)
      )
    );
  let inp;
  if (o.type === "select")
    inp = h(
      "select",
      { id, onchange: (e) => o.on(e.target.value) },
      o.opts.map(([v, t]) => {
        const q = h("option", { value: String(v) }, t);
        if (String(v) === String(o.value)) q.selected = true;
        return q;
      })
    );
  else if (o.type === "area")
    inp = h(
      "textarea",
      { id, rows: o.rows || 5, oninput: (e) => o.on(e.target.value), placeholder: o.ph },
      o.value ?? ""
    );
  else
    inp = h("input", {
      id,
      type: o.type === "num" || !o.type ? "text" : o.type,
      inputmode: o.type === "num" ? "decimal" : null,
      value: o.value ?? "",
      placeholder: o.ph,
      list: o.list,
      step: o.step,
      min: o.min,
      max: o.max,
      autocomplete: "off",
      spellcheck: "false",
      onchange: (e) => o.on(o.type === "num" ? parseNum(e.target.value) : e.target.value),
      oninput: o.live ? (e) => o.live(o.type === "num" ? parseNum(e.target.value) : e.target.value) : null
    });
  return h(
    `div.fld${o.wide ? ".wide" : ""}`,
    h("label", { for: id }, o.label),
    h("div.in", inp, o.unit ? h("span.u", o.unit) : null),
    o.help ? h("small", o.help) : null
  );
}
export const form = (...f) => h("div.form", f);
export const options = (list, val, on) =>
  h(
    "div.opts",
    { role: "group" },
    list.map(([v, t, d]) =>
      h(
        "button.opt",
        { type: "button", "aria-pressed": String(v === val), onclick: () => on(v) },
        h("b", t),
        d ? h("span", d) : null
      )
    )
  );
export const step = (n, title, why, body, o = {}) =>
  h(
    `section.panel.step${o.done ? ".done" : ""}${o.wait ? ".wait" : ""}`,
    h("div.no", { "aria-hidden": "true" }, o.done ? "✓" : n),
    h("div", { style: "min-width:0" }, h("h2", title), why ? h("p.why", why) : null, body)
  );
export const panel = (title, ...b) => h("section.panel", title ? h("h2", title) : null, b);
export const head = (title, lead) => h("header.head", h("h1", title), lead ? h("p.lead", lead) : null);
// ---- known coordinate in the form the person has it
export function coordForm(st, on, o = {}) {
  st.kind ||= "xyz";
  const set = (k) => (v) => {
      st[k] = v;
      on();
    },
    num = (k, label, unit, ph) =>
      field({ label, unit, type: "num", value: Number.isFinite(st[k]) ? st[k] : "", ph, on: set(k) }),
    ang = (k, label, ph) => field({ label, value: st[k] ?? "", ph, on: set(k) });
  return h(
    "div",
    form(
      field({
        label: T("Koordinat biçimi", "Coordinate format"),
        type: "select",
        value: st.kind,
        opts: [
          ["xyz", T("Yer merkezli X, Y, Z", "Geocentric X, Y, Z")],
          ["geo", T("Enlem, boylam, yükseklik", "Latitude, longitude, height")],
          ["tm", T("TM 3° sağa, yukarı, yükseklik", "TM 3° easting, northing, height")],
          ["utm", T("UTM 6° sağa, yukarı, yükseklik", "UTM 6° easting, northing, height")]
        ],
        on: (v) => {
          st.kind = v;
          on(true);
        }
      }),
      st.kind === "xyz"
        ? [num("x", "X", "m", "4208830.3219"), num("y", "Y", "m", "2334850.3126"), num("z", "Z", "m", "4171267.2233")]
        : st.kind === "geo"
          ? [
              ang("lat", T("Enlem", "Latitude"), "41 06 16.0100"),
              ang("lon", T("Boylam", "Longitude"), "29 01 09.6251"),
              num("h", T("Elipsoit yüksekliği", "Ellipsoidal height"), "m", "147.241")
            ]
          : [
              num("cm", T("Dilim orta meridyeni", "Central meridian"), "°", st.kind === "tm" ? "30" : "27"),
              num("e", T("Sağa (Y)", "Easting"), "m", "417621.847"),
              num("n", T("Yukarı (X)", "Northing"), "m", "4552636.173"),
              num("h", T("Elipsoit yüksekliği", "Ellipsoidal height"), "m", "147.241")
            ]
    ),
    o.extra
  );
}
export function coordXyz(st) {
  if (st.kind === "xyz" || !st.kind)
    return [st.x, st.y, st.z].every(Number.isFinite) && Math.hypot(st.x, st.y, st.z) > 6e6 ? [st.x, st.y, st.z] : null;
  if (st.kind === "geo") {
    let a, b;
    try {
      a = parseAngle(String(st.lat));
      b = parseAngle(String(st.lon));
    } catch {
      return null;
    }
    return Number.isFinite(a) && Number.isFinite(b) && Number.isFinite(st.h) ? geo2ecef(a, b, st.h) : null;
  }
  if (![st.cm, st.e, st.n, st.h].every(Number.isFinite)) return null;
  const g = tmInv(st.n, st.e, (st.cm * Math.PI) / 180, ELL.GRS80, st.kind === "utm" ? 0.9996 : 1, 500000, 0);
  return geo2ecef(g.lat, g.lon, st.h);
}
// ---- what was typed survives a reload of the tab; results are computed again
export const TABLES = [
    "gnssnet",
    "indoor",
    "station",
    "plane",
    "traverse",
    "level",
    "basic",
    "datum",
    "geoid",
    "field",
    "tropo"
  ],
  tables = () =>
    JSON.parse(
      JSON.stringify(Object.fromEntries(TABLES.filter((k) => S.page[k]).map((k) => [k, S.page[k]])), (k, v) =>
        ["out", "err", "r", "plan", "q", "hel", "ed"].includes(k)
          ? undefined
          : typeof v === "number" && !Number.isFinite(v)
            ? null
            : v
      )
    ),
  setTables = (P) => {
    for (const k of TABLES) if (P?.[k]) S.page[k] = P[k];
  };
const keep = () => {
  try {
    sessionStorage.setItem(KEY + "work", JSON.stringify(tables()));
  } catch {
    /* a private window or a full store: nothing is kept */
  }
};
export function resume() {
  try {
    setTables(JSON.parse(sessionStorage.getItem(KEY + "work")));
  } catch {
    /* nothing usable was kept */
  }
  addEventListener("pagehide", keep);
  addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") keep();
  });
}
// ---- worker
let W = null,
  wid = 0;
const wait = new Map();
function boot() {
  W = new Worker(new URL("../worker.js", import.meta.url), { type: "module" });
  W.onmessage = ({ data: d }) => {
    W && (W.ok = true);
    const q = wait.get(d.id);
    if (!q) return;
    if (d.p !== undefined) return q.p?.(d.p, d.m);
    wait.delete(d.id);
    d.ok ? q.ok(d.r) : q.no(Object.assign(new Error(d.err.tr), { msg: d.err }));
  };
  W.onerror = (e) => {
    if (!W.ok && wait.size) return inPage();
    for (const q of wait.values())
      q.no(
        Object.assign(new Error(e.message || "worker"), {
          msg: {
            tr: "Arka plan hesabı başlatılamadı. Sayfayı yenile.",
            en: "The background computation could not start. Reload the page."
          }
        })
      );
    wait.clear();
  };
}
async function inPage() {
  const port = (globalThis.geodaziPort = { postMessage: (m) => W.onmessage({ data: m }) }),
    on = W.onmessage;
  W = {
    ok: true,
    onmessage: on,
    terminate() {},
    postMessage: (m) => {
      port.onmessage ? port.onmessage({ data: m }) : port.q.push(m);
    }
  };
  port.q = [...wait.entries()].map(([id, q]) => ({ id, ...q.m }));
  await import("../worker.js");
  for (const m of port.q.splice(0)) port.onmessage({ data: m });
}
export const run = (cmd, args, p) =>
  new Promise((ok, no) => {
    if (!W) boot();
    const id = ++wid;
    wait.set(id, { ok, no, p, m: { cmd, args } });
    W.postMessage({ id, cmd, args });
  });
export const stopWork = () => {
  W?.terminate();
  W = null;
  for (const q of wait.values())
    q.no(Object.assign(new Error("stop"), { msg: { tr: "Hesap durduruldu.", en: "The computation was stopped." } }));
  wait.clear();
};
// ---- state shared by the pages
const ear = new Set();
export const S = {
  files: [],
  points: load("points", []),
  vectors: load("vectors", []),
  reports: [],
  helper: null,
  page: {}
};
export const listen = (f) => ear.add(f),
  emit = (w) => ear.forEach((f) => f(w));
export const byKind = (k) => S.files.filter((f) => f.kind === k);
export const st = (id, d) => (S.page[id] ||= d());
// a solved point enters the list with its code; the newest of the same name and datum replaces the older one
export const addPoint = (p) => {
    try {
      const year = p.year ?? (p.frame === "TUREF" ? 2005 : p.t ? decimalYear(p.t) : undefined),
        c = pointCode({
          x: p.x,
          frame: p.frame,
          year,
          s: p.s ? [Math.hypot(p.s[0], p.s[1]) / Math.SQRT2, p.s[2]] : [],
          ant: p.ant
        });
      Object.assign(p, { year, id: c.short, code: c.long });
    } catch {
      /* a point off the Earth's surface gets no code */
    }
    S.points = [p, ...S.points.filter((q) => q.name !== p.name || q.frame !== p.frame)].slice(0, 60);
    save("points", S.points);
    return p;
  },
  addVector = (v) => {
    S.vectors = [v, ...S.vectors.filter((q) => q.id !== v.id)].slice(0, 120);
    save("vectors", S.vectors);
  };
// Orbit and clock files: on the computer the Mac helper fetches them, on the phone the app itself.
const getting = new Map();
if (globalThis.GZ?.writeBegin) {
  S.helper = { app: "geodazi", phone: true };
  globalThis.gz ||= (k, d) => {
    if (k !== "get") return;
    const r = JSON.parse(d);
    getting.get(r.name)?.(r);
    getting.delete(r.name);
  };
}
export async function fetchProduct(f) {
  if (S.helper?.phone) {
    const r = await new Promise((ok) => {
      getting.set(f.name, ok);
      globalThis.GZ.get(f.name, f.urls.filter((u) => !/cddis/.test(u)).join(" "));
    });
    if (!r.ok) throw new Error(r.err || "?");
    const q = await fetch("/cache/" + encodeURIComponent(r.file));
    if (!q.ok) throw new Error(r.file);
    return { name: r.file, buf: await q.arrayBuffer() };
  }
  const r = await fetch("/api/get?" + new URLSearchParams({ name: f.name, urls: f.urls.join(" ") }));
  if (!r.ok) throw new Error(await r.text());
  return { name: r.headers.get("x-name") || f.name, buf: await r.arrayBuffer() };
}
let keeper = null;
export const keepFiles = (f) => (keeper = f);
export async function addFiles(list) {
  const files = [];
  for (const f of list) files.push({ name: f.name, buf: f.buf || (await f.arrayBuffer()) });
  if (!files.length) return [];
  S.busy = { tr: "Dosyalar okunuyor", en: "Reading files" };
  emit("files");
  let r = [];
  try {
    r = await run("add", { files });
    const bad = r.filter((f) => f.kind === "unknown" || f.kind === "pdf");
    S.files = await run("list");
    S.bad = bad;
    if (!S.quiet && files.length > bad.length) keeper?.(files);
  } catch (e) {
    toast(e.msg || e.message);
  }
  S.busy = null;
  emit("files");
  return r;
}
const EX = [
  "ISTA00TUR_R_20253580000_01D_30S_MO.crx.gz",
  "BRDC00IGS_R_20253580000_01D_MN.rnx.gz",
  "IGS0OPSFIN_20253580000_01D_15M_ORB.SP3.gz",
  "ISTA00TUR_R_20253580000_01D_30S_MM.rnx.gz",
  "ISTA_2025358_CSRS.tro.gz",
  "ISTA_2025358_CSRS.sum.gz",
  "ITRF2020-u2025_ISTA.txt"
];
export async function loadExample() {
  if (S.files.some((f) => f.name.startsWith("ISTA00TUR_R_20253580000") && f.kind === "obs")) return;
  S.busy = { tr: "Örnek gün yükleniyor", en: "Loading the example day" };
  emit("files");
  try {
    await addFiles(
      await Promise.all(
        EX.map(async (n) => {
          const r = await fetch(asset("examples/ista-2025-358/" + n));
          if (!r.ok) throw new Error(n);
          return { name: n, buf: await r.arrayBuffer() };
        })
      )
    );
  } catch (e) {
    S.busy = null;
    emit("files");
    toast({ tr: "Örnek dosyalar alınamadı: " + e.message, en: "The example files could not be loaded: " + e.message });
  }
}
let exNet = null;
export const examples = async () => (exNet ||= await (await fetch(asset("examples/aglar.json"))).json());
export function pick(on, o = {}) {
  const i = h("input", {
    type: "file",
    multiple: o.one ? null : "",
    accept: o.accept,
    hidden: true,
    onchange: () => {
      on([...i.files]);
      i.remove();
    }
  });
  document.body.append(i);
  i.click();
}
export function fileBox(o = {}) {
  const box = h(
    "div.drop",
    {
      role: "button",
      tabindex: "0",
      onclick: () => pick(addFiles),
      onkeydown: (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          pick(addFiles);
        }
      },
      ondragover: (e) => {
        e.preventDefault();
        box.classList.add("over");
      },
      ondragleave: () => box.classList.remove("over")
    },
    h("b", S.busy ? T(S.busy) + "…" : T("Dosyaları buraya bırak ya da seç", "Drop files here or choose them")),
    h(
      "p",
      o.hint ||
        T(
          "RINEX, CRINEX, SP3, CLK, NAV, GnssLogger, RTCM, ZIP, GZ, Z: hepsi içeriğinden tanınır ve gerekiyorsa çevrilir.",
          "RINEX, CRINEX, SP3, CLK, NAV, GnssLogger, RTCM, ZIP, GZ, Z: all are recognised by content and converted when needed."
        )
    )
  );
  const L = o.kinds ? S.files.filter((f) => o.kinds.includes(f.kind)) : S.files;
  return h(
    "div",
    box,
    h(
      "div.files",
      { "aria-live": "polite" },
      L.map((f) =>
        h(
          "div.file",
          h("span.k", T(f.label)),
          h("span.n", f.name, h("div.i", T(f.info), f.marker ? ` · ${f.marker}` : "")),
          h(
            "button",
            {
              type: "button",
              "aria-label": T("Listeden çıkar", "Remove from the list"),
              title: T("Listeden çıkar", "Remove from the list"),
              onclick: async () => {
                await run("remove", { id: f.id });
                S.page.proje?.skip?.push(f.name);
                S.files = await run("list");
                emit("files");
              }
            },
            "×"
          )
        )
      ),
      (S.bad || []).map((f) =>
        h(
          "div.file.bad",
          h("span.k", T(f.label)),
          h("span.n", f.name, h("div.i", T(f.info))),
          h(
            "button",
            {
              type: "button",
              "aria-label": T("Kapat", "Dismiss"),
              onclick: () => {
                S.bad = S.bad.filter((x) => x !== f);
                emit("files");
              }
            },
            "×"
          )
        )
      )
    ),
    h(
      "div.bar",
      L.length
        ? null
        : btn(
            T("Örnek günü yükle (İTÜ, 24 Aralık 2025)", "Load the example day (ITU, 24 December 2025)"),
            loadExample,
            { sm: true, off: !!S.busy }
          )
    )
  );
}
const b64 = (u) => {
  let s = "";
  for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768));
  return btoa(s);
};
export { b64 };
export async function saveInApp(name, data, mime) {
  const G = globalThis.GZ,
    b = new Blob([data]),
    id = G.writeBegin(name, mime.split(";")[0]);
  if (!id) return toast({ tr: "Dosya yazılamadı.", en: "The file could not be written." });
  for (let i = 0; i < b.size; i += 786432)
    if (!G.writeChunk(id, b64(new Uint8Array(await b.slice(i, i + 786432).arrayBuffer()))))
      return toast({ tr: "Dosya yazılamadı: yer kalmadı.", en: "The file could not be written: no space left." });
  const u = G.writeEnd(id);
  toast(
    u
      ? { tr: `İndirilenler/Geodazi: ${name}`, en: `Download/Geodazi: ${name}` }
      : { tr: "Dosya yazılamadı.", en: "The file could not be written." }
  );
  return u;
}
// Inside Claude a page may not start a download by itself: the frame offers its own save dialog, for common file types only.
const COMMON = /\.(txt|json|md|csv|html|svg|png|jpe?g|webp|pdf|xlsx|docx|zip)$/i;
async function saveInFrame(name, data) {
  const D = await Promise.race([globalThis.claude.use("downloads"), new Promise((ok) => setTimeout(ok, 8000, null))]);
  if (!D)
    return toast({
      tr: "Bu görünümde dosya kaydedilemiyor. Sayfayı claude.ai'de ya da bilgisayarındaki kopyadan aç.",
      en: "Files cannot be saved in this view. Open the page on claude.ai or from the copy on your computer."
    });
  try {
    const raw =
        data instanceof Blob
          ? new Uint8Array(await data.arrayBuffer())
          : typeof data === "string"
            ? toBytes(data)
            : data,
      ok = COMMON.test(name);
    await D.save({
      filename: ok ? name : name + ".zip",
      data: new Blob([ok ? raw : await zip([{ name, data: raw }])])
    });
  } catch (e) {
    if (e?.code !== "declined")
      toast({
        tr: "Dosya kaydedilemedi: " + (e?.message || e?.code || e),
        en: "The file could not be saved: " + (e?.message || e?.code || e)
      });
  }
}
export function saveFile(name, data, mime = "application/octet-stream") {
  name = name.replace(/[^\p{L}\d ._()-]+/gu, "-");
  if (globalThis.GZ?.writeBegin) return saveInApp(name, data, mime);
  if (globalThis.claude?.use) return saveInFrame(name, data);
  const u = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type: mime })),
    a = h("a", { href: u, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 30000);
}
// ---- editable table; cells can be pasted from a spreadsheet
export function grid({ cols, rows, on, blank = () => ({}), max = 2000, min = 1, fixed = false }) {
  const box = h("div.grid"),
    show = (c, r) => {
      const v = r[c.k];
      return v === undefined || v === null || (typeof v === "number" && !Number.isFinite(v))
        ? ""
        : c.f
          ? c.f(v)
          : String(v);
    },
    put = (c, r, t) => {
      if (c.type === "num") {
        const n = parseNum(t);
        r[c.k] = Number.isFinite(n) ? n : t.trim() ? NaN : undefined;
        return !t.trim() || Number.isFinite(n);
      }
      r[c.k] = t.trim();
      return true;
    };
  const draw = () => {
    clear(box).append(
      h(
        "table",
        h(
          "thead",
          h(
            "tr",
            cols.map((c) => h(`th${c.type === "num" ? ".num" : ""}`, c.h, c.u ? ` (${c.u})` : "")),
            fixed ? null : h("th", h("span", { "aria-label": T("Satırı sil", "Delete row") }, ""))
          )
        ),
        h(
          "tbody",
          rows.map((r, i) =>
            h(
              "tr",
              cols.map((c, j) => {
                if (c.type === "label") return h("td.lab", r[c.k]);
                if (c.type === "check")
                  return h(
                    "td.chkc",
                    h("input", {
                      type: "checkbox",
                      checked: c.inv ? !r[c.k] : !!r[c.k],
                      "aria-label": `${c.h} ${i + 1}`,
                      onchange: (e) => {
                        r[c.k] = c.inv ? !e.target.checked : e.target.checked;
                        on?.();
                      }
                    })
                  );
                if (c.type === "select")
                  return h(
                    "td",
                    h(
                      "select",
                      {
                        "aria-label": `${c.h} ${i + 1}`,
                        onchange: (e) => {
                          r[c.k] = e.target.value;
                          on?.(true);
                        }
                      },
                      c.opts.map(([v, t]) => {
                        const q = h("option", { value: v }, t);
                        q.selected = String(r[c.k] ?? c.opts[0][0]) === String(v);
                        return q;
                      })
                    )
                  );
                const td = h(
                  `td${c.type === "num" ? ".num" : ""}`,
                  h("input", {
                    value: show(c, r),
                    inputmode: c.type === "num" ? "decimal" : null,
                    "aria-label": `${c.h} ${i + 1}`,
                    spellcheck: "false",
                    autocomplete: "off",
                    onchange: (e) => {
                      td.classList.toggle("err", !put(c, r, e.target.value));
                      on?.();
                    },
                    onkeydown: (e) => {
                      const d = e.key === "Enter" || e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
                      if (!d) return;
                      e.preventDefault();
                      if (d > 0 && i === rows.length - 1 && e.key === "Enter" && rows.length < max && !fixed) {
                        put(c, r, e.target.value);
                        rows.push(blank());
                        draw();
                        on?.();
                      }
                      box.querySelectorAll("tbody tr")[i + d]?.children[j]?.querySelector("input")?.focus();
                    },
                    onpaste: (e) => {
                      const t = e.clipboardData.getData("text");
                      if (!/[\t\n]/.test(t.trim())) return;
                      e.preventDefault();
                      t.replace(/\r/g, "")
                        .replace(/\n$/, "")
                        .split("\n")
                        .forEach((l, a) => {
                          const R =
                            rows[i + a] || (!fixed && rows.length < max && rows.push(blank()) && rows[rows.length - 1]);
                          if (R)
                            l.split("\t").forEach((v, b) => {
                              const C = cols[j + b];
                              if (C && !["check", "select", "label"].includes(C.type)) put(C, R, v);
                            });
                        });
                      draw();
                      on?.(true);
                    }
                  })
                );
                return td;
              }),
              fixed
                ? null
                : h(
                    "td",
                    h(
                      "button.x",
                      {
                        type: "button",
                        "aria-label": T(`${i + 1}. satırı sil`, `Delete row ${i + 1}`),
                        onclick: () => {
                          rows.splice(i, 1);
                          while (rows.length < min) rows.push(blank());
                          draw();
                          on?.(true);
                        }
                      },
                      "×"
                    )
                  )
            )
          )
        )
      )
    );
  };
  draw();
  const wrap = h(
    "div",
    box,
    h(
      "div.bar",
      fixed
        ? null
        : btn(
            T("Satır ekle", "Add a row"),
            () => {
              rows.push(blank());
              draw();
              on?.(true);
            },
            { sm: true }
          ),
      h(
        "span.mut",
        { style: "font-size:13.5px" },
        T("Excel'den kopyaladığın hücreleri yapıştırabilirsin.", "You can paste cells copied from a spreadsheet.")
      )
    )
  );
  wrap.redraw = draw;
  return wrap;
}
// ---- pointer layer over a chart
export function hover(fig, D) {
  const svg = fig.querySelector("svg"),
    H = D.hit;
  if (!svg || !H) return;
  const tip = h("div.tip", { hidden: true }),
    NS = "http://www.w3.org/2000/svg",
    line = document.createElementNS(NS, "line");
  line.setAttribute("stroke", "var(--g-axis)");
  line.setAttribute("visibility", "hidden");
  svg.append(line);
  fig.append(tip);
  const hide = () => {
    tip.hidden = true;
    line.setAttribute("visibility", "hidden");
  };
  svg.addEventListener("pointerleave", hide);
  svg.addEventListener("pointermove", (e) => {
    const b = svg.getBoundingClientRect(),
      k = D.w / b.width,
      x = (e.clientX - b.left) * k,
      y = (e.clientY - b.top) * (D.h / b.height);
    let rows = [];
    if (H.type === "pts") {
      const q = H.pts.map((p) => ({ p, d: Math.hypot(p.xy[0] - x, p.xy[1] - y) })).sort((a, c) => a.d - c.d)[0];
      if (!q || q.d > 26) return hide();
      rows = [h("b", q.p.p.name), h("div", `${q.p.p.e.toFixed(3)}, ${q.p.p.n.toFixed(3)}`)];
    } else {
      if (x < H.l - 4 || x > H.r + 4) return hide();
      const v = H.x0 + ((x - H.l) / (H.r - H.l)) * (H.x1 - H.x0);
      let at = null;
      for (const s of H.series) {
        let a = 0,
          c = s.pts.length - 1;
        while (c - a > 1) {
          const m = (a + c) >> 1;
          s.pts[m][0] <= v ? (a = m) : (c = m);
        }
        const p = Math.abs(s.pts[a][0] - v) < Math.abs((s.pts[c] || s.pts[a])[0] - v) ? s.pts[a] : s.pts[c];
        if (!p || !Number.isFinite(p[1])) continue;
        at ??= p[0];
        rows.push(
          h(
            "div",
            h("i", { style: `background:var(--g-${s.c})` }),
            s.name ? s.name + ": " : "",
            h("b", H.fy(p[1])),
            H.unit ? " " + H.unit : ""
          )
        );
      }
      if (at === null) return hide();
      rows.unshift(h("div.mut", H.fx(at)));
      line.setAttribute("x1", H.px(at));
      line.setAttribute("x2", H.px(at));
      line.setAttribute("y1", H.top);
      line.setAttribute("y2", H.bot);
      line.setAttribute("visibility", "visible");
    }
    clear(tip).append(...rows);
    tip.hidden = false;
    const f = fig.getBoundingClientRect(),
      tx = e.clientX - f.left + 14;
    tip.style.left = Math.min(tx, f.width - tip.offsetWidth - 4) + "px";
    tip.style.top = Math.max(0, e.clientY - f.top - tip.offsetHeight - 12) + "px";
  });
}
// ---- a report on the page with its downloads
let fontCache = null;
export const pdfFonts = async () =>
  (fontCache ||= Object.fromEntries(
    await Promise.all(
      Object.entries(PDF_FONTS).map(async ([k, f]) => [
        k,
        new Uint8Array(await (await fetch(asset("assets/fonts/" + f))).arrayBuffer())
      ])
    )
  ));
export const fileBase = (R) =>
  T(R.title)
    .normalize("NFC")
    .replace(/[:/\\→]+/g, "-")
    .replace(/\s+/g, "_")
    .replace(/_-_|-_/g, "-")
    .replace(/-+$/, "");
export const reportFiles = async (R) => [
  new File([await pdfFile(R, ui.lang, await pdfFonts())], fileBase(R) + ".pdf", { type: "application/pdf" }),
  new File([await xlsxFile(R, ui.lang)], fileBase(R) + ".xlsx", {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  })
];
export async function download(R, kind) {
  try {
    if (kind === "pdf") saveFile(fileBase(R) + ".pdf", await pdfFile(R, ui.lang, await pdfFonts()), "application/pdf");
    else if (kind === "xlsx")
      saveFile(
        fileBase(R) + ".xlsx",
        await xlsxFile(R, ui.lang),
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      );
    else saveFile(fileBase(R) + ".html", htmlFile(R, ui.lang), "text/html");
  } catch (e) {
    toast({ tr: "Dosya hazırlanamadı: " + e.message, en: "The file could not be made: " + e.message });
  }
}
export function reportView(R, o = {}) {
  const L = ui.lang,
    box = h(
      "section.panel.rep",
      h(
        "div.row",
        { style: "justify-content:space-between" },
        h("h2", { style: "margin:0" }, tr(R.title, L)),
        o.bare
          ? null
          : h(
              "div.out",
              { style: "padding:0" },
              btn("PDF", () => download(R, "pdf"), { sm: true, go: true }),
              btn("Excel", () => download(R, "xlsx"), { sm: true }),
              btn("HTML", () => download(R, "html"), { sm: true }),
              o.keep === false
                ? null
                : btn(
                    T("Raporlara ekle", "Add to reports"),
                    (e) => {
                      if (!S.reports.includes(R)) S.reports.push(R);
                      e.target.disabled = true;
                      toast({ tr: "Rapor eklendi.", en: "Report added." });
                      emit("reports");
                    },
                    { sm: true, off: S.reports.includes(R) }
                  )
            )
      ),
      h("p.mut", { style: "margin:2px 0 6px;font-family:var(--sans);font-size:15px" }, tr(R.subtitle, L)),
      R.meta.filter(Boolean).length
        ? h(
            "dl.kv",
            R.meta
              .filter(Boolean)
              .map((m) =>
                h("div", h("dt", tr(m[0], L)), h("dd", valueText(m[1], L), m[2] ? h("small", tr(m[2], L)) : null))
              )
          )
        : null
    ),
    body = h("div", { html: bodyHtml(R, L) });
  box.append(...body.childNodes);
  const F = figsOf(R);
  box.querySelectorAll("figure.fig").forEach((f, i) => {
    const D = F[i] && drawOf(F[i], L);
    if (!D) return;
    hover(f, D);
    if (D.hit?.type === "x" && D.hit.series.some((s) => s.pts.length > 3))
      f.append(
        btn(
          "CSV",
          () => {
            const Q = D.hit.series,
              X = [...new Set(Q.flatMap((s) => s.pts.map((p) => p[0])))].sort((a, b) => a - b),
              M = Q.map((s) => new Map(s.pts.map((p) => [p[0], p[1]])));
            saveFile(
              fileBase(R) + `_${i + 1}.csv`,
              toCsv([
                [D.hit.time ? T("GPS zamanı", "GPS time") : "x", ...Q.map((s, k) => s.name || "y" + (k || ""))],
                ...X.map((x) => [D.hit.time ? fmtGps(x) : x, ...M.map((m) => m.get(x) ?? "")])
              ]),
              "text/csv"
            );
          },
          { sm: true, quiet: true, title: T("Grafiğin verisi", "Data of the chart") }
        )
      );
  });
  return box;
}
// the outputs of a report as large buttons
reportView.bar = (R, o = {}) => {
  const one = (label, d, f, go) =>
    h(`button.outb${go ? ".go" : ""}`, { type: "button", onclick: f }, h("b", label), h("span", d));
  return h(
    "div.outs",
    one("PDF", T("yazdırılır, sayfalı rapor", "a report in pages, for printing"), () => download(R, "pdf"), true),
    one("Excel", T("bütün sayılar ve grafikler", "all numbers and charts"), () => download(R, "xlsx")),
    one("HTML", T("tek dosyalık web sayfası", "a web page in one file"), () => download(R, "html")),
    o.mail
      ? one(T("E-postayla gönder", "Send by e-mail"), T("PDF ve Excel birlikte", "PDF and Excel together"), o.mail)
      : null
  );
};
const valueText = (c, L) => {
  if (c && typeof c === "object" && "v" in c && typeof c.v === "number")
    return Number.isFinite(c.v) ? (c.d === undefined ? String(c.v) : c.v.toFixed(c.d)) + (c.u ? " " + c.u : "") : "–";
  return tr(c && typeof c === "object" && "v" in c ? c.v : c, L);
};
// ---- long computation with a progress bar
export function job(host, label, f) {
  const bar = h("i"),
    txt = h("span.mut", T(label)),
    box = h(
      "div",
      { role: "status" },
      h("div.prog", bar),
      h(
        "div.row",
        { style: "justify-content:space-between" },
        txt,
        btn(
          T("Durdur", "Stop"),
          () => {
            stopWork();
            S.files = [];
            emit("files");
          },
          { sm: true, quiet: true }
        )
      )
    );
  clear(host).append(box);
  const t0 = performance.now();
  return f((p) => {
    bar.style.width = Math.max(2, p * 100).toFixed(1) + "%";
    txt.textContent = `${T(label)} %${(p * 100).toFixed(0)}`;
  }).then(
    (r) => {
      clear(host);
      return { r, s: (performance.now() - t0) / 1000 };
    },
    (e) => {
      clear(host).append(errNote(e));
      throw e;
    }
  );
}
export const hms = (t) => fmtGps(t).slice(11, 19),
  dayOf = (t) => fmtGps(t).slice(0, 10),
  geoOf = (x) => ecef2geo(...x);
export const fromHms = (base, s) => {
  const m = String(s)
    .trim()
    .match(/^(\d{1,2})[:.](\d{1,2})(?:[:.](\d{1,2}))?$/);
  return m ? Math.floor(base / 86400) * 86400 + +m[1] * 3600 + +m[2] * 60 + +(m[3] || 0) : NaN;
};
export { toText };
