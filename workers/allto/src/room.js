/**
 * The live room for one team project: a Durable Object (binding ROOMS, class ProjectRoom), one per project id.
 *
 * Everyone with the project open connects here over a WebSocket (GET /projects/<id>/live, checked in
 * projects.js: signed in, past the team key, same site). The room
 *   - says who is here and what each person has selected or is working on (presence), and passes cursors on;
 *   - puts everyone's changes in one order, keeps them, and sends each change to everyone else. It never opens
 *     the project: a change is a few small operations (public/shared/allto-sync.js) it stores and passes on;
 *   - hears from the Worker when the project file is saved (POST /saved), and from then on only keeps the
 *     changes after it (plus the last KEEP, for people reconnecting). Someone whose copy is older than that is
 *     told to load the saved file again;
 *   - names one person as the saver: the one who has been here longest. Only they autosave the shared part of
 *     the project, so five people in a room don't each save it every minute.
 *
 * Messages are JSON. From a page:
 *   hello { sid, since, p }   first: this page's id, the last change it has, what it shows (presence)
 *   ops   { b, ops }          a batch of its changes (b counts up per page)
 *   pres  { p }               what it has selected, which tab, which section it is working on
 *   cur   { c }               where its pointer is (passed on, not kept)
 *   ping
 * To a page:
 *   welcome { cid, head, peers, leader } then the changes since `since` as ops messages, or reload { head }
 *   ops { seq, sid, b, cid, by, ops } · ack { b, seq } · join { peer, leader } · leave { cid, leader }
 *   pres { cid, p } · cur { cid, c } · saved { seq, etag, by, at } · pong · err { error }
 *
 * Kept (Durable Object storage): meta { head, start, saved, sids }, and each change at op:<seq>. Uses the
 * WebSocket Hibernation API, so a quiet room costs nothing while people sit with it open.
 */

const MAX_MSG = 200 * 1024;   // bytes: bigger changes travel as a stored file (the page sends a reference)
const MAX_PRES = 1500;        // characters of presence per person (kept with the connection)
const KEEP = 500;             // changes kept after a save, for people reconnecting
const MAX_SIDS = 300;
const SID = /^[A-Za-z0-9_-]{6,40}$/;
const pad = (n) => String(n).padStart(12, '0');

export class ProjectRoom {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this._meta = null;
    // Keep-alive pings are answered without waking the room.
    try { if (typeof WebSocketRequestResponsePair === 'function') ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong')); } catch { /* older runtime */ }
  }

  meta() {
    if (!this._meta) this._meta = this.ctx.storage.get('meta').then((m) => m || { head: 0, start: 0, saved: 0, sids: {} });
    return this._meta;
  }

  info(ws) { try { return ws.deserializeAttachment() || {}; } catch { return {}; } }
  sockets(except) { return this.ctx.getWebSockets().filter((w) => w !== except && w.readyState !== 2 && w.readyState !== 3); }
  peers(except) {
    return this.sockets(except).map((w) => this.info(w)).filter((a) => a.sid)
      .map((a) => ({ cid: a.cid, email: a.email, role: a.role, at: a.at, p: a.p || {} }));
  }
  leader(except) {
    const ps = this.peers(except).sort((a, b) => a.at - b.at || (a.cid < b.cid ? -1 : 1));
    return ps.length ? ps[0].cid : null;
  }
  say(ws, msg) { try { ws.send(JSON.stringify(msg)); } catch { /* it has gone */ } }
  tell(msg, except) { const s = JSON.stringify(msg); for (const w of this.sockets(except)) { if (this.info(w).sid) try { w.send(s); } catch { /* gone */ } } }

  /** A new connection. email and role come from the Worker, which checked them. */
  accept(ws, email, role) {
    // Join time decides who saves (the one here longest), so it's never the same as anyone else's.
    let at = Date.now();
    for (const w of this.ctx.getWebSockets()) { const x = this.info(w); if (x.at >= at) at = x.at + 1; }
    this.ctx.acceptWebSocket(ws);
    ws.serializeAttachment({ cid: crypto.randomUUID().slice(0, 8), email, role, at, sid: '', p: {} });
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === '/saved' && request.method === 'POST') {
      const b = await request.json().catch(() => ({}));
      const m = await this.meta();
      const seq = Math.max(0, Math.min(m.head, Number(b.seq) || 0));
      if (seq > m.saved) { m.saved = seq; await this.trim(m); await this.ctx.storage.put('meta', m); }
      this.tell({ t: 'saved', seq, etag: String(b.etag || ''), by: String(b.by || ''), at: String(b.at || ''), auto: !!b.auto });
      return new Response('ok');
    }
    if ((request.headers.get('Upgrade') || '').toLowerCase() !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
    const pair = new WebSocketPair();
    this.accept(pair[1], request.headers.get('X-Allto-Email') || '', request.headers.get('X-Allto-Role') || 'editor');
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  /** Forget changes the saved file already has, keeping the last KEEP for anyone reconnecting. */
  async trim(m) {
    const upto = Math.min(m.saved, m.head - KEEP);
    if (upto <= m.start) return;
    const keys = [];
    for (let s = m.start + 1; s <= upto; s++) keys.push('op:' + pad(s));
    for (let i = 0; i < keys.length; i += 128) await this.ctx.storage.delete(keys.slice(i, i + 128));
    m.start = upto;
  }

  async webSocketMessage(ws, data) {
    if (data === 'ping') { try { ws.send('pong'); } catch { /* gone */ } return; }
    if (typeof data !== 'string') return this.say(ws, { t: 'err', error: 'Send text.' });
    if (data.length > MAX_MSG) return this.say(ws, { t: 'err', error: 'That change is too big to send live.' });
    let msg;
    try { msg = JSON.parse(data); } catch { return this.say(ws, { t: 'err', error: 'Not JSON.' }); }
    const a = this.info(ws);

    if (msg.t === 'ping') return this.say(ws, { t: 'pong' });

    if (msg.t === 'hello') {
      if (!SID.test(String(msg.sid || ''))) return this.say(ws, { t: 'err', error: 'Say which page this is (sid).' });
      const first = !a.sid;
      a.sid = msg.sid;
      a.p = small(msg.p);
      ws.serializeAttachment(a);
      const m = await this.meta();
      const since = Math.max(0, Number(msg.since) || 0);
      this.say(ws, { t: 'welcome', cid: a.cid, head: m.head, peers: this.peers(ws), leader: this.leader() });
      if (since > m.head) {
        // The page has changes this room doesn't (its record was lost): carry on from there.
        m.head = since; m.start = Math.max(m.start, since); await this.ctx.storage.put('meta', m);
      } else if (since < m.start) {
        this.say(ws, { t: 'reload', head: m.head });
      } else if (since < m.head) {
        const got = await this.ctx.storage.list({ prefix: 'op:', start: 'op:' + pad(since + 1) });
        for (const [, e] of got) this.say(ws, { t: 'ops', seq: e.seq, sid: e.sid, b: e.b, cid: e.cid, by: e.by, ops: e.ops });
      }
      if (first) this.tell({ t: 'join', peer: { cid: a.cid, email: a.email, role: a.role, at: a.at, p: a.p }, leader: this.leader() }, ws);
      return;
    }
    if (!a.sid) return this.say(ws, { t: 'err', error: 'Say hello first.' });

    if (msg.t === 'ops') {
      const b = Number(msg.b);
      if (!Number.isInteger(b) || b < 1 || !Array.isArray(msg.ops) || !msg.ops.length) return this.say(ws, { t: 'err', error: 'Send { b, ops }.' });
      const m = await this.meta();
      const last = m.sids[a.sid];
      // Sent again after a reconnect: it's in already. Say where.
      if (last && b <= last.b) return this.say(ws, { t: 'ack', b, seq: b === last.b ? last.seq : 0 });
      const seq = ++m.head;
      const e = { seq, sid: a.sid, b, cid: a.cid, by: a.email, ops: msg.ops };
      m.sids[a.sid] = { b, seq, at: Date.now() };
      const ids = Object.keys(m.sids);
      if (ids.length > MAX_SIDS) ids.sort((x, y) => m.sids[x].at - m.sids[y].at).slice(0, ids.length - MAX_SIDS).forEach((k) => delete m.sids[k]);
      if (m.head - m.start > KEEP * 8) await this.trim(m);
      await this.ctx.storage.put({ ['op:' + pad(seq)]: e, meta: m });
      this.say(ws, { t: 'ack', b, seq });
      this.tell({ t: 'ops', seq, sid: a.sid, b, cid: a.cid, by: a.email, ops: msg.ops }, ws);
      return;
    }

    if (msg.t === 'pres') {
      a.p = small(msg.p);
      ws.serializeAttachment(a);
      return this.tell({ t: 'pres', cid: a.cid, p: a.p }, ws);
    }
    if (msg.t === 'cur') {
      const c = JSON.stringify(msg.c || null);
      if (c.length > 400) return;
      return this.tell({ t: 'cur', cid: a.cid, c: msg.c || null }, ws);
    }
    return this.say(ws, { t: 'err', error: 'Unknown message.' });
  }

  async webSocketClose(ws) { this.gone(ws); }
  async webSocketError(ws) { this.gone(ws); }
  gone(ws) {
    const a = this.info(ws);
    try { ws.close(1000, 'bye'); } catch { /* already closed */ }
    if (a.sid) this.tell({ t: 'leave', cid: a.cid, leader: this.leader(ws) }, ws);
  }
}

/** Presence, kept small: what a page says it shows. */
function small(p) {
  if (!p || typeof p !== 'object') return {};
  const s = JSON.stringify(p);
  return s.length > MAX_PRES ? {} : JSON.parse(s);
}
