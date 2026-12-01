/*!
 * Christmas theme v2 – minimal & modern. Drop-in, removable.
 *   <script src="christmas-theme.js"></script>   (before </body>)
 * Remove later: delete that line, or set ENABLED = false.
 * Auto-switches off after EXPIRES. Test "off" with  ?xmas=off
 *
 * What it adds (nothing else):
 *   1. Soft, slow snowfall (icy blue on light theme, white on dark)
 *   2. A tiny Santa hat on the header logo
 *   3. Two or three small hanging baubles on a few hero/welcome cards
 */
(function () {
  // ===== SETTINGS =====
  var ENABLED = true;
  var EXPIRES = new Date('2027-01-03T00:00:00');
  var SNOW_COUNT = 45;                    // phones get about half
  var HAT_TARGET = 'header .logo';        // where the small hat sits
  var ORNAMENT_TARGETS = ['.lp-hero', '.portal-banner', '#stuPane > .card:first-child'];
  // ====================

  if (!ENABLED || new Date() >= EXPIRES) return;
  if (/[?&]xmas=off/.test(location.search)) return;

  var reduceMotion = window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function uri(svg) { return 'url("data:image/svg+xml,' + encodeURIComponent(svg) + '")'; }

  // ---------- flat, minimal Santa hat ----------
  var hat = uri(
    "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 40 34'>" +
    "<path d='M5 28C6 14 15 4 29 5c-3 5-2 12 4 23Z' fill='#e5383b'/>" +
    "<rect x='2' y='24' width='36' height='8' rx='4' fill='#ffffff'/>" +
    "<circle cx='30' cy='5.5' r='4.2' fill='#ffffff'/></svg>");

  // ---------- small bauble on a thin gold thread ----------
  function bauble(len, light, dark) {
    var cy = len + 22, h = len + 40;
    return { h: h, img: uri(
      "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 36 " + h + "'>" +
      "<defs><radialGradient id='g' cx='.35' cy='.3' r='.85'>" +
      "<stop offset='0' stop-color='" + light + "'/><stop offset='1' stop-color='" + dark + "'/>" +
      "</radialGradient></defs>" +
      "<line x1='18' y1='0' x2='18' y2='" + len + "' stroke='#d6b25e' stroke-width='1'/>" +
      "<rect x='14' y='" + len + "' width='8' height='6' rx='1.5' fill='#d6b25e'/>" +
      "<circle cx='18' cy='" + cy + "' r='16' fill='url(#g)'/>" +
      "<path d='M8.5 " + (cy - 3) + "a10 10 0 0 1 7-8' stroke='#fff' stroke-opacity='.5' " +
      "stroke-width='2' fill='none' stroke-linecap='round'/></svg>") };
  }
  var BAUBLES = [
    { b: bauble(10, '#ff8a8f', '#c4202e'), d: 0 },
    { b: bauble(30, '#6fcf9f', '#12664a'), d: -1.8 },
    { b: bauble(18, '#f3d98b', '#b98a1f'), d: -3.4 }
  ];

  var css =
    // header hat
    HAT_TARGET + '{position:relative}' +
    HAT_TARGET + '::before{content:"";position:absolute;left:-9px;top:-11px;width:26px;height:22px;' +
    'background:' + hat + ' center/contain no-repeat;transform:rotate(-16deg);pointer-events:none;z-index:2}' +
    // ornaments
    '.xmas-host{position:relative}' +
    '.xmas-orn{position:absolute;top:0;right:clamp(14px,5%,52px);display:flex;gap:12px;align-items:flex-start;' +
    'pointer-events:none;z-index:3}' +
    '.xmas-orn i{display:block;width:26px;background-repeat:no-repeat;background-size:100% 100%;' +
    'transform-origin:50% 0;filter:drop-shadow(0 2px 3px rgba(0,0,0,.18));' +
    (reduceMotion ? '' : 'animation:xmas-sway 6s ease-in-out infinite;') + '}' +
    '@keyframes xmas-sway{0%,100%{transform:rotate(-3.5deg)}50%{transform:rotate(3.5deg)}}' +
    '@media(max-width:760px){.xmas-orn{gap:8px;transform:scale(.78);transform-origin:100% 0}.xmas-orn i:nth-child(3){display:none}}' +
    // snow canvas
    '#xmas-snow{position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:9998}';

  var style = document.createElement('style');
  style.id = 'xmas-style';
  style.textContent = css;
  document.head.appendChild(style);

  // ---------- ornaments (re-applied when the SPA re-renders) ----------
  var sel = ORNAMENT_TARGETS.join(',');
  function decorate() {
    document.querySelectorAll(sel).forEach(function (el) {
      if (el.dataset.xmas) return;
      el.dataset.xmas = '1';
      el.classList.add('xmas-host');
      var wrap = document.createElement('div');
      wrap.className = 'xmas-orn';
      BAUBLES.forEach(function (o) {
        var i = document.createElement('i');
        i.style.backgroundImage = o.b.img;
        i.style.height = (o.b.h * 26 / 36) + 'px';
        i.style.animationDelay = o.d + 's';
        wrap.appendChild(i);
      });
      el.appendChild(wrap);
    });
  }
  var t;
  new MutationObserver(function () {
    clearTimeout(t); t = setTimeout(decorate, 120);
  }).observe(document.body, { childList: true, subtree: true });
  decorate();

  // ---------- soft snowfall ----------
  if (reduceMotion) return;
  var canvas = document.createElement('canvas');
  canvas.id = 'xmas-snow';
  document.body.appendChild(canvas);
  var ctx = canvas.getContext('2d');
  var W, H, flakes = [], raf;

  function size() {
    var dpr = window.devicePixelRatio || 1;
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = W * dpr; canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  function flake(anywhere) {
    return {
      x: Math.random() * W,
      y: anywhere ? Math.random() * H : -8,
      r: Math.random() * 1.8 + 0.8,
      v: Math.random() * 0.5 + 0.3,
      p: Math.random() * 6.28,
      a: Math.random() * 0.4 + 0.35
    };
  }
  function init() {
    size();
    var n = W < 600 ? Math.round(SNOW_COUNT * 0.55) : SNOW_COUNT;
    flakes = [];
    for (var i = 0; i < n; i++) flakes.push(flake(true));
  }
  function tick() {
    ctx.clearRect(0, 0, W, H);
    var dark = document.documentElement.dataset.theme === 'dark';
    var rgb = dark ? '255,255,255' : '125,170,215';      // visible on both themes
    for (var i = 0; i < flakes.length; i++) {
      var f = flakes[i];
      f.p += 0.008;
      f.y += f.v;
      f.x += Math.sin(f.p) * 0.35;
      if (f.y > H + 8) flakes[i] = flake(false);
      ctx.beginPath();
      ctx.fillStyle = 'rgba(' + rgb + ',' + f.a + ')';
      ctx.arc(f.x, f.y, f.r, 0, 6.2832);
      ctx.fill();
    }
    raf = requestAnimationFrame(tick);
  }
  window.addEventListener('resize', init);
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) cancelAnimationFrame(raf); else tick();
  });
  init(); tick();
})();
