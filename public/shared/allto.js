/*
 * allto shared layer: the project every product works on, and the product switcher.
 *
 * Plain JavaScript (no build step) so the consultation editor, which is a single HTML file,
 * can load it exactly like Place and Present do. Exposes window.Allto.
 *
 * The project lives in this browser's localStorage under "allto:project":
 *   { name, place, redLine: [[lng, lat], ...] (closed ring), updatedAt, source }
 * Each product records when it last took the shared project in ("allto:seen:<product>"), so a
 * change made in one product is picked up by the others the next time they open, or straight
 * away if they are open in another tab.
 */
(function () {
  'use strict';

  var KEY = 'allto:project';
  var PRODUCTS = [
    { id: 'consultation', label: 'Consultation', path: 'consultation/index.html', blurb: 'Build the public consultation site: scenes, map, questions and feedback.' },
    { id: 'present', label: 'Present', path: 'present/index.html', blurb: 'Present the project to clients, committees and the public from the same material.' },
    { id: 'ultrahand', label: 'Place', path: 'ultrahand/index.html', blurb: 'Design and constraints: red line, designations, axonometric, atlas and building passports.' },
  ];

  // Work out the site root from this script's own address, so links work locally and on Pages.
  var me = document.currentScript && document.currentScript.src;
  var ROOT = me ? me.replace(/shared\/allto\.js(\?.*)?$/, '') : './';

  function read() {
    try {
      return JSON.parse(localStorage.getItem(KEY) || 'null') || {};
    } catch (e) {
      return {};
    }
  }

  function write(p) {
    try {
      localStorage.setItem(KEY, JSON.stringify(p));
    } catch (e) { /* storage blocked */ }
    listeners.forEach(function (fn) { fn(p); });
  }

  var listeners = [];
  var meP = null;

  var FILE_FORMAT = 'allto-project';
  // What belongs to the project. Per-person preferences (theme, guides, snapping) stay out of it.
  var FILE_KEYS = ['allto:project', 'consultation_builder_project', 'ultrahand:last', 'ultrahand:mp-export'];
  var FILE_PREFIXES = ['present:project', 'ultrahand:site', 'ultrahand:mp-export:', 'ultrahand:ref:', 'ultrahand:placediag:'];
  var flushers = [];
  // Everything that belongs to a project, for starting a new one (fileKeys plus caches that aren't saved in files).
  var PROJECT_KEY_RE = /^(allto:project$|consultation_builder_project$|ultrahand:last$|ultrahand:mp-export|ultrahand:site|ultrahand:ref:|ultrahand:landstack:|ultrahand:placediag:|present:project)/;
  function extraProjectKeys() {
    var out = [];
    try {
      for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); if (k && /^ultrahand:landstack:/.test(k)) out.push(k); }
    } catch (e) { /* storage blocked */ }
    return out;
  }
  /** The New project question: save first, start new without saving, or cancel. */
  var DIALOG_CSS = '.allto-dialog { position: fixed; inset: 0; z-index: 10000; background: rgba(20, 20, 20, 0.45); display: grid; place-items: center; padding: 16px; font-family: \'Plus Jakarta Sans\', system-ui, sans-serif; } .allto-dialog__card { background: #fff; color: #141414; max-width: 440px; width: 100%; border-radius: 10px; padding: 22px 22px 18px; box-shadow: 0 18px 50px rgba(0, 0, 0, 0.25); } .allto-dialog__card h2 { margin: 0 0 8px; font-size: 18px; font-weight: 700; } .allto-dialog__card p { margin: 0 0 16px; font-size: 14px; line-height: 1.5; color: #4a4946; } .allto-dialog__actions { display: flex; flex-wrap: wrap; gap: 8px; } .allto-dialog__actions button { font: inherit; font-size: 13.5px; font-weight: 600; padding: 8px 14px; border-radius: 7px; border: 1px solid #d6d5d0; background: #fff; color: #141414; cursor: pointer; } .allto-dialog__actions button.primary { background: #141414; color: #fff; border-color: #141414; } .allto-dialog__actions button:focus-visible { outline: 2px solid #2433e0; outline-offset: 2px; }';
  function askNew() {
    if (!document.getElementById('allto-dialog-css')) { var st = document.createElement('style'); st.id = 'allto-dialog-css'; st.textContent = DIALOG_CSS; document.head.appendChild(st); }
    return new Promise(function (resolve) {
      var box = document.createElement('div');
      box.className = 'allto-dialog';
      box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-labelledby', 'alltoNewTitle');
      box.innerHTML = '<div class="allto-dialog__card"><h2 id="alltoNewTitle">Start a new project?</h2>'
        + '<p>This clears the project in Consultation, Present and Place (all its sites) in this browser. Your settings stay.</p>'
        + '<div class="allto-dialog__actions"><button type="button" data-a="save" class="primary">Save this one, then start new</button>'
        + '<button type="button" data-a="discard">Start new without saving</button><button type="button" data-a="cancel">Cancel</button></div></div>';
      var done = function (a) { box.remove(); document.removeEventListener('keydown', esc, true); resolve(a); };
      var esc = function (e) { if (e.key === 'Escape') { e.stopPropagation(); done('cancel'); } };
      box.addEventListener('click', function (e) { var b = e.target.closest('[data-a]'); if (b) done(b.getAttribute('data-a')); else if (e.target === box) done('cancel'); });
      document.addEventListener('keydown', esc, true);
      document.body.appendChild(box);
      box.querySelector('[data-a=save]').focus();
    });
  }
  /** The big project entries load from IndexedDB (allto-store.js): read or write the file only once they have. */
  function storeReady() { return window.alltoStore ? window.alltoStore.ready : Promise.resolve(); }
  function fileKeys() {
    var out = FILE_KEYS.slice();
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (out.indexOf(k) < 0 && FILE_PREFIXES.some(function (p) { return k.indexOf(p) === 0; })) out.push(k);
      }
    } catch (e) { /* storage blocked */ }
    return out;
  }
  function gzip(text) {
    if (typeof CompressionStream === 'undefined') return Promise.resolve(new Blob([text], { type: 'application/json' }));
    return new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).blob()
      .then(function (b) { return new Blob([b], { type: 'application/x-allto' }); });
  }


  // ---------------------------------------------------------------- team projects (the shared list)
  // Which team project this browser's project is: { id, etag, name, hash }. Per browser, never in a file.
  var CLOUD_KEY = 'allto:cloud';
  // The team project as it was when this browser last opened or saved it (pictures as references): what a save
  // that crosses with someone else's is combined against. And this page's place in the project's live room.
  var BASE_KEY = 'allto:cloud-base', LIVE_KEY = 'allto:live';
  function cloudLink() { try { return JSON.parse(localStorage.getItem(CLOUD_KEY) || 'null'); } catch (e) { return null; } }
  function setCloudLink(v) {
    var was = cloudLink();
    try {
      if (v) localStorage.setItem(CLOUD_KEY, JSON.stringify(v)); else localStorage.removeItem(CLOUD_KEY);
      if (!v || !was || was.id !== v.id) { localStorage.removeItem(BASE_KEY); localStorage.removeItem(LIVE_KEY); }
    } catch (e) { /* storage blocked */ }
    listeners.forEach(function (fn) { fn(read()); });
  }
  function readBase(id) { try { var b = JSON.parse(localStorage.getItem(BASE_KEY) || 'null'); return b && b.id === id ? b.store : null; } catch (e) { return null; } }
  function writeBase(id, store) { try { if (store) localStorage.setItem(BASE_KEY, JSON.stringify({ id: id, store: store })); else localStorage.removeItem(BASE_KEY); } catch (e) { /* too big for this browser: no combining */ } }
  /** Fingerprints of each part of the project, so a part covered by the live room can be left out. */
  function hashesOf(store) { var o = {}; Object.keys(store).forEach(function (k) { var x = {}; x[k] = store[k]; o[k] = hashOf(x); }); return o; }
  /** A quick fingerprint of the project's content, to tell whether it changed since it was saved or opened. */
  function hashOf(store) {
    var str = Object.keys(store).sort().map(function (k) { return k + '=' + JSON.stringify(store[k]); }).join('\n'), h = 2166136261;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(36) + ':' + str.length;
  }
  function hasContent(store) { return Object.keys(store).some(function (k) { return k !== 'allto:project'; }) || !!(store['allto:project'] && store['allto:project'].redLine); }
  function enc(v) { return encodeURIComponent(String(v || '')); }
  function newId(name) {
    var slug = String(name || 'project').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'project';
    var rnd = Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);
    return (slug.charAt(0).match(/[a-z0-9]/) ? slug : 'p' + slug) + '-' + rnd;
  }
  /** A red line small enough to travel with the list (at most 40 points, 5 decimals). */
  function smallRing(ring) {
    if (!ring || ring.length < 4) return '';
    var step = Math.max(1, Math.ceil(ring.length / 40)), out = [];
    for (var i = 0; i < ring.length; i += step) out.push([+(+ring[i][0]).toFixed(5), +(+ring[i][1]).toFixed(5)]);
    out.push(out[0]);
    return JSON.stringify(out);
  }
  function productsIn(store) {
    var ks = Object.keys(store), out = [];
    if (store.consultation_builder_project) out.push('consultation');
    if (ks.some(function (k) { return k.indexOf('present:project') === 0; })) out.push('present');
    if (ks.some(function (k) { return /^ultrahand:(site|last)/.test(k); })) out.push('place');
    return out.join(',');
  }
  function ago(iso) {
    if (!iso) return '';
    var t = new Date(iso), s = (Date.now() - t.getTime()) / 1000;
    if (s < 60) return 'just now';
    if (s < 3600) return Math.round(s / 60) + ' min ago';
    if (s < 86400 && t.getDate() === new Date().getDate()) return 'today at ' + t.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    return t.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: t.getFullYear() === new Date().getFullYear() ? undefined : 'numeric', hour: '2-digit', minute: '2-digit' });
  }
  function nameOf(email) { var e = String(email || ''), m = cloudMe && cloudMe.email; return !e ? 'someone' : e === m ? 'you' : e.split('@')[0].replace(/[._]+/g, ' ').replace(/\b\w/g, function (c) { return c.toUpperCase(); }); }
  var cloudP = null, cloudMe = null;
  // Set when allto itself moves the page on (opening or starting a project): the editors' "leave this page?" checks stay quiet.
  var leaving = false;

  /**
   * A small dialog. opts: { title, text, input: { value, label }, buttons: [{ id, label, primary }] }.
   * Resolves to { id, value } ('cancel' for Escape or a click outside).
   */
  function dialog(opts) {
    if (!document.getElementById('allto-dialog-css')) { var st = document.createElement('style'); st.id = 'allto-dialog-css'; st.textContent = DIALOG_CSS; document.head.appendChild(st); }
    return new Promise(function (resolve) {
      var box = document.createElement('div');
      box.className = 'allto-dialog';
      box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-labelledby', 'alltoDlgTitle');
      box.innerHTML = '<div class="allto-dialog__card"><h2 id="alltoDlgTitle">' + escapeHtml(opts.title || '') + '</h2>'
        + (opts.text ? '<p>' + opts.text + '</p>' : '')
        + (opts.input ? '<label class="allto-dialog__label">' + escapeHtml(opts.input.label || '') + '<input type="text" class="allto-dialog__input" value="' + escapeHtml(opts.input.value || '') + '"></label>' : '')
        + '<div class="allto-dialog__actions">' + opts.buttons.map(function (b) { return '<button type="button" data-a="' + b.id + '"' + (b.primary ? ' class="primary"' : '') + '>' + escapeHtml(b.label) + '</button>'; }).join('') + '</div></div>';
      var inp = box.querySelector('input');
      var done = function (a) { box.remove(); document.removeEventListener('keydown', key, true); resolve({ id: a, value: inp ? inp.value.trim() : '' }); };
      var key = function (e) {
        if (e.key === 'Escape') { e.stopPropagation(); done('cancel'); }
        else if (e.key === 'Enter' && inp && document.activeElement === inp) { e.preventDefault(); var p = opts.buttons.filter(function (b) { return b.primary; })[0]; if (p && inp.value.trim()) done(p.id); }
      };
      box.addEventListener('click', function (e) {
        var b = e.target.closest('[data-a]');
        if (b) { if (inp && !inp.value.trim() && b.classList.contains('primary')) { inp.focus(); return; } done(b.getAttribute('data-a')); }
        else if (e.target === box) done('cancel');
      });
      document.addEventListener('keydown', key, true);
      document.body.appendChild(box);
      (inp || box.querySelector('button.primary') || box.querySelector('button')).focus();
      if (inp) inp.select();
    });
  }
  /** A small menu under a button. items: [{ label, sub, run, disabled }]. */
  function menu(anchor, items) {
    var old = document.querySelector('.allto-menu'); if (old) { old.remove(); if (old._for === anchor) return; }
    var m = document.createElement('div');
    m.className = 'allto-menu'; m._for = anchor; m.setAttribute('role', 'menu');
    m.innerHTML = items.map(function (it, i) { return '<button type="button" role="menuitem" data-i="' + i + '"' + (it.disabled ? ' disabled' : '') + '>' + escapeHtml(it.label) + (it.sub ? '<small>' + escapeHtml(it.sub) + '</small>' : '') + '</button>'; }).join('');
    document.body.appendChild(m);
    var r = anchor.getBoundingClientRect(), w = m.offsetWidth;
    m.style.top = Math.round(r.bottom + 6) + 'px';
    m.style.left = Math.round(Math.max(8, Math.min(window.innerWidth - w - 8, r.left))) + 'px';
    var close = function () { m.remove(); document.removeEventListener('mousedown', out, true); document.removeEventListener('keydown', esc, true); };
    var out = function (e) { if (!m.contains(e.target) && e.target !== anchor && !anchor.contains(e.target)) close(); };
    var esc = function (e) { if (e.key === 'Escape') { e.stopPropagation(); close(); anchor.focus(); } };
    m.addEventListener('click', function (e) { var b = e.target.closest('[data-i]'); if (!b || b.disabled) return; close(); items[+b.getAttribute('data-i')].run(); });
    setTimeout(function () { document.addEventListener('mousedown', out, true); document.addEventListener('keydown', esc, true); }, 0);
    var first = m.querySelector('button:not([disabled])'); if (first) first.focus();
  }
  var MENU_CSS = '.allto-menu{position:fixed;z-index:10001;min-width:240px;background:#fff;color:#141414;border:1px solid #d6d5d0;border-radius:9px;box-shadow:0 12px 36px rgba(0,0,0,.18);padding:5px;font:500 13.5px/1.3 \'Plus Jakarta Sans\',system-ui,sans-serif}'
    + '.allto-menu button{display:block;width:100%;text-align:left;background:none;border:0;border-radius:6px;padding:9px 11px;font:inherit;color:inherit;cursor:pointer}.allto-menu button:hover,.allto-menu button:focus-visible{background:#f1f0ec;outline:none}'
    + '.allto-menu button[disabled]{opacity:.45;cursor:default}.allto-menu small{display:block;font-weight:400;font-size:11.5px;color:#6f6e69;margin-top:3px}'
    + '.allto-dialog__label{display:block;font-size:12.5px;font-weight:600;color:#4a4946;margin:0 0 16px}.allto-dialog__input{display:block;width:100%;box-sizing:border-box;margin-top:6px;font:inherit;font-size:14px;font-weight:400;padding:9px 11px;border:1px solid #d6d5d0;border-radius:7px}'
    + '.allto-dialog__input:focus{outline:2px solid #2433e0;outline-offset:1px}';
  (function () { var st = document.createElement('style'); st.textContent = MENU_CSS; (document.head || document.documentElement).appendChild(st); })();

  function closeRing(ring) {
    if (!ring || ring.length < 3) return null;
    var a = ring[0], b = ring[ring.length - 1];
    return a[0] === b[0] && a[1] === b[1] ? ring : ring.concat([a]);
  }

  function sameRing(a, b) {
    return JSON.stringify(a || null) === JSON.stringify(b || null);
  }

  var Allto = {
    PRODUCTS: PRODUCTS,
    ROOT: ROOT,
    url: function (id) {
      var p = PRODUCTS.filter(function (x) { return x.id === id; })[0];
      return ROOT + (p ? p.path : 'index.html');
    },

    /** The shared project ({} when nothing has been started). */
    project: read,

    /**
     * Update the shared project. `patch` may hold name, place and redLine (a ring of [lng, lat]).
     * Nothing is written if nothing changed. Returns the project.
     */
    update: function (patch, source) {
      var p = read();
      var changed = false;
      if (patch.redLine !== undefined) {
        var ring = closeRing(patch.redLine);
        if (ring && !sameRing(ring, p.redLine)) { p.redLine = ring; changed = true; }
      }
      ['name', 'place'].forEach(function (k) {
        if (patch[k] && patch[k] !== p[k]) { p[k] = patch[k]; changed = true; }
      });
      if (!changed) return p;
      p.updatedAt = Date.now();
      p.source = source;
      write(p);
      Allto.markSeen(source);
      return p;
    },

    /** Forget the shared project (the products keep their own copies). */
    clear: function () {
      try { localStorage.removeItem(KEY); } catch (e) { /* storage blocked */ }
      listeners.forEach(function (fn) { fn({}); });
    },

    /** True when another product changed the project since `product` last took it in. */
    hasNews: function (product) {
      var p = read();
      if (!p.updatedAt || p.source === product) return false;
      var seen = 0;
      try { seen = +(localStorage.getItem('allto:seen:' + product) || 0); } catch (e) { /* ignore */ }
      return p.updatedAt > seen;
    },

    markSeen: function (product) {
      try { localStorage.setItem('allto:seen:' + product, String(Date.now())); } catch (e) { /* ignore */ }
    },

    /** Call fn(project) whenever the project changes, here or in another tab. */
    onChange: function (fn) {
      listeners.push(fn);
    },

    productLabel: function (id) {
      var p = PRODUCTS.filter(function (x) { return x.id === id; })[0];
      return p ? p.label : id;
    },

    /**
     * Put the allto product switcher into `host`.
     * opts.active: current product id. opts.theme: 'light' (default) or 'dark'.
     * opts.logo: false to leave the logo out (when the page shows its own).
     */
    mountSwitcher: function (host, opts) {
      opts = opts || {};
      if (!host) return null;
      var nav = document.createElement('nav');
      nav.className = 'allto-switch' + (opts.theme === 'dark' ? ' allto-switch--dark' : '');
      nav.setAttribute('aria-label', 'allto products');
      var html = '';
      if (opts.logo !== false) {
        var logo = ROOT + 'shared/' + (opts.theme === 'dark' ? 'allto-logo-dark-bg.svg' : 'allto-logo.svg');
        html += '<a class="allto-switch__home" href="' + ROOT + 'index.html" title="allto home"><img src="' + logo + '" alt="allto*"></a>';
      }
      html += '<span class="allto-switch__tabs">';
      PRODUCTS.forEach(function (p) {
        var on = p.id === opts.active;
        html += '<a href="' + ROOT + p.path + '"' + (on ? ' class="on" aria-current="page"' : '') + '>' + p.label + '</a>';
      });
      html += '</span>';
      if (opts.file !== false) html += '<span class="allto-switch__file"><button type="button" data-allto-file="new" title="Start a new, empty project (offers to save this one first)">New</button><button type="button" data-allto-file="save" title="Save the whole project (Consultation, Present and Place) to team projects, or as a .allto file">Save</button><button type="button" data-allto-file="open" title="Open a team project or a .allto file">Open</button></span>';
      nav.innerHTML = html;
      nav.addEventListener('click', function (e) {
        // Moving between the products keeps the same project: no "leave this page?" there.
        if (e.target.closest && e.target.closest('.allto-switch__tabs a, .allto-switch__home')) leaving = true;
        var b = e.target.closest && e.target.closest('[data-allto-file]'); if (!b) return;
        var act = b.getAttribute('data-allto-file');
        if (act === 'save') Allto.saveMenu(b); else if (act === 'new') Allto.newProject(); else Allto.openMenu(b);
      });
      host.appendChild(nav);
      Allto.whoAmI().then(function (me) {
        if (!me || !me.email) return;
        var who = document.createElement('span');
        who.className = 'allto-me';
        who.innerHTML = escapeHtml(me.email) + ' · <a href="' + ROOT + 'cdn-cgi/access/logout">Sign out</a>';
        nav.appendChild(who);
      });
      return nav;
    },

    /** A small project chip: name and whether a red line is shared. */
    mountProjectChip: function (host, opts) {
      opts = opts || {};
      if (!host) return null;
      var chip = document.createElement('span');
      chip.className = 'allto-chip' + (opts.theme === 'dark' ? ' allto-chip--dark' : '');
      function render() {
        var p = read();
        chip.innerHTML = p.name || p.redLine
          ? '<span class="allto-chip__dot' + (p.redLine ? ' on' : '') + '"></span>' + escapeHtml(p.name || 'Untitled project') +
            (p.redLine ? '<span class="allto-chip__meta">red line shared</span>' : '')
          : '<span class="allto-chip__dot"></span>No shared project yet';
        var l = cloudLink();
        if (l) chip.innerHTML += '<span class="allto-chip__meta">team project</span>';
        chip.title = p.updatedAt ? 'Last changed in ' + Allto.productLabel(p.source) + ', ' + new Date(p.updatedAt).toLocaleString('en-GB') : '';
      }
      render();
      Allto.onChange(render);
      host.appendChild(chip);
      return chip;
    },

    /**
     * The allto intro animation, once per browser session (opts.force to replay).
     * It belongs at the start of allto, not inside a tool; published consultation sites and
     * exported presentations carry their own copy so the public sees it too.
     */
    playIntro: function (opts) {
      opts = opts || {};
      try {
        if (!opts.force && sessionStorage.getItem('allto:intro')) return;
        sessionStorage.setItem('allto:intro', '1');
      } catch (e) { /* storage blocked: play it */ }
      if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      var box = document.createElement('div');
      box.className = 'allto-intro';
      box.setAttribute('role', 'presentation');
      box.innerHTML = '<img src="' + ROOT + 'shared/allto-intro.gif?' + Date.now() + '" alt=""><button class="allto-intro__skip" type="button">Skip</button>';
      document.body.appendChild(box);
      var img = box.querySelector('img');
      var done = false;
      function close() {
        if (done) return;
        done = true;
        box.classList.add('out');
        setTimeout(function () { box.remove(); }, 650);
      }
      img.addEventListener('load', function () { box.classList.add('ready'); setTimeout(close, 5100); });
      box.addEventListener('click', close);
      document.addEventListener('keydown', function esc(e) { if (e.key === 'Escape') { close(); document.removeEventListener('keydown', esc); } });
      setTimeout(close, 6500); // in case the animation can't load
    },

    /**
     * Who is signed in, when allto is served by its Cloudflare Worker behind Cloudflare Access.
     * Resolves to { email, unlocked } or null (elsewhere, e.g. a local copy).
     */
    whoAmI: function () {
      if (!meP) meP = fetch(ROOT + 'me', { credentials: 'same-origin' })
        .then(function (r) { return r.ok && /json/.test(r.headers.get('content-type') || '') ? r.json() : null; })
        .catch(function () { return null; });
      return meP;
    },

    /**
     * The .allto project file: everything allto keeps in this browser for the project
     * (the shared project, the consultation project, the Place site and anything Present
     * saves), in one file. It is JSON, gzip-compressed where the browser supports it.
     */
    FILE_FORMAT: FILE_FORMAT,

    /** Run fn() just before a project file is written, so a product can store its latest state. */
    beforeSave: function (fn) { flushers.push(fn); },

    /** The project as one object (what goes in the file). */
    fileData: function () {
      flushers.forEach(function (fn) { try { fn(); } catch (e) { /* keep going */ } });
      var store = {};
      fileKeys().forEach(function (k) {
        var v = null;
        try { v = localStorage.getItem(k); } catch (e) { /* storage blocked */ }
        if (v == null) return;
        try { store[k] = JSON.parse(v); } catch (e) { store[k] = v; }
      });
      var p = store['allto:project'] || {}, c = store['consultation_builder_project'] || {};
      return { format: FILE_FORMAT, version: 1, savedAt: new Date().toISOString(), name: p.name || c.siteTitle || c.name || 'allto project', store: store };
    },

    /** Download the project as name.allto. */
    saveFile: function () {
      return storeReady().then(Allto.saveFileNow);
    },
    saveFileNow: function () {
      var data = Allto.fileData();
      var json = JSON.stringify(data);
      var name = String(data.name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'project';
      return gzip(json).then(function (blob) {
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = name + '.allto';
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
        Allto.notify('Saved ' + name + '.allto');
        return name + '.allto';
      });
    },

    /** Read a .allto file (or a consultation .json saved before .allto existed) into a project object. */
    readFile: function (file) {
      return readText(file).then(assets.resolve).then(function (text) { return parseProject(text, file.name); });
    },

    /**
     * Open a project file: it replaces what this browser holds for the project in every
     * product, then reloads the page so the product starts from the file.
     */
    openFile: function (file) {
      return storeReady().then(function () { return Allto.readFile(file); }).then(function (d) {
        setCloudLink(null); // a file is its own copy, not the team project
        return openData(d, file.name);
      });
    },

    /** Team projects: the shared list kept by the allto Worker. Everything resolves, or rejects with a readable message. */
    cloud: {
      /** { storage, me: { email, role }, canClaim, projects } or null where there is no list (a local copy, GitHub Pages). */
      status: function (fresh) {
        if (!cloudP || fresh) cloudP = fetch(ROOT + 'projects', { credentials: 'same-origin', cache: 'no-store' })
          .then(function (r) { return r.ok && /json/.test(r.headers.get('content-type') || '') ? r.json() : null; })
          .then(function (j) { if (j && j.me) cloudMe = j.me; return j; })
          .catch(function () { return null; });
        return cloudP;
      },
      /** The team project this browser's project is, if it is one: { id, etag, name }. */
      link: function () { return cloudLink(); },
      /** True when the project here changed since it was last saved to (or opened from) the list. */
      changed: function () { var l = cloudLink(); return storeReady().then(function () { var st = Allto.fileData().store; return !l ? hasContent(st) : l.fresh || !l.hash ? false : hashOf(st) !== l.hash; }); },
      /** changed(), answered straight away: false until the project store has loaded. For "leave this page?" checks. */
      changedNow: function () {
        var l = cloudLink(); if (!l || l.fresh || !l.hash) return false;
        if (window.alltoStore && alltoStore.isReady && !alltoStore.isReady()) return false;
        try {
          var st = Allto.fileData().store;
          // A part the live room has (everything sent, someone else saving it) isn't this page's to save.
          var skip = live.covered();
          if (!skip || !l.hashes) return hashOf(st) !== l.hash;
          var now = hashesOf(st), ks = {};
          Object.keys(now).concat(Object.keys(l.hashes)).forEach(function (k) { ks[k] = 1; });
          // The shared record (name, place, red line) is copied from that part as it changes, so it's covered too.
          return Object.keys(ks).some(function (k) { return k !== skip && k !== 'allto:project' && now[k] !== l.hashes[k]; });
        } catch (e) { return false; }
      },
      /** Say which part of the project a product running on this page holds in memory: key (a store key or a
       *  RegExp) and apply(key, value), which puts a combined value in place (or null when it can't). */
      own: function (key, apply) { owners.push({ key: key, apply: apply }); },
      save: function (opts) { return cloudSave(opts || {}); },
      open: function (id, opts) { return cloudOpen(id, opts || {}); },
      openVersion: function (id, v, opts) { return cloudOpen(id, Object.assign({ version: v }, opts || {})); },
      remove: function (id) {
        return api('projects/' + id, { method: 'DELETE' }).then(function () { var l = cloudLink(); if (l && l.id === id) setCloudLink(null); return true; });
      },
      versions: function (id) { return api('projects/' + id + '/versions').then(function (j) { return j.versions; }); },
      download: function (id, name) {
        return fetch(ROOT + 'projects/' + id, { credentials: 'same-origin' }).then(function (r) { if (!r.ok) throw new Error('Could not fetch the project (' + r.status + ')'); return r.blob(); })
          .then(readText).then(assets.resolve).then(gzip).then(function (b) {
          var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([b], { type: 'application/x-allto' }));
          a.download = (String(name || id).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'project') + '.allto';
          document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
        });
      },
      team: function () { return api('projects/team'); },
      /** Publishing a site to Cloudflare Pages: list(), status(site), ensure(site, { analytics }), send(site, { name, files }), stats(site, days), addDomain(site, name), removeDomain(site, name), preview, comments, resolve, schedule, unschedule. */
      publish: {
        list: function () { return api('projects/publish'); },
        status: function (site) { return api('projects/publish/' + site); },
        ensure: function (site, opts) { return api('projects/publish/' + site + '/project' + (opts && opts.analytics === false ? '?analytics=0' : ''), { method: 'POST' }); },
        stats: function (site, days) { return api('projects/publish/' + site + '/stats?days=' + (days || 30)); },
        send: function (site, body) { return api('projects/publish/' + site, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); },
        addDomain: function (site, name) { return api('projects/publish/' + site + '/domain', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: name }) }); },
        removeDomain: function (site, name) { return api('projects/publish/' + site + '/domain/' + encodeURIComponent(name), { method: 'DELETE' }); },
        /** A preview for the client, with comments: { url }. */
        preview: function (site, body) { return api('projects/publish/' + site + '/preview', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); },
        comments: function (site) { return api('projects/publish/' + site + '/comments').then(function (j) { return j.comments || []; }); },
        resolve: function (site, id) { return api('projects/publish/' + site + '/comments/' + encodeURIComponent(id), { method: 'DELETE' }); },
        /** Publish later: schedule(site, { at, name, files }), unschedule(site). */
        schedule: function (site, body) { return api('projects/publish/' + site + '/schedule', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); },
        unschedule: function (site) { return api('projects/publish/' + site + '/schedule', { method: 'DELETE' }); },
        /** DNS for the account's domains (admins): dnsZones() → { ready, zones }, dnsRecords(zone), dnsAdd(zone, rec), dnsChange(zone, id, rec), dnsRemove(zone, id), dnsSecurity(zone), dnsSecure(zone, 'dnssec'|'https'|'tls'), dnsLog(zone). */
        dnsZones: function () { return api('projects/dns'); },
        dnsRecords: function (z) { return api('projects/dns/' + z + '/records'); },
        dnsAdd: function (z, rec) { return api('projects/dns/' + z + '/records', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(rec) }); },
        dnsChange: function (z, id, rec) { return api('projects/dns/' + z + '/records/' + id, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(rec) }); },
        dnsRemove: function (z, id) { return api('projects/dns/' + z + '/records/' + id, { method: 'DELETE' }); },
        dnsSecurity: function (z) { return api('projects/dns/' + z + '/security'); },
        dnsSecure: function (z, what) { return api('projects/dns/' + z + '/security', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ what: what }) }); },
        dnsLog: function (z) { return api('projects/dns/' + z + '/log'); },
      },
      /** The team library of website sections and pages: list() → { items }, get(id) → { name, kind, data }, put(id, { name, kind, data }), remove(id). */
      library: {
        list: function () { return api('projects/library'); },
        get: function (id) { return api('projects/library/' + id); },
        put: function (id, item) { return api('projects/library/' + id, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(item) }); },
        remove: function (id) { return api('projects/library/' + id, { method: 'DELETE' }); },
      },
      setTeam: function (members) { return api('projects/team', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ members: members }) }); },
      claim: function () { return api('projects/team/claim', { method: 'POST' }).then(function (j) { cloudP = null; return j; }); },
      ago: ago,
      nameOf: nameOf,
    },

    /**
     * The Save button: to the team list where there is one (with a .allto download as the other choice),
     * otherwise a .allto file as before. anchor: the button, for the menu.
     */
    saveMenu: function (anchor) {
      return Allto.cloud.status().then(function (st) {
        if (!st || !st.storage) return Allto.saveFile();
        var l = cloudLink(), admin = st.me && st.me.role === 'admin', items = [];
        if (l) items.push({ label: 'Save to team projects', sub: '“' + (l.name || 'Untitled') + '”, so everyone sees this version', run: function () { cloudSave({}); } });
        if (admin) items.push({ label: l ? 'Save as a new team project…' : 'Add to team projects…', sub: l ? 'A separate copy in the list' : 'So the team can find and open it', run: function () { cloudSave({ asNew: true }); } });
        if (!l && !admin) items.push({ label: 'Add to team projects', sub: 'Only an admin can add projects to the list', disabled: true, run: function () {} });
        items.push({ label: 'Download a .allto file', sub: 'A copy to keep or send', run: function () { Allto.saveFile(); } });
        if (l) items.push(autoOn()
          ? { label: 'Turn autosave off', sub: 'Autosave saves to team projects about once a minute while you work', run: function () { Allto.cloud.autosave.set(false); Allto.notify('Autosave is off in this browser. Save when you’re ready.'); } }
          : { label: 'Turn autosave on', sub: 'Save to team projects about once a minute while you work', run: function () { Allto.cloud.autosave.set(true); Allto.notify('Autosave is on'); } });
        menu(anchor, items);
      });
    },
    /** The Open button: the team list or a .allto file. pickFile: how the page asks for a file (defaults to Allto.pickFile). */
    openMenu: function (anchor, pickFile) {
      return Allto.cloud.status().then(function (st) {
        if (!st || !st.storage) return (pickFile || Allto.pickFile)();
        menu(anchor, [
          { label: 'Team projects…', sub: 'Everything the team has saved', run: function () { Allto.leave(ROOT + 'index.html#projects'); } },
          { label: 'A .allto file…', sub: 'From your computer or a drive', run: function () { (pickFile || Allto.pickFile)(); } },
        ]);
      });
    },

    /**
     * Start a new, empty project: offer to save this one as a .allto file first, then clear the project in
     * every product (Consultation, Present, Place and its sites) and reload. Personal settings stay.
     */
    newProject: function () {
      return storeReady().then(function () {
        return askNew().then(function (choice) {
          if (choice === 'cancel') return false;
          var saved = choice !== 'save' ? Promise.resolve(true) : cloudLink() ? cloudSave({}).then(function (p) { return !!p; }) : Allto.saveFile().then(function () { return new Promise(function (r) { setTimeout(function () { r(true); }, 1200); }); });
          return saved.then(function (ok) {
            if (!ok) return false;
            // Nothing may write the old project back while it is cleared (a pending autosave, say).
            var keys = fileKeys().concat(extraProjectKeys(), [CLOUD_KEY, BASE_KEY, LIVE_KEY]);
            keys.forEach(function (k) { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } });
            if (window.alltoStore && alltoStore.freeze) alltoStore.freeze(PROJECT_KEY_RE);
            try { sessionStorage.setItem('allto:opened', '\u0001new'); } catch (e) { /* ignore */ }
            return (window.alltoStore ? alltoStore.flush() : Promise.resolve()).then(function () { leaving = true; location.reload(); return true; });
          });
        });
      });
    },

    /** The team projects list (the allto home page). */
    dashboardUrl: function () { return ROOT + 'index.html#projects'; },
    /** Go to url without the editors asking whether to leave (they've asked already). */
    leave: function (url) {
      leaving = true;
      return (window.alltoStore ? alltoStore.flush() : Promise.resolve()).then(function () { location.href = url; });
    },
    leaving: function () { return leaving; },

    /** Ask for a project file and open it. */
    pickFile: function () {
      var inp = document.createElement('input');
      inp.type = 'file'; inp.accept = '.allto,.json,application/json,application/gzip';
      inp.onchange = function () {
        var f = inp.files && inp.files[0]; if (!f) return;
        if (!confirm('Open \u201c' + f.name + '\u201d? It replaces the project currently open in allto (Consultation, Present and Place). Save first if you want to keep it.')) return;
        Allto.openFile(f).catch(function (e) { alert('Could not open the file: ' + (e && e.message || e)); });
      };
      inp.click();
    },

    /** A short notice in the corner, e.g. "Red line updated from Place". */
    notify: function (msg) {
      var n = document.createElement('div');
      n.className = 'allto-note';
      n.setAttribute('role', 'status');
      n.textContent = msg;
      document.body.appendChild(n);
      setTimeout(function () { n.classList.add('out'); }, 3800);
      setTimeout(function () { n.remove(); }, 4400);
    },
  };

  /** A project file's text, compressed or not. */
  function readText(file) {
    return file.arrayBuffer().then(function (buf) {
      var b = new Uint8Array(buf);
      if (b[0] === 0x1f && b[1] === 0x8b) {
        if (typeof DecompressionStream === 'undefined') throw new Error('This browser can\u2019t open compressed project files.');
        return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
      }
      return new TextDecoder().decode(buf);
    });
  }
  function parseProject(text, fileName) {
    var d = JSON.parse(text);
    if (d && d.format === FILE_FORMAT && d.store) return d;
    if (d && Array.isArray(d.scenes)) return { format: FILE_FORMAT, version: 1, name: d.siteTitle || d.name || fileName, store: { consultation_builder_project: d }, legacy: true };
    throw new Error('This isn\u2019t an allto project file.');
  }

  // ---------------------------------------------------------------- pictures, kept once each in team projects
  // In the browser a picture is part of the project, as a data: address, so every product works as it always has.
  // Saved to team projects (and sent live) each picture big enough to matter is stored once, under the SHA-256 of
  // its bytes, and the project carries a short reference (allto-asset:<type>:<sha256>) instead: saves and live
  // changes stay small, and a picture used in ten versions is kept once. Opening swaps the pictures back in.
  var assets = (function () {
    var MIN = 2048;
    var DATA = /data:([a-z]+\/[a-z0-9.+-]+)((?:;[a-z0-9-]+=[^;,"\\]*)*);base64,([A-Za-z0-9+\/]+=*)/g;
    var REF = /allto-asset:([a-z]+\/[a-z0-9.+-]+):([0-9a-f]{64})/g;
    var refOf = new Map(), dataOf = new Map(), stored = new Set();
    function hex(buf) { return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ('0' + b.toString(16)).slice(-2); }).join(''); }
    function bytes(b64) { var bin = atob(b64), u = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }
    function limit(list, n, fn) {
      var i = 0, out = [];
      var next = function () { if (i >= list.length) return Promise.resolve(); var j = i++; return Promise.resolve(fn(list[j])).then(function (r) { out[j] = r; return next(); }); };
      var runs = []; for (var k = 0; k < Math.min(n, list.length); k++) runs.push(next());
      return Promise.all(runs).then(function () { return out; });
    }
    /** text with its pictures as references, after storing any the team store hasn't got (opts.store false: don't). */
    function refify(text, opts) {
      if (!window.crypto || !crypto.subtle) return Promise.resolve(text);
      var found = [], seen = {}, m;
      DATA.lastIndex = 0;
      while ((m = DATA.exec(text))) if (m[0].length >= MIN && !seen[m[0]]) { seen[m[0]] = 1; found.push({ url: m[0], type: m[1], b64: m[3] }); }
      if (!found.length) return Promise.resolve(text);
      var fresh = found.filter(function (f) { return !refOf.has(f.url); });
      return limit(fresh, 4, function (f) {
        var u = bytes(f.b64);
        return crypto.subtle.digest('SHA-256', u).then(function (d) { var hsh = hex(d); refOf.set(f.url, 'allto-asset:' + f.type + ':' + hsh); dataOf.set(hsh, f.url); });
      }).then(function () {
        if (opts && opts.store === false) return;
        var need = found.map(function (f) { var r = refOf.get(f.url); return { f: f, hash: r.slice(r.lastIndexOf(':') + 1) }; }).filter(function (x) { return !stored.has(x.hash); });
        if (!need.length) return;
        return api('projects/assets/missing', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ hashes: need.map(function (x) { return x.hash; }) }) }).then(function (j) {
          var missing = {}; (j.missing || []).forEach(function (x) { missing[x] = 1; });
          need.forEach(function (x) { if (!missing[x.hash]) stored.add(x.hash); });
          return limit(need.filter(function (x) { return missing[x.hash]; }), 3, function (x) {
            return fetch(ROOT + 'projects/assets/' + x.hash, { method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': x.f.type }, body: new Blob([bytes(x.f.b64)], { type: x.f.type }) })
              .then(function (r) { if (!r.ok) throw new Error('A picture couldn’t be stored (' + r.status + ')'); stored.add(x.hash); });
          });
        });
      }).then(function () {
        DATA.lastIndex = 0;
        return text.replace(DATA, function (u) { return (u.length >= MIN && refOf.get(u)) || u; });
      });
    }
    /** text with its references swapped back for the pictures. One that can't be fetched stays a reference. */
    function resolve(text) {
      var want = [], seen = {}, m;
      REF.lastIndex = 0;
      while ((m = REF.exec(text))) if (!seen[m[2]]) { seen[m[2]] = 1; if (!dataOf.has(m[2])) want.push({ type: m[1], hash: m[2] }); }
      if (!Object.keys(seen).length) return Promise.resolve(text);
      return limit(want, 4, function (x) {
        return fetch(ROOT + 'projects/assets/' + x.hash, { credentials: 'same-origin' }).then(function (r) { if (!r.ok) throw new Error(String(r.status)); return r.arrayBuffer(); }).then(function (buf) {
          return new Promise(function (res) { var fr = new FileReader(); fr.onload = function () { res(fr.result); }; fr.onerror = function () { res(null); }; fr.readAsDataURL(new Blob([buf], { type: x.type })); });
        }).then(function (url) { if (url) { dataOf.set(x.hash, url); refOf.set(url, 'allto-asset:' + x.type + ':' + x.hash); stored.add(x.hash); } }, function () { /* leave it as a reference */ });
      }).then(function () {
        REF.lastIndex = 0;
        return text.replace(REF, function (r, type, hsh) { return dataOf.get(hsh) || r; });
      });
    }
    /** A big piece of text (a large live change), stored like a picture: its reference. */
    function storeText(text) {
      var u = new TextEncoder().encode(text);
      return crypto.subtle.digest('SHA-256', u).then(function (d) {
        var hsh = hex(d);
        return fetch(ROOT + 'projects/assets/' + hsh, { method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: u })
          .then(function (r) { if (!r.ok) throw new Error('A large change couldn’t be stored (' + r.status + ')'); return 'allto-asset:application/json:' + hsh; });
      });
    }
    function fetchText(ref) {
      var hsh = String(ref).slice(String(ref).lastIndexOf(':') + 1);
      return fetch(ROOT + 'projects/assets/' + hsh, { credentials: 'same-origin' }).then(function (r) { if (!r.ok) throw new Error('A large change couldn’t be read (' + r.status + ')'); return r.text(); });
    }
    return { refify: refify, resolve: resolve, storeText: storeText, fetchText: fetchText };
  })();

  // ---------------------------------------------------------------- live: working on a team project together
  // A product that keeps a part of the project in memory (the Consultation and Present editor) joins the project's
  // live room (src/room.js in the Worker) while it's open: everyone there sees who else is, what they have
  // selected and where their pointer is, and each person's changes reach the others in a moment
  // (shared/allto-sync.js turns them into small operations and back). Nothing here needs the room: if it can't be
  // reached the product works as before, and anything changed while offline is sent when it's back.
  var live = (function () {
    var S = null, ws = null, doc = null, o = null, id = null, me = null, leader = null, peers = {}, state = 'off';
    var gen = 0, ready = false, tries = 0, timer = null, ping = null, flushT = null, flushMax = null, saveT = null, presT = null, curT = null, lastCur = null;
    var outQ = Promise.resolve(), inQ = Promise.resolve();
    var BIG = 150 * 1024;
    function tell(fn) { if (o && typeof o[fn] === 'function') { var a = [].slice.call(arguments, 1); try { o[fn].apply(null, a); } catch (e) { console.warn('allto live:', e); } } }
    function setState(s2) { if (s2 !== state) { state = s2; tell('onStatus', s2); } }
    function keep() {
      clearTimeout(saveT);
      saveT = setTimeout(function () {
        if (!doc || !id) return;
        try { localStorage.setItem(LIVE_KEY, JSON.stringify({ id: id, sid: doc.sid, n: doc.n, seq: doc.seq, pending: doc.pending })); } catch (e) { /* storage full */ }
      }, 400);
    }
    function send(batch) {
      var g = gen, r = ready;
      outQ = outQ.then(function () {
        if (!r || g !== gen || !ws || ws.readyState !== 1) return; // it stays waiting: sent again on reconnect
        var t = JSON.stringify(batch.ops);
        return (t.indexOf('data:') >= 0 ? assets.refify(t) : Promise.resolve(t)).then(function (t2) {
          return t2.length > BIG ? assets.storeText(t2).then(function (ref) { return JSON.stringify([{ p: [], big: ref }]); }) : t2;
        }).then(function (ops) { if (g === gen && ws && ws.readyState === 1) ws.send('{"t":"ops","b":' + batch.b + ',"ops":' + ops + '}'); });
      }).catch(function (e) { console.warn('allto live: a change waits to be sent:', e && e.message); });
    }
    function receive(msg) {
      inQ = inQ.then(function () {
        if (!doc) return;
        var get = Promise.resolve(msg.ops);
        if (msg.ops && msg.ops.length === 1 && msg.ops[0].big) get = assets.fetchText(msg.ops[0].big).then(JSON.parse);
        return get.then(function (ops) {
          if (!ops) return ops;
          var t = JSON.stringify(ops);
          return t.indexOf('allto-asset:') >= 0 ? assets.resolve(t).then(JSON.parse) : ops;
        }).then(function (ops) {
          if (ops) msg.ops = ops;
          doc.state = o.state();
          if (msg.t === 'ops' && msg.sid !== doc.sid) tell('beforeRemote', msg);
          var changed = doc.receive(msg);
          keep();
          if (changed) tell('onRemote', msg);
        });
      }).catch(function (e) { console.warn('allto live: a change couldn’t be applied:', e && e.message); });
    }
    function presence() { var p = {}; try { p = (o.presence && o.presence()) || {}; } catch (e) { /* ignore */ } return p; }
    function connect() {
      if (!o || !id) return;
      clearTimeout(timer);
      gen++; ready = false;
      var g = gen, url = new URL(ROOT + 'projects/' + id + '/live', location.href);
      url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
      setState(tries ? 'reconnecting' : 'connecting');
      try { ws = new WebSocket(url.href); } catch (e) { return retry(); }
      ws.onopen = function () { if (g !== gen) return; tries = 0; ws.send(JSON.stringify({ t: 'hello', sid: doc.sid, since: doc.seq, p: presence() })); };
      ws.onmessage = function (ev) {
        if (g !== gen) return;
        if (ev.data === 'pong') return;
        var m; try { m = JSON.parse(ev.data); } catch (e) { return; }
        if (m.t === 'welcome') {
          me = m.cid; leader = m.leader; peers = {};
          (m.peers || []).forEach(function (pr) { peers[pr.cid] = pr; });
          ready = true; setState('live');
          doc.resend(); // what the room hasn't confirmed, in order, before anything new
          doc.state = o.state(); doc.flush();
          tell('onPeers', list());
          tell('onShouts', m.shouts || []);
          return;
        }
        if (m.t === 'ops' || m.t === 'ack') return receive(m);
        if (m.t === 'join') { peers[m.peer.cid] = m.peer; leader = m.leader; return tell('onPeers', list()); }
        if (m.t === 'leave') { delete peers[m.cid]; leader = m.leader; tell('onCursor', m.cid, null); return tell('onPeers', list()); }
        if (m.t === 'pres') { if (peers[m.cid]) peers[m.cid].p = m.p || {}; return tell('onPeers', list()); }
        if (m.t === 'cur') return tell('onCursor', m.cid, m.c, peers[m.cid]);
        if (m.t === 'shout') return tell('onShout', m.s, peers[m.s && m.s.cid]);
        if (m.t === 'reply') return tell('onShoutReply', m.id, m.r, m.seen);
        if (m.t === 'seen' || m.t === 'unshout') return tell(m.t === 'seen' ? 'onShoutSeen' : 'onUnshout', m.id, m.by);
        if (m.t === 'saved') return tell('onSaved', m);
        if (m.t === 'reload') return behind();
        if (m.t === 'err') console.warn('allto live:', m.error);
      };
      ws.onclose = function () {
        if (g !== gen) return;
        ready = false; peers = {}; leader = null;
        tell('onPeers', list());
        retry();
      };
    }
    function retry() {
      clearTimeout(timer);
      if (!o) return;
      tries++;
      setState('offline');
      timer = setTimeout(connect, Math.min(30e3, [1e3, 2e3, 5e3, 10e3, 20e3][tries - 1] || 30e3));
    }
    /** The room moved on further than it remembers: load the saved project again. */
    function behind() {
      var n = doc ? doc.pending.length : 0;
      dialog({
        title: 'This project has moved on', text: 'It changed a lot while this page was away, more than the live room keeps. Load the latest version to carry on' + (n ? ': changes made here that weren’t sent yet would be lost, so save a copy first if you need them.' : '.'),
        buttons: [{ id: 'load', label: 'Load the latest', primary: true }].concat(n ? [{ id: 'copy', label: 'Save mine as a copy first' }] : []),
      }).then(function (a) {
        var go = function () { cloudOpen(id, { skipAsk: true }); };
        if (a.id === 'copy') cloudSave({ asNew: true, name: ((cloudLink() || {}).name || 'Project') + ' (copy)' }).then(go); else go();
      });
    }
    function list() {
      return Object.keys(peers).map(function (k) { var pr = peers[k]; return { cid: pr.cid, email: pr.email, name: nameOf(pr.email), role: pr.role, p: pr.p || {}, saver: pr.cid === leader, colour: colourOf(pr.email + pr.cid) }; });
    }
    function colourOf(s2) {
      var hsh = 0; for (var i = 0; i < s2.length; i++) hsh = (hsh * 31 + s2.charCodeAt(i)) | 0;
      return ['#2563eb', '#db2777', '#059669', '#d97706', '#7c3aed', '#dc2626', '#0891b2', '#65a30d'][Math.abs(hsh) % 8];
    }
    function flushSoon() {
      clearTimeout(flushT);
      flushT = setTimeout(flushNow, 120);
      if (!flushMax) flushMax = setTimeout(flushNow, 500);
    }
    function flushNow() {
      clearTimeout(flushT); clearTimeout(flushMax); flushT = flushMax = null;
      if (!doc || !o) return;
      doc.state = o.state();
      if (doc.flush()) keep();
    }
    return {
      /**
       * opts: { key (the store key this page keeps in memory), state() (that part, the object itself), presence(),
       * beforeRemote(msg), onRemote(msg), onPeers(list), onCursor(cid, c, peer), onSaved(info), onStatus(state),
       * onShouts(list) (those waiting to be seen, on joining), onShout(s, peer), onShoutSeen(id, by),
       * onShoutReply(id, reply, seen), onUnshout(id) }.
       */
      start: function (opts) {
        S = window.AlltoSync;
        var l = cloudLink();
        if (!S || !l || !l.id || typeof WebSocket === 'undefined' || o) return Promise.resolve(false);
        o = opts; id = l.id;
        // Ask first whether this allto has live rooms (an older Worker, or a project that isn't in the list, hasn't).
        return fetch(ROOT + 'projects/' + id + '/live', { credentials: 'same-origin', cache: 'no-store' }).then(function (r) {
          if (r.status !== 426) { o = null; setState('off'); return false; }
          var kept = null;
          try { kept = JSON.parse(localStorage.getItem(LIVE_KEY) || 'null'); } catch (e) { /* ignore */ }
          if (kept && kept.id !== id) kept = null;
          var st = o.state();
          var sid = kept && kept.sid || ('p' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36));
          doc = new S.Doc({ state: st, sid: sid, seq: kept ? kept.seq : (l.seq || 0), n: kept ? kept.n : 0, send: send });
          // Changes this page made that the room hadn't confirmed when it was last open: in place, and sent again.
          if (kept && Array.isArray(kept.pending) && kept.pending.length) {
            kept.pending.forEach(function (b) { b.ops.forEach(function (op) { S.apply(st, op); S.apply(doc.shadow, op); }); });
            doc.pending = kept.pending;
          }
          connect();
          clearInterval(ping);
          ping = setInterval(function () { if (ws && ws.readyState === 1) ws.send('ping'); flushNow(); }, 25e3);
          window.addEventListener('pagehide', function () { flushNow(); clearTimeout(saveT); try { localStorage.setItem(LIVE_KEY, JSON.stringify({ id: id, sid: doc.sid, n: doc.n, seq: doc.seq, pending: doc.pending })); } catch (e) { /* full */ } });
          return true;
        }, function () { o = null; return false; });
      },
      /** Call after a change here (markDirty): it goes out in a moment. */
      changed: function () { if (doc) flushSoon(); },
      /** Send now (before saving, say). */
      flush: flushNow,
      /** What this page shows changed (selection, tab, the section being worked on). */
      presence: function () {
        if (!ws || !ready) return;
        clearTimeout(presT);
        presT = setTimeout(function () { if (ws && ready && ws.readyState === 1) ws.send(JSON.stringify({ t: 'pres', p: presence() })); }, 150);
      },
      /** Where the pointer is: { k: what it is over, x, y } (fractions of it), or null. */
      cursor: function (c) {
        lastCur = c;
        if (curT || !ws || !ready) return;
        curT = setTimeout(function () { curT = null; if (ws && ready && ws.readyState === 1) ws.send(JSON.stringify({ t: 'cur', c: lastCur })); }, 60);
      },
      peers: list,
      /** A shout-out pinned to a place: { text, mode: 'fade' | 'seen', secs, at }. False if the room isn't there. */
      shout: function (s2) { if (!ws || !ready || ws.readyState !== 1) return false; ws.send(JSON.stringify({ t: 'shout', s: s2 })); return true; },
      seen: function (sid2) { if (ws && ready && ws.readyState === 1) ws.send(JSON.stringify({ t: 'seen', id: sid2 })); },
      /** A reply on a shout-out that waits to be seen: { text } or { stamp }. */
      reply: function (sid2, r) { if (!ws || !ready || ws.readyState !== 1) return false; ws.send(JSON.stringify({ t: 'reply', id: sid2, text: r.text, stamp: r.stamp })); return true; },
      unshout: function (sid2) { if (ws && ready && ws.readyState === 1) ws.send(JSON.stringify({ t: 'unshout', id: sid2 })); },
      colourOf: colourOf,
      nameOf: nameOf,
      state: function () { return state; },
      me: function () { return me; },
      /** Whether this page saves the shared part (the one here longest saves it, so it's saved once, not by everyone). */
      isSaver: function () { return !!me && leader === me; },
      /** The store key the room keeps in step, while it does. */
      key: function () { return doc && o ? o.key : null; },
      /** That key, when this page needn't save it: all sent, the room confirmed it, someone else here saves it. */
      covered: function () {
        if (!doc || !o || !ready || leader === me || !leader) return null;
        flushNow();
        return doc.pending.length ? null : o.key;
      },
      /** The last of the room's changes a save from this page includes (for X-Allto-Seq), or null. */
      seqFor: function (pid) { return doc && pid === id ? doc.seq : null; },
      /** For tests and checks. */
      _doc: function () { return doc; },
    };
  })();

  function api(path, init) {
    init = init || {};
    init.credentials = 'same-origin';
    return fetch(ROOT + path, init).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) { var e = new Error(j.error || ('allto answered ' + r.status)); e.status = r.status; e.body = j; throw e; }
        return j;
      });
    }, function () { throw new Error('allto couldn’t be reached. Check your connection and try again.'); });
  }

  /** Save the project to the team list. opts: { asNew, name, force, quiet }. Resolves to the saved project or null if cancelled. */
  function cloudSave(opts) {
    return Promise.all([storeReady(), Allto.cloud.status()]).then(function (r) {
      var st = r[1];
      if (!st || !st.storage) throw new Error('Team projects aren’t available here.');
      var l = opts.asNew ? null : cloudLink();
      var data = Allto.fileData();
      var named = l || opts.name ? Promise.resolve(opts.name || l.name || data.name) : dialog({
        title: 'Add to team projects', text: 'Everyone at Turley who uses allto will see it in the list.',
        input: { label: 'Project name', value: data.name === 'allto project' ? '' : data.name },
        buttons: [{ id: 'ok', label: 'Add to the list', primary: true }, { id: 'cancel', label: 'Cancel' }],
      }).then(function (a) { return a.id === 'ok' ? a.value : null; });
      return named.then(function (name) {
        if (!name) return null;
        var id = l ? l.id : newId(name);
        return assets.refify(JSON.stringify(data)).then(function (text) { return putProject(id, name, l, data, text, opts); });
      });
    }).catch(function (e) { if (opts.quiet) throw e; alert('Couldn’t save to team projects. ' + (e && e.message || e)); return null; });
  }

  /** Send one save. data: the project here (pictures in); text: what goes to the list (pictures as references). */
  function putProject(id, name, l, data, text, opts, etag) {
    var p = data.store['allto:project'] || {};
    return gzip(text).then(function (blob) {
      if (!/x-allto|gzip/.test(blob.type)) throw new Error('This browser can’t compress the project. Use a current version of Chrome or Edge.');
      var h = { 'Content-Type': 'application/gzip', 'X-Allto-Name': enc(name), 'X-Allto-Place': enc(p.place), 'X-Allto-RedLine': enc(smallRing(p.redLine)), 'X-Allto-Products': enc(productsIn(data.store)) };
      if (l) h['If-Match'] = opts.force ? '*' : (etag || l.etag); else h['If-None-Match'] = '*';
      if (opts.quiet) h['X-Allto-Autosave'] = '1';
      var seq = live.seqFor(id);
      if (seq != null) h['X-Allto-Seq'] = String(seq);
      return api('projects/' + id, { method: 'PUT', headers: h, body: blob }).then(function (j) {
        setCloudLink({ id: id, etag: j.project.etag, name: name, hash: hashOf(data.store), hashes: hashesOf(data.store), seq: j.project.seq || 0 });
        try { writeBase(id, JSON.parse(text).store); } catch (e) { /* no combining next time */ }
        cloudP = null; autoLast = Date.now();
        if (!opts.quiet) {
          autoPaused = '';
          Allto.notify(opts.combined ? 'Saved “' + name + '”, with ' + opts.combined + '’s changes combined in' : (l ? 'Saved “' : 'Added “') + name + '” to team projects');
        } else if (opts.combined) Allto.notify('Autosaved, with ' + opts.combined + '’s changes combined in');
        return j.project;
      }, function (e) {
        if (e.status === 409 && l && e.body && e.body.current) return combine(id, name, l, data, text, opts, e.body.current);
        if (e.status === 404 && l) {
          if (opts.quiet) throw e;
          setCloudLink(null);
          throw new Error('“' + name + '” isn’t in team projects any more (it may have been deleted). Save it again to add it back.');
        }
        throw e;
      });
    });
  }

  /** The old choice, for when the two saves can't be combined: a copy, theirs, or mine over theirs. */
  function askClash(id, name, c) {
    return dialog({
      title: 'Someone else saved this project',
      text: escapeHtml(nameOf(c.updatedBy)) + ' saved “' + escapeHtml(c.name) + '” ' + escapeHtml(ago(c.updatedAt)) + ', after you opened it. Saving now would replace their changes.',
      buttons: [{ id: 'copy', label: 'Save mine as a copy', primary: true }, { id: 'theirs', label: 'Open theirs (lose mine)' }, { id: 'over', label: 'Replace theirs with mine' }, { id: 'cancel', label: 'Cancel' }],
    }).then(function (a) {
      if (a.id === 'copy') return cloudSave({ asNew: true, name: name + ' (copy)' });
      if (a.id === 'over') return cloudSave({ force: true });
      if (a.id === 'theirs') return cloudOpen(id, { skipAsk: true });
      return null;
    });
  }

  var owners = [];
  function ownerOf(k) { for (var i = 0; i < owners.length; i++) { var o = owners[i]; if (o.key instanceof RegExp ? o.key.test(k) : o.key === k) return o; } return null; }
  function changedKeys(a, b) { var ks = {}, S = window.AlltoSync; Object.keys(a).concat(Object.keys(b)).forEach(function (k) { ks[k] = 1; }); return Object.keys(ks).filter(function (k) { return !S.equal(a[k], b[k]); }); }

  var LIST_NAMES = { blocks: 'section', scenes: 'scene', markers: 'marker', zones: 'zone', lines: 'line', pages: 'page', posts: 'post', props: 'model', overlays: 'drawing', sites: 'site', items: 'item', options: 'option' };
  /** Words for a place in the project, for "you both changed …". */
  function describe(path, store) {
    var k = path[0], what = k === 'consultation_builder_project' ? 'Consultation' : k.indexOf('present:project') === 0 ? 'Present' : /^ultrahand:/.test(k) ? 'Place' : 'the project';
    var cur = store[k], parts = [], field = '';
    for (var i = 1; i < path.length; i++) {
      var sg = path[i];
      if (sg && typeof sg === 'object') {
        var item = Array.isArray(cur) ? cur.filter(function (x) { return x && x.id === sg.i; })[0] : null, list = path[i - 1];
        var label = item && String(item.heading || item.title || item.label || item.name || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim().slice(0, 40);
        parts.push('the ' + (label ? '“' + label + '” ' : '') + (LIST_NAMES[list] || 'item'));
        cur = item; field = '';
      } else { cur = cur && typeof cur === 'object' ? cur[sg] : undefined; field = String(sg); }
    }
    var f = field && !LIST_NAMES[field] ? field.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase() : '';
    return what + ': ' + (parts.length ? parts[parts.length - 1] + (f ? ' (' + f + ')' : '') : f || 'settings');
  }

  /**
   * Someone else saved since this browser last did. Combine the two against the version both started from:
   * what only one of you changed is kept from each, quietly. Where you both changed the same thing, an autosave
   * stops and says so; Save asks which to keep there. Falls back to the old choice without a starting version.
   */
  function combine(id, name, l, data, mineText, opts, c) {
    var S = window.AlltoSync, base = readBase(id), tries = (opts.tries || 0) + 1;
    var clash = function () {
      if (opts.quiet) { var ce = new Error('Someone else saved this project'); ce.conflict = c; throw ce; }
      return askClash(id, name, c);
    };
    if (!S || !base || tries > 3) return clash();
    var etag2 = null;
    return fetch(ROOT + 'projects/' + id, { credentials: 'same-origin', cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error('allto answered ' + r.status);
      etag2 = r.headers.get('ETag');
      return r.blob();
    }).then(readText).then(function (t) { return assets.refify(t); }).then(function (t) { return t; }, function () { return null; }).then(function (theirsText) {
      if (theirsText == null) return clash(); // couldn't fetch theirs to combine with: the old choice
      var theirs = JSON.parse(theirsText).store, mine = JSON.parse(mineText).store, lk = live.key();
      // The part the live room keeps in step converges by itself: there, this page's copy stands.
      var run = function (side) {
        var res = S.merge(base, mine, theirs, function (path) { return path[0] === lk ? 'mine' : side; });
        res.real = res.conflicts.filter(function (x) { return x.path[0] !== lk; });
        return res;
      };
      var res = run('mine'), who = nameOf(c.updatedBy);
      // A part a product here holds in memory and can't update in place: combining would be undone by it.
      if (changedKeys(mine, res.value).some(function (k) { var o = ownerOf(k); return o && !o.apply; })) return clash();
      var choose;
      if (!res.real.length) choose = Promise.resolve('mine');
      else if (opts.quiet) { var ce = new Error('Someone else saved this project'); ce.conflict = c; ce.both = res.real.length; throw ce; }
      else {
        var seen = {}, list = [];
        res.real.forEach(function (x) { var d = describe(x.path, mine); if (!seen[d]) { seen[d] = 1; list.push(d); } });
        choose = dialog({
          title: escapeHtml(who) + ' saved this project too',
          text: 'Their changes and yours can be combined. You both changed ' + (list.length === 1 ? 'one thing' : list.length + ' things') + ':<ul style="margin:8px 0 0;padding-left:18px">'
            + list.slice(0, 6).map(function (d) { return '<li>' + escapeHtml(d) + '</li>'; }).join('') + (list.length > 6 ? '<li>and ' + (list.length - 6) + ' more</li>' : '') + '</ul>',
          buttons: [{ id: 'mine', label: 'Combine, keeping mine there', primary: true }, { id: 'theirs', label: 'Combine, keeping theirs there' }, { id: 'copy', label: 'Save mine as a copy' }, { id: 'cancel', label: 'Cancel' }],
        }).then(function (a) { return a.id; });
      }
      return choose.then(function (side) {
        if (side === 'copy') return cloudSave({ asNew: true, name: name + ' (copy)' });
        if (side !== 'mine' && side !== 'theirs') return null;
        if (side === 'theirs') res = run('theirs');
        var merged = res.value;
        var outText = JSON.stringify({ format: FILE_FORMAT, version: 1, savedAt: new Date().toISOString(), name: data.name, store: merged });
        return applyHere(data.store, mine, merged).then(function (local) {
          return putProject(id, name, l, { store: local }, outText, Object.assign({}, opts, { combined: who, tries: tries }), etag2);
        });
      });
    });
  }

  /**
   * Put a combined project in place on this page: each part that changed, pictures swapped back in. A part a
   * product here holds in memory gets just the changes (so typing since the save started isn't undone); the rest
   * is written to the browser's storage. Resolves to the project as saved, pictures in (for the change check).
   */
  function applyHere(localStore, mine, merged) {
    var S = window.AlltoSync, out = S.clone(localStore);
    return changedKeys(mine, merged).reduce(function (chain, k) {
      return chain.then(function () {
        var o = ownerOf(k);
        if (o && o.apply) {
          var ops = S.diff(mine[k], merged[k]);
          return assets.resolve(JSON.stringify(ops)).then(function (t) {
            var local = JSON.parse(t);
            if (out[k] === undefined || !local.length) { if (merged[k] === undefined) delete out[k]; return; }
            local.forEach(function (op) { if (!op.p.length) out[k] = S.clone(op.v); else S.apply(out[k], op); });
            o.apply(k, local);
          });
        }
        if (merged[k] === undefined) { delete out[k]; try { localStorage.removeItem(k); } catch (e) { /* ignore */ } return; }
        return assets.resolve(JSON.stringify(merged[k])).then(function (t) {
          out[k] = JSON.parse(t);
          try { localStorage.setItem(k, typeof out[k] === 'string' ? out[k] : t); } catch (e) { /* storage full */ }
        });
      });
    }, Promise.resolve()).then(function () { return out; });
  }

  // ---------------------------------------------------------------- autosave to team projects
  // A team project open here is saved back to the list quietly, about once a minute while it changes, and
  // when the tab is hidden. On by default; Save's menu turns it off (for this browser). If someone else saved
  // the project in between it stops and says so, rather than asking mid-edit: pressing Save then asks as usual.
  // Saves are marked as autosaves, so the Worker keeps one version per half hour of them, not one each.
  var AUTO_KEY = 'allto:autosave', AUTO_EVERY = 60e3, autoT = 0, autoBusy = false, autoLast = 0, autoPaused = '', autoFns = [];
  function autoOn() { try { return localStorage.getItem(AUTO_KEY) !== 'off'; } catch (e) { return true; } }
  function autoTell(state, info) { autoFns.forEach(function (fn) { try { fn(state, info); } catch (e) { /* keep going */ } }); }
  function autoTick(now) {
    if (autoBusy || autoPaused || leaving || !autoOn() || !cloudLink()) return;
    if (!now && Date.now() - autoLast < AUTO_EVERY) return;
    if (!Allto.cloud.changedNow()) return;
    autoBusy = true; autoTell('saving');
    cloudSave({ quiet: true }).then(function (p) {
      autoBusy = false; autoTell(p ? 'saved' : 'idle', p);
    }, function (e) {
      autoBusy = false; autoLast = Date.now();
      if (e && e.conflict) {
        autoPaused = 'conflict'; autoTell('paused', e.conflict);
        Allto.notify('Autosave stopped: ' + nameOf(e.conflict.updatedBy) + ' saved this project too' + (e.both ? ', and you both changed the same thing' : '') + '. Press Save to choose what to keep.');
      } else if (e && (e.status === 403 || e.status === 404)) { autoPaused = 'refused'; autoTell('paused', e); }
      else autoTell('error', e); // offline, say: the next round tries again
    });
  }

  /** Open a team project (or one of its earlier versions) in this browser, after checking nothing here would be lost. */
  function cloudOpen(id, opts) {
    var before = opts.skipAsk ? Promise.resolve('go') : Allto.cloud.changed().then(function (ch) {
      var l = cloudLink();
      if (!ch || (l && l.id === id && !opts.version && opts.force)) return 'go';
      return dialog({
        title: 'Open ' + (opts.name ? '“' + escapeHtml(opts.name) + '”' : 'this project') + '?',
        text: l ? 'The project open in this browser (“' + escapeHtml(l.name) + '”) has changes that aren’t saved to team projects.' : 'The project open in this browser isn’t saved to team projects. Opening another one replaces it here.',
        buttons: [{ id: 'save', label: l ? 'Save mine first' : 'Download mine first', primary: true }, { id: 'go', label: 'Open without saving' }, { id: 'cancel', label: 'Cancel' }],
      }).then(function (a) {
        if (a.id === 'save') return (l ? cloudSave({}) : Allto.saveFile().then(function () { return true; })).then(function (ok) { return ok ? 'go' : 'cancel'; });
        return a.id;
      });
    });
    return before.then(function (go) {
      if (go !== 'go') return null;
      var url = ROOT + 'projects/' + id + (opts.version ? '/versions/' + opts.version : '');
      var etag = null, meta = null, refText = '';
      var current = opts.version ? api('projects').then(function (j) { var p = j.projects.filter(function (x) { return x.id === id; })[0]; etag = p ? p.etag : null; meta = p; }) : Promise.resolve();
      return current.then(function () { return fetch(url, { credentials: 'same-origin', cache: 'no-store' }); }).then(function (r) {
        if (!r.ok) return r.json().catch(function () { return {}; }).then(function (j) { throw new Error(j.error || ('allto answered ' + r.status)); });
        if (!opts.version) { etag = r.headers.get('ETag'); try { meta = JSON.parse(decodeURIComponent(r.headers.get('X-Allto-Meta') || '')); } catch (e) { meta = null; } }
        return r.blob();
      }).then(readText).then(function (t) {
        // As saved (pictures as references): the version a later save that crosses with someone's is combined against.
        refText = t;
        return assets.resolve(t);
      }).then(function (t) { return parseProject(t, id); }).then(function (d) {
        var name = (meta && meta.name) || d.name;
        return storeReady().then(function () {
          // The link is stored before the reload; its hash is worked out on the far side of it (see below).
          setCloudLink({ id: id, etag: etag, name: name, hash: null, fresh: !opts.version, seq: (!opts.version && meta && meta.seq) || 0 });
          try { localStorage.removeItem(LIVE_KEY); } catch (e) { /* ignore */ }
          var base = opts.version ? Promise.resolve(null) : assets.refify(refText, { store: false }).then(function (t) { return JSON.parse(t).store; }, function () { return null; });
          return base.then(function (b) { writeBase(id, b); return openData(d, opts.version ? name + ' (an earlier version: save to restore it)' : name); });
        });
      });
    }).catch(function (e) { alert('Couldn’t open the project. ' + (e && e.message || e)); return null; });
  }


  /** Put a project object into this browser's storage, in every product, then reload. */
  function openData(d, label) {
    return Promise.resolve().then(function () {
        var keys = Object.keys(d.store);
        try {
          // A full .allto file replaces the whole project; an old consultation .json only the consultation.
          if (!d.legacy) fileKeys().forEach(function (k) { if (!(k in d.store)) localStorage.removeItem(k); });
          keys.forEach(function (k) { var v = d.store[k]; localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v)); });
          // Each product starts from its own part of the file, not from an older shared red line.
          var now = String(Date.now() + 1000);
          PRODUCTS.forEach(function (p) { localStorage.setItem('allto:seen:' + p.id, now); });
        } catch (e) {
          throw new Error(/quota/i.test(String(e && e.name) + String(e && e.message)) ? 'The project is too big for this browser\u2019s storage.' : String(e && e.message || e));
        }
        try { sessionStorage.setItem('allto:opened', label || d.name); } catch (e) { /* ignore */ }
        // Reload once the file is safely in the browser's storage.
        return (window.alltoStore ? alltoStore.flush() : Promise.resolve()).then(function () { leaving = true; location.reload(); return d; });
      });
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; });
  }

  // Changes made in another tab.
  window.addEventListener('storage', function (e) {
    if (e.key === KEY) listeners.forEach(function (fn) { fn(read()); });
  });

  // Shared styles, injected once so every product gets them with a single script tag.
  var css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = ROOT + 'shared/allto.css';
  document.head.appendChild(css);

  /** The small dialog and menu, for pages that want the same look. */
  Allto.ui = { dialog: dialog, menu: menu };
  /** Live: working on a team project together (see live above). */
  Allto.live = live;
  /** Autosave to team projects. start() once a product is ready; onState(fn(state, info)): saving, saved, paused, error, off. */
  Allto.cloud.autosave = {
    start: function () {
      if (autoT) return;
      autoLast = Date.now();
      autoT = setInterval(autoTick, 15e3);
      document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') autoTick(true); });
    },
    on: autoOn,
    set: function (v) { try { localStorage.setItem(AUTO_KEY, v ? 'on' : 'off'); } catch (e) { /* storage blocked */ } autoPaused = ''; autoTell(v ? 'on' : 'off'); if (v) autoTick(true); },
    paused: function () { return autoPaused; },
    onState: function (fn) { autoFns.push(fn); },
    now: function () { autoTick(true); },
  };
  window.Allto = Allto;
  (function () {
    var l = cloudLink();
    if (!l || !l.fresh) return;
    storeReady().then(function () { setTimeout(function () { var c = cloudLink(); if (c && c.fresh && c.id === l.id) { var st = Allto.fileData().store; c.hash = hashOf(st); c.hashes = hashesOf(st); delete c.fresh; setCloudLink(c); } }, 4000); });
  })();
  try {
    var opened = sessionStorage.getItem('allto:opened');
    if (opened) { sessionStorage.removeItem('allto:opened'); setTimeout(function () { Allto.notify(opened === '\u0001new' ? 'Started a new project' : 'Opened ' + opened); }, 600); }
  } catch (e) { /* ignore */ }
})();
