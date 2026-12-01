/*!
 * Christmas theme – drop-in, removable.
 * Add ONE line before </body> in index.html:
 *   <script src="christmas-theme.js"></script>
 * To remove later: delete that line (or set ENABLED = false).
 * It also switches itself off automatically after EXPIRES.
 * Test the "off" state anytime with  ?xmas=off  in the URL.
 */
(function () {
  // ===== SETTINGS =====
  var ENABLED = true;
  var EXPIRES = new Date('2027-01-03T00:00:00');   // auto-off date
  // CSS selectors of the cards/widgets that should get a Santa hat.
  // Change these to match your site's widget classes/ids.
  var HAT_SELECTORS = ['.card', '.widget', '.stat-card', '.dashboard-card', '.panel'];
  var SNOW_COUNT = 90;          // fewer flakes are used on phones automatically
  var LIGHTS_BAR = true;        // blinking lights strip at the top of the page
  // ====================

  if (!ENABLED || new Date() >= EXPIRES) return;
  if (/[?&]xmas=off/.test(location.search)) return;

  var reduceMotion = window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- Santa hat (inline SVG, no image files needed) ----------
  var hatSvg =
    "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 56'>" +
    "<path d='M8 44C10 22 26 6 46 8c-5 7-3 18 6 34Z' fill='#d62828'/>" +
    "<rect x='4' y='38' width='56' height='14' rx='7' fill='#fff'/>" +
    "<circle cx='47' cy='9' r='7' fill='#fff'/></svg>";
  var hatUrl = 'url("data:image/svg+xml,' + encodeURIComponent(hatSvg) + '")';

  var css =
    '.xmas-hat-host{position:relative}' +
    '.xmas-hat-host::before{content:"";position:absolute;top:-22px;left:-8px;width:46px;height:40px;' +
    'background:' + hatUrl + ' center/contain no-repeat;transform:rotate(-14deg);' +
    'pointer-events:none;z-index:5;filter:drop-shadow(0 1px 1px rgba(0,0,0,.25))}' +
    '#xmas-snow{position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:9999}' +
    '#xmas-lights{position:fixed;top:0;left:0;right:0;height:10px;pointer-events:none;z-index:10000;' +
    'background:repeating-linear-gradient(90deg,#e63946 0 12px,#2a9d8f 12px 24px,#f4d35e 24px 36px,#4ea8de 36px 48px);' +
    'opacity:.9;-webkit-mask:radial-gradient(circle 4px at 6px 5px,#000 98%,transparent) 0 0/24px 10px repeat-x;' +
    'mask:radial-gradient(circle 4px at 6px 5px,#000 98%,transparent) 0 0/24px 10px repeat-x;' +
    (reduceMotion ? '' : 'animation:xmas-blink 1.4s steps(2,jump-none) infinite;') + '}' +
    '@keyframes xmas-blink{0%{opacity:1}50%{opacity:.45}100%{opacity:1}}';

  var style = document.createElement('style');
  style.id = 'xmas-style';
  style.textContent = css;
  document.head.appendChild(style);

  // ---------- Hats on every widget (also ones added later by JS) ----------
  var selector = HAT_SELECTORS.join(',');
  function addHats(root) {
    (root.querySelectorAll ? root.querySelectorAll(selector) : []).forEach(function (el) {
      el.classList.add('xmas-hat-host');
    });
    if (root.matches && root.matches(selector)) root.classList.add('xmas-hat-host');
  }
  addHats(document);
  new MutationObserver(function (muts) {
    muts.forEach(function (m) {
      m.addedNodes.forEach(function (n) { if (n.nodeType === 1) addHats(n); });
    });
  }).observe(document.body, { childList: true, subtree: true });

  // ---------- Lights ----------
  if (LIGHTS_BAR) {
    var lights = document.createElement('div');
    lights.id = 'xmas-lights';
    document.body.appendChild(lights);
  }

  // ---------- Snowfall (canvas, pauses when the tab is hidden) ----------
  if (reduceMotion) return;
  var canvas = document.createElement('canvas');
  canvas.id = 'xmas-snow';
  document.body.appendChild(canvas);
  var ctx = canvas.getContext('2d');
  var W, H, flakes = [], raf;

  function resize() {
    var dpr = window.devicePixelRatio || 1;
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = W * dpr; canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  function make(randomY) {
    return {
      x: Math.random() * W,
      y: randomY ? Math.random() * H : -10,
      r: Math.random() * 2.8 + 1,
      s: Math.random() * 0.9 + 0.5,
      d: Math.random() * Math.PI * 2,
      o: Math.random() * 0.5 + 0.4
    };
  }
  function init() {
    resize();
    var n = W < 600 ? Math.round(SNOW_COUNT * 0.5) : SNOW_COUNT;
    flakes = [];
    for (var i = 0; i < n; i++) flakes.push(make(true));
  }
  function tick() {
    ctx.clearRect(0, 0, W, H);
    for (var i = 0; i < flakes.length; i++) {
      var f = flakes[i];
      f.d += 0.012;
      f.y += f.s;
      f.x += Math.sin(f.d) * 0.6;
      if (f.y > H + 10) flakes[i] = make(false);
      ctx.beginPath();
      ctx.fillStyle = 'rgba(255,255,255,' + f.o + ')';
      ctx.shadowColor = 'rgba(120,160,220,.8)';
      ctx.shadowBlur = 3;
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      ctx.fill();
    }
    raf = requestAnimationFrame(tick);
  }
  window.addEventListener('resize', init);
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) cancelAnimationFrame(raf); else tick();
  });
  init();
  tick();
})();
