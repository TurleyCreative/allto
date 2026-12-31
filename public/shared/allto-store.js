/*
 * Room for big projects. A browser gives each site about 5 MB of localStorage, which a traced
 * masterplan, its drawing and a consultation fill quickly; once full, saves failed without a word and
 * a .allto file picked up an older copy of the project. The big project entries (the consultation,
 * each Place site, its 3D export and drawing) now live in IndexedDB, which holds hundreds of MB.
 *
 * The products still call localStorage.getItem / setItem as before: for those entries the calls go to
 * an in-memory copy that is loaded from IndexedDB before the product starts, and every change is
 * written back in the background. Other tabs hear of changes through a BroadcastChannel. Entries that
 * were in localStorage move across the first time this runs. Small settings stay in localStorage.
 *
 * Load this before any product script. Products wait for it with alltoStore.whenReady(fn).
 * Without IndexedDB (some private windows) everything stays in localStorage, as before.
 */
(function () {
  'use strict';
  var BIG = /^(consultation_builder_project$|present:project|ultrahand:last$|ultrahand:site:|ultrahand:mp-export|ultrahand:ref:|allto:cloud-base$|allto:live$)/;
  var ls = null;
  try { ls = window.localStorage; } catch (e) { /* storage blocked */ }
  var cache = new Map(), db = null, pending = 0, flushWaiters = [], readyFns = [], isReady = false, warned = false;
  var proto = window.Storage && Storage.prototype;
  var nGet = proto && proto.getItem, nSet = proto && proto.setItem, nRem = proto && proto.removeItem, nKey = proto && proto.key, nClear = proto && proto.clear;
  var lenGet = proto && (Object.getOwnPropertyDescriptor(proto, 'length') || {}).get;
  var bc = null;
  try { bc = new BroadcastChannel('allto-store'); } catch (e) { /* older browser: no cross-tab updates */ }

  function settle() { if (pending === 0) flushWaiters.splice(0).forEach(function (f) { f(); }); }
  function failed(err) {
    if (warned) return;
    warned = true;
    var msg = 'allto couldn’t save to this browser' + (/quota/i.test(String(err && (err.name + err.message))) ? ': its storage is full' : '') + '. Save a .allto file to keep your work.';
    if (window.Allto && Allto.notify) Allto.notify(msg); else console.warn(msg, err);
  }
  function write(k, v) {
    pending++;
    var done = function () { pending--; settle(); };
    try {
      var tx = db.transaction('kv', 'readwrite'), st = tx.objectStore('kv');
      if (v == null) st.delete(k); else st.put(v, k);
      tx.oncomplete = done;
      tx.onerror = function (e) { failed(tx.error || (e && e.target && e.target.error)); };
      tx.onabort = function () { failed(tx.error); done(); };
    } catch (e) { failed(e); done(); }
    if (bc) try { bc.postMessage({ k: k, v: v }); } catch (e) { /* ignore */ }
  }
  function mine(s, k) { return s === ls && db && BIG.test(String(k)); }

  function install() {
    proto.getItem = function (k) {
      if (mine(this, k)) { var v = cache.get(String(k)); return v === undefined ? null : v; }
      return nGet.call(this, k);
    };
    proto.setItem = function (k, v) {
      if (mine(this, k)) { k = String(k); v = String(v); if (cache.get(k) === v) return; cache.set(k, v); write(k, v); return; }
      return nSet.call(this, k, v);
    };
    proto.removeItem = function (k) {
      if (mine(this, k)) { k = String(k); if (cache.has(k)) { cache.delete(k); write(k, null); } return; }
      return nRem.call(this, k);
    };
    // Listing localStorage still shows every entry: the ones kept here come after the native ones.
    proto.key = function (i) {
      if (this !== ls || !db) return nKey.call(this, i);
      var n = lenGet.call(this);
      if (i < n) return nKey.call(this, i);
      var ks = Array.from(cache.keys());
      return i - n < ks.length ? ks[i - n] : null;
    };
    Object.defineProperty(proto, 'length', { configurable: true, enumerable: true, get: function () { var n = lenGet.call(this); return this === ls && db ? n + cache.size : n; } });
    proto.clear = function () {
      if (this === ls && db) { cache.forEach(function (_, k) { write(k, null); }); cache.clear(); }
      return nClear.call(this);
    };
    if (bc) bc.onmessage = function (e) { var d = e.data || {}; if (typeof d.k !== 'string') return; if (d.v == null) cache.delete(d.k); else cache.set(d.k, d.v); };
  }

  function ready() {
    if (isReady) return;
    isReady = true;
    readyFns.splice(0).forEach(function (f) { try { f(); } catch (e) { setTimeout(function () { throw e; }); } });
  }

  var readyPromise = new Promise(function (resolve) { readyFns.push(resolve); });
  window.alltoStore = {
    /** Resolves once the project's big entries are loaded and localStorage can be read as usual. */
    ready: readyPromise,
    /** Run fn once the store is ready (straight away if it already is). */
    whenReady: function (fn) { if (isReady) fn(); else readyFns.push(fn); },
    isReady: function () { return isReady; },
    /** Resolves once every change so far has been written: wait for this before reloading the page. */
    flush: function () { return new Promise(function (r) { if (pending === 0) r(); else flushWaiters.push(r); }); },
    /** True when the big entries are in IndexedDB. */
    get usingDB() { return !!db; },
    /**
     * Stop any writes to the project's entries (keys matching `re`) until the page reloads, so a pending
     * autosave can't put back a project that has just been cleared or replaced.
     */
    freeze: function (re) {
      var set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k, v) { if (this === ls && re.test(String(k))) return; return set.call(this, k, v); };
    },
  };

  if (!ls || !proto || !window.indexedDB || !lenGet) return ready();
  var req;
  try { req = indexedDB.open('allto-store', 1); } catch (e) { return ready(); }
  req.onupgradeneeded = function () { req.result.createObjectStore('kv'); };
  req.onerror = function () { ready(); }; // no IndexedDB here: everything stays in localStorage
  req.onsuccess = function () {
    var d = req.result;
    var tx = d.transaction('kv', 'readonly'), st = tx.objectStore('kv'), cur = st.openCursor();
    cur.onsuccess = function () {
      var c = cur.result;
      if (c) { cache.set(String(c.key), c.value); c.continue(); }
    };
    tx.oncomplete = function () {
      db = d;
      // Move big entries still in localStorage across. What's in localStorage is newer: it was written
      // since the last move, by a tab still running the old code.
      var move = [];
      for (var i = 0; i < lenGet.call(ls); i++) { var k = nKey.call(ls, i); if (k != null && BIG.test(k)) move.push(k); }
      move.forEach(function (k) { var v = nGet.call(ls, k); if (v != null) { cache.set(k, v); write(k, v); } });
      // Only free the localStorage space once the copies are safely written.
      window.alltoStore.flush().then(function () { move.forEach(function (k) { try { nRem.call(ls, k); } catch (e) { /* ignore */ } }); });
      install();
      ready();
    };
    tx.onerror = function () { ready(); };
    d.onversionchange = function () { d.close(); };
  };
})();
