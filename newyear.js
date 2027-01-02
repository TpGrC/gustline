/* New Year greeting: shows only from 1 Jan 2027 00:00 to 3 Jan 2027 00:00 (visitor's local time), then disappears by itself. */
(function () {
  try {
    var now = new Date(), start = new Date(2027, 0, 1, 0, 0, 0), end = new Date(2027, 0, 3, 0, 0, 0);
    if (/[?&]ny=1/.test(location.search)) { start = new Date(0); }
    if (now < start || now >= end) return;
    var s = document.currentScript, brand = (s && s.getAttribute('data-brand')) || 'Windrova';
    var el = /^el/i.test(navigator.language || '');
    var T = el ? { h: 'Καλή Χρονιά!', y: '2027', p: 'Σας ευχόμαστε υγεία, ασφαλή ταξίδια και καλό καιρό όλη τη χρονιά.', b: 'Ευχαριστούμε', t: 'Καλή Χρονιά 2027 από το ' + brand + '!' }
                 : { h: 'Happy New Year!', y: '2027', p: 'Wishing you a healthy year, safe trips and good weather all year long.', b: 'Thank you', t: 'Happy New Year 2027 from ' + brand + '!' };
    var css = '#nyx{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;background:rgba(6,12,30,.72);font-family:Inter,system-ui,-apple-system,Segoe UI,Roboto,sans-serif;animation:nyf .5s ease}'
      + '#nyx canvas{position:absolute;inset:0;width:100%;height:100%}'
      + '#nyx .c{position:relative;text-align:center;color:#fff;padding:34px 30px;max-width:420px;margin:16px;border-radius:22px;background:linear-gradient(160deg,rgba(30,52,110,.92),rgba(12,22,52,.92));box-shadow:0 20px 60px rgba(0,0,0,.5);border:1px solid rgba(255,255,255,.14)}'
      + '#nyx .e{font-size:44px;line-height:1}#nyx h2{margin:10px 0 2px;font-size:32px;font-weight:800}#nyx .y{font-size:56px;font-weight:900;background:linear-gradient(90deg,#ffd54a,#ff8a3d,#ff4fa0);-webkit-background-clip:text;background-clip:text;color:transparent;line-height:1.1}'
      + '#nyx p{margin:12px 0 20px;font-size:16px;line-height:1.5;color:#d8e2f5}#nyx button{border:0;border-radius:999px;padding:12px 28px;font-size:16px;font-weight:700;background:#ffd54a;color:#1b2340;cursor:pointer}'
      + '#nyb{position:fixed;left:50%;bottom:14px;transform:translateX(-50%);z-index:2147482999;background:rgba(12,22,52,.92);color:#fff;font:600 14px Inter,system-ui,sans-serif;padding:9px 16px;border-radius:999px;box-shadow:0 6px 20px rgba(0,0,0,.35);white-space:nowrap;cursor:pointer}'
      + '@keyframes nyf{from{opacity:0}to{opacity:1}}';
    var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
    function banner() {
      if (document.getElementById('nyb')) return;
      var b = document.createElement('div'); b.id = 'nyb'; b.textContent = '🎆 ' + T.t + ' ✕';
      b.onclick = function () { b.remove(); }; document.body.appendChild(b);
    }
    var seen = false; try { seen = sessionStorage.getItem('ny27') === '1'; } catch (e) {}
    if (seen) { banner(); return; }
    var o = document.createElement('div'); o.id = 'nyx';
    o.innerHTML = '<canvas></canvas><div class="c"><div class="e">🎆</div><h2>' + T.h + '</h2><div class="y">' + T.y + '</div><p>' + T.p + '</p><button>' + T.b + ' ✨</button></div>';
    function close() { try { sessionStorage.setItem('ny27', '1'); } catch (e) {} o.remove(); run = false; banner(); }
    o.querySelector('button').onclick = close; o.onclick = function (ev) { if (ev.target === o || ev.target.tagName === 'CANVAS') close(); };
    document.body.appendChild(o);
    var cv = o.querySelector('canvas'), cx = cv.getContext('2d'), P = [], run = true, W, H;
    function rs() { W = cv.width = innerWidth; H = cv.height = innerHeight; } rs(); addEventListener('resize', rs);
    var C = ['#ffd54a', '#ff8a3d', '#ff4fa0', '#7ad7ff', '#9cff8a', '#ffffff'];
    function boom() {
      var x = W * (.15 + Math.random() * .7), y = H * (.12 + Math.random() * .4), c = C[Math.random() * C.length | 0];
      for (var i = 0; i < 70; i++) { var a = Math.random() * 6.283, v = 1.5 + Math.random() * 4; P.push({ x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, l: 60 + Math.random() * 30, c: c }); }
    }
    var t = 0;
    (function f() {
      if (!run) return; t++;
      if (t % 28 === 1) boom();
      cx.clearRect(0, 0, W, H);
      for (var i = P.length - 1; i >= 0; i--) {
        var p = P[i]; p.x += p.vx; p.y += p.vy; p.vy += .05; p.vx *= .985; p.l--;
        if (p.l <= 0) { P.splice(i, 1); continue; }
        cx.globalAlpha = Math.min(1, p.l / 40); cx.fillStyle = p.c; cx.beginPath(); cx.arc(p.x, p.y, 2.2, 0, 6.283); cx.fill();
      }
      cx.globalAlpha = 1; requestAnimationFrame(f);
    })();
    setTimeout(function () { if (run) close(); }, 12000);
  } catch (e) {}
})();
