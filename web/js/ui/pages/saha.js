// Field: one chain of five steps. Measure a point, get its coordinate, set up the base on it, connect the machines, watch them.
import {
  h,
  T,
  S,
  st,
  panel,
  btn,
  link,
  field as fld,
  form,
  options,
  note,
  errNote,
  saveFile,
  toast,
  clear,
  load,
  asset
} from "../core.js";
import { M } from "../../core/msg.js";
import { mapPad, toTm } from "../map.js";
import { TYPE } from "../../core/link.js";
import { guide as lineGuide } from "../../core/live.js";
import { vectorOf, carry } from "../../core/fleet.js";
import { fmtGps } from "../../core/time.js";
import { ecef2geo, dms } from "../../core/geo.js";
import { gnssView, checkLines } from "../gnssview.js";
import { LIVE, pair, online, onNet, join, leave, rehearse, halt } from "../net.js";
import { RX, onRx, openSerial, openExample, recordBase, saveRaw, toProject, canSerial } from "../receiver.js";
import { newProject } from "./project.js";
import { codePoint } from "../codes.js";
const D = Math.PI / 180,
  te = new TextEncoder(),
  hm = (s) =>
    `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, "0")}:${String(Math.floor(s % 60)).padStart(2, "0")}`,
  mb = (b) => (b < 1e6 ? `${(b / 1024).toFixed(0)} KB` : `${(b / 1048576).toFixed(1)} MB`);
const STEPS = () => [
  ["saha", T("Ölç", "Measure")],
  ["nokta", T("Koordinat", "Coordinate")],
  ["sabit", T("Sabit istasyon", "Base")],
  ["gezici", T("Araçlar", "Machines")],
  ["live", T("Canlı izle", "Watch live")]
];
// what is already there: the line shows it with a tick
const have = () => ({
  saha: !!(RX.rec?.n || S.points.length),
  nokta: S.points.length > 0,
  sabit: [...LIVE.dev.values()].some((d) => d.role === "base"),
  gezici: [...LIVE.dev.values()].some((d) => d.sol),
  live: false
});
const line = (id) => {
  const H = have(),
    L = STEPS();
  return h(
    "ol.flow",
    { "aria-label": T("Saha adımları", "Steps in the field") },
    L.map(([k, t], i) =>
      h(
        `li${k === id ? ".now" : H[k] ? ".done" : ""}`,
        h(
          "button",
          { type: "button", "aria-current": k === id ? "step" : null, onclick: () => (location.hash = k) },
          h("i", k !== id && H[k] ? "✓" : String(i + 1)),
          h("span", t)
        )
      )
    )
  );
};
const stage = (title, why, ...body) =>
  h("section.panel.stage", h("h1", title), why ? h("p.why", why) : null, h("div.body", body));
const next = (id) => {
  const L = STEPS(),
    i = L.findIndex((q) => q[0] === id);
  return h(
    "div.steps",
    i ? btn(T("‹ Geri", "‹ Back"), () => (location.hash = L[i - 1][0])) : h("span"),
    L[i + 1]
      ? btn(T(`Devam: ${L[i + 1][1]}`, `Next: ${L[i + 1][1]}`), () => (location.hash = L[i + 1][0]), { go: true })
      : h("span")
  );
};
const steps = (L) =>
  h(
    "ol.txt.big-ol",
    L.map((t) => h("li", t))
  );
// redraw while this page is open; the listener leaves with the page
const alive = (el, on) => {
  const off = on(() => (el.isConnected ? el.tick?.() : off()));
};
// ---- the closed network, in one line; its code and address open on demand
export function netPanel(redraw, o = {}) {
  const box = h("section.panel.net"),
    draw = () => {
      const on = online(),
        L = LIVE.link?.stat;
      clear(box).append(
        ...[
          h(
            "div.net-row",
            h("i.dot." + (on ? "ok" : pair.valid ? "warn" : "none")),
            h(
              "div",
              h("b", T("Kapalı ağ", "Closed network")),
              h(
                "span",
                LIVE.demo
                  ? T(
                      "prova: gerçek uydular, hareketi hesaplanan araçlar",
                      "rehearsal: real satellites, machines moved by calculation"
                    )
                  : on
                    ? T(`bağlı, ${LIVE.dev.size} cihaz`, `connected, ${LIVE.dev.size} devices`)
                    : pair.valid
                      ? T("kod hazır, bağlı değil", "code ready, not connected")
                      : T("henüz kodu yok", "no code yet")
              )
            ),
            on
              ? btn(T("Bağlantıyı kes", "Disconnect"), leave, { sm: true })
              : h(
                  "div.row",
                  btn(T("Bağlan", "Connect"), join, { sm: true, go: pair.valid, off: !pair.valid }),
                  btn(LIVE.wait ? T("Hazırlanıyor…", "Preparing…") : T("Prova et", "Rehearse"), rehearse, {
                    sm: true,
                    go: !pair.valid,
                    off: LIVE.wait
                  })
                )
          ),
          LIVE.err ? errNote(LIVE.err) : null,
          h(
            "details",
            { open: o.open && !on },
            h("summary", T("Ağın kodu ve köprü adresi", "Code of the network and address of the relay")),
            h(
              "p.txt",
              T(
                "Bir kez kod üret, bütün cihazlara yaz. Kod ağdan hiç geçmez; her paket ondan türetilen anahtarla şifrelenir ve imzalanır (AES-256-GCM). Kodu bilmeyen dinleyemez, araya veri sokamaz.",
                "Create a code once and enter it on every device. The code itself never travels; every packet is encrypted and signed with a key derived from it (AES-256-GCM). Without the code nobody can listen or inject data."
              )
            ),
            form(
              fld({
                wide: true,
                label: T("Ağın kodu (25 karakter)", "Code of the network (25 characters)"),
                value: pair.code,
                ph: "ABCDE-FGHJK-MNPQR-STVWX-YZ234",
                on: (v) => {
                  pair.code = v.trim();
                  draw();
                }
              }),
              fld({
                wide: true,
                label: T("Köprü adresi", "Address of the relay"),
                value: pair.url,
                on: (v) => (pair.url = v.trim()),
                help: T(
                  "Köprüyü Geodazi'nin bilgisayardaki yardımcısı açacak; yardımcı henüz yayımlanmadı. Kendi köprün varsa adresini yaz.",
                  "The relay will come with the helper of Geodazi for the computer, which is not published yet. If you run a relay of your own, enter its address."
                )
              })
            ),
            h(
              "div.bar",
              btn(
                T("Yeni kod üret", "Create a new code"),
                () => {
                  pair.fresh();
                  leave();
                  draw();
                },
                { sm: true }
              ),
              pair.valid
                ? btn(
                    T("Kodu kopyala", "Copy the code"),
                    () =>
                      navigator.clipboard?.writeText(pair.code).then(
                        () =>
                          toast({
                            tr: "Kopyalandı. Yalnız kendi cihazlarına yaz.",
                            en: "Copied. Enter it only on your own devices."
                          }),
                        () => {}
                      ),
                    { sm: true }
                  )
                : null
            ),
            L
              ? h(
                  "p.mut",
                  { style: "font-size:14px;margin-top:10px" },
                  T(
                    `Kabul edilen paket ${L.ok}. Reddedilen: yabancı ${L.foreign}, sahte ${L.forged}, tekrar ${L.replay}, gecikmiş ${L.late}.`,
                    `Accepted packets ${L.ok}. Rejected: foreign ${L.foreign}, forged ${L.forged}, replayed ${L.replay}, late ${L.late}.`
                  )
                )
              : null
          )
        ].filter(Boolean)
      );
    };
  draw();
  const off = onNet((k) => {
    if (!box.isConnected) return off();
    if (k !== "state") return;
    draw();
    redraw?.();
  });
  return box;
}
// ---- 1 measure
const phoneShot = () => {
  // the real screen of the app, running on the example day; where a frame inside the page is not allowed a link remains
  const f = h("iframe", {
      src: asset("phone.html"),
      title: T("Telefon uygulaması, prova", "Phone app, rehearsal"),
      loading: "lazy"
    }),
    box = h("div.phone-shot", f);
  setTimeout(() => {
    let ok = false;
    try {
      ok = !!f.contentDocument?.querySelector("#app")?.childNodes.length;
    } catch {
      ok = false;
    }
    if (!ok && box.isConnected) {
      box.classList.add("no");
      clear(box).append(link(T("Telefon ekranını aç", "Open the phone screen"), "phone.html", { btn: true }));
    }
  }, 6000);
  return box;
};
function recorder(redraw) {
  const view = gnssView({ id: "gv1" }),
    kv = h("dl.kv"),
    ck = h("div"),
    box = h(
      "div",
      h(
        "div.row",
        { style: "justify-content:space-between;margin:4px 0 14px" },
        h("div", h("div.clock", "0:00:00"), h("span.mut", RX.name || T("adsız nokta", "unnamed point"))),
        h(
          "div.bar",
          { style: "margin:0" },
          RX.on ? btn(T("Bitir", "Finish"), () => RX.stop?.()) : null,
          btn(T("Koordinatını hesapla", "Compute its coordinate"), () => toProject(newProject), { go: true }),
          btn(T("Dosyayı indir", "Download the file"), saveRaw, { sm: true })
        )
      ),
      kv,
      ck,
      h("div", { style: "height:18px" }),
      view
    );
  const was = RX.on;
  box.tick = () => {
    if (RX.on !== was) return redraw();
    const w = RX.w;
    if (!w) return;
    const s = w.t ? w.t - w.t0 : 0;
    box.querySelector(".clock").textContent = hm(s);
    clear(kv).append(
      ...[
        [T("Epok", "Epochs"), String(w.n)],
        [T("Boyut", "Size"), mb(RX.rec.size)],
        [T("Uydu", "Satellites"), String(w.now().length)],
        [
          T("Kaynak", "Source"),
          {
            usb: T("USB alıcı", "USB receiver"),
            net: T("ağdaki istasyon", "base in the network"),
            demo: T("örnek yayın", "example stream")
          }[RX.src]
        ]
      ].map((q) => h("div", h("dt", q[0]), h("dd", q[1])))
    );
    clear(ck).append(checkLines(w.checks()));
    view.paint(w);
  };
  alive(box, onRx);
  queueMicrotask(() => box.tick());
  return box;
}
export function saha(root, redraw) {
  const p = st("saha", () => ({ src: "phone", baud: 115200 })),
    bases = [...LIVE.dev.values()].filter((d) => d.role === "base");
  const run = (f) => async () => {
    p.err = null;
    try {
      await f();
    } catch (e) {
      if (e.name !== "NotFoundError") p.err = e;
    }
    redraw();
  };
  root.append(
    line("saha"),
    stage(
      T("Noktanı ölç", "Measure your point"),
      T(
        "Alıcı noktanın üstünde kıpırdamadan durur ve saatlerce ölçer: statik kayıt. Süre sınırı yoktur. Sonunda bu noktanın santimetre altı koordinatı çıkar; sabit istasyonu onun üstüne kurarsın.",
        "The receiver stands still on the point and measures for hours: a static log, with no time limit. In the end the point has a coordinate better than a centimetre, and your base goes on it."
      ),
      RX.rec && (RX.on || RX.rec.n)
        ? recorder(redraw)
        : [
            options(
              [
                [
                  "phone",
                  T("Telefonla", "With the phone"),
                  T(
                    "Telefondaki Geodazi uygulaması kaydeder. Uygulama henüz yayımlanmadı; ekranlarını aşağıda dene.",
                    "The Geodazi app on the phone records. It is not published yet; try its screens below."
                  )
                ],
                [
                  "usb",
                  T("Bu bilgisayara takılı alıcıyla", "With a receiver on this computer"),
                  T(
                    "LC29H, u-blox, Leica: USB'den RTCM veren her alıcı.",
                    "LC29H, u-blox, Leica: any receiver that sends RTCM over USB."
                  )
                ],
                [
                  "net",
                  T("Ağdaki istasyondan", "From a base in the network"),
                  T(
                    "Sahadaki istasyonun ham ölçüsünü burada kaydet.",
                    "Record the raw data of the base in the field here."
                  )
                ]
              ],
              p.src,
              (v) => {
                p.src = v;
                p.err = null;
                redraw();
              }
            ),
            h("div", { style: "height:20px" }),
            p.src === "phone"
              ? h(
                  "div.two",
                  h(
                    "div",
                    steps([
                      T(
                        "Telefonu noktanın tam üstüne, ekranı göğe bakacak biçimde sabitle. Çevresi açık olsun; duvar ve ağaçtan uzak dur.",
                        "Fix the phone right over the point with the screen facing the sky. Keep the surroundings open, away from walls and trees."
                      ),
                      T(
                        "Uygulamada “Statik kayıt”a gir; noktanın adını ve telefonun yerden yüksekliğini yaz.",
                        "Open “Static log” in the app; enter the name of the point and the height of the phone above it."
                      ),
                      T(
                        "“Kaydı başlat”a bas ve bırak. En az 2 saat, sabit istasyon noktası için bir gece ölç. Ekran kapanabilir, kayıt sürer.",
                        "Press “Start recording” and leave it. Measure at least 2 hours, a whole night for the point of a base. The screen may switch off; recording goes on."
                      ),
                      T(
                        "Bitince “Hesapla”ya bas ya da dosyayı bu bilgisayara gönder ve Projem'e bırak.",
                        "When finished press “Compute”, or send the file to this computer and drop it into My project."
                      )
                    ]),
                    note(
                      "warn",
                      M(
                        "Telefonun iç anteni uzun ölçüde bile desimetrede kalır. Santimetre gereken istasyon noktasını dış antenli bir alıcıyla ya da yakındaki TUSAGA-Aktif istasyonuna göre ölç.",
                        "The antenna inside a phone stays at decimetres even in long sessions. Measure a base point that needs centimetres with a receiver that has an external antenna, or relative to a nearby permanent station."
                      )
                    )
                  ),
                  phoneShot()
                )
              : p.src === "usb"
                ? h(
                    "div",
                    form(
                      fld({ label: T("Nokta adı", "Point name"), value: RX.name, on: (v) => (RX.name = v.trim()) }),
                      fld({
                        label: T("Anten yüksekliği", "Antenna height"),
                        unit: "m",
                        type: "num",
                        value: RX.h || 0,
                        on: (v) => (RX.h = v)
                      }),
                      fld({
                        label: T("Alıcının hızı (baud)", "Speed of the receiver (baud)"),
                        type: "select",
                        value: p.baud,
                        opts: [9600, 38400, 57600, 115200, 230400, 460800, 921600].map((b) => [b, String(b)]),
                        on: (v) => (p.baud = +v),
                        help: T(
                          "LC29H 115200, ZED-F9P 38400 ile gelir.",
                          "The LC29H comes with 115200, the ZED-F9P with 38400."
                        )
                      })
                    ),
                    h(
                      "div.bar",
                      btn(
                        T("Alıcıyı bağla", "Connect the receiver"),
                        run(() => openSerial(p.baud)),
                        { go: true, off: !canSerial() }
                      ),
                      btn(T("Örnek yayınla dene", "Try with an example stream"), run(openExample))
                    ),
                    canSerial()
                      ? h(
                          "p.txt",
                          T(
                            "Alıcıyı USB ile tak ve RTCM 3 ham ölçü (MSM4–MSM7) göndermesini aç. Tarayıcı hangi bağlantı noktası olduğunu sorar.",
                            "Plug the receiver in by USB and switch on RTCM 3 raw observations (MSM4–MSM7). The browser asks which port it is."
                          )
                        )
                      : note(
                          "info",
                          M(
                            "Bu tarayıcı USB alıcıya bağlanamıyor; Chrome ya da Edge ile aç. Örnek yayın her tarayıcıda çalışır.",
                            "This browser cannot connect to a USB receiver; open the page in Chrome or Edge. The example stream works in every browser."
                          )
                        )
                  )
                : h(
                    "div",
                    netPanel(redraw),
                    bases.length
                      ? h(
                          "div.bar",
                          bases.map((d) =>
                            btn(
                              T(`${d.name} kaydını başlat`, `Record ${d.name}`),
                              run(async () => recordBase(d)),
                              { go: true }
                            )
                          )
                        )
                      : h(
                          "p.txt",
                          T(
                            "Ağa bağlanınca sabit istasyonlar burada listelenir.",
                            "Once connected, the bases of the network are listed here."
                          )
                        )
                  ),
            p.err ? errNote(p.err) : null
          ]
    ),
    next("saha")
  );
}
// ---- 2 coordinate
export function nokta(root) {
  root.append(
    line("nokta"),
    stage(
      T("Koordinatını bul", "Get its coordinate"),
      T(
        "Kaydı Projem bölümünde hesapla. Çözülen her nokta 6 karakterlik bir kod alır; koordinat, datum, doğruluk ve anten yüksekliği bu koda bağlıdır. Sabit istasyonu kurarken yalnız bu kodu yazarsın.",
        "Compute the recording under My project. Every solved point gets a code of 6 characters, tied to its coordinate, datum, precision and antenna height. When you set up the base, this code is all you enter."
      ),
      h(
        "div.bar",
        { style: "margin-top:0" },
        btn(
          T("Yeni proje aç", "Open a new project"),
          async () => {
            await newProject("ppp");
            location.hash = "proje";
          },
          { go: true }
        )
      ),
      S.points.length
        ? [
            h("h3", T("Çözdüğün noktalar", "Points you solved")),
            h(
              "div.codes",
              S.points.slice(0, 12).map((q) => {
                const g = ecef2geo(...q.x);
                return h(
                  "div.code-row",
                  h("b.cd", q.id || "–"),
                  h(
                    "div",
                    h("b", q.name),
                    h(
                      "span",
                      `${dms(g.lat, 3)}  ${dms(g.lon, 3)}  ${g.h.toFixed(3)} m, ${q.frame || T("datumu belirsiz", "datum unknown")}` +
                        (q.s ? `, ±${(Math.hypot(q.s[0], q.s[1]) * 1000).toFixed(0)} mm` : "")
                    )
                  ),
                  btn(
                    T("Sabit istasyon yap", "Make it the base"),
                    () => {
                      S.baseCode = q.id;
                      location.hash = "sabit";
                    },
                    { sm: true, off: !q.id }
                  )
                );
              })
            )
          ]
        : note(
            "info",
            M(
              "Henüz çözülmüş nokta yok. Denemek için Başlangıç'taki örnek günü çöz: ISTA istasyonunun kodu burada belirir.",
              "No point has been solved yet. To try it, solve the example day on the start page: the code of station ISTA will appear here."
            )
          )
    ),
    next("nokta")
  );
}
// ---- 3 base
export function sabit(root, redraw) {
  const p = st("sabit", () => ({ code: "", where: "phone" }));
  if (S.baseCode) {
    p.code = S.baseCode;
    S.baseCode = null;
    p.h = undefined;
  }
  const q = codePoint(p.code),
    ok = q && !q.msg,
    bases = [...LIVE.dev.values()].filter((d) => d.role === "base"),
    hgt = p.h ?? (ok ? (q.ant ?? 0) : 0),
    station = ok
      ? {
          name: q.name || q.id || T("BAZ", "BASE"),
          x: q.x.map((v) => +v.toFixed(4)),
          h: +hgt || 0,
          known: true,
          frame: q.frame,
          code: q.id || p.code,
          geo: [q.geo.lat / D, q.geo.lon / D, q.geo.h]
        }
      : null;
  root.append(
    line("sabit"),
    stage(
      T("Sabit istasyonu kur", "Set up the base"),
      T(
        "İstasyon koordinatı bilinen noktada durur ve ölçülerini şifreleyip araçlara gönderir. Noktanın kodunu yaz; gerisi kendiliğinden dolar.",
        "The base stands on the known point, encrypts its observations and sends them to the machines. Enter the code of the point; the rest fills itself in."
      ),
      form(
        fld({
          wide: true,
          label: T("Noktanın kodu", "Code of the point"),
          value: p.code,
          ph: "YXP-KP2",
          list: "codes",
          on: (v) => {
            p.code = v.trim();
            p.h = undefined;
            redraw();
          },
          help: T(
            "6 karakterlik kısa kod ya da internetsiz 30 karakterlik uzun kod.",
            "The short code of 6 characters, or the long one of 30 that needs no connection."
          )
        })
      ),
      h(
        "datalist",
        { id: "codes" },
        S.points.filter((z) => z.id).map((z) => h("option", { value: z.id }, z.name))
      ),
      q?.msg ? errNote(q) : null,
      ok
        ? [
            h(
              "dl.kv",
              { style: "margin-top:18px" },
              [
                [T("Nokta", "Point"), q.name || q.id || "–"],
                [T("Enlem", "Latitude"), dms(q.geo.lat, 4)],
                [T("Boylam", "Longitude"), dms(q.geo.lon, 4)],
                [T("Yükseklik", "Height"), `${q.geo.h.toFixed(3)} m`],
                [T("Datum", "Datum"), `${q.frame}${q.year ? " " + (+q.year).toFixed(1) : ""}`],
                q.s
                  ? [
                      T("Doğruluğu (σ yatay, düşey)", "Precision (σ horizontal, vertical)"),
                      `${(q.s.length > 2 ? Math.hypot(q.s[0], q.s[1]) * 1000 : q.s[0] * 1000).toFixed(0)}, ${(q.s[q.s.length - 1] * 1000).toFixed(0)} mm`
                    ]
                  : null
              ]
                .filter(Boolean)
                .map((z) => h("div", h("dt", z[0]), h("dd", z[1])))
            ),
            h("h3", T("Alıcı nerede?", "Where is the receiver?")),
            options(
              [
                ["phone", T("Telefon", "The phone"), T("Uygulamada “Sabit istasyon”.", "“Base” in the app.")],
                [
                  "usb",
                  T("Bu bilgisayara takılı alıcı", "A receiver on this computer"),
                  T("USB'den RTCM veren alıcı.", "A receiver that sends RTCM over USB.")
                ]
              ],
              p.where,
              (v) => {
                p.where = v;
                redraw();
              }
            ),
            h("div", { style: "height:14px" }),
            form(
              fld({
                label: T("Anten yüksekliği (bu kurulumda)", "Antenna height (this set-up)"),
                unit: "m",
                type: "num",
                value: hgt,
                on: (v) => {
                  p.h = v;
                  redraw();
                },
                help: T(
                  "Noktadan antenin altına. Koddan geldi; sehpanı ölç ve düzelt.",
                  "From the mark to the base of the antenna. It came with the code; measure your tripod and correct it."
                )
              })
            ),
            p.where === "phone"
              ? [
                  steps([
                    T("Telefonu bu noktanın üstüne kur.", "Set the phone up over this point."),
                    T("Uygulamada “Sabit istasyon”u aç ve kodu yaz:", "Open “Base” in the app and enter the code:"),
                    T(
                      "Ağın kodunu bir kez yaz, “Yayını başlat”a bas.",
                      "Enter the code of the network once and press “Go on air”."
                    )
                  ]),
                  h("div.bigcode", h("b", q.id || ""), h("span", q.code || p.code)),
                  bases.length && !LIVE.demo
                    ? h(
                        "div.bar",
                        bases.map((d) =>
                          btn(T(`Kodu ${d.name} istasyonuna gönder`, `Send the code to ${d.name}`), () => {
                            LIVE.send?.(
                              TYPE.CODES,
                              te.encode(
                                JSON.stringify({ use: d.id, list: [{ ...station, code: q.code || p.code, id: q.id }] })
                              )
                            );
                            toast({
                              tr: "Gönderildi. İstasyon yeni koordinatla kendini karşılaştırmaya başlar.",
                              en: "Sent. The base starts comparing itself with the new coordinate."
                            });
                          })
                        )
                      )
                    : null
                ]
              : h(
                  "div.bar",
                  RX.on && RX.base
                    ? btn(T("Yayını durdur", "Go off air"), () => {
                        RX.base = null;
                        RX.stop?.();
                        redraw();
                      })
                    : btn(
                        T("Alıcıyı bağla ve yayını başlat", "Connect the receiver and go on air"),
                        async () => {
                          p.err = null;
                          try {
                            Object.assign(RX, {
                              base: { ...station, since: Date.now() },
                              h: +hgt || 0,
                              name: station.name
                            });
                            await openSerial(p.baud || 115200);
                          } catch (e) {
                            RX.base = null;
                            if (e.name !== "NotFoundError") p.err = e;
                          }
                          redraw();
                        },
                        { go: true, off: !canSerial() || !online() || !!LIVE.demo }
                      ),
                  online() ? null : h("span.mut", T("Önce aşağıdan ağa bağlan.", "Connect to the network below first."))
                )
          ]
        : null,
      p.err ? errNote(p.err) : null
    ),
    netPanel(redraw, { open: !pair.valid })
  );
  // the bases watch themselves
  const W = RX.on && RX.base ? [{ name: RX.name, watch: RX.w, own: true }] : bases;
  if (!W.length)
    root.append(
      panel(
        T("İstasyon kendini denetler", "The base checks itself"),
        h(
          "p",
          T(
            "Yayındaki istasyon her saniye üç şeye bakar: kendi ölçtüğü yer koddaki koordinatla uyuşuyor mu, sehpa kıpırdadı mı, sinyal birden zayıfladı mı. Biri bozulursa araçların sürüş izni kendiliğinden kalkar. “Prova et” ile canlı gör.",
            "Every second a base on air looks at three things: does its own position agree with the coordinate of the code, did the tripod move, did the signal drop suddenly. If one fails, the machines lose their permission to drive. See it live with “Rehearse”."
          )
        )
      )
    );
  for (const d of W) {
    const v = gnssView({ id: "gvb" + (d.id || 0) }),
      ck = h("div"),
      box = h(
        "section.panel",
        h("h2", T(`${d.name} kendini denetliyor`, `${d.name} checks itself`)),
        ck,
        h("div", { style: "height:18px" }),
        v
      );
    let t = 0;
    box.tick = () => {
      const w = d.own ? RX.w : d.watch;
      if (!w || performance.now() - t < 900) return;
      t = performance.now();
      clear(ck).append(checkLines(w.checks()));
      v.paint(w);
    };
    alive(box, d.own ? onRx : onNet);
    queueMicrotask(() => box.tick());
    root.append(box);
  }
  root.append(next("sabit"));
}
// ---- 4 machines
export function gezici(root, redraw) {
  const p = st("gezici", () => ({ k: "tractor" })),
    K = {
      tractor: [
        T(
          "Traktöre çift frekanslı RTK alıcısı (örneğin LC29H) ve çatıya dış anten tak; alıcıyı araçtaki telefona ya da bilgisayara bağla.",
          "Fit a dual-frequency RTK receiver (for example the LC29H) with an antenna on the roof; connect it to the phone or computer on the machine."
        ),
        T(
          "Araçtaki telefonda uygulamayı aç, “Gezici”yi seç, ağın kodunu yaz. Aynı Wi-Fi'de istasyonu kendisi bulur; hücreselde köprünün adresini yaz.",
          "Open the app on the phone of the machine, choose “Rover” and enter the code of the network. On the same Wi-Fi it finds the base by itself; over cellular enter the address of the relay."
        ),
        T(
          "Antenin yerden yüksekliğini yaz. Konum ve sürüş izni 10110 kapısından NMEA olarak çıkar; traktörün denetim kartı oradan okur.",
          "Enter the height of the antenna above the ground. Position and driving permission leave as NMEA on port 10110, where the control board of the tractor reads them."
        ),
        T(
          "Sürüş izni yalnız şu durumda verilir: iki bağımsız çözüm uyuşuyor, hata 6 cm'nin altında, istasyon verisi 5 saniyeden yeni, istasyon yerinde, yakında başka araç yok, durdurma yok.",
          "Permission to drive is given only when two independent solutions agree, the error is below 6 cm, the base data are younger than 5 seconds, the base has not moved, no other machine is near and no stop is set."
        )
      ],
      drone: [
        T(
          "DJI drone'lar kendi RTK'sını kullanır: tarla ve uçuş planını KML ya da QGroundControl dosyası olarak indir ve drone uygulamasına aktar.",
          "DJI drones use their own RTK: download the field and flight plan as KML or a QGroundControl file and import it into the drone's app."
        ),
        T(
          "Kendi yaptığın drone'da küçük bir bilgisayar ya da telefon aynı ağ koduyla gezici olur; hem istasyondan veri alır hem de konumunu traktöre bildirir.",
          "On a drone you build yourself a small computer or phone joins as a rover with the same code; it takes data from the base and tells the tractor where it is."
        ),
        T(
          "Araçlar birbirine 3 metreden fazla yaklaşamaz; yaklaşan durur.",
          "Machines keep more than 3 metres apart; the one coming closer stops."
        )
      ],
      second: [
        T("İkinci bir noktayı da ölç ve kodunu al.", "Measure a second point too and get its code."),
        T(
          "İkinci alıcıyı oraya aynı ağ koduyla “Sabit istasyon” olarak kur.",
          "Set the second receiver up there as a “Base” with the same network code."
        ),
        T(
          "Araçlar iki istasyondan ayrı ayrı çözülür. İki sonuç uyuşmuyorsa sürüş izni verilmez; biri susarsa öteki devralır.",
          "The machines are solved from both bases separately. If the results differ there is no permission to drive; if one falls silent the other takes over."
        )
      ]
    };
  root.append(
    line("gezici"),
    stage(
      T("Araçları bağla", "Connect the machines"),
      T(
        "Her araç aynı ağ koduyla katılır. İstasyondan gelen ölçüyle kendi yerini saniyede bir çözer ve öteki araçlara bildirir.",
        "Every machine joins with the same network code. With the data of the base it solves its position once a second and tells the other machines."
      ),
      options(
        [
          [
            "tractor",
            T("Traktör", "Tractor"),
            T("Hat üstünde gider, santimetre gerekir.", "Follows a line, needs centimetres.")
          ],
          ["drone", T("Drone", "Drone"), T("Haritalama ve gözlem uçuşu.", "Mapping and observation flights.")],
          ["second", T("İkinci istasyon", "Second base"), T("Denetim ve yedek.", "Check and backup.")]
        ],
        p.k,
        (v) => {
          p.k = v;
          redraw();
        }
      ),
      h("div", { style: "height:18px" }),
      steps(K[p.k]),
      p.k === "tractor"
        ? note(
            "warn",
            M(
              "İki telefonun iç anteniyle açık alanda desimetre–metre beklenir; traktörü yalnız bununla sürme. Acil durdurma düğmesi ve engel algılama donanımda ayrı olmalıdır.",
              "With the antennas inside two phones expect decimetres to metres in the open; do not drive the tractor on that alone. An emergency stop and obstacle detection must exist separately in hardware."
            )
          )
        : null
    ),
    netPanel(redraw, { open: !pair.valid }),
    next("gezici")
  );
}
// ---- 5 watch
export function live(root, redraw) {
  const p = st("live", () => ({}));
  root.append(line("live"), netPanel(redraw, { open: !pair.valid }));
  if (!online()) {
    root.append(
      panel(
        T("Canlı harita", "Live map"),
        h(
          "p",
          T(
            "Ağa bağlanınca araçlar, izleri, hatta göre sapmaları ve uyarılar burada görünür. Sahaya çıkmadan denemek için “Prova et”e bas: gerçek uydu ölçüleriyle iki istasyon ve iki traktör çalışır.",
            "Once connected the machines, their tracks, the deviation from the line and warnings appear here. To try it without going out press “Rehearse”: two bases and two tractors run on real satellite data."
          )
        ),
        S.helper || LIVE.demo
          ? null
          : note(
              "info",
              M(
                "Köprü, Geodazi'nin bilgisayardaki yardımcısıyla gelir; yardımcı ve telefon uygulaması henüz yayımlanmadı. Bu sayfada ağın tamamını prova edebilirsin.",
                "The relay comes with the helper of Geodazi for the computer; the helper and the phone app are not published yet. On this page you can rehearse the whole network."
              )
            )
      )
    );
    return;
  }
  const v = LIVE.v,
    list = h("div"),
    big = h("div"),
    pairs = h("div"),
    log = h("div"),
    stopRow = h("div.bar"),
    movers = () => [...LIVE.dev.values()].filter((d) => d.pos),
    sel = () => movers().find((d) => d.id === p.sel) || movers()[0],
    mis = () => (S.mission && S.mission.cm === v.cm ? S.mission : null);
  let G = null;
  const pad = mapPad(v, {
    height: 520,
    layers: () => {
      const M0 = [],
        ms = mis(),
        r = sel(),
        W = movers();
      for (const d of LIVE.dev.values())
        if (d.st?.geo) M0.push({ ...toTm(d.st.geo[0], d.st.geo[1], v.cm), kind: "base", name: d.name });
      W.forEach((d) =>
        M0.push({ ...d.pos, name: d.name || "", course: d.sol.course, c: { 1: "good", 2: "warn" }[d.sol.q] || "bad" })
      );
      for (const z of [
        ms?.dock && { ...ms.dock, name: T("şarj yeri", "dock") },
        ms?.door && { ...ms.door, name: T("kapı", "door") }
      ])
        if (z) M0.push({ ...z, kind: "point" });
      G = ms && r ? lineGuide(ms, r.pos, r.sol.course ?? null) : null;
      return {
        field: ms?.field,
        zones: ms?.zones,
        legs: ms?.legs,
        trail: W.flatMap((d) => d.trail),
        marks: M0,
        rover: r?.pos,
        near: G?.near
      };
    }
  });
  const QN = {
      1: T("SABİT, santimetre", "FIXED, centimetre"),
      2: T("YÜZER, desimetre", "FLOAT, decimetre"),
      4: T("KOD FARKI, metre", "CODE DIFFERENCE, metre"),
      5: T("TEK ALICI, metre", "SINGLE, metre")
    },
    ROLE = {
      base: T("sabit istasyon", "base"),
      rover: T("gezici", "rover"),
      monitor: T("izleyici", "monitor"),
      drone: "drone",
      hub: T("köprü", "relay")
    };
  const box = h("div");
  box.tick = () => {
    pad.draw();
    const now = Date.now(),
      W = movers();
    clear(stopRow).append(
      LIVE.hold
        ? btn(T("Durdurmayı kaldır", "Release the stop"), () => halt(false))
        : (() => {
            const b = btn(T("Bütün araçları durdur", "Stop all machines"), () => halt(true));
            b.classList.add("stop");
            return b;
          })(),
      h(
        "span.mut",
        { style: "font-size:14px" },
        LIVE.hold
          ? T(
              "Durdurma geçerli: hiçbir araca sürüş izni verilmiyor.",
              "The stop stands: no machine is allowed to drive."
            )
          : T(
              "Şifreli komut bütün gezicilere gider; sürüş izni hemen kalkar.",
              "A sealed command goes to all rovers; their permission to drive ends at once."
            )
      )
    );
    clear(list).append(
      h(
        "div.files",
        [...LIVE.dev.values()].map((d) => {
          const age = (now - d.seen) / 1000,
            w = d.role === "base" && d.watch ? d.watch.place() : null;
          return h(
            `div.file${age > 6 || d.watch?.moved ? ".bad" : ""}`,
            h("span.k", ROLE[d.role] || "?"),
            h(
              "span.n",
              d.name || T("cihaz", "device"),
              h(
                "div.i",
                [
                  d.sol ? QN[d.sol.q] : "",
                  d.sol?.h95
                    ? `±${d.sol.h95 < 1 ? (d.sol.h95 * 100).toFixed(1) + " cm" : d.sol.h95.toFixed(1) + " m"}`
                    : "",
                  d.bat ? T(`pil %${d.bat}`, `battery ${d.bat} %`) : "",
                  d.sats ? `${d.sats} ${T("uydu", "satellites")}` : "",
                  d.watch?.moved
                    ? T(
                        `yerinden oynadı: ${(d.watch.moved.len * 100).toFixed(0)} cm`,
                        `moved by ${(d.watch.moved.len * 100).toFixed(0)} cm`
                      )
                    : w && w.ok === "ok"
                      ? T("koordinatıyla uyumlu", "agrees with its coordinate")
                      : w && w.ok === "bad"
                        ? T(`koordinatından ${w.d.toFixed(0)} m uzakta`, `${w.d.toFixed(0)} m from its coordinate`)
                        : "",
                  d.shares ? T("ham ölçü paylaşıyor", "shares raw data") : "",
                  d.sol ? (d.sol.drive ? T("sürüş izni var", "may drive") : T("sürüş izni yok", "may not drive")) : ""
                ]
                  .filter(Boolean)
                  .join(", ")
              )
            ),
            h("span", age < 2 ? T("şimdi", "now") : `${age.toFixed(0)} s`)
          );
        })
      )
    );
    const X = W.map((d) => ({ d, x: carry(d.sol, d.sol.t) })),
      pr = [];
    for (let i = 0; i < X.length; i++)
      for (let j = i + 1; j < X.length; j++) pr.push([X[i].d, X[j].d, vectorOf(X[i].x, X[j].x)]);
    clear(pairs);
    if (pr.length)
      pairs.append(
        h(
          "div.rep",
          h(
            "div.scroll",
            h(
              "table",
              h(
                "thead",
                h(
                  "tr",
                  [
                    T("Araçlar", "Machines"),
                    T("Uzaklık", "Distance"),
                    T("Yön", "Direction"),
                    T("Kot farkı", "Height difference"),
                    T("Belirsizlik", "Uncertainty")
                  ].map((t, i) => h(`th${i ? ".n" : ""}`, t))
                )
              ),
              h(
                "tbody",
                pr.map(([a, b, z]) =>
                  h(
                    "tr",
                    h("td", `${a.name || "?"} → ${b.name || "?"}`),
                    h("td.n", `${z.hor.toFixed(2)} m`),
                    h("td.n", `${(z.az / D).toFixed(1)}°`),
                    h("td.n", `${(Math.round(z.enu[2] * 100) / 100 || 0).toFixed(2)} m`),
                    h("td.n", `±${(Math.hypot(a.sol.h95 || 9, b.sol.h95 || 9) * 100).toFixed(1)} cm`)
                  )
                )
              )
            )
          )
        )
      );
    else
      pairs.append(
        h(
          "p.txt",
          T(
            "İki araç konum gönderince uzaklıkları burada görünür.",
            "The distance appears here once two machines send positions."
          )
        )
      );
    const r = sel();
    clear(big).append(
      ...(r
        ? [
            W.length > 1
              ? h(
                  "div.seg",
                  { role: "group", style: "margin-bottom:10px" },
                  W.map((d) =>
                    h(
                      "button",
                      {
                        type: "button",
                        "aria-pressed": String(d === r),
                        onclick: () => {
                          p.sel = d.id;
                          box.tick();
                        }
                      },
                      d.name || "?"
                    )
                  )
                )
              : "",
            h(
              "div.kv",
              [
                [T("Durum", "State"), QN[r.sol.q]],
                [T("Tahmini yatay hata (%95)", "Estimated horizontal error (95 %)"), `${r.sol.h95?.toFixed(3)} m`],
                [
                  T("Uydu / baz yaşı", "Satellites / base age"),
                  `${r.sol.n} / ${Number.isFinite(r.sol.age) ? Math.abs(r.sol.age).toFixed(1) + " s" : "–"}`
                ],
                [T("Hız", "Speed"), Number.isFinite(r.sol.speed) ? `${r.sol.speed.toFixed(2)} m/s` : "–"],
                r.sol.base ? [T("Kullanılan istasyon", "Base in use"), r.sol.base] : null,
                r.sol.second
                  ? [
                      T("İkinci istasyonla fark", "Difference to the second base"),
                      `${(r.sol.second.d * 100).toFixed(1)} cm`
                    ]
                  : null,
                G
                  ? [
                      T("Hatta göre sapma", "Deviation from the line"),
                      `${Math.abs(G.xte).toFixed(2)} m ${G.xte > 0 ? T("sağda", "right") : T("solda", "left")}`
                    ]
                  : null,
                G ? [T("Hattın sonuna", "To the end of the line"), `${G.left.toFixed(1)} m`] : null
              ]
                .filter(Boolean)
                .map((q) => h("div", h("dt", q[0]), h("dd", q[1])))
            ),
            r.sol.drive
              ? note("ok", M("Sürüş için güvenlik koşulları sağlanıyor.", "The safety conditions for driving are met."))
              : note(
                  "warn",
                  h(
                    "span",
                    h("b", T("Otomatik sürüşe izin yok: ", "Automatic driving not allowed: ")),
                    (r.sol.why || []).map((w) => T(w)).join("; ")
                  )
                )
          ]
        : [h("p.txt", T("Gezici henüz konum göndermedi.", "The rover has not sent a position yet."))])
    );
    clear(log).append(
      LIVE.log.length
        ? h(
            "ul.log",
            LIVE.log
              .slice(-12)
              .reverse()
              .map((q) =>
                h("li", h("i.dot." + q.k), h("time", new Date(q.t).toLocaleTimeString("tr-TR")), h("span", T(q.m)))
              )
          )
        : h("p.txt", T("Henüz olay yok.", "No events yet."))
    );
  };
  box.append(
    panel(
      T("Konum", "Position"),
      big,
      pad.el,
      stopRow,
      h(
        "div.bar",
        S.mission
          ? h("span.mut", `${T("Plan", "Plan")}: ${S.mission.name}`)
          : link(T("Tarla planı yap", "Make a field plan"), "#field", { btn: true, sm: true }),
        btn(
          T("İzleri CSV olarak indir", "Download the tracks as CSV"),
          () =>
            saveFile(
              "iz.csv",
              "device;gps_time;e_m;n_m;h_m;q\r\n" +
                movers()
                  .flatMap((d) =>
                    d.trail.map((t) =>
                      [d.name || d.id, fmtGps(t.t, 1), t.e.toFixed(3), t.n.toFixed(3), t.h.toFixed(3), t.q].join(";")
                    )
                  )
                  .join("\r\n"),
              "text/csv"
            ),
          { sm: true }
        )
      )
    ),
    panel(T("Ağdaki cihazlar", "Devices in the network"), list),
    panel(T("Araçların birbirine göre konumu", "Machines relative to each other"), pairs),
    panel(T("Olaylar", "Events"), log)
  );
  root.append(box);
  alive(box, onNet);
  queueMicrotask(() => box.tick());
  void load;
}
