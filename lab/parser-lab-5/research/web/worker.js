import { run } from './core.js';
self.onmessage = async (e) => { const { file, pipeline, workerUrl, ticks } = e.data;
  let last = 0; const r = await run(file, { pipeline, workerUrl, ticks, onProgress: b => { const n = performance.now(); if (n - last > 1000) { last = n; self.postMessage({ type: 'progress', b }); } } });
  self.postMessage({ type: 'done', r }); };
