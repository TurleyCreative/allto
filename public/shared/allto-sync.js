/*
 * allto sync: the small pieces that let several people work on one project.
 *
 *   diff(a, b)            the changes that turn a into b, as a list of small operations
 *   apply(state, op)      make one change to a project, in place
 *   merge(base, mine, theirs, prefer)
 *                         combine two people's versions of a project that both started from base: what only one
 *                         of them changed is kept; where both changed the same thing differently, that's a
 *                         conflict and prefer(path) decides ('mine' or 'theirs')
 *   Doc                   one person's side of a live project: their changes go out as operations, everyone
 *                         else's come in and are applied, in the order the room gave them
 *
 * An operation names a place in the project by its path: object keys, and for lists of items that have ids
 * (scenes, markers, sections, pages...) the item's id, so { i: 'b12' }, not its position, which other
 * people's additions would shift. Then one of:
 *   { p, v }   set the value there (a new item when the path ends at an id that isn't there yet)
 *   { p, x: 1 } remove it
 *   { p, o: [ids] } put the items of the list at p in this order (items not named keep their place)
 * Lists without ids (coordinates, a card's items) change as a whole.
 *
 * The last change to the same place wins, in the order the room put changes in: what the room gives each
 * person is the same, so everyone ends with the same project. Plain ES5, no dependencies: the browser loads it
 * as window.AlltoSync, the tests import it.
 */
(function (root) {
  'use strict';

  function isObj(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }
  function idOk(v) { return typeof v === 'string' || (typeof v === 'number' && isFinite(v)); }

  /** A list whose every item is an object with its own id (an empty list counts). */
  function keyedList(a) {
    if (!Array.isArray(a)) return false;
    var seen = {};
    for (var i = 0; i < a.length; i++) {
      var x = a[i];
      if (!isObj(x) || !idOk(x.id)) return false;
      var k = typeof x.id + ':' + x.id;
      if (seen[k]) return false;
      seen[k] = 1;
    }
    return true;
  }
  function keyedPair(a, b) { return Array.isArray(a) && Array.isArray(b) && (a.length || b.length) && keyedList(a) && keyedList(b); }

  function equal(a, b) {
    if (a === b) return true;
    if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') return typeof a === 'number' && typeof b === 'number' && isNaN(a) && isNaN(b);
    var aa = Array.isArray(a);
    if (aa !== Array.isArray(b)) return false;
    if (aa) {
      if (a.length !== b.length) return false;
      for (var i = 0; i < a.length; i++) if (!equal(a[i], b[i])) return false;
      return true;
    }
    var ka = Object.keys(a), kb = Object.keys(b);
    if (ka.length !== kb.length) return false;
    for (var j = 0; j < ka.length; j++) { var k = ka[j]; if (!Object.prototype.hasOwnProperty.call(b, k) || !equal(a[k], b[k])) return false; }
    return true;
  }

  /** A deep copy that shares strings (pictures are long strings: copying them would double the memory). */
  function clone(v) {
    if (v === null || typeof v !== 'object') return v;
    if (Array.isArray(v)) { var a = new Array(v.length); for (var i = 0; i < v.length; i++) a[i] = clone(v[i]); return a; }
    var o = {};
    for (var k in v) if (Object.prototype.hasOwnProperty.call(v, k) && v[k] !== undefined) o[k] = clone(v[k]);
    return o;
  }

  function ids(a) { return a.map(function (x) { return x.id; }); }
  function sameList(a, b) { if (a.length !== b.length) return false; for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; }
  function indexById(a, id) { for (var i = 0; i < a.length; i++) if (a[i] && a[i].id === id) return i; return -1; }

  // ------------------------------------------------------------------ diff

  function diff(a, b, path, out) {
    path = path || []; out = out || [];
    if (a === b) return out;
    if (isObj(a) && isObj(b)) {
      for (var k in b) {
        if (!Object.prototype.hasOwnProperty.call(b, k) || b[k] === undefined) continue;
        if (!Object.prototype.hasOwnProperty.call(a, k) || a[k] === undefined) out.push({ p: path.concat([k]), v: clone(b[k]) });
        else diff(a[k], b[k], path.concat([k]), out);
      }
      for (var k2 in a) if (Object.prototype.hasOwnProperty.call(a, k2) && a[k2] !== undefined && (!Object.prototype.hasOwnProperty.call(b, k2) || b[k2] === undefined)) out.push({ p: path.concat([k2]), x: 1 });
      return out;
    }
    if (keyedPair(a, b)) {
      var inB = {};
      b.forEach(function (x) { inB[typeof x.id + ':' + x.id] = 1; });
      var kept = [];
      a.forEach(function (x) { if (inB[typeof x.id + ':' + x.id]) kept.push(x.id); else out.push({ p: path.concat([{ i: x.id }]), x: 1 }); });
      var added = [];
      b.forEach(function (x) {
        var j = indexById(a, x.id);
        if (j < 0) { added.push(x.id); out.push({ p: path.concat([{ i: x.id }]), v: clone(x) }); }
        else diff(a[j], x, path.concat([{ i: x.id }]), out);
      });
      // New items land at the end; say the order whenever that, or a move, leaves it different.
      if (!sameList(kept.concat(added), ids(b))) out.push({ p: path, o: ids(b) });
      return out;
    }
    if (!equal(a, b)) out.push({ p: path, v: clone(b) });
    return out;
  }

  // ------------------------------------------------------------------ apply

  function step(cur, seg) {
    if (cur === null || typeof cur !== 'object') return undefined;
    if (isObj(seg)) { if (!Array.isArray(cur)) return undefined; var j = indexById(cur, seg.i); return j < 0 ? undefined : cur[j]; }
    if (Array.isArray(cur)) return undefined;
    return Object.prototype.hasOwnProperty.call(cur, seg) ? cur[seg] : undefined;
  }

  function reorder(arr, order) {
    var byId = {}, named = {};
    arr.forEach(function (x) { if (x && idOk(x.id)) byId[typeof x.id + ':' + x.id] = x; });
    var out = [];
    order.forEach(function (id) { var k = typeof id + ':' + id; if (byId[k] && !named[k]) { named[k] = 1; out.push(byId[k]); } });
    // Items the order doesn't name (someone else added them meanwhile) keep their place.
    arr.forEach(function (x, i) { if (!(x && idOk(x.id) && named[typeof x.id + ':' + x.id])) out.splice(Math.min(i, out.length), 0, x); });
    arr.splice.apply(arr, [0, arr.length].concat(out));
  }

  /** Make one change in place. False when its place isn't there any more (someone removed it first). */
  function apply(state, op) {
    var p = op && op.p;
    if (!Array.isArray(p)) return false;
    if (op.o) {
      var arr = state;
      for (var i = 0; i < p.length; i++) arr = step(arr, p[i]);
      if (!Array.isArray(arr)) return false;
      reorder(arr, op.o);
      return true;
    }
    if (!p.length) return false;
    var parent = state;
    for (var j = 0; j < p.length - 1; j++) parent = step(parent, p[j]);
    if (parent === null || typeof parent !== 'object') return false;
    var last = p[p.length - 1];
    if (isObj(last)) {
      if (!Array.isArray(parent)) return false;
      var at = indexById(parent, last.i);
      if (op.x) { if (at >= 0) parent.splice(at, 1); return at >= 0; }
      if (!isObj(op.v)) return false;
      var item = clone(op.v); item.id = last.i;
      if (at >= 0) parent[at] = item; else parent.push(item);
      return true;
    }
    if (Array.isArray(parent)) return false;
    if (op.x) { delete parent[last]; return true; }
    if (!('v' in op)) return false;
    parent[last] = clone(op.v);
    return true;
  }

  function segEq(a, b) { return isObj(a) ? isObj(b) && a.i === b.i : a === b; }
  /** Whether two paths touch: one is the other, or inside it. */
  function overlaps(a, b) {
    var n = Math.min(a.length, b.length);
    for (var i = 0; i < n; i++) if (!segEq(a[i], b[i])) return false;
    return true;
  }

  // ------------------------------------------------------------------ merge

  function mergeIds(bL, mL, tL) {
    // Start from whichever side reordered the list (theirs if both did), then put the other side's new items
    // after the item they followed there.
    var bIds = bL ? ids(bL) : [], mIds = ids(mL), tIds = ids(tL);
    var common = function (list, other) { return list.filter(function (id) { return other.indexOf(id) >= 0; }); };
    var mMoved = !sameList(common(mIds, bIds), common(bIds, mIds));
    var main = mMoved && sameList(common(tIds, bIds), common(bIds, tIds)) ? mIds : tIds, side = main === mIds ? tIds : mIds;
    var out = main.slice();
    side.forEach(function (id, i) {
      if (out.indexOf(id) >= 0 || bIds.indexOf(id) >= 0) return;
      var after = -1;
      for (var j = i - 1; j >= 0; j--) { after = out.indexOf(side[j]); if (after >= 0) break; }
      out.splice(after + 1, 0, id);
    });
    return out;
  }

  function merge3(b, m, t, path, prefer, conflicts) {
    if (equal(m, t)) return m;
    if (equal(b, m)) return t;
    if (equal(b, t)) return m;
    if (isObj(m) && isObj(t)) {
      var bo = isObj(b) ? b : {}, out = {}, keys = {};
      [bo, m, t].forEach(function (o) { for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) keys[k] = 1; });
      for (var key in keys) {
        var r = merge3(bo[key], m[key], t[key], path.concat([key]), prefer, conflicts);
        if (r !== undefined) out[key] = r;
      }
      return out;
    }
    if (Array.isArray(m) && Array.isArray(t) && keyedList(m) && keyedList(t) && (b === undefined || (Array.isArray(b) && keyedList(b)))) {
      var bl = b || [], res = {};
      var all = {};
      [bl, m, t].forEach(function (l) { l.forEach(function (x) { all[typeof x.id + ':' + x.id] = x.id; }); });
      for (var k2 in all) {
        var id = all[k2], bi = indexById(bl, id), mi = indexById(m, id), ti = indexById(t, id);
        var r2 = merge3(bi < 0 ? undefined : bl[bi], mi < 0 ? undefined : m[mi], ti < 0 ? undefined : t[ti], path.concat([{ i: id }]), prefer, conflicts);
        if (r2 !== undefined) res[k2] = r2;
      }
      var order = mergeIds(b ? bl : null, m, t), list = [];
      order.forEach(function (id) { var k3 = typeof id + ':' + id; if (res[k3]) { list.push(res[k3]); delete res[k3]; } });
      for (var k4 in res) list.push(res[k4]);
      return list;
    }
    var side = prefer ? prefer(path) : 'mine';
    conflicts.push({ path: path, mine: m, theirs: t });
    return side === 'theirs' ? t : m;
  }

  /** { value, conflicts: [{ path, mine, theirs }] }. Values are shared with the inputs, not copied. */
  function merge(base, mine, theirs, prefer) {
    var conflicts = [];
    var value = merge3(base, mine, theirs, [], prefer, conflicts);
    return { value: value, conflicts: conflicts };
  }

  // ------------------------------------------------------------------ one person's side of a live project

  function nav(state, path) { var cur = state; for (var i = 0; i < path.length; i++) cur = step(cur, path[i]); return cur; }
  /** Where a change has its effect: adding, removing or moving an item affects the order of its whole list. */
  function reach(op) {
    var p = op.p, last = p[p.length - 1];
    return isObj(last) && (op.x || 'v' in op) ? p.slice(0, -1) : p;
  }
  /** Put value at path in state, keeping the objects already there (the editor holds on to them). */
  function place(state, conf, path, value) {
    if (!path.length) return;
    var parent = nav(state, path.slice(0, -1)), last = path[path.length - 1];
    if (parent === null || typeof parent !== 'object') return;
    var into = function (cur) {
      if (Array.isArray(cur) && Array.isArray(value)) { cur.splice.apply(cur, [0, cur.length].concat(value)); return true; }
      if (isObj(cur) && isObj(value)) { Object.keys(cur).forEach(function (k) { delete cur[k]; }); Object.keys(value).forEach(function (k) { cur[k] = value[k]; }); return true; }
      return false;
    };
    if (isObj(last)) {
      if (!Array.isArray(parent)) return;
      var at = indexById(parent, last.i);
      if (value === undefined) { if (at >= 0) parent.splice(at, 1); return; }
      if (at >= 0) { if (!into(parent[at])) parent[at] = value; return; }
      // Where the room's copy has it: after the nearest item before it that's here too.
      var cList = nav(conf, path.slice(0, -1)), ci = Array.isArray(cList) ? indexById(cList, last.i) : -1, pos = parent.length;
      for (var k = ci - 1; k >= 0; k--) { var pj = indexById(parent, cList[k].id); if (pj >= 0) { pos = pj + 1; break; } }
      if (ci === 0) pos = 0;
      parent.splice(pos, 0, value);
      return;
    }
    if (Array.isArray(parent)) return;
    if (value === undefined) { delete parent[last]; return; }
    if (!(Object.prototype.hasOwnProperty.call(parent, last) && into(parent[last]))) parent[last] = value;
  }

  /**
   * opts: { state (the project, changed in place), send(batch), sid (this page's id), seq }. Call flush() after
   * local changes; give receive() what the room sends: { t: 'ops', seq, sid, b, ops } (others' changes, or ours
   * coming back after a reconnect) and { t: 'ack', b, seq } (ours, put in order). receive returns whether state
   * changed. The project as the room has it (conf) is kept too: where someone else's change meets one of ours
   * the room hasn't confirmed, that part is rebuilt from the room's copy plus ours, which is exactly what the
   * room will end up with.
   */
  function Doc(opts) {
    this.state = opts.state;
    this.send = opts.send;
    this.sid = opts.sid || '';
    this.conf = clone(opts.state);   // the project as the room has it, up to seq
    this.shadow = clone(opts.state); // the project as last sent and received (state minus unsent changes)
    this.pending = [];               // our batches the room hasn't put in order yet
    this.n = opts.n || 0;
    this.seq = opts.seq || 0;
  }
  Doc.prototype.flush = function () {
    var ops = diff(this.shadow, this.state);
    if (!ops.length) return null;
    for (var i = 0; i < ops.length; i++) apply(this.shadow, ops[i]);
    var batch = { b: ++this.n, ops: ops };
    this.pending.push(batch);
    if (this.send) this.send(batch);
    return batch;
  };
  /** Send again what the room hasn't confirmed (after reconnecting). */
  Doc.prototype.resend = function () { var self = this; this.pending.forEach(function (b) { if (self.send) self.send(b); }); };
  Doc.prototype.confirm = function (b, seq) {
    var self = this, mine = null;
    this.pending = this.pending.filter(function (x) { if (x.b === b) { mine = x; return false; } return true; });
    if (mine) mine.ops.forEach(function (op) { apply(self.conf, op); });
    if (seq > this.seq) this.seq = seq;
    return mine;
  };
  Doc.prototype.receive = function (msg) {
    if (!msg) return false;
    if (msg.seq && msg.seq <= this.seq) return false; // seen it
    if (msg.t === 'ack') { this.confirm(msg.b, msg.seq); return false; }
    if (msg.t !== 'ops' || !Array.isArray(msg.ops)) return false;
    // Ours, coming back in the catch-up after a reconnect whose confirmation we missed.
    if (this.sid && msg.sid === this.sid) {
      if (!this.confirm(msg.b, msg.seq)) { var c = this; msg.ops.forEach(function (op) { apply(c.conf, op); }); }
      return false;
    }
    this.flush(); // our own unsent changes go out first, so theirs can't overwrite them unseen
    var self = this, changed = false, roots = [];
    msg.ops.forEach(function (op) { apply(self.conf, op); });
    var mineOps = [];
    this.pending.forEach(function (b) { b.ops.forEach(function (op) { mineOps.push(op); }); });
    msg.ops.forEach(function (op) {
      var r = reach(op), hit = null;
      mineOps.forEach(function (m) { var rm = reach(m); if (overlaps(rm, r)) { var root = rm.length < r.length ? rm : r; if (!hit || root.length < hit.length) hit = root; } });
      if (hit) roots.push(hit);
      else { if (apply(self.state, op)) changed = true; apply(self.shadow, op); }
    });
    // Rebuild each part where theirs meets ours: the room's copy, then our unconfirmed changes on top.
    roots = roots.filter(function (r, i) { return !roots.some(function (q, j) { return (q.length < r.length || (q.length === r.length && j < i)) && overlaps(q, r); }); });
    roots.forEach(function (root) {
      [self.state, self.shadow].forEach(function (target) {
        var hold = { r: clone(nav(self.conf, root)) };
        if (hold.r === undefined) delete hold.r;
        mineOps.forEach(function (m) {
          if (!overlaps(reach(m), root) || m.p.length < root.length) return;
          var rel = { p: ['r'].concat(m.p.slice(root.length)) };
          if (m.x) rel.x = 1; else if (m.o) rel.o = m.o; else rel.v = m.v;
          if (rel.p.length === 1 && isObj(root[root.length - 1]) && 'v' in rel) rel.v = clone(m.v);
          apply(hold, rel);
        });
        place(target, self.conf, root, hold.r);
      });
      changed = true;
    });
    if (msg.seq) this.seq = msg.seq;
    return changed;
  };
  /** Start again from the project as it is now (after loading a fresh copy). */
  Doc.prototype.reset = function (state, seq) {
    if (state) this.state = state;
    this.conf = clone(this.state); this.shadow = clone(this.state); this.pending = []; this.seq = seq || 0;
  };

  var api = { diff: diff, apply: apply, nav: nav, merge: merge, clone: clone, equal: equal, overlaps: overlaps, keyedList: keyedList, Doc: Doc };
  root.AlltoSync = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
