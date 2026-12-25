// real time until __film() is called, then time moves only when __step(ms) is called
const now0 = performance.now.bind(performance), raf0 = window.requestAnimationFrame.bind(window); let fake = false, t = 0, q = [], id = 0;
performance.now = () => (fake ? t : now0()); window.requestAnimationFrame = (f) => { if (!fake) return raf0((x) => (fake ? q.push([++id, f]) : f(x))); q.push([++id, f]); return id; };
window.__raf0 = raf0; window.__film = () => { t = now0(); fake = true; };
window.__step = (ms) => new Promise((done) => { t += ms; const run = q; q = []; for (const [, f] of run) f(t); for (const a of document.getAnimations()) { if (!a.__held) { a.__held = 1; a.pause(); } a.currentTime = (a.currentTime || 0) + ms; const e = a.effect && a.effect.getComputedTiming(); if (e && a.currentTime >= e.endTime && e.endTime !== Infinity) a.finish(); } raf0(() => raf0(() => done(t))); });
