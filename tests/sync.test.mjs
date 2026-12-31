// Tests for public/shared/allto-sync.js. Run: node tests/sync.test.mjs
import assert from 'node:assert/strict';
await import('../public/shared/allto-sync.js');
const S = globalThis.AlltoSync;
let ok = 0;
const t = (name, fn) => { fn(); ok++; console.log('ok  ', name); };

const base = () => ({
  siteTitle: 'Riverside', publish: { at: null },
  landing: { blocks: [{ id: 'b1', type: 'text', heading: 'One', body: 'a' }, { id: 'b2', type: 'cards', heading: 'Two', items: [{ t: 'x' }] }, { id: 'b3', type: 'text', heading: 'Three' }] },
  scenes: [{ id: 's1', title: 'Red line', camera: { zoom: 17 } }, { id: 's2', title: 'Context', camera: { zoom: 14 } }],
  redLine: { coordinates: [[0, 0], [1, 0], [1, 1]] },
});

t('diff then apply turns one version into the other', () => {
  const a = base(), b = base();
  b.siteTitle = 'Riverside Quarter'; b.landing.blocks[1].heading = 'Cards'; b.landing.blocks.splice(0, 1);
  b.landing.blocks.push({ id: 'b9', type: 'banner', image: 'data:x' }); b.landing.blocks.reverse();
  b.scenes[0].camera.zoom = 18; delete b.publish.at; b.redLine.coordinates.push([0, 1]); b.newThing = { x: 1 };
  const ops = S.diff(a, b);
  ops.forEach((op) => S.apply(a, op));
  assert.deepEqual(a, b);
  assert.ok(ops.some((o) => o.o), 'a move is an order');
  assert.ok(ops.every((o) => JSON.stringify(o).length < 400), 'changes are small');
});

t('changes address items by id, not position', () => {
  const a = base(), b = base();
  b.landing.blocks[2].heading = 'Third';
  const ops = S.diff(a, b);
  assert.deepEqual(ops, [{ p: ['landing', 'blocks', { i: 'b3' }, 'heading'], v: 'Third' }]);
  const c = base(); c.landing.blocks.unshift({ id: 'b0', heading: 'New first' }); // someone added one above
  S.apply(c, ops[0]);
  assert.equal(c.landing.blocks[3].heading, 'Third');
});

t('a change to something someone else removed is dropped', () => {
  const a = base(); a.landing.blocks = a.landing.blocks.filter((x) => x.id !== 'b2');
  assert.equal(S.apply(a, { p: ['landing', 'blocks', { i: 'b2' }, 'heading'], v: 'Gone' }), false);
  assert.equal(a.landing.blocks.length, 2);
});

t('merge: what only one side changed is kept from both', () => {
  const b = base(), m = base(), th = base();
  m.landing.blocks[0].heading = 'Mine'; m.landing.blocks.push({ id: 'm1', heading: 'my new' });
  th.scenes[1].title = 'Theirs'; th.landing.blocks.splice(1, 0, { id: 't1', heading: 'their new' }); th.siteTitle = 'T';
  const r = S.merge(b, m, th);
  assert.equal(r.conflicts.length, 0);
  assert.equal(r.value.landing.blocks[0].heading, 'Mine');
  assert.equal(r.value.scenes[1].title, 'Theirs');
  assert.equal(r.value.siteTitle, 'T');
  assert.deepEqual(r.value.landing.blocks.map((x) => x.id), ['b1', 't1', 'b2', 'b3', 'm1']);
});

t('merge: the same thing changed both ways is a conflict, and prefer decides', () => {
  const b = base(), m = base(), th = base();
  m.landing.blocks[1].heading = 'Mine'; th.landing.blocks[1].heading = 'Theirs'; m.siteTitle = th.siteTitle = 'Same';
  let r = S.merge(b, m, th);
  assert.equal(r.conflicts.length, 1);
  assert.deepEqual(r.conflicts[0].path, ['landing', 'blocks', { i: 'b2' }, 'heading']);
  assert.equal(r.value.landing.blocks[1].heading, 'Mine');
  r = S.merge(b, m, th, () => 'theirs');
  assert.equal(r.value.landing.blocks[1].heading, 'Theirs');
  assert.equal(r.value.siteTitle, 'Same');
});

t('merge: removed on one side, unchanged on the other, stays removed; moved one side is kept', () => {
  const b = base(), m = base(), th = base();
  m.landing.blocks = m.landing.blocks.filter((x) => x.id !== 'b1');
  th.landing.blocks.reverse();
  const r = S.merge(b, m, th);
  assert.equal(r.conflicts.length, 0);
  assert.deepEqual(r.value.landing.blocks.map((x) => x.id), ['b3', 'b2']);
});

// ---- live: three people, random edits, messages held back at random
function rnd(seed) { return () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }; }
function scenario(seed, rounds, drops) {
  const R = rnd(seed), pick = (a) => a[Math.floor(R() * a.length)];
  const room = { seq: 0, log: [], inbox: [] };
  const people = [0, 1, 2].map((n) => {
    const p = { n, state: base(), out: [], in: [], sid: 'p' + n };
    p.doc = new S.Doc({ state: p.state, sid: p.sid, send: (b) => p.out.push(JSON.parse(JSON.stringify(b))) });
    return p;
  });
  const seen = {};
  const deliver = (p) => { const m = p.in.shift(); if (m) p.doc.receive(m); };
  const serve = (p) => {
    const b = p.out.shift(); if (!b) return;
    // Sent again after a reconnect: the room has it already, and says so with the place it gave it.
    if (seen[p.sid + ':' + b.b]) { p.in.push({ t: 'ack', b: b.b, seq: seen[p.sid + ':' + b.b] }); return; }
    seen[p.sid + ':' + b.b] = room.seq + 1;
    const seq = ++room.seq; room.log.push({ seq, sid: p.sid, b: b.b, ops: b.ops });
    people.forEach((q) => q.in.push(q === p ? { t: 'ack', b: b.b, seq } : { t: 'ops', seq, sid: p.sid, b: b.b, ops: JSON.parse(JSON.stringify(b.ops)) }));
  };
  // A dropped connection: what was on its way is lost. On reconnect the person first sends again what the room
  // hasn't confirmed, then the room sends everything since the last change they have.
  const reconnect = (p) => {
    p.in = []; p.out = [];
    p.doc.resend();
    room.log.filter((x) => x.seq > p.doc.seq).forEach((x) => p.in.push({ t: 'ops', seq: x.seq, sid: x.sid, b: x.b, ops: JSON.parse(JSON.stringify(x.ops)) }));
  };
  let nid = 0;
  const edit = (p) => {
    const s = p.state, bl = s.landing.blocks, k = R();
    if (k < 0.3 && bl.length) pick(bl).heading = 'h' + p.n + '-' + Math.floor(R() * 99);
    else if (k < 0.4) bl.splice(Math.floor(R() * (bl.length + 1)), 0, { id: 'n' + p.n + '-' + (nid++), heading: 'new', type: 'text' });
    else if (k < 0.5 && bl.length > 1) bl.splice(Math.floor(R() * bl.length), 1);
    else if (k < 0.6 && bl.length > 1) { const i = Math.floor(R() * bl.length), x = bl.splice(i, 1)[0]; bl.splice(Math.floor(R() * (bl.length + 1)), 0, x); }
    else if (k < 0.7) s.siteTitle = 'title' + p.n + Math.floor(R() * 9);
    else if (k < 0.8 && s.scenes.length) pick(s.scenes).camera = { zoom: Math.floor(R() * 20) };
    else if (k < 0.9) s.redLine.coordinates = [[R(), R()], [R(), R()]];
    else { const b2 = bl.find((x) => x.items); if (b2) b2.items.push({ t: 'i' + p.n }); else if (bl.length) delete pick(bl).body; }
  };
  for (let r = 0; r < rounds; r++) {
    const p = pick(people), a = R();
    if (a < 0.45) { edit(p); if (R() < 0.6) p.doc.flush(); }
    else if (a < 0.75) serve(pick(people));
    else if (a < 0.97 || !drops) deliver(pick(people));
    else reconnect(pick(people));
  }
  // Everyone finishes: send what's left, the room orders it, everyone hears everything.
  for (let i = 0; i < 50; i++) { people.forEach((p) => p.doc.flush()); people.forEach((p) => { while (p.out.length) serve(p); }); people.forEach((p) => { while (p.in.length) deliver(p); }); }
  const replay = base(); room.log.forEach((b) => b.ops.forEach((op) => S.apply(replay, op)));
  return { people, replay, room };
}

t('live: three people editing at once all end up with the same project (300 random runs, half with dropped connections)', () => {
  let orders = 0;
  for (let seed = 1; seed <= 300; seed++) {
    const { people, replay, room } = scenario(seed * 7919, 160, seed % 2 === 0);
    orders += room.log.filter((b) => b.ops.some((o) => o.o)).length;
    for (const p of people) {
      assert.equal(p.doc.pending.length, 0);
      assert.deepEqual(p.state, people[0].state, `seed ${seed}: person ${p.n} differs from person 0`);
    }
    assert.deepEqual(people[0].state, replay, `seed ${seed}: differs from the room's record`);
  }
  assert.ok(orders > 50, 'moves were exercised');
});

console.log(`\n${ok} passed`);
