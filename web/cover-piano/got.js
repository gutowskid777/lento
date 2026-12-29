// After "Download for Mac": what the Mac does the first time Lento opens, and how to get past it. Lento is not registered with Apple,
// so macOS blocks it once. The three pictures are the real windows, drawn. Used by the front page and the demo; phones have no download.
(() => {
  const css = `
.got { position: fixed; inset: 0; margin: auto; width: min(1080px, calc(100vw - 48px)); height: fit-content; max-height: calc(100dvh - 32px); overflow: auto; overscroll-behavior: contain; padding: clamp(28px, 3.4vw, 46px); border: 0; border-radius: 10px; background: #171412; color: #f3ede1; box-shadow: 0 0 0 1px #ffffff24, 0 50px 120px #000; font: 500 18px/1.42 Archivo, sans-serif; font-stretch: 104%; -webkit-font-smoothing: antialiased; }
.got::backdrop { background: #050404c4; }
.got[open] { animation: got .32s cubic-bezier(.2, .8, .2, 1); } @keyframes got { from { transform: translateY(18px); opacity: 0; } }
.got * { box-sizing: border-box; margin: 0; }
.got h2 { font-size: clamp(30px, 3vw, 42px); font-weight: 640; font-stretch: 112%; letter-spacing: -.038em; line-height: 1.06; margin-left: -.03em; }
.got .why { margin-top: 12px; color: #c9c1b3; max-width: 44em; }
.got ol { list-style: none; padding: 0; display: grid; grid-template-columns: repeat(3, 1fr); gap: 26px; margin-top: 30px; }
.got li p { margin-top: 16px; text-wrap: balance; } .got li b { font-weight: 700; }
.got .pic { position: relative; height: 218px; border-radius: 6px; overflow: hidden; display: grid; place-items: center; background: linear-gradient(150deg, #0f6f73, #0a3a44 55%, #12222c); font-family: -apple-system, BlinkMacSystemFont, "Helvetica Neue", sans-serif; font-stretch: 100%; color: #1d1d1f; line-height: 1.25; }
.got .win { background: #f4f4f3; border-radius: 13px; box-shadow: 0 0 0 .5px #0004, 0 16px 34px #0007; }
.got .drag { width: 232px; height: 142px; display: flex; align-items: center; justify-content: space-between; padding: 0 26px; position: relative; } .got .drag span { display: grid; justify-items: center; gap: 7px; font-size: 11.5px; } .got .drag img, .got .drag svg.f { width: 58px; height: 58px; display: block; }
.got .drag .to { position: absolute; left: 50%; top: 43px; width: 38px; margin-left: -19px; fill: none; stroke: #008f8c; stroke-width: 3; stroke-linecap: round; stroke-linejoin: round; }
.got .stop { width: 206px; padding: 15px 14px 12px; border-radius: 19px; } .got .stop strong { display: block; font-size: 13px; font-weight: 700; } .got .stop i { display: block; margin-top: 5px; font-style: normal; font-size: 10.5px; line-height: 1.32; color: #3a3a3c; } .got .stop u { display: block; margin-top: 6px; padding: 6px 0; border-radius: 20px; background: #dededd; text-align: center; text-decoration: none; font-size: 11.5px; } .got .stop i + u { margin-top: 11px; color: #77777a; }
.got .set { width: 264px; padding: 13px 14px 15px; } .got .set strong { display: block; font-size: 13px; font-weight: 700; } .got .set div { margin-top: 10px; padding: 12px; border-radius: 9px; background: #e8e8e7; font-size: 11.5px; } .got .set u { display: block; width: fit-content; margin: 11px 0 0 auto; padding: 5px 11px; border-radius: 20px; background: #fff; text-decoration: none; font-weight: 500; }
.got .hit { box-shadow: 0 0 0 2.5px #00b8b4, 0 0 18px #00e6e18c; color: #1d1d1f; }
.got .foot { display: flex; align-items: center; justify-content: space-between; gap: 24px; margin-top: 32px; } .got .foot p { color: #c9c1b3; font-size: 16px; } .got .foot a { color: #f3ede1; text-underline-offset: 4px; text-decoration-thickness: 1px; }
.got button { flex: none; height: 54px; padding: 0 28px; border: 0; border-radius: 3px 3px 7px 7px; background: linear-gradient(#fffdf8, #f4eee2); color: #14110e; font: 680 19px/1 Archivo, sans-serif; font-stretch: 108%; letter-spacing: -.012em; box-shadow: inset 0 1px 0 #fff, 0 5px 0 #b9ae9b, 0 6px 0 #6f6557; cursor: pointer; transition: transform .12s, box-shadow .12s; } .got button:active { transform: translateY(4px); box-shadow: inset 0 1px 0 #fff, 0 1px 0 #b9ae9b, 0 2px 0 #6f6557; } .got button:focus-visible, .got a:focus-visible { outline: 2px solid #00e6e1; outline-offset: 8px; border-radius: 4px; }
@media (max-width: 860px) { .got ol { grid-template-columns: 1fr; gap: 18px; } .got li { display: grid; grid-template-columns: 290px 1fr; gap: 24px; align-items: center; } .got li p { margin: 0; } }
@media (max-width: 620px) { .got li { grid-template-columns: 1fr; gap: 12px; } .got .foot { flex-direction: column; align-items: stretch; } }
@media (max-height: 700px) and (min-width: 861px) { .got { padding: 26px 34px; } .got ol { margin-top: 20px; } .got .foot { margin-top: 22px; } }
@media (prefers-reduced-motion: reduce) { .got[open] { animation: none; } }`;
  const root = new URL('.', document.currentScript.src).href;
  const html = `
<h2 id="got-h">Your Mac will block Lento once.</h2>
<p class="why">Lento isn’t registered with Apple, so your Mac stops it the first time you open it.</p>
<ol>
  <li><div class="pic" aria-hidden="true"><div class="win drag"><span><img src="${root}icon.png" alt="">Lento</span><svg class="to" viewBox="0 0 38 20"><path d="M2 10h33M27 2l8 8-8 8"/></svg><span><svg class="f" viewBox="0 0 58 58"><path d="M4 14a5 5 0 0 1 5-5h12l6 6h22a5 5 0 0 1 5 5v24a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z" fill="#3f9fd8"/><path d="M4 22h50v22a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z" fill="#6cc0ee"/><path d="M29 27.5 21.5 42M29 27.5 36.500 42M24 37.500h10" stroke="#2d83b8" stroke-width="2.600" stroke-linecap="round" fill="none"/></svg>Applications</span></div></div>
    <p>Open <b>Lento.dmg</b> and drag Lento into Applications.</p></li>
  <li><div class="pic" aria-hidden="true"><div class="win stop"><strong>“Lento.app” Not Opened</strong><i>Apple could not verify “Lento.app” is free of malware that may harm your Mac or compromise your privacy.</i><u>Move to Trash</u><u class="hit">Done</u></div></div>
    <p>Open Lento. When your Mac stops it, click <b>Done</b>.</p></li>
  <li><div class="pic" aria-hidden="true"><div class="win set"><strong>Privacy &amp; Security</strong><div>“Lento.app” was blocked to protect your Mac.<u class="hit">Open Anyway</u></div></div></div>
    <p>In System Settings, open Privacy &amp; Security, scroll down, and click <b>Open Anyway</b>.</p></li>
</ol>
<div class="foot"><p>Your download has started. If it hasn’t, <a data-again>try again</a>.</p><button type="button">Got it</button></div>`;
  let box;
  function show(href) {
    if (!box) {
      document.head.append(Object.assign(document.createElement('style'), { textContent: css }));
      box = Object.assign(document.createElement('dialog'), { className: 'got', innerHTML: html }); box.setAttribute('aria-labelledby', 'got-h'); document.body.append(box);
      box.querySelector('button').onclick = () => box.close();
      let down = false; box.onpointerdown = (e) => { down = e.target === box && outside(e); }; box.onclick = (e) => { if (down && e.target === box && outside(e)) box.close(); };   // a click on the dark around it closes it
    }
    box.querySelector('[data-again]').href = href; if (!box.open) { box.showModal(); box.scrollTop = 0; box.querySelector('button').focus({ preventScroll: true }); }
  }
  const outside = (e) => { const r = box.getBoundingClientRect(); return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom; };
  document.addEventListener('click', (e) => { const a = e.target.closest?.('a[data-download]'); if (a) show(a.href); });   // the link still downloads
})();
