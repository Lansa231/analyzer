/*!
 * paper-label.js – on phones, shows the FULL name of the selected paper
 * under every attendance "Paper" dropdown (the dropdown itself cuts long names).
 * Add before </body>:   <script src="paper-label.js" defer></script>
 */
(function () {
  // ids of the paper dropdowns in the attendance screens
  var IDS = ['eaP', 'eaLogP', 'taP', 'atP', 'dvAtP', 'dvAtP2'];

  var css =
    // stack the paper dropdown full-width on phones so more of the name fits
    '@media(max-width:760px){' +
    IDS.map(function (id) { return '.row>div:has(>#' + id + ')'; }).join(',') + '{flex:1 1 100%}' +
    '.paper-chip{display:block}}' +
    '.paper-chip{display:none;margin-top:8px;padding:8px 12px;border-radius:10px;' +
    'background:var(--brand-soft);color:var(--brand);font-weight:700;font-size:.84rem;' +
    'line-height:1.4;word-break:break-word}' +
    '.paper-chip small{display:block;font-weight:600;opacity:.75;font-size:.7rem;' +
    'text-transform:uppercase;letter-spacing:.06em;margin-bottom:2px}';
  var st = document.createElement('style');
  st.textContent = css;
  document.head.appendChild(st);

  function sync(sel) {
    var chip = sel.parentNode.querySelector('.paper-chip');
    if (!chip) {
      chip = document.createElement('div');
      chip.className = 'paper-chip';
      sel.insertAdjacentElement('afterend', chip);
    }
    var o = sel.options[sel.selectedIndex];
    chip.innerHTML = '<small>Selected paper</small>';
    chip.appendChild(document.createTextNode(o ? o.text : ''));
  }

  function scan() {
    IDS.forEach(function (id) {
      var s = document.getElementById(id);
      if (!s || s.dataset.paperLabel) return;
      s.dataset.paperLabel = '1';
      s.addEventListener('change', function () { sync(s); });
      sync(s);
    });
  }

  // the app re-renders its screens, so watch for the dropdowns appearing
  var t;
  new MutationObserver(function () { clearTimeout(t); t = setTimeout(scan, 60); })
    .observe(document.body, { childList: true, subtree: true });
  scan();
})();
