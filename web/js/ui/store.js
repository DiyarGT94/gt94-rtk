// Geodazi interface — projects: a question, its files and what was typed, kept in this browser (IndexedDB). Nothing is sent anywhere.
let base = null;
const open = () =>
  (base ||= new Promise((ok, no) => {
    const r = indexedDB.open("geodazi", 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore("projects", { keyPath: "id" });
      r.result.createObjectStore("files", { keyPath: "key" }).createIndex("project", "project");
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
    r.onblocked = () => no(new Error("blocked"));
  }).catch((e) => {
    base = null;
    throw e;
  }));
const done = (t) =>
  new Promise((ok, no) => {
    t.oncomplete = () => ok();
    t.onerror = t.onabort = () => no(t.error || new Error("abort"));
  });
const ask = (r) =>
  new Promise((ok, no) => {
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
// every call answers quietly when the browser keeps nothing (private window, full disk): the page works on without a memory
const quiet =
  (f, none) =>
  async (...a) => {
    try {
      return await f(...a);
    } catch (e) {
      console.warn("geodazi store:", e?.message || e);
      return none;
    }
  };
export const listProjects = quiet(async () => {
  const d = await open(),
    L = await ask(d.transaction("projects").objectStore("projects").getAll());
  return L.sort((a, b) => b.changed - a.changed);
}, []);
export const saveProject = quiet(async (p) => {
  const d = await open(),
    t = d.transaction("projects", "readwrite");
  t.objectStore("projects").put(JSON.parse(JSON.stringify({ ...p, changed: Date.now() })));
  await done(t);
  return true;
}, false);
export const saveFiles = quiet(async (id, files) => {
  const d = await open(),
    t = d.transaction("files", "readwrite");
  for (const f of files)
    t.objectStore("files").put({
      key: `${id}/${f.name}`,
      project: id,
      name: f.name,
      buf: f.buf,
      size: f.buf.byteLength
    });
  await done(t);
  return true;
}, false);
export const projectFiles = quiet(async (id) => {
  const d = await open();
  return ask(d.transaction("files").objectStore("files").index("project").getAll(id));
}, []);
export const dropFile = quiet(async (id, name) => {
  const d = await open(),
    t = d.transaction("files", "readwrite");
  t.objectStore("files").delete(`${id}/${name}`);
  await done(t);
  return true;
}, false);
export const dropProject = quiet(async (id) => {
  const d = await open(),
    keys = await ask(d.transaction("files").objectStore("files").index("project").getAllKeys(id)),
    t = d.transaction(["projects", "files"], "readwrite");
  t.objectStore("projects").delete(id);
  for (const k of keys) t.objectStore("files").delete(k);
  await done(t);
  return true;
}, false);
