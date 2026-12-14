// Lab 5.2 — bootstrap for physical browser tests (laboratory only). Pasted into a page of a
// laboratory origin with no CSP; it fetches the lab bundles from the PUBLIC lab branch at a fixed
// commit, checks each SHA-256 against the pins below (fail closed), turns the page into the lab UI
// and starts it. Pyodide runtime/wheels come from the pinned CDN copies; the engine re-checks every
// one against the product pins (browserOfficial.constants.ts). Nothing is sent anywhere: the demo
// stays in this browser.
(async (commit, pins) => {
  const base = `https://raw.githubusercontent.com/GameProAcademy/cs2-pro-hub/${commit}/lab/parser-lab-5-2/browser-dist/`;
  const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
  const get = async (f) => {
    const b = await (await fetch(base + f, { cache: "no-store" })).arrayBuffer();
    const h = hex(await crypto.subtle.digest("SHA-256", b));
    if (h !== pins[f]) throw new Error(`bundle ${f}: SHA-256 ${h} != pin ${pins[f]}`);
    return URL.createObjectURL(new Blob([b], { type: "text/javascript" }));
  };
  const [page, supervisor, engine, html] = await Promise.all([get("page.js"), get("supervisor-worker.js"), get("engine-worker.js"), get("body.html")]);
  globalThis.LAB52_REMOTE = { supervisor, engine, pyodideBase: "https://cdn.jsdelivr.net/npm/pyodide@314.0.8/", wheelsBase: "https://cdn.jsdelivr.net/pyodide/v314.0.8/full/", dp2Base: `https://raw.githubusercontent.com/GameProAcademy/cs2-pro-hub/${commit}/scripts/browser-official/artifact/demoparser2-0.42.2/` };
  document.title = "CS2 PRO Browser Parser Lab 5.2";
  document.body.innerHTML = await (await fetch(html)).text();
  for (const s of [...document.querySelectorAll("link[rel=stylesheet],style")]) if (!s.closest("main")) s.remove();
  await import(page);
  return "lab 5.2 ready";
})(/*COMMIT*/, /*PINS*/);
