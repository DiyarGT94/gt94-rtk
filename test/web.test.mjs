// The pages themselves: every file that is asked for exists, nothing is loaded from another company, and the way back to the portfolio stands.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir, access } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const web = new URL("../web/", import.meta.url),
  read = (f) => readFile(new URL(f, web), "utf8"),
  root = fileURLToPath(web),
  files = (await readdir(root, { recursive: true, withFileTypes: true }))
    .filter((e) => e.isFile())
    .map((e) => relative(root, join(e.parentPath, e.name)).split(sep).join("/"));

test("every import and every linked file is there", async () => {
  for (const f of files.filter((q) => q.endsWith(".js"))) {
    for (const m of (await read(f)).matchAll(/(?:from|import)\s*\(?\s*"(\.{1,2}\/[^"]+)"/g))
      await access(new URL(m[1], new URL(f, web))).catch(() => assert.fail(`${f} asks for ${m[1]}`));
  }
  for (const f of ["index.html", "phone.html"])
    for (const m of (await read(f)).matchAll(/(?:src|href)="(?!https?:|#)([^"]+)"/g))
      await access(new URL(m[1], web)).catch(() => assert.fail(`${f} asks for ${m[1]}`));
});

test("addresses outside the program: only the ones that are known and explained", async () => {
  const allowed = /^(https:\/\/(diyargt94\.github\.io|github\.com\/DiyarGT94|tile\.openstreetmap\.org|api\.open-meteo\.com|igs\.bkg\.bund\.de|www\.aiub\.unibe\.ch|cddis\.nasa\.gov)|http:\/\/(www\.w3\.org|schemas\.openxmlformats\.org|www\.opengis\.net)|ws:\/\/localhost:4747)/;
  for (const f of files.filter((q) => /\.(js|css|html)$/.test(q)))
    for (const m of (await read(f)).matchAll(/\b(?:https?|wss?):\/\/[a-z0-9][^\s"'`)<]*/gi))
      assert.match(m[0], allowed, `${f}: ${m[0]}`);
});

test("content security policy: scripts only from the program itself", async () => {
  for (const f of ["index.html", "phone.html"]) {
    const s = await read(f);
    assert.match(s, /Content-Security-Policy" content="default-src 'self'; script-src 'self';/);
    assert.doesNotMatch(s.replace(/<script [^>]*src=[^>]*><\/script>/g, ""), /<script/, "no inline script");
    assert.doesNotMatch(s, /\son[a-z]+="/, "no inline handler");
  }
});

test("both directions: the page names the portfolio and the repository", async () => {
  const s = await read("index.html");
  assert.match(s, /data-page="https:\/\/diyargt94\.github\.io\/p\/2026-12-rtk-gnss\/"/);
  assert.match(s, /data-repo="https:\/\/github\.com\/DiyarGT94\/gt94-rtk"/);
  assert.match(await readFile(new URL("../README.md", web), "utf8"), /\*\*Project page:\*\* https:\/\/diyargt94\.github\.io\/p\/2026-12-rtk-gnss\//);
});
