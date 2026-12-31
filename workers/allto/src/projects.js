/**
 * Team projects: the shared list of allto projects, kept in R2 (binding PROJECTS, bucket allto-projects).
 *
 * A project is the same .allto bundle a person can download (Consultation, Present and Place in one,
 * gzip-compressed). The browser compresses it; the Worker stores the bytes as they come and never opens
 * them, so a large project costs no CPU here. What the list shows (name, place, who saved it and when, a
 * simplified red line for the thumbnail) travels in headers and is kept as the object's metadata.
 *
 *   p/<id>.allto             the project
 *   v/<id>/<time>.allto      earlier versions: the one being replaced is kept on every save (last VERSIONS), except
 *                            that a run of autosaves (X-Allto-Autosave: 1) by one person keeps one every AUTO_KEEP
 *   bin/<id>.allto           deleted projects (kept, so a delete can be undone from the dashboard)
 *   team.json                { members: { email: 'admin' | 'editor' } }
 *
 * Roles. Admins set up and design sites: they create, save, delete and manage the team. Editors change
 * the words: they can open and save existing projects, and Consultation and Present open for them in
 * text-only mode. Admins are the people in team.json marked admin, plus anyone listed in the
 * ALLTO_ADMINS setting (comma-separated emails). Everyone else signed in is an editor. While no admin
 * exists anywhere, everyone is an admin, and anyone can make themselves the first (POST /projects/team/claim),
 * which turns everyone else into editors until they are added as admins.
 *
 * Two people saving the same project: each save says which version it started from (If-Match: its ETag).
 * If someone else saved in between, the save is refused with 409 and who saved and when, and the
 * browser offers to save a copy, open theirs or overwrite.
 *
 * Routes (signed in with Access, and past the team key, like Consultation and Present)
 *   GET    /projects                       { storage, me: { email, role }, canClaim, projects: [...] }
 *   GET    /projects/<id>                  the project (application/gzip), ETag
 *   PUT    /projects/<id>                  save; If-Match: <etag> to replace, If-None-Match: * to create
 *   DELETE /projects/<id>                  move to the bin (admin)
 *   GET    /projects/<id>/versions         earlier versions, newest first
 *   GET    /projects/<id>/versions/<v>     one earlier version (application/gzip)
 *   GET    /projects/team                  { members, admins } (admin)
 *   PUT    /projects/team                  { members } (admin)
 *   POST   /projects/team/claim            become the first admin, while there is none
 *   POST   /projects/assets/missing        { hashes } -> { missing }: which pictures the store hasn't got yet
 *   PUT    /projects/assets/<sha256>       store a picture (its bytes; the name is their SHA-256, checked)
 *   GET    /projects/assets/<sha256>       a stored picture
 *   GET    /projects/<id>/live             the project's live room (WebSocket; src/room.js)
 *
 * Pictures (stage 2 of working together). A project's pictures are kept once each, by the SHA-256 of their bytes,
 * at a/<sha256>, and the saved project holds a short reference to each (allto-asset:<type>:<sha256>) instead of
 * the picture itself, so saves and live changes stay small. The browser swaps pictures for references when it
 * saves and back when it opens (public/shared/allto.js). Pictures are never deleted: earlier versions use them.
 *
 * Live (stages 1 and 3). With the ROOMS Durable Object bound, everyone with a project open joins its room, which
 * shows who is here and passes everyone's changes on (src/room.js). A save says which of the room's changes
 * the file includes (X-Allto-Seq, kept as seq) and the room is told, so people joining later load the file and
 * then only the changes after it.
 */

import { publishRoutes } from './publish.js';
import { dnsRoutes } from './dns.js';
const VERSIONS = 20;
const AUTO_KEEP = 30 * 60e3; // ms: how often a run of autosaves keeps a version
const KINDS = { block: 1, page: 1, image: 1, site: 1 };
const MAX_BYTES = 95 * 1024 * 1024;
const ID = /^[a-z0-9][a-z0-9-]{5,63}$/;
const VER = /^[0-9TZ:.a-z-]{10,48}$/; // the time, then (newer ones) a few random letters
const EMAIL = /^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/;
const HASH = /^[0-9a-f]{64}$/;
const MAX_ASSET = 60 * 1024 * 1024;
const MIME = /^[a-z]+\/[a-z0-9.+-]{1,80}$/;
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

/** An R2 body to write elsewhere: a stream of known length, which R2 needs to store a stream. */
const sized = (o) => (typeof FixedLengthStream === 'function' ? o.body.pipeThrough(new FixedLengthStream(o.size)) : o.body);
/** An ETag as the browser sends it ("abc", W/"abc") as R2 keeps it (abc). */
const bare = (t) => String(t || '').replace(/^W\//, '').replace(/"/g, '');
const lower = (s) => String(s || '').trim().toLowerCase();
const clip = (s, n) => String(s || '').slice(0, n);
/** Header values are URI-encoded by the browser (names can hold any character). */
const fromHeader = (v, n) => { try { return clip(decodeURIComponent(v || ''), n); } catch (e) { return ''; } };

async function readTeam(env) {
  const o = await env.PROJECTS.get('team.json');
  if (!o) return { members: {} };
  try { const t = await o.json(); return { members: t && typeof t.members === 'object' && t.members ? t.members : {} }; } catch (e) { return { members: {} }; }
}
function envAdmins(env) { return String(env.ALLTO_ADMINS || '').split(',').map(lower).filter(Boolean); }
function roleOf(env, team, email) {
  const e = lower(email);
  if (!e) return 'none';
  if (envAdmins(env).includes(e) || team.members[e] === 'admin') return 'admin';
  // Until someone is made admin, everyone is: nobody gets stuck in text-only mode on day one.
  return anyAdmin(env, team) ? 'editor' : 'admin';
}
function anyAdmin(env, team) { return envAdmins(env).length > 0 || Object.values(team.members).includes('admin'); }

/** What the list shows for one project, from its R2 object. */
function summary(o) {
  const m = o.customMetadata || {};
  return {
    id: o.key.slice(2, -6), name: m.name || 'Untitled project', place: m.place || '', redLine: m.rl || '',
    updatedAt: m.updatedAt || (o.uploaded && o.uploaded.toISOString()) || '', updatedBy: m.updatedBy || '',
    createdAt: m.createdAt || '', createdBy: m.createdBy || '', products: m.products || '', size: o.size, etag: o.httpEtag,
    seq: Number(m.seq) || 0,
  };
}

async function listAll(bucket, prefix, opts = {}) {
  const out = [];
  let cursor;
  do {
    const r = await bucket.list({ prefix, cursor, limit: 1000, ...opts });
    out.push(...r.objects);
    cursor = r.truncated ? r.cursor : undefined;
  } while (cursor);
  return out;
}

/** Keep the project about to be replaced as a version, and only the last VERSIONS of them. */
async function keepVersion(env, id, current) {
  // The time, then a few random letters: two saves in the same millisecond mustn't share a name.
  const stamp = new Date().toISOString().replace(/[:.]/g, '-') + '-' + Math.random().toString(36).slice(2, 6);
  await env.PROJECTS.put(`v/${id}/${stamp}.allto`, sized(current), { httpMetadata: { contentType: 'application/gzip' }, customMetadata: current.customMetadata || {} });
  const old = await listAll(env.PROJECTS, `v/${id}/`);
  if (old.length > VERSIONS) {
    old.sort((a, b) => (a.key < b.key ? 1 : -1));
    await env.PROJECTS.delete(old.slice(VERSIONS).map((o) => o.key));
  }
}

/**
 * The /projects routes. ctx: { path, login, unlocked, json, headers }. Returns a Response, or null when
 * the path isn't one of these.
 */
export async function projectRoutes(request, env, { path, login, unlocked, json, headers }) {
  if (path !== '/projects' && !path.startsWith('/projects/')) return null;
  const h = headers || {};
  if (!headers) return json({ error: 'This site is not allowed to use team projects.' }, 403);
  if (!login.email) return json({ error: 'Sign in to allto to use team projects.' }, 401, h);
  if (!unlocked) return json({ error: 'Unlock allto with the team key first.' }, 403, h);
  if (!env.PROJECTS) {
    if (path === '/projects' && request.method === 'GET') return json({ storage: false, me: { email: login.email, role: 'none' }, projects: [] }, 200, h);
    return json({ error: 'Team projects aren’t switched on yet: the allto Worker has no project storage (R2).' }, 503, h);
  }
  const method = request.method;
  const team = await readTeam(env);
  const email = lower(login.email);
  const role = roleOf(env, team, email);
  const adminOnly = () => json({ error: 'Only an allto admin can do that.' }, 403, h);

  // ---- the team
  if (path === '/projects/team/claim' && method === 'POST') {
    if (anyAdmin(env, team)) return json({ error: 'allto already has an admin. Ask them to add you.' }, 409, h);
    team.members[email] = 'admin';
    await env.PROJECTS.put('team.json', JSON.stringify(team), { httpMetadata: { contentType: 'application/json' } });
    return json({ ok: true, role: 'admin' }, 200, h);
  }
  if (path === '/projects/team') {
    if (role !== 'admin') return adminOnly();
    if (method === 'GET') return json({ members: team.members, admins: envAdmins(env) }, 200, h);
    if (method === 'PUT') {
      const body = await request.json().catch(() => null);
      if (!body || typeof body.members !== 'object' || !body.members) return json({ error: 'Send { members: { email: role } }.' }, 400, h);
      const members = {};
      for (const [k, v] of Object.entries(body.members)) {
        const e = lower(k);
        if (EMAIL.test(e) && (v === 'admin' || v === 'editor')) members[e] = v;
      }
      // Nobody can take away the last admin (that would lock everyone out of managing the team).
      if (!envAdmins(env).length && !Object.values(members).includes('admin')) return json({ error: 'Keep at least one admin.' }, 400, h);
      await env.PROJECTS.put('team.json', JSON.stringify({ members }), { httpMetadata: { contentType: 'application/json' } });
      return json({ ok: true, members }, 200, h);
    }
    return json({ error: 'Use GET or PUT' }, 405, h);
  }

  // ---- publishing sites to Cloudflare Pages (src/publish.js)
  if (path === '/projects/publish' || path.startsWith('/projects/publish/')) return publishRoutes(request, env, { path, email, role, json, h });

  // ---- DNS for the account's domains, from the Publish panel (src/dns.js; admins only)
  if (path === '/projects/dns' || path.startsWith('/projects/dns/')) return dnsRoutes(request, env, { path, email, role, json, h });

  // ---- the library: website sections, pages and images saved for reuse on other projects (lib/<id>.json)
  if (path === '/projects/library' || path.startsWith('/projects/library/')) {
    if (path === '/projects/library') {
      if (method !== 'GET') return json({ error: 'Use GET' }, 405, h);
      const objs = await listAll(env.PROJECTS, 'lib/', { include: ['customMetadata'] });
      const items = objs.map((o) => { const m = o.customMetadata || {}; return { id: o.key.slice(4, -5), name: m.name || 'Untitled', kind: KINDS[m.kind] ? m.kind : 'block', type: m.type || '', by: m.by || '', at: m.at || '', size: o.size }; })
        .sort((a, b) => (a.at < b.at ? 1 : -1));
      return json({ items, me: { email, role } }, 200, h);
    }
    const lm = path.match(/^\/projects\/library\/([^/]+)$/);
    if (!lm || !ID.test(lm[1])) return json({ error: 'Not found' }, 404, h);
    const lkey = `lib/${lm[1]}.json`;
    if (method === 'GET') {
      const o = await env.PROJECTS.get(lkey);
      if (!o) return json({ error: 'Not found' }, 404, h);
      return new Response(o.body, { status: 200, headers: { ...h, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
    }
    if (method === 'PUT') {
      if (role === 'none') return json({ error: 'Ask an allto admin to add you to the team first.' }, 403, h);
      const body = await request.text();
      if (body.length > 12 * 1024 * 1024) return json({ error: 'That section is too big to keep (over 12 MB): use smaller images.' }, 413, h);
      let d = null; try { d = JSON.parse(body); } catch (e) {}
      if (!d || typeof d !== 'object' || !d.data || typeof d.data !== 'object') return json({ error: 'Send { name, kind, data }.' }, 400, h);
      const old = await env.PROJECTS.head(lkey);
      if (old && role !== 'admin' && (old.customMetadata || {}).by !== email) return json({ error: 'Only whoever saved it, or an admin, can replace it.' }, 403, h);
      const meta = { name: String(d.name || 'Untitled').slice(0, 120), kind: KINDS[d.kind] ? d.kind : 'block', type: String(d.data.type || '').slice(0, 40), by: email, at: new Date().toISOString() };
      await env.PROJECTS.put(lkey, JSON.stringify({ name: meta.name, kind: meta.kind, data: d.data }), { httpMetadata: { contentType: 'application/json' }, customMetadata: meta });
      return json({ ok: true, item: { id: lm[1], ...meta } }, 200, h);
    }
    if (method === 'DELETE') {
      const old = await env.PROJECTS.head(lkey);
      if (!old) return json({ ok: true }, 200, h);
      if (role !== 'admin' && (old.customMetadata || {}).by !== email) return json({ error: 'Only whoever saved it, or an admin, can remove it.' }, 403, h);
      await env.PROJECTS.delete(lkey);
      return json({ ok: true }, 200, h);
    }
    return json({ error: 'Use GET, PUT or DELETE' }, 405, h);
  }

  // ---- the list
  if (path === '/projects') {
    if (method !== 'GET') return json({ error: 'Use GET' }, 405, h);
    const objs = await listAll(env.PROJECTS, 'p/', { include: ['customMetadata'] });
    const projects = objs.filter((o) => o.key.endsWith('.allto')).map(summary).sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
    return json({ storage: true, me: { email, role }, canClaim: !anyAdmin(env, team), projects }, 200, h);
  }

  // ---- pictures, kept once each by the SHA-256 of their bytes
  if (path === '/projects/assets/missing') {
    if (method !== 'POST') return json({ error: 'Use POST' }, 405, h);
    const body = await request.json().catch(() => null);
    const hashes = body && Array.isArray(body.hashes) ? [...new Set(body.hashes.filter((x) => HASH.test(String(x))))].slice(0, 1000) : null;
    if (!hashes) return json({ error: 'Send { hashes: [...] }.' }, 400, h);
    const have = await Promise.all(hashes.map((x) => env.PROJECTS.head(`a/${x}`)));
    return json({ missing: hashes.filter((x, i) => !have[i]) }, 200, h);
  }
  const am = path.match(/^\/projects\/assets\/([^/]+)$/);
  if (am) {
    if (!HASH.test(am[1])) return json({ error: 'Not found' }, 404, h);
    const akey = `a/${am[1]}`;
    if (method === 'GET') {
      const o = await env.PROJECTS.get(akey);
      if (!o) return json({ error: 'That picture isn’t stored.' }, 404, h);
      return new Response(o.body, { status: 200, headers: { ...h, 'Content-Type': (o.httpMetadata && o.httpMetadata.contentType) || 'application/octet-stream', 'Cache-Control': 'private, max-age=31536000, immutable', ETag: `"${am[1]}"` } });
    }
    if (method === 'PUT') {
      if (Number(request.headers.get('Content-Length') || 0) > MAX_ASSET) return json({ error: 'That picture is too big (over 60 MB).' }, 413, h);
      const buf = await request.arrayBuffer();
      if (!buf.byteLength || buf.byteLength > MAX_ASSET) return json({ error: buf.byteLength ? 'That picture is too big (over 60 MB).' : 'The picture was empty.' }, buf.byteLength ? 413 : 400, h);
      // The name must be the bytes' own SHA-256: nobody can put a different picture under a name in use.
      if (hex(await crypto.subtle.digest('SHA-256', buf)) !== am[1]) return json({ error: 'The picture doesn’t match its name (SHA-256).' }, 400, h);
      if (!(await env.PROJECTS.head(akey))) {
        const type = String(request.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
        await env.PROJECTS.put(akey, buf, { httpMetadata: { contentType: MIME.test(type) ? type : 'application/octet-stream' }, customMetadata: { by: email, at: new Date().toISOString() } });
      }
      return json({ ok: true }, 200, h);
    }
    return json({ error: 'Use GET or PUT' }, 405, h);
  }

  // ---- the live room (WebSocket): only from allto's own pages
  const lm = path.match(/^\/projects\/([^/]+)\/live$/);
  if (lm) {
    if (!ID.test(lm[1])) return json({ error: 'Not found' }, 404, h);
    // A plain GET asks whether the room is there: 426 (use a WebSocket) yes, 501 no rooms, 404 no such project.
    if (!env.ROOMS) return json({ error: 'Live editing isn’t switched on: the allto Worker has no ROOMS binding.' }, 501, h);
    if (!(await env.PROJECTS.head(`p/${lm[1]}.allto`))) return json({ error: 'That project isn’t in the list any more.' }, 404, h);
    if ((request.headers.get('Upgrade') || '').toLowerCase() !== 'websocket') return json({ error: 'Connect with a WebSocket.' }, 426, h);
    if (request.headers.get('Origin') !== new URL(request.url).origin) return json({ error: 'Only allto’s own pages can join a project live.' }, 403, h);
    const hd = new Headers(request.headers);
    hd.set('X-Allto-Email', email); hd.set('X-Allto-Role', role);
    return env.ROOMS.get(env.ROOMS.idFromName(lm[1])).fetch('https://room/connect', { headers: hd });
  }

  const m = path.match(/^\/projects\/([^/]+)(\/versions(?:\/([^/]+))?)?$/);
  if (!m || !ID.test(m[1])) return json({ error: 'Not found' }, 404, h);
  const id = m[1], key = `p/${id}.allto`;

  // ---- versions
  if (m[2]) {
    if (method !== 'GET') return json({ error: 'Use GET' }, 405, h);
    if (m[3]) {
      if (!VER.test(m[3])) return json({ error: 'Not found' }, 404, h);
      const o = await env.PROJECTS.get(`v/${id}/${m[3]}.allto`);
      if (!o) return json({ error: 'That version isn’t there any more.' }, 404, h);
      return new Response(o.body, { status: 200, headers: { ...h, 'Content-Type': 'application/gzip', 'Cache-Control': 'private, no-store' } });
    }
    const objs = await listAll(env.PROJECTS, `v/${id}/`, { include: ['customMetadata'] });
    const versions = objs.map((o) => ({ v: o.key.slice(`v/${id}/`.length, -6), savedAt: (o.customMetadata || {}).updatedAt || '', savedBy: (o.customMetadata || {}).updatedBy || '', auto: (o.customMetadata || {}).auto === '1', size: o.size }))
      .sort((a, b) => (a.v < b.v ? 1 : -1));
    return json({ versions }, 200, h);
  }

  // ---- one project
  if (method === 'GET') {
    const o = await env.PROJECTS.get(key);
    if (!o) return json({ error: 'That project isn’t in the list any more.' }, 404, h);
    return new Response(o.body, { status: 200, headers: { ...h, 'Content-Type': 'application/gzip', ETag: o.httpEtag, 'Cache-Control': 'private, no-store', 'X-Allto-Meta': encodeURIComponent(JSON.stringify(summary(o))) } });
  }

  if (method === 'PUT') {
    const ifMatch = request.headers.get('If-Match'), create = request.headers.get('If-None-Match') === '*';
    if (!ifMatch && !create) return json({ error: 'Say which version this save started from (If-Match), or that it is new (If-None-Match: *).' }, 428, h);
    if (create && role !== 'admin') return json({ error: 'Only an allto admin can add a project to the list. Ask one to add it, then you can edit it.' }, 403, h);
    const len = Number(request.headers.get('Content-Length') || 0);
    if (len > MAX_BYTES) return json({ error: 'This project is too big to save to the list (over 95 MB).' }, 413, h);
    const current = await env.PROJECTS.head(key);
    if (create && current) return json({ error: 'A project with this id is already in the list.', current: summary(current) }, 409, h);
    if (!create) {
      if (!current) return json({ error: 'That project isn’t in the list any more. Save it as a new project instead.' }, 404, h);
      if (ifMatch !== '*' && bare(ifMatch) !== current.etag) return json({ error: 'Someone else saved this project after you opened it.', current: summary(current) }, 409, h);
    }
    const body = await request.arrayBuffer();
    if (!body.byteLength) return json({ error: 'The project was empty.' }, 400, h);
    if (body.byteLength > MAX_BYTES) return json({ error: 'This project is too big to save to the list (over 95 MB).' }, 413, h);
    const b = new Uint8Array(body, 0, 2);
    if (b[0] !== 0x1f || b[1] !== 0x8b) return json({ error: 'Send the project compressed (gzip).' }, 415, h);
    const now = new Date().toISOString(), old = current ? current.customMetadata || {} : {}, auto = request.headers.get('X-Allto-Autosave') === '1';
    const meta = {
      name: fromHeader(request.headers.get('X-Allto-Name'), 160) || old.name || 'Untitled project',
      place: fromHeader(request.headers.get('X-Allto-Place'), 160),
      rl: fromHeader(request.headers.get('X-Allto-RedLine'), 1200),
      products: fromHeader(request.headers.get('X-Allto-Products'), 60),
      updatedAt: now, updatedBy: email,
      createdAt: old.createdAt || now, createdBy: old.createdBy || email,
    };
    if (auto) meta.auto = '1';
    // Which of the live room's changes this file includes (see src/room.js). A save from a page that isn't in
    // the room (Place, an older page) carries the last one forward: it can't have taken the shared part back.
    const seqIn = String(request.headers.get('X-Allto-Seq') || '');
    if (/^\d{1,15}$/.test(seqIn)) meta.seq = seqIn; else if (old.seq) meta.seq = old.seq;
    // An autosave over this person's own recent autosave replaces it without keeping a version, so the
    // last VERSIONS aren't all a minute apart: a run of autosaves keeps one version every AUTO_KEEP.
    const sinceKept = Date.parse(now) - Date.parse(old.keptAt || old.updatedAt || 0);
    const quiet = auto && current && old.auto === '1' && old.updatedBy === email && sinceKept < AUTO_KEEP;
    if (quiet) meta.keptAt = old.keptAt || old.updatedAt;
    if (current && !quiet) {
      const full = await env.PROJECTS.get(key);
      if (full) await keepVersion(env, id, full);
    }
    // Only replace what this save started from (or nothing, for a new one): a save that crossed with
    // another person's comes back null and is refused, rather than writing over theirs.
    const put = await env.PROJECTS.put(key, body, {
      httpMetadata: { contentType: 'application/gzip' }, customMetadata: meta,
      // (A new project's id is random, made in the browser, so two creates can't meet.)
      onlyIf: create || ifMatch === '*' ? undefined : { etagMatches: bare(ifMatch) },
    });
    if (!put) {
      const now2 = await env.PROJECTS.head(key);
      return json({ error: 'Someone else saved this project at the same moment.', current: now2 ? summary(now2) : null }, 409, h);
    }
    // Tell the room, so everyone with it open knows, and it can forget changes the file now has.
    if (env.ROOMS && !create) {
      try {
        await env.ROOMS.get(env.ROOMS.idFromName(id)).fetch('https://room/saved', { method: 'POST', body: JSON.stringify({ seq: Number(meta.seq) || 0, etag: put.httpEtag, by: email, at: now, auto }) });
      } catch (e) { /* the room is optional: the save stands */ }
    }
    return json({ ok: true, project: summary({ key, customMetadata: meta, size: body.byteLength, httpEtag: put.httpEtag, uploaded: new Date(now) }) }, create ? 201 : 200, h);
  }

  if (method === 'DELETE') {
    if (role !== 'admin') return adminOnly();
    const o = await env.PROJECTS.get(key);
    if (!o) return json({ ok: true }, 200, h);
    await env.PROJECTS.put(`bin/${id}.allto`, sized(o), { httpMetadata: { contentType: 'application/gzip' }, customMetadata: { ...(o.customMetadata || {}), deletedAt: new Date().toISOString(), deletedBy: email } });
    await env.PROJECTS.delete(key);
    return json({ ok: true }, 200, h);
  }

  return json({ error: 'Use GET, PUT or DELETE' }, 405, h);
}
