import { run } from './core.js';
window.bench = async (mode, ticks) => {
  const file = document.querySelector('input').files[0];
  const workerUrl = new URL('./entityWorker.js', location.href).href;
  const t0 = performance.now();
  if (mode === 'main' || mode === 'mainpipe') return { ...(await run(file, { pipeline: mode === 'mainpipe', workerUrl, ticks })), wall: performance.now() - t0 };
  const w = new Worker('./worker.bundle.js', { type: 'module' });
  const r = await new Promise(res => { w.onmessage = e => { if (e.data.type === 'done') res(e.data.r); }; w.postMessage({ file, pipeline: mode === 'workerpipe', workerUrl, ticks }); });
  w.terminate(); return { ...r, wall: performance.now() - t0 };
};
