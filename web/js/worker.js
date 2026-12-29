// Geodazi — background worker: holds the opened files and does the heavy processing, so the page stays smooth.
import { openFile, KIND } from "./core/files.js";
import { ecef2geo, enuMat, ecef2enu, tm3, utm, covEnu } from "./core/geo.js";
import { Broadcast, Precise, Antennas, unpackAntennas, Erp } from "./core/eph.js";
import { mergeNav, mergeObs, sliceObs, writeObs, glonassK } from "./core/rinex.js";
import { Geoid96 } from "./core/models.js";
import { runPpp } from "./core/ppp.js";
import { runRelative, confirmFixed } from "./core/rel.js";
import { quality } from "./core/quality.js";
import { epochLS, seriesLS } from "./core/epochls.js";
import { Picker } from "./core/signals.js";
import { solveCode } from "./core/spp.js";
import { pwvSeries, metAt } from "./core/tropo.js";
import { phoneReport } from "./core/gnsslogger.js";
import { zip, gzip, toBytes } from "./core/bytes.js";
import { M, fail } from "./core/msg.js";
import { cutObs, cutSp3, cutMet, cutNav, summary, sscAt, nearSsc } from "./core/reduce.js";
import { sideData } from "./core/sides.js";
import { residualStats } from "./core/ppp-pages.js";
import { R2D } from "./core/const.js";
const S = new Map();
let seq = 0,
  ant = null,
  geoid = null;
const BASE = new URL("../data/", import.meta.url),
  load = async (f) => (await fetch(new URL(f, BASE))).json(),
  aux = async () => {
    ant ||= new Antennas(unpackAntennas(await load("antennas.json")));
    geoid ||= new Geoid96(await load("egm96.json"));
  };
const view = (it) => {
  const o = { id: it.id, name: it.name, kind: it.kind, label: KIND[it.kind], info: it.info, size: it.size };
  if (it.kind === "obs") {
    const d = it.data,
      h = d.hdr;
    Object.assign(o, {
      t0: d.ep[0].t,
      t1: d.ep[d.ep.length - 1].t,
      n: d.ep.length,
      dt: h.interval,
      marker: h.marker || "",
      ant: (h.antType || "").trimEnd(),
      dHEN: h.dHEN,
      rec: h.recType || "",
      types: d.types,
      pos: h.pos,
      phone: d.stat ? phoneReport(d) : null,
      isPhone: !!h.phone
    });
  }
  if (it.kind === "sp3")
    Object.assign(o, {
      t0: it.data.t[0],
      t1: it.data.t[it.data.t.length - 1],
      dt: it.data.t[1] - it.data.t[0],
      frame: it.data.frame,
      agency: it.data.agency,
      sys: [...new Set(it.data.sats.map ? it.data.sats.map((s) => s[0]) : [...it.data.sats].map((s) => s[0]))].join("")
    });
  if (it.kind === "clk") o.dt = it.data.interval;
  if (it.kind === "nav") {
    const T = Object.values(it.data.eph)
      .flat()
      .map((e) => e.toe)
      .filter(Number.isFinite)
      .sort((a, b) => a - b);
    if (T.length) Object.assign(o, { t0: T[Math.floor(T.length * 0.02)], t1: T[Math.floor(T.length * 0.98)] });
  }
  if (it.kind === "ssc")
    Object.assign(o, { frame: it.data.frame, epoch: it.data.epoch, n: Object.keys(it.data.st).length });
  if (it.kind === "met") Object.assign(o, { t0: it.data.ep[0]?.t, t1: it.data.ep[it.data.ep.length - 1]?.t });
  if (it.kind === "result" || it.kind === "tro") o.data = it.kind === "result" ? it.data : { n: it.data.ep.length };
  if (it.kind === "table" || it.kind === "text") o.data = it.data;
  return o;
};
const all = (k) => [...S.values()].filter((i) => i.kind === k).map((i) => i.data),
  get = (id, k) => {
    const i = S.get(id);
    if (!i || (k && i.kind !== k)) fail("Dosya artık listede değil.", "The file is no longer in the list.");
    return i.data;
  };
const nav = () => {
  const L = all("nav");
  for (const o of all("obs")) if (o.eph && Object.keys(o.eph).length) L.push({ eph: o.eph, iono: {}, leap: 0 });
  return L.length ? mergeNav(L) : null;
};
function orbits(t0, t1, want = "auto") {
  const sp = all("sp3").filter((s) => s.t[s.t.length - 1] >= t0 - 900 && s.t[0] <= t1 + 900),
    ck = all("clk").filter((c) => Object.values(c.sat).some((x) => x.t[x.t.length - 1] >= t0 && x.t[0] <= t1)),
    n = nav();
  if (want !== "brdc" && sp.length) return { eph: new Precise(sp, ck), nav: n, kind: "sp3" };
  if (n && Object.keys(n.eph).length && want !== "sp3") return { eph: new Broadcast(n), nav: n, kind: "brdc" };
  if (want === "sp3")
    fail(
      "Bu saatleri kapsayan hassas yörünge (SP3) yok. “Veri” bölümü gereken dosyaların adını ve adresini verir.",
      "No precise orbit (SP3) covers these hours. The “Data” section lists the files you need and where they are."
    );
  fail(
    "Bu saatler için yörünge dosyası yok. SP3 ya da navigasyon (BRDC) dosyası ekle.",
    "There is no orbit file for these hours. Add an SP3 or a navigation (BRDC) file."
  );
}
const context = (o, n) => {
  const m = all("met").filter((x) => x.ep.length && x.ep[0].t <= o.t1 && x.ep[x.ep.length - 1].t >= o.t0)[0] || null,
    e = all("erp").flat(),
    b = all("blq")[0];
  return {
    antennas: antennas(),
    geoid,
    met: m,
    erp: e.length ? new Erp(e) : null,
    blq: b ? Object.values(b)[0] || null : null,
    iono: n?.iono
  };
};
// which loaded file does which job for the hours t0–t1, and what stands in when there is none
function roles(o, t0, t1, goal = "ppp") {
  const L = [...S.values()],
    names = (k, f) =>
      L.filter((i) => i.kind === k && f(i.data))
        .map((i) => i.name)
        .join(", "),
    sp = names("sp3", (s) => s.t[s.t.length - 1] >= t0 - 900 && s.t[0] <= t1 + 900),
    spd = all("sp3").find((s) => s.t[s.t.length - 1] >= t0 - 900 && s.t[0] <= t1 + 900),
    ck = names("clk", (c) => Object.values(c.sat).some((x) => x.t[x.t.length - 1] >= t0 && x.t[0] <= t1)),
    nv = names("nav", (n) =>
      Object.values(n.eph).some((e) => e.some((q) => Math.abs(q.toe - t0) < 14400 || (q.toe >= t0 && q.toe <= t1)))
    ),
    mt = names("met", (m) => m.ep.length && m.ep[0].t <= t1 && m.ep[m.ep.length - 1].t >= t0),
    er = names("erp", () => true),
    bq = names("blq", () => true),
    nm = (o?.hdr.antType || "").trimEnd(),
    cal = nm && !!antennas()?.receiver(nm),
    ppp = goal === "ppp",
    R = [];
  const add = (k, t, src, ok, why, need = false) => R.push({ k, t, src, ok, why, need });
  add(
    "sp3",
    M("Uydu yörüngesi (SP3)", "Satellite orbits (SP3)"),
    sp || (nv ? M(`${nv} (yayın yörüngesi)`, `${nv} (broadcast)`) : M("yok", "none")),
    sp ? "file" : nv && !ppp ? "file" : "miss",
    M(
      "Uydunun her andaki yeri, 2–3 cm doğrulukla. Alıcı kendini uydulara göre bulur; yörünge yoksa hesap yapılamaz.",
      "Where each satellite was, to 2–3 cm. The receiver finds itself relative to the satellites; without orbits nothing can be computed."
    ),
    ppp || !nv
  );
  if (ppp)
    add(
      "clk",
      M("Uydu saatleri (CLK)", "Satellite clocks (CLK)"),
      ck ||
        (sp
          ? M(
              `SP3 içindeki ${Math.round((spd.t[1] - spd.t[0]) / 60)} dakikalık saatler`,
              `the ${Math.round((spd.t[1] - spd.t[0]) / 60)}-minute clocks inside the SP3`
            )
          : M("yok", "none")),
      ck ? "file" : sp ? (t1 - t0 > 21600 ? "model" : "weak") : "miss",
      M(
        "Uydu saatinin 1 nanosaniye hatası 30 cm uzaklık hatasıdır. 6 saatten kısa ölçüde 30 saniyelik CLK dosyası gerekir.",
        "One nanosecond of satellite clock is 30 cm of range. Sessions under 6 hours need the 30-second CLK file."
      )
    );
  else
    add(
      "clk",
      M("Uydu ve alıcı saatleri", "Satellite and receiver clocks"),
      M("çift farkta düşer", "cancel in the double difference"),
      "model",
      M(
        "İki alıcı aynı uyduyu ölçtüğü için uydu saati, iki uydu ölçüldüğü için alıcı saati yok olur.",
        "Two receivers on one satellite remove its clock, two satellites remove the receiver clocks."
      )
    );
  add(
    "trop",
    M("Troposfer", "Troposphere"),
    ppp
      ? mt
        ? M(
            `Kuru kısım ${mt} basıncından, ıslak kısım ölçüden kestirilir`,
            `Dry part from the pressure in ${mt}, wet part estimated from the data`
          )
        : M(
            "Kuru kısım GPT2 modelinden, ıslak kısım ölçüden kestirilir",
            "Dry part from the GPT2 model, wet part estimated from the data"
          )
      : M(
          "Kısa bazda ortak olduğu için düşer; kalanı Saastamoinen modeliyle",
          "Common on a short baseline and cancels; the rest from the Saastamoinen model"
        ),
    mt && ppp ? "file" : "model",
    M(
      "Hava sinyali başucunda yaklaşık 2.3 m, ufka yakın 20 m geciktirir. Dosya gerekmez; hava ölçüsü (MET) varsa su buharı da hesaplanır.",
      "Air delays the signal by about 2.3 m at the zenith and 20 m near the horizon. No file is needed; with weather data (MET) the water vapour comes out too."
    )
  );
  add(
    "iono",
    M("İyonosfer", "Ionosphere"),
    ppp
      ? M("İki frekansın birleşimiyle giderilir", "Removed by combining two frequencies")
      : M("Kısa bazda düşer", "Cancels on a short baseline"),
    "model",
    M(
      "Üst atmosferdeki serbest elektronlar sinyali 1–50 m geciktirir. Gecikme frekansa bağlı olduğundan iki frekans onu ölçer.",
      "Free electrons high up delay the signal by 1–50 m. The delay depends on frequency, so two frequencies measure it."
    )
  );
  add(
    "ant",
    M("Anten faz merkezi", "Antenna phase centre"),
    cal
      ? M(`${nm.replace(/\s+/g, " ")}, IGS20 listesinden`, `${nm.replace(/\s+/g, " ")}, from the IGS20 list`)
      : nm
        ? M(`${nm.replace(/\s+/g, " ")} listede yok`, `${nm.replace(/\s+/g, " ")} is not in the list`)
        : M("anten adı yazılmamış", "no antenna name given"),
    cal ? "model" : "weak",
    M(
      "Sinyal antenin gövdesinde değil, yöne göre değişen bir noktada ölçülür. Düzeltilmezse yükseklik desimetrelerce kayar.",
      "The signal is received at a point that moves with direction, not at the housing. Uncorrected, the height is off by decimetres."
    )
  );
  add(
    "tide",
    M("Gelgit ve Dünya dönmesi", "Tides and Earth rotation"),
    M(
      `Katı yer gelgiti program içinde${er ? ", kutup hareketi " + er : ""}${bq ? ", okyanus yüklemesi " + bq : ""}`,
      `Solid Earth tide built in${er ? ", polar motion " + er : ""}${bq ? ", ocean loading " + bq : ""}`
    ),
    "model",
    M(
      "Ay ve Güneş yer kabuğunu günde iki kez 30–40 cm yükseltip alçaltır.",
      "Moon and Sun lift and lower the crust by 30–40 cm twice a day."
    )
  );
  return R;
}
const antennas = () => {
  const u = all("antex");
  return u.length ? new Antennas(u[0]) : ant;
};
const cut = (o, a) =>
  sliceObs(o, { from: a.from ?? -Infinity, to: a.to ?? Infinity, step: a.step || 0, sys: a.sys || null });
const place = (x) => {
  const g = ecef2geo(...x),
    z = tm3(g.lat, g.lon),
    u = utm(g.lat, g.lon),
    N = geoid.N(g.lat * R2D, g.lon * R2D);
  return { geo: g, tm: z, utm: u, N, H: g.h - N };
};
const medStep = (S) => {
  const d = S.slice(1)
    .map((s, i) => s.t - S[i].t)
    .sort((a, b) => a - b);
  return d.length ? d[d.length >> 1] : 0;
};
const thin = (L, n) => {
  if (L.length <= n) return L;
  const k = L.length / n,
    o = [];
  for (let i = 0; i < n; i++) o.push(L[Math.floor(i * k)]);
  o[n - 1] = L[L.length - 1];
  return o;
};
const API = {
  async add({ files }, tick) {
    await aux();
    const out = [];
    for (let i = 0; i < files.length; i++) {
      tick(i / files.length, files[i].name);
      try {
        for (const f of await openFile(files[i].name, new Uint8Array(files[i].buf))) {
          const dup = [...S.values()].find((x) => x.name === f.name && x.kind === f.kind);
          if (dup) S.delete(dup.id);
          const it = { id: ++seq, size: files[i].buf.byteLength, ...f };
          if (it.kind === "unknown") {
            out.push(view(it));
            continue;
          }
          S.set(it.id, it);
          out.push(view(it));
        }
      } catch (e) {
        out.push({
          id: 0,
          name: files[i].name,
          kind: "unknown",
          label: KIND.unknown,
          info: e.msg || M("Okunamadı: " + e.message, "Could not be read: " + e.message)
        });
      }
    }
    return out;
  },
  list: () => [...S.values()].map(view),
  remove: ({ id }) => {
    S.delete(id);
    return true;
  },
  clear: () => {
    S.clear();
    return true;
  },
  station: ({ id, ant: a, dHEN, marker }) => {
    const h = get(id, "obs").hdr;
    if (a !== undefined) h.antType = a;
    if (dHEN) h.dHEN = dHEN;
    if (marker !== undefined) h.marker = marker;
    return view(S.get(id));
  },
  async antennas({ q }) {
    await aux();
    const A = antennas(),
      k = q.toUpperCase().replace(/\s+/g, "");
    return Object.keys(A.rec || {})
      .filter((n) => n.replace(/\s+/g, "").includes(k))
      .slice(0, 40);
  },
  quality: ({ id }) => {
    const o = get(id, "obs"),
      n = nav();
    let e = null;
    try {
      e = orbits(o.ep[0].t, o.ep[o.ep.length - 1].t).eph;
    } catch {
      /* no orbits: no sky plot */
    }
    const q = quality(o, e, { iono: n?.iono });
    return { ...q, place: q.pos ? place(q.pos) : null };
  },
  // what the project needs, before anything is computed
  async needs({ obs, base, goal, from, to }) {
    await aux();
    const o = get(obs, "obs"),
      t0 = from ?? o.ep[0].t,
      t1 = to ?? o.ep[o.ep.length - 1].t;
    return { t0, t1, base: base ? S.get(base)?.name : null, file: S.get(obs).name, roles: roles(o, t0, t1, goal) };
  },
  async ppp(a, tick) {
    await aux();
    const o = cut(get(a.obs, "obs"), a);
    if (!o.ep.length) fail("Seçtiğin saatlerde epok yok.", "There are no epochs in the hours you chose.");
    const t0 = o.ep[0].t,
      t1 = o.ep[o.ep.length - 1].t,
      { eph, nav: n } = orbits(t0, t1, "sp3"),
      ctx = context({ t0, t1 }, n);
    if (n) ctx.slot = glonassK(o.hdr, n);
    const opt = {
        sys: a.sys || "GRE",
        mask: a.mask ?? 7.5,
        mode: a.mode || "static",
        tides: a.tides !== false,
        pcv: a.pcv !== false,
        gradients: a.gradients !== false
      },
      K = a.parts > 1 && opt.mode === "static" ? a.parts : 0,
      r = runPpp(o, eph, ctx, opt, (p) => tick(K ? p * 0.55 : p));
    const g = r.geo,
      R = enuMat(g.lat, g.lon),
      met = ctx.met;
    const ser = r.series.map((s) => ({
      t: s.t,
      enu: ecef2enu(
        R,
        s.x.map((v, i) => v - r.x[i])
      ),
      s: [0, 4, 8].map((i) => Math.sqrt(Math.max(0, covEnu(R, s.Q)[i])) * r.scale),
      n: s.n,
      pdop: s.pdop,
      ztd: s.zhd + s.zwd,
      zhd: s.zhd,
      zwd: s.zwd,
      szwd: s.szwd,
      gn: s.gn,
      ge: s.ge,
      clk: s.clk
    }));
    const by = {};
    for (const q of r.resid) {
      const b = (by[q[1]] ||= { n: 0, l: 0, p: 0, np: 0 });
      b.n++;
      b.l += q[4] ** 2;
      if (Number.isFinite(q[5])) {
        b.np++;
        b.p += q[5] ** 2;
      }
    }
    // the same hours again in equal parts, each from scratch: an honest test of the precision
    const parts = [];
    for (let k = 0; k < K; k++) {
      const p0 = t0 + ((t1 - t0) * k) / K,
        p1 = t0 + ((t1 - t0) * (k + 1)) / K;
      try {
        const q = runPpp(sliceObs(o, { from: p0, to: p1 }), eph, ctx, opt, (p) => tick(0.55 + (0.45 * (k + p)) / K));
        if (q.t1 - q.t0 > (p1 - p0) * 0.4)
          parts.push({
            t0: q.t0,
            t1: q.t1,
            n: q.series.length,
            enu: ecef2enu(
              R,
              q.x.map((v, i) => v - r.x[i])
            )
          });
      } catch {
        /* a part without enough data is left out */
      }
    }
    const mid = parts.map((p) => p.n).sort((x, y) => x - y)[parts.length >> 1];
    for (const p of parts) p.full = p.n > 0.6 * mid;
    const pw = met
      ? pwvSeries(
          r.series
            .filter((_, i) => i % Math.max(1, Math.floor(r.series.length / 288)) === 0)
            .map((s) => ({ t: s.t, ztd: s.zhd + s.zwd, s: s.szwd })),
          met,
          { lat: g.lat, h: g.h, N: geoid.N(g.lat * R2D, g.lon * R2D), sensorH: met.hdr?.sensorH }
        )
      : null;
    return {
      kind: "ppp",
      marker: o.hdr.marker,
      file: S.get(a.obs).name,
      rec: o.hdr.recType,
      ant: o.hdr.antType,
      dHEN: o.hdr.dHEN,
      x: r.x,
      Qenu: Array.from(r.Qenu),
      Q: Array.from(r.Q),
      place: place(r.x),
      frame: r.frame,
      orbit: r.orbit,
      clkSrc: r.clkSrc,
      clkDt: r.clkDt,
      t0: r.t0,
      t1: r.t1,
      tMean: r.tMean,
      step: medStep(r.series),
      counts: r.counts,
      rms: r.rms,
      m0: r.m0,
      pairs: r.pairs,
      codes: r.codes,
      arcs: {
        n: r.counts.amb,
        slips: r.arcs.list.filter((a) => !a.drop && /LLI|GF|MW/.test(a.why)).length,
        short: r.arcs.short
      },
      series: thin(ser, 1500),
      resid: thin(r.resid, 9000),
      sats: Object.entries(by)
        .sort()
        .map(([s, b]) => ({
          sat: s,
          n: b.n,
          l: Math.sqrt(b.l / b.n),
          p: b.np ? Math.sqrt(b.p / b.np) : NaN,
          rej: r.rej[s] || 0
        })),
      log: r.log,
      stats: residualStats(r.resid, medStep(r.series)),
      parts,
      used: [
        {
          t: M("Gözlem", "Observations"),
          src: S.get(a.obs).name,
          why: M("Alıcının kaydettiği kod ve faz ölçüleri", "Code and phase recorded by the receiver")
        },
        ...roles(o, t0, t1, "ppp").map(({ t, src, why }) => ({ t, src, why }))
      ],
      slips: Object.entries(r.arcs.slips)
        .flatMap(([s, L]) => L.filter((q) => q.why !== "gap").map((q) => ({ s, ...q })))
        .sort((x, y) => x.t - y.t)
        .slice(0, 2000),
      antenna: r.antenna,
      trop: r.trop,
      opt: {
        sys: Object.keys(r.pairs).join(""),
        mask: r.opt.mask,
        tides: r.opt.tides,
        pcv: r.opt.pcv,
        mode: r.mode,
        erp: !!ctx.erp,
        blq: !!ctx.blq,
        met: !!met
      },
      pwv: pw,
      tro: troCompare(ser)
    };
  },
  async rel(a, tick) {
    await aux();
    const ro = get(a.rover, "obs"),
      ba = get(a.base, "obs"),
      rv = cut(ro, a),
      t0 = rv.ep[0]?.t,
      t1 = rv.ep[rv.ep.length - 1]?.t;
    if (!rv.ep.length) fail("Seçtiğin saatlerde epok yok.", "There are no epochs in the hours you chose.");
    const bs = sliceObs(ba, { from: t0 - 120, to: t1 + 120 });
    if (!bs.ep.length)
      fail("Baz dosyası gezicinin saatlerini kapsamıyor.", "The base file does not cover the hours of the rover.");
    const { eph, nav: n, kind } = orbits(t0, t1, a.orbit || "auto");
    let bx = a.baseX;
    if (!bx) {
      const r = API.code({ obs: a.base });
      bx = r.x;
    }
    const ctx = { iono: n?.iono, slot: n ? glonassK(ro.hdr, n) : undefined };
    const phone = !!(ro.hdr.phone || ba.hdr.phone || a.phone),
      L = 0;
    const r = runRelative(
      rv,
      bs,
      bx,
      eph,
      ctx,
      {
        mode: a.mode || "static",
        mask: a.mask ?? (phone ? 12 : 10),
        ar: a.ar ?? (phone ? "off" : undefined),
        phone,
        antennas: a.pcv === false ? null : antennas(),
        ...(a.sys ? { sys: a.sys } : {}),
        ...(a.dynamics !== undefined ? { dynamics: a.dynamics } : {})
      },
      (p) => tick(p)
    );
    let agree = null;
    if ((a.mode || "static") === "kinematic" && !phone && r.fixRate > 0) {
      /* second, independent pass without Doppler and movement model: fixed positions that disagree are not reported as fixed */ agree =
        confirmFixed(
          r,
          runRelative(rv, bs, bx, eph, ctx, {
            mode: "kinematic",
            mask: a.mask ?? 10,
            phone,
            doppler: false,
            dynamics: false,
            antennas: a.pcv === false ? null : antennas(),
            ...(a.sys ? { sys: a.sys } : {})
          })
        );
    }
    const F = r.final,
      x = F ? F.x : r.series[r.series.length - 1].x,
      g = ecef2geo(...x),
      R = enuMat(g.lat, g.lon),
      ref = F ? F.x : r.series[0].x;
    const ser = r.series.map((s) => ({
        t: s.t,
        enu: ecef2enu(
          R,
          s.x.map((v, i) => v - ref[i])
        ),
        s: [0, 4, 8].map((i) => Math.sqrt(Math.max(0, s.Qenu[i]))),
        q: s.q,
        n: s.n,
        ratio: s.ratio,
        age: s.age,
        v: s.v
      })),
      bg = ecef2geo(...bx),
      d = x.map((v, i) => v - bx[i]);
    return {
      kind: "rel",
      mode: r.mode,
      phone,
      rover: ro.hdr.marker || S.get(a.rover).name,
      base: ba.hdr.marker || S.get(a.base).name,
      files: [S.get(a.rover).name, S.get(a.base).name],
      recs: [ro.hdr.recType, ba.hdr.recType],
      ants: [ro.hdr.antType, ba.hdr.antType],
      hgt: [ro.hdr.dHEN[0], ba.hdr.dHEN[0]],
      baseX: bx,
      baseGiven: !!a.baseX,
      x,
      d,
      len: Math.hypot(...d),
      enu: ecef2enu(enuMat(bg.lat, bg.lon), d),
      place: place(x),
      basePlace: place(bx),
      Q: F ? Array.from(F.Q) : null,
      Qenu: F ? Array.from(F.Qenu) : Array.from(r.series[r.series.length - 1].Qenu),
      fixed: F ? F.q === 1 : null,
      ratio: F ? F.ratio : null,
      fixRate: r.fixRate,
      agree,
      bands: r.bands,
      t0: r.t0,
      t1: r.t1,
      n: r.series.length,
      orbit: kind,
      track: thin(
        r.series.map((s) => {
          const q = ecef2geo(...s.x),
            z = tm3(q.lat, q.lon);
          return [s.t, z.e, z.n, q.h, s.q];
        }),
        4000
      ),
      series: thin(ser, 2500),
      stat: r.stat
    };
  },
  code({ obs, sys, mask, from, to }) {
    const o = cut(get(obs, "obs"), { from, to }),
      t0 = o.ep[0].t,
      t1 = o.ep[o.ep.length - 1].t,
      { eph, nav: n, kind } = orbits(t0, t1),
      pk = new Picker(o.types, n ? glonassK(o.hdr, n) : o.hdr.slot),
      step = Math.max(1, Math.floor(o.ep.length / 600)),
      L = [];
    for (let i = 0; i < o.ep.length; i += step) {
      const r = solveCode(o.ep[i], pk, eph, {
        sys,
        mask: mask ?? 10,
        iono: n?.iono,
        phone: o.hdr.phone,
        nodeOnly: kind === "sp3" && eph.clkDt > 301
      });
      if (r && r.dop && r.dop.pdop < 8 && r.df > 0) L.push(r);
    }
    if (!L.length)
      fail(
        "Kod ölçülerinden konum bulunamadı: yörünge dosyası bu saatleri kapsamıyor olabilir.",
        "No position from the code ranges: the orbit file may not cover these hours."
      );
    const med = [0, 1, 2].map((k) => L.map((r) => r.x[k]).sort((a, b) => a - b)[L.length >> 1]),
      G = L.filter((r) => Math.hypot(...r.x.map((v, i) => v - med[i])) < 30),
      x = [0, 1, 2].map((k) => G.reduce((s, r) => s + r.x[k], 0) / G.length),
      g = ecef2geo(...x),
      R = enuMat(g.lat, g.lon),
      E = G.map((r) =>
        ecef2enu(
          R,
          r.x.map((v, i) => v - x[i])
        )
      ),
      sd = [0, 1, 2].map((k) => Math.sqrt(E.reduce((s, e) => s + e[k] ** 2, 0) / Math.max(1, G.length - 1)));
    return {
      kind: "code",
      x,
      sd,
      n: G.length,
      place: place(x),
      series: E.map((e, i) => ({ t: G[i].t, enu: e, n: G[i].sats.length, pdop: G[i].dop.pdop })),
      orbit: kind,
      t0,
      t1
    };
  },
  async epochs(a) {
    await aux();
    const o = get(a.obs, "obs"),
      T = a.times,
      { eph, nav: n, kind } = orbits(Math.min(...T), Math.max(...T), a.orbit || "auto"),
      m = all("met").find((x) => metAt(x, T[0])),
      met = a.met || (m ? metAt(m, T[0]) : null);
    if (n) o.hdr.slot = glonassK(o.hdr, n);
    const opt = {
      sys: a.sys || "G",
      mask: a.mask ?? 10,
      trop: a.trop || "saas",
      weight: a.weight || "unit",
      met,
      iono: n?.iono,
      nav: n
    };
    if (a.series) {
      const slim = (L) => L.map((q) => (q.r ? { ...q, r: { ...q.r, N: Array.from(q.r.N), Q: Array.from(q.r.Q) } } : q));
      return {
        series: slim(seriesLS(o, T, eph, { ...opt, simple: !!a.simple })),
        other: slim(seriesLS(o, T, eph, { ...opt, simple: !a.simple })),
        iono: !!n?.iono,
        orbit: kind,
        met
      };
    }
    const r = epochLS(o, T, eph, { ...opt, mode: a.mode || "if", code: a.code || null, simple: !!a.simple });
    return { ...r, N: Array.from(r.N), Q: Array.from(r.Q), place: place(r.x), orbit: kind, met };
  },
  async rinex(a) {
    const o = cut(get(a.obs, "obs"), a);
    if (!o.ep.length) fail("Seçtiğin saatlerde epok yok.", "There are no epochs in the hours you chose.");
    const t = toBytes(writeObs(o));
    return { n: o.ep.length, bytes: a.gz ? await gzip(t) : t };
  },
  // ---- thinning to chosen epochs, one-click summaries and the evaluation of the side files
  thin(a) {
    const out = [],
      L = a.ids.map((i) => S.get(i)).filter(Boolean);
    for (const it of L) {
      const raw = it.raw || (it.kind === "obs" ? writeObs(it.data) : null);
      if (!raw) continue;
      const q = {
          times: a.times,
          from: a.from,
          to: a.to,
          step: a.step,
          sys: a.sys,
          side: a.side,
          win: it.kind === "nav" ? a.navWin : a.metWin,
          fix: true
        },
        f = { obs: cutObs, sp3: cutSp3, met: cutMet, nav: cutNav }[it.kind];
      if (!f) continue;
      const r = f(raw, q),
        nm = it.name
          .replace(/\.(gz|Z|crx)$/i, "")
          .replace(
            /(\.\w+)?$/,
            (x) =>
              (a.times ? `_${a.times.length}${a.lang === "en" ? "ep" : "epok"}` : "_kisa") +
              (it.kind === "obs" && !/\.(rnx|\d\do|obs)$/i.test(x) ? ".rnx" : x || ".rnx")
          );
      out.push({
        id: it.id,
        kind: it.kind,
        src: it.name,
        name: nm,
        bytes: toBytes(r.text),
        n: r.n,
        total: r.total,
        picks: r.picks || []
      });
    }
    if (!out.length)
      fail(
        "Seyreltilecek dosya yok. RINEX, SP3, MET ya da navigasyon dosyası ekle.",
        "There is no file to thin out. Add a RINEX, SP3, weather or navigation file."
      );
    return out;
  },
  async digest(a) {
    await aux();
    const pick = [...S.values()]
        .filter((q) => (a.ids ? a.ids.includes(q.id) : true))
        .map((q) => (q.kind === "obs" && !q.raw ? { ...q, raw: writeObs(q.data) } : q)),
      r = summary(pick, a);
    if (!r.files.length) fail("Özetlenecek dosya yok.", "There is nothing to summarise.");
    let side = null;
    if (a.eval !== false) {
      const t0 = Math.min(...a.times),
        t1 = Math.max(...a.times),
        of = (k) => pick.filter((q) => q.kind === k).map((q) => q.data),
        sp = of("sp3").filter((s) => s.t[s.t.length - 1] >= t0 - 900 && s.t[0] <= t1 + 900),
        ck = of("clk"),
        ob = a.obs ? get(a.obs, "obs") : of("obs")[0],
        x = r.itrf?.x || (ob?.hdr.pos && Math.hypot(...ob.hdr.pos) > 6e6 ? ob.hdr.pos : null) || a.x || null,
        g = x && ecef2geo(...x),
        nv = of("nav");
      side = sideData({
        obs: ob,
        precise: sp.length ? new Precise(sp, ck) : null,
        nav: nv.length ? mergeNav(nv) : null,
        met: of("met")[0],
        itrf: r.itrf,
        antennas: antennas(),
        times: a.times,
        sys: a.sys,
        x,
        N: g ? geoid.N(g.lat * R2D, g.lon * R2D) : 0
      });
    }
    return {
      files: r.files.map((f) => ({ name: f.name, bytes: toBytes(f.text), head: f.text.slice(0, 6000) })),
      info: r.info,
      itrf: r.itrf,
      side
    };
  },
  itrf({ id, x, t }) {
    for (const D of all("ssc")) {
      const k = id && D.st[id.slice(0, 4).toUpperCase()] ? id : x ? nearSsc(D, x)?.id : null;
      if (k) return { ...sscAt(D, k, t), title: D.title };
    }
    return null;
  },
  async zipped({ files }) {
    return zip(files.map((f) => ({ name: f.name, data: new Uint8Array(f.bytes) })));
  },
  merge({ ids }) {
    const L = ids.map((i) => get(i, "obs")),
      o = mergeObs(L),
      it = {
        id: ++seq,
        name: (o.hdr.marker || "birlesik") + "_birlesik.rnx",
        kind: "obs",
        data: o,
        info: M(`${o.ep.length} epok`, `${o.ep.length} epochs`),
        size: 0
      };
    S.set(it.id, it);
    return view(it);
  },
  async vapour({ lat, h }) {
    await aux();
    const T = all("tro")[0],
      m = all("met").find((x) => x.ep.length);
    if (!T || !m)
      fail(
        "Zenit gecikmesi (.tro) ve hava ölçüleri (MET) dosyası gerekli.",
        "A zenith delay (.tro) and a weather (MET) file are needed."
      );
    const k = Math.max(1, Math.floor(T.ep.length / 288)),
      g = (lat * Math.PI) / 180,
      L = pwvSeries(
        T.ep.filter((_, i) => i % k === 0),
        m,
        { lat: g, h, N: geoid.N(lat, 29), sensorH: m.hdr?.sensorH }
      );
    return { pwv: L };
  },
  metRain: () => {
    const m = all("met")[0];
    return m ? m.ep.filter((_, i) => i % Math.max(1, Math.floor(m.ep.length / 288)) === 0) : null;
  },
  rain: () => {
    const m = all("met").find((x) => x.ep.some((e) => Number.isFinite(e.RI)));
    return m ? { ep: m.ep.map((e) => ({ t: e.t, RI: e.RI })) } : null;
  }
};
function troCompare(ser) {
  const T = all("tro")[0];
  if (!T) return null;
  const E = T.ep,
    d = [];
  let j = 0;
  for (const s of ser) {
    while (j < E.length - 1 && Math.abs(E[j + 1].t - s.t) <= Math.abs(E[j].t - s.t)) j++;
    if (Math.abs(E[j].t - s.t) < 40) d.push([s.t, E[j].ztd, s.ztd - E[j].ztd]);
  }
  if (d.length < 5) return null;
  const m = d.reduce((q, x) => q + x[2], 0) / d.length;
  return {
    n: d.length,
    mean: m,
    sd: Math.sqrt(d.reduce((q, x) => q + (x[2] - m) ** 2, 0) / (d.length - 1)),
    rows: thin(d, 1500)
  };
}
const PORT = globalThis.geodaziPort || self;
PORT.onmessage = async ({ data }) => {
  const { id, cmd, args } = data;
  try {
    const r = await API[cmd](args || {}, (p, m) => PORT.postMessage({ id, p, m }));
    PORT.postMessage({ id, ok: true, r });
  } catch (e) {
    PORT.postMessage({
      id,
      ok: false,
      err: e.msg || M("Beklenmeyen hata: " + e.message, "Unexpected error: " + e.message),
      stack: String(e.stack || "").slice(0, 600)
    });
  }
};
