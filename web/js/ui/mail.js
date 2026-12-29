// Geodazi interface — sending a report: through the Geodazi server when the person is signed in, otherwise with the mail program of the device.
import { T, S, toast, saveFile, reportFiles, fileBase } from "./core.js";
import { tr } from "../core/report.js";
import { account, api } from "./account.js";
import { ui } from "./core.js";
export async function sendReport(R) {
  const L = await reportFiles(R),
    title = tr(R.title, ui.lang),
    A = account();
  if (A?.mail) {
    /* the server sends to the address of the account, never to another one */
    try {
      await api("mail", {
        title,
        files: await Promise.all(L.map(async (f) => ({ name: f.name, type: f.type, data: await b64(f) })))
      });
      toast({ tr: `Rapor ${A.email} adresine gönderildi.`, en: `The report was sent to ${A.email}.` });
    } catch (e) {
      toast({ tr: "Gönderilemedi: " + e.message, en: "Could not be sent: " + e.message });
    }
    return;
  }
  if (navigator.canShare?.({ files: L }))
    try {
      return await navigator.share({ title, text: title, files: L });
    } catch (e) {
      if (e.name === "AbortError") return;
    }
  for (const f of L) await saveFile(f.name, f, f.type);
  toast(
    S.helper
      ? {
          tr: "Dosyalar indirildi. E-postayla kendiliğinden gelmesi için Hesap bölümünde giriş yap.",
          en: "The files were downloaded. Sign in under Account to receive them by e-mail."
        }
      : {
          tr: "Dosyalar indirildi; e-postana ekleyebilirsin.",
          en: "The files were downloaded; attach them to your e-mail."
        }
  );
  void T;
  void fileBase;
}
const b64 = async (f) => {
  const u = new Uint8Array(await f.arrayBuffer());
  let s = "";
  for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768));
  return btoa(s);
};
