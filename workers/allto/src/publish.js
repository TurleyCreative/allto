/**
 * Publishing a Consultation site to Cloudflare Pages (one Pages project per site), with the client's own domain.
 *
 * Routes (inside /projects, so signed in with Access and past the team key):
 *   GET    /projects/publish                       → { ready, canPublish, sites: [...] }
 *   GET    /projects/publish/<site>                → the site's record, its address and its domains (live from Cloudflare)
 *   POST   /projects/publish/<site>/project        → make the Pages project if it isn't there; its address
 *   POST   /projects/publish/<site>                → { name, files: [{ path, type, b64 }] }: upload and deploy
 *   POST   /projects/publish/<site>/domain         → { name }: add a domain (the CNAME to set comes back)
 *   DELETE /projects/publish/<site>/domain/<name>  → take a domain off
 *   GET    /projects/publish/<site>/stats          → visits from Cloudflare Web Analytics (last 30 days, or ?days=)
 *
 * Analytics: making the project also makes (once) a Cloudflare Web Analytics site for it and returns its token, which
 * the editor puts in the published pages (cookie-free, so no consent banner is needed for it). Kept in R2 at
 * pubrum/<site>.json. This needs the token to have Web Analytics permissions too (see docs/cloudflare.md); without them
 * publishing still works, and the reply says why there are no analytics.
 *
 * _redirects and _headers go with the deployment itself, not as files, as Pages expects.
 *
 * Needs the Worker secret CF_PAGES_TOKEN: an API token with only Account → Cloudflare Pages → Edit, on CF_ACCOUNT_ID.
 * Publishing is for admins, or editors too when PUBLISH_ROLE is "editor". Each site's record is kept in R2 at
 * pub/<site>.json (who published it and when).
 *
 * Uploads follow wrangler's Pages direct upload: a short-lived upload token, check-missing, upload, upsert-hashes,
 * then a deployment with the manifest (path → hash). A file's hash is BLAKE3 of its base64 text plus its extension,
 * the first 32 hex characters, as wrangler computes it.
 */
import { blake3 } from '@noble/hashes/blake3';
import { bytesToHex } from '@noble/hashes/utils';

const API = 'https://api.cloudflare.com/client/v4';
const SITE = /^[a-z0-9][a-z0-9-]{1,40}$/;
const DOMAIN = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const PATH = /^(?:(?:[a-z0-9][a-z0-9._-]{0,80}\/){0,3}[a-z0-9][a-z0-9._-]{0,80}|_redirects|_headers)$/;
const SPECIAL = { _redirects: 1, _headers: 1 };
const TYPES = { 'text/html': 1, 'text/plain': 1, 'text/css': 1, 'application/javascript': 1, 'application/json': 1, 'application/xml': 1, 'image/jpeg': 1, 'image/png': 1, 'image/webp': 1, 'image/gif': 1, 'image/svg+xml': 1, 'image/x-icon': 1, 'application/pdf': 1, 'font/woff2': 1 };
const MAX_FILE = 25 * 1024 * 1024; // Pages' limit for one file
const BUCKET = 30 * 1024 * 1024; // base64 bytes per upload request

export const pagesHash = (b64, path) => bytesToHex(blake3(new TextEncoder().encode(b64 + (/\.([^./]+)$/.exec(path) || ['', ''])[1]))).slice(0, 32);
export const projectName = (site) => `allto-${site}`.slice(0, 58).replace(/-+$/, '');

/** A Cloudflare API call; throws an Error with Cloudflare's own message (never the token). */
async function cf(env, path, init = {}, bearer) {
  const r = await fetch(API + path, { ...init, headers: { Authorization: `Bearer ${bearer || env.CF_PAGES_TOKEN}`, ...(init.headers || {}) } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.success === false) {
    const e0 = (j.errors || [])[0] || {};
    const e = new Error(e0.message ? `Cloudflare: ${e0.message}` : `Cloudflare answered ${r.status}`);
    e.status = r.status; e.code = e0.code;
    throw e;
  }
  return j.result;
}
const acct = (env) => env.CF_ACCOUNT_ID;

async function getProject(env, name) {
  try { return await cf(env, `/accounts/${acct(env)}/pages/projects/${name}`); } catch (e) { if (e.status === 404 || e.code === 8000007) return null; throw e; }
}
async function ensureProject(env, name) {
  return (await getProject(env, name)) || cf(env, `/accounts/${acct(env)}/pages/projects`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, production_branch: 'main' }) });
}
async function domainsOf(env, name) {
  const list = await cf(env, `/accounts/${acct(env)}/pages/projects/${name}/domains`).catch(() => []);
  return (list || []).map((d) => ({ name: d.name, status: d.status, error: (d.validation_data || {}).error_message || (d.verification_data || {}).error_message || '' }));
}
/** The site's Web Analytics token, made once: { tag, token } or { error }. */
async function analyticsFor(env, site, host) {
  const key = `pubrum/${site}.json`, o = await env.PROJECTS.get(key);
  if (o) { const r = await o.json().catch(() => null); if (r && r.token) return r; }
  try {
    let s = null;
    try { s = await cf(env, `/accounts/${acct(env)}/rum/site_info`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ host, auto_install: false }) }); }
    catch (e) {
      if (e.status === 401 || e.status === 403) throw e;
      const list = await cf(env, `/accounts/${acct(env)}/rum/site_info/list?per_page=100`).catch(() => []);
      s = (list || []).filter((x) => x.host === host)[0];
      if (!s) throw e;
    }
    const r = { tag: s.site_tag, token: s.site_token, host };
    if (!r.token) return { error: 'Cloudflare didn’t give an analytics token.' };
    await env.PROJECTS.put(key, JSON.stringify(r), { httpMetadata: { contentType: 'application/json' } });
    return r;
  } catch (e) {
    return { error: e.status === 401 || e.status === 403 ? 'The Cloudflare token can’t set up Web Analytics: give it the Web Analytics permissions too (docs/cloudflare.md).' : e.message };
  }
}

/** Visits from Cloudflare's GraphQL API: totals, per day, top pages, where visitors came from, countries and devices. */
async function statsFor(env, tag, days) {
  const to = new Date(), from = new Date(to.getTime() - days * 864e5);
  const f = '{ siteTag: $s, datetime_geq: $from, datetime_leq: $to }';
  const g = (alias, limit, dims, order) => `${alias}: rumPageloadEventsAdaptiveGroups(limit: ${limit}, filter: ${f}${order ? `, orderBy: [${order}]` : ''}) { count sum { visits }${dims ? ` dimensions { ${dims} }` : ''} }`;
  const query = `query ($a: String!, $s: String!, $from: Time!, $to: Time!) { viewer { accounts(filter: { accountTag: $a }) {
    ${g('total', 1, '', '')} ${g('days', 100, 'date', 'date_ASC')} ${g('pages', 15, 'requestPath', 'count_DESC')}
    ${g('refs', 10, 'refererHost', 'count_DESC')} ${g('countries', 8, 'countryName', 'count_DESC')} ${g('devices', 5, 'deviceType', 'count_DESC')} } } }`;
  const r = await fetch(`${API}/graphql`, { method: 'POST', headers: { Authorization: `Bearer ${env.CF_PAGES_TOKEN}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ query, variables: { a: acct(env), s: tag, from: from.toISOString(), to: to.toISOString() } }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || (j.errors && j.errors.length)) {
    const m = ((j.errors || [])[0] || {}).message || `Cloudflare answered ${r.status}`;
    const e = new Error(/auth|permission|not authorized|access/i.test(m) ? 'The Cloudflare token can’t read analytics: give it Account Analytics Read too (docs/cloudflare.md).' : `Cloudflare: ${m}`);
    e.status = 502; throw e;
  }
  const a = ((((j.data || {}).viewer || {}).accounts || [])[0]) || {};
  const rows = (k, d) => (a[k] || []).map((x) => ({ [d || 'key']: d ? (x.dimensions || {})[d] : undefined, views: x.count || 0, visits: (x.sum || {}).visits || 0 }));
  const t = (a.total || [])[0] || {};
  return { days, views: t.count || 0, visits: (t.sum || {}).visits || 0, byDay: rows('days', 'date'), pages: rows('pages', 'requestPath'), refs: rows('refs', 'refererHost'), countries: rows('countries', 'countryName'), devices: rows('devices', 'deviceType') };
}

async function readRec(env, site) { const o = await env.PROJECTS.get(`pub/${site}.json`); return o ? o.json().catch(() => null) : null; }
async function writeRec(env, rec) { await env.PROJECTS.put(`pub/${rec.site}.json`, JSON.stringify(rec), { httpMetadata: { contentType: 'application/json' }, customMetadata: { name: rec.name || '', by: rec.by || '', at: rec.at || '' } }); }

/** Upload the files and deploy them as the project's production site. files: [{ path, type, b64 }]. */
export async function deploy(env, name, files) {
  const special = files.filter((f) => SPECIAL[f.path]);
  const list = files.filter((f) => !SPECIAL[f.path]).map((f) => ({ ...f, hash: pagesHash(f.b64, f.path) }));
  let jwt = (await cf(env, `/accounts/${acct(env)}/pages/projects/${name}/upload-token`)).jwt;
  const asJwt = (path, body) => cf(env, path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, jwt);
  const missing = new Set(await asJwt('/pages/assets/check-missing', { hashes: list.map((f) => f.hash) }));
  let bucket = [], size = 0;
  const flush = async () => {
    if (!bucket.length) return;
    await asJwt('/pages/assets/upload', bucket.map((f) => ({ key: f.hash, value: f.b64, metadata: { contentType: f.type }, base64: true })));
    bucket = []; size = 0;
  };
  for (const f of list.filter((x) => missing.has(x.hash))) {
    if (size + f.b64.length > BUCKET) await flush();
    bucket.push(f); size += f.b64.length;
  }
  await flush();
  await asJwt('/pages/assets/upsert-hashes', { hashes: list.map((f) => f.hash) }).catch(() => {});
  const form = new FormData();
  form.append('manifest', JSON.stringify(Object.fromEntries(list.map((f) => ['/' + f.path, f.hash]))));
  form.append('branch', 'main');
  for (const f of special) form.append(f.path, new Blob([Uint8Array.from(atob(f.b64), (c) => c.charCodeAt(0))], { type: 'text/plain' }), f.path);
  return cf(env, `/accounts/${acct(env)}/pages/projects/${name}/deployments`, { method: 'POST', body: form });
}

export async function publishRoutes(request, env, { path, email, role, json, h }) {
  const method = request.method;
  const ready = !!(env.CF_PAGES_TOKEN && env.CF_ACCOUNT_ID);
  const canPublish = role === 'admin' || (role === 'editor' && String(env.PUBLISH_ROLE || '').toLowerCase() === 'editor');
  const notReady = () => json({ error: 'Publishing isn’t switched on yet: the allto Worker needs the CF_PAGES_TOKEN secret (see docs/cloudflare.md).' }, 503, h);
  const cannot = () => json({ error: role === 'editor' ? 'Only an allto admin can publish sites.' : 'You can’t publish sites.' }, 403, h);
  const fail = (e) => json({ error: e.message || 'Publishing failed.' }, e.status === 400 ? 400 : 502, h);

  if (path === '/projects/publish') {
    if (method !== 'GET') return json({ error: 'Use GET' }, 405, h);
    const objs = await env.PROJECTS.list({ prefix: 'pub/', include: ['customMetadata'] });
    const sites = (objs.objects || []).map((o) => ({ site: o.key.slice(4, -5), ...(o.customMetadata || {}) }));
    return json({ ready, canPublish, sites }, 200, h);
  }
  const m = path.match(/^\/projects\/publish\/([^/]+)(?:\/(project|domain|stats)(?:\/([^/]+))?)?$/);
  if (!m || !SITE.test(m[1])) return json({ error: 'Not found' }, 404, h);
  const site = m[1], name = projectName(site);

  if (!m[2] && method === 'GET') {
    const rec = await readRec(env, site);
    if (!ready) return json({ ready, canPublish, site, project: rec, domains: [] }, 200, h);
    try {
      const p = await getProject(env, name);
      return json({ ready, canPublish, site, record: rec, project: p ? { name: p.name, subdomain: p.subdomain } : null, domains: p ? await domainsOf(env, name) : [] }, 200, h);
    } catch (e) { return fail(e); }
  }
  if (!ready) return notReady();
  if (m[2] === 'stats' && method === 'GET' && !m[3]) {
    const o = await env.PROJECTS.get(`pubrum/${site}.json`), r = o ? await o.json().catch(() => null) : null;
    if (!r || !r.tag) return json({ error: 'No analytics yet: they start once the site is published with analytics on.' }, 404, h);
    const days = Math.max(1, Math.min(90, parseInt(new URL(request.url).searchParams.get('days'), 10) || 30));
    try { return json(await statsFor(env, r.tag, days), 200, h); } catch (e) { return fail(e); }
  }
  if (!canPublish) return cannot();

  try {
    if (m[2] === 'project' && method === 'POST') {
      const p = await ensureProject(env, name);
      const want = new URL(request.url).searchParams.get('analytics') !== '0';
      return json({ project: { name: p.name, subdomain: p.subdomain }, domains: await domainsOf(env, name), analytics: want ? await analyticsFor(env, site, p.subdomain) : null }, 200, h);
    }
    if (!m[2] && method === 'POST') {
      const body = await request.json().catch(() => null);
      if (!body || !Array.isArray(body.files) || !body.files.length) return json({ error: 'Send { name, files: [{ path, type, b64 }] }.' }, 400, h);
      const seen = new Set();
      for (const f of body.files) {
        if (!f || typeof f.b64 !== 'string' || !PATH.test(f.path || '') || seen.has(f.path)) return json({ error: `Not a file that can be published: ${String(f && f.path).slice(0, 80)}` }, 400, h);
        if (!TYPES[f.type]) return json({ error: `Files of type ${String(f.type).slice(0, 40)} can’t be published.` }, 400, h);
        if (f.b64.length * 0.75 > MAX_FILE) return json({ error: `${f.path} is over 25 MB: use smaller images.` }, 413, h);
        seen.add(f.path);
      }
      if (!seen.has('index.html')) return json({ error: 'The site needs an index.html.' }, 400, h);
      const p = await ensureProject(env, name);
      const d = await deploy(env, name, body.files);
      const rec = { site, name: String(body.name || site).slice(0, 120), project: name, subdomain: p.subdomain, by: email, at: new Date().toISOString(), deployment: d && d.id, files: body.files.length };
      await writeRec(env, rec);
      return json({ ok: true, url: `https://${p.subdomain}`, preview: d && d.url, record: rec }, 200, h);
    }
    if (m[2] === 'domain' && method === 'POST' && !m[3]) {
      const body = await request.json().catch(() => null);
      const dn = String((body && body.name) || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
      if (!DOMAIN.test(dn)) return json({ error: 'That isn’t a domain name. Use something like consult.example.co.uk.' }, 400, h);
      const p = await ensureProject(env, name);
      await cf(env, `/accounts/${acct(env)}/pages/projects/${name}/domains`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: dn }) });
      return json({ ok: true, cname: { name: dn, target: p.subdomain }, domains: await domainsOf(env, name) }, 200, h);
    }
    if (m[2] === 'domain' && method === 'DELETE' && m[3]) {
      const dn = decodeURIComponent(m[3]).toLowerCase();
      if (!DOMAIN.test(dn)) return json({ error: 'Not found' }, 404, h);
      await cf(env, `/accounts/${acct(env)}/pages/projects/${name}/domains/${dn}`, { method: 'DELETE' });
      return json({ ok: true, domains: await domainsOf(env, name) }, 200, h);
    }
  } catch (e) { return fail(e); }
  return json({ error: 'Not found' }, 404, h);
}
