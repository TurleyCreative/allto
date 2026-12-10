/**
 * DNS for the domains in this Cloudflare account, from the Publish panel: see and change a domain's records (A, AAAA,
 * CNAME, TXT, MX, CAA), connect a site with one click, and switch on the domain's security settings (DNSSEC, Always
 * Use HTTPS, TLS 1.2 or newer).
 *
 * Routes (inside /projects, so signed in with Access and past the team key; admins only):
 *   GET    /projects/dns                              → { ready, zones: [{ id, name, status, nameServers }] }
 *   GET    /projects/dns/<zone>/records               → { zone, records: [...] }
 *   POST   /projects/dns/<zone>/records               → add one { type, name, content, ttl?, proxied?, priority?, comment? }
 *   PATCH  /projects/dns/<zone>/records/<id>          → change one
 *   DELETE /projects/dns/<zone>/records/<id>          → remove one
 *   GET    /projects/dns/<zone>/security              → { dnssec: { status, ds }, alwaysHttps, minTls }
 *   POST   /projects/dns/<zone>/security              → { what: 'dnssec' | 'https' | 'tls' }: switch that on
 *   GET    /projects/dns/<zone>/log                   → the last changes made from allto, newest first
 *
 * Which domains: every zone in CF_ACCOUNT_ID, or only those listed in DNS_ZONES (comma-separated domain names), so a
 * company's own main domain can be kept out of reach. Token: CF_DNS_TOKEN if set, else CF_PAGES_TOKEN; it needs
 * Zone → Zone → Read and Zone → DNS → Edit (and Zone → Zone Settings → Edit for the HTTPS settings). Every change is
 * written to R2 at dnslog/<domain>/ (who, when, what).
 */

const API = 'https://api.cloudflare.com/client/v4';
const ZONE_ID = /^[a-f0-9]{32}$/;
const REC_ID = /^[a-f0-9]{32}$/;
const TYPES = { A: 1, AAAA: 1, CNAME: 1, TXT: 1, MX: 1, CAA: 1 };
const PROXIABLE = { A: 1, AAAA: 1, CNAME: 1 };
const HOST = /^(?=.{1,253}$)(\*\.)?([a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9])?\.)*[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;
const IPV4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;
const IPV6 = /^[0-9a-f:]{2,39}$/i;

const token = (env) => env.CF_DNS_TOKEN || env.CF_PAGES_TOKEN;
const PERM = 'The Cloudflare token can’t manage DNS: give it Zone → Zone → Read and Zone → DNS → Edit (docs/cloudflare.md).';
const PERM_SET = 'The Cloudflare token can’t change this domain’s security settings: give it Zone → Zone Settings → Edit (docs/cloudflare.md).';

async function cf(env, path, init = {}) {
  const r = await fetch(API + path, { ...init, headers: { Authorization: `Bearer ${token(env)}`, ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...(init.headers || {}) } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.success === false) {
    const e0 = (j.errors || [])[0] || {};
    const auth = r.status === 401 || r.status === 403 || e0.code === 10000 || e0.code === 9109;
    const e = new Error(auth ? (/\/settings\/|\/dnssec/.test(path) ? PERM_SET : PERM) : e0.message ? `Cloudflare: ${e0.message}` : `Cloudflare answered ${r.status}`);
    e.status = auth ? 403 : r.status === 400 ? 400 : 502; e.code = e0.code; e.auth = auth;
    throw e;
  }
  return j.result;
}

/** The zones allto may touch: in this account, and in DNS_ZONES when that's set. */
async function zonesOf(env) {
  const only = String(env.DNS_ZONES || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  const out = [];
  for (let page = 1; page <= 10; page++) {
    const res = await cf(env, `/zones?account.id=${encodeURIComponent(env.CF_ACCOUNT_ID)}&per_page=50&page=${page}`);
    out.push(...(res || []));
    if (!res || res.length < 50) break;
  }
  return out.filter((z) => (!z.account || z.account.id === env.CF_ACCOUNT_ID) && (!only.length || only.includes(String(z.name).toLowerCase())))
    .map((z) => ({ id: z.id, name: z.name, status: z.status, nameServers: z.name_servers || [] }));
}

const shape = (r) => ({ id: r.id, type: r.type, name: r.name, content: r.content, ttl: r.ttl, proxied: !!r.proxied, priority: r.priority, comment: r.comment || '' });

/** A record as sent from the editor, checked and made whole: { rec } or { error }. */
export function cleanRecord(body, zoneName) {
  if (!body || typeof body !== 'object') return { error: 'Send { type, name, content }.' };
  const type = String(body.type || '').toUpperCase();
  if (!TYPES[type]) return { error: 'Records can be A, AAAA, CNAME, TXT, MX or CAA.' };
  let name = String(body.name == null ? '@' : body.name).trim().toLowerCase().replace(/\.$/, '');
  if (!name || name === '@') name = zoneName;
  else if (name !== zoneName && !name.endsWith('.' + zoneName)) name = name + '.' + zoneName;
  if (!HOST.test(name)) return { error: 'That name isn’t valid. Use @ for the domain itself, or a word such as www.' };
  let content = String(body.content || '').trim();
  if (!content) return { error: 'Add the record’s value.' };
  const nullMx = type === 'MX' && content === '.';
  if (content.length > 2048) return { error: 'That value is too long.' };
  const rec = { type, name, ttl: 1 };
  const ttl = Number(body.ttl);
  if (body.ttl != null && body.ttl !== '' && ttl !== 1) { if (!(ttl >= 60 && ttl <= 86400)) return { error: 'TTL is Auto, or 60 to 86400 seconds.' }; rec.ttl = Math.round(ttl); }
  if (type === 'A' && !IPV4.test(content)) return { error: 'An A record’s value is an IPv4 address, such as 192.0.2.1.' };
  if (type === 'AAAA' && !(IPV6.test(content) && content.includes(':'))) return { error: 'An AAAA record’s value is an IPv6 address.' };
  if (type === 'CNAME' || (type === 'MX' && !nullMx)) {
    content = content.toLowerCase().replace(/\.$/, '');
    if (!HOST.test(content)) return { error: `A ${type} record’s value is a host name, such as example.pages.dev.` };
  }
  if (type === 'TXT') {
    // DKIM keys are often copied as several quoted chunks ("v=DKIM1; k=rsa; p=MIIB…" "…rest"): join them into one value;
    // Cloudflare splits long values into 255-character strings itself.
    const chunks = content.match(/"((?:[^"\\]|\\.)*)"/g);
    if (chunks && content.replace(/"((?:[^"\\]|\\.)*)"/g, '').trim() === '') content = chunks.map((c) => c.slice(1, -1)).join('');
    if (/^v=DKIM1/i.test(content) && !/(^|;)\s*p=/i.test(content)) return { error: 'That DKIM value has no key (p=…). Copy the whole value from your email provider.' };
  }
  if (type === 'MX') {
    const pr = Number(body.priority);
    if (!(Number.isInteger(pr) && pr >= 0 && pr <= 65535)) return { error: 'An MX record needs a priority from 0 to 65535 (lower is tried first).' };
    rec.priority = pr;
  }
  if (type === 'CAA') {
    const m = /^(\d{1,3})\s+(issue|issuewild|iodef)\s+"?([^"]+)"?$/i.exec(content);
    if (!m || +m[1] > 255) return { error: 'A CAA record looks like: 0 issue "letsencrypt.org".' };
    rec.data = { flags: +m[1], tag: m[2].toLowerCase(), value: m[3] };
  } else rec.content = content;
  if (PROXIABLE[type]) rec.proxied = !!body.proxied;
  if (body.comment) rec.comment = String(body.comment).slice(0, 100);
  return { rec };
}

async function logChange(env, zone, by, action, detail) {
  if (!env.PROJECTS) return;
  const at = new Date().toISOString();
  const key = `dnslog/${zone.name}/${at.replace(/[:.]/g, '-')}-${Math.random().toString(36).slice(2, 8)}.json`;
  await env.PROJECTS.put(key, JSON.stringify({ at, by, action, ...detail }), { httpMetadata: { contentType: 'application/json' } });
}

export async function dnsRoutes(request, env, { path, email, role, json, h }) {
  const method = request.method;
  if (role !== 'admin') return json({ error: 'Only an allto admin can change a domain’s DNS.' }, 403, h);
  const ready = !!(token(env) && env.CF_ACCOUNT_ID);
  if (!ready) return json({ ready: false, zones: [], error: 'DNS isn’t switched on yet: the allto Worker needs a Cloudflare token (CF_DNS_TOKEN or CF_PAGES_TOKEN; docs/cloudflare.md).' }, path === '/projects/dns' ? 200 : 503, h);
  const fail = (e) => json({ error: e.message || 'Cloudflare couldn’t do that.' }, e.status || 502, h);
  try {
    if (path === '/projects/dns') {
      if (method !== 'GET') return json({ error: 'Use GET' }, 405, h);
      return json({ ready, zones: await zonesOf(env), limited: !!String(env.DNS_ZONES || '').trim() }, 200, h);
    }
    const m = path.match(/^\/projects\/dns\/([^/]+)\/(records|security|log)(?:\/([^/]+))?$/);
    if (!m || !ZONE_ID.test(m[1])) return json({ error: 'Not found' }, 404, h);
    const zone = (await zonesOf(env)).find((z) => z.id === m[1]);
    if (!zone) return json({ error: 'allto can’t manage that domain.' }, 404, h);
    const zp = `/zones/${zone.id}`;

    if (m[2] === 'records') {
      if (!m[3] && method === 'GET') return json({ zone, records: (await cf(env, `${zp}/dns_records?per_page=500`)).map(shape) }, 200, h);
      if (!m[3] && method === 'POST') {
        const c = cleanRecord(await request.json().catch(() => null), zone.name);
        if (c.error) return json({ error: c.error }, 400, h);
        const r = shape(await cf(env, `${zp}/dns_records`, { method: 'POST', body: JSON.stringify(c.rec) }));
        await logChange(env, zone, email, 'add', { record: r });
        return json({ ok: true, record: r }, 200, h);
      }
      if (m[3] && REC_ID.test(m[3]) && method === 'PATCH') {
        const c = cleanRecord(await request.json().catch(() => null), zone.name);
        if (c.error) return json({ error: c.error }, 400, h);
        const before = shape(await cf(env, `${zp}/dns_records/${m[3]}`));
        const r = shape(await cf(env, `${zp}/dns_records/${m[3]}`, { method: 'PATCH', body: JSON.stringify(c.rec) }));
        await logChange(env, zone, email, 'change', { before, record: r });
        return json({ ok: true, record: r }, 200, h);
      }
      if (m[3] && REC_ID.test(m[3]) && method === 'DELETE') {
        const before = shape(await cf(env, `${zp}/dns_records/${m[3]}`));
        await cf(env, `${zp}/dns_records/${m[3]}`, { method: 'DELETE' });
        await logChange(env, zone, email, 'remove', { before });
        return json({ ok: true }, 200, h);
      }
      return json({ error: 'Not found' }, 404, h);
    }

    if (m[2] === 'security' && !m[3]) {
      // Each part is read on its own: a token without one permission still shows the others.
      const part = (p) => cf(env, p).then((x) => x, (e) => ({ error: e.message }));
      if (method === 'GET') {
        const [ds, https, tls] = await Promise.all([part(`${zp}/dnssec`), part(`${zp}/settings/always_use_https`), part(`${zp}/settings/min_tls_version`)]);
        return json({
          zone,
          dnssec: ds.error ? { error: ds.error } : { status: ds.status, ds: ds.ds || '', digest: ds.digest || '', keyTag: ds.key_tag || '', algorithm: ds.algorithm || '' },
          alwaysHttps: https.error ? { error: https.error } : { on: https.value === 'on' },
          minTls: tls.error ? { error: tls.error } : { value: tls.value, ok: ['1.2', '1.3'].includes(tls.value) },
        }, 200, h);
      }
      if (method === 'POST') {
        const what = String(((await request.json().catch(() => null)) || {}).what || '');
        if (what === 'dnssec') await cf(env, `${zp}/dnssec`, { method: 'PATCH', body: JSON.stringify({ status: 'active' }) });
        else if (what === 'https') await cf(env, `${zp}/settings/always_use_https`, { method: 'PATCH', body: JSON.stringify({ value: 'on' }) });
        else if (what === 'tls') await cf(env, `${zp}/settings/min_tls_version`, { method: 'PATCH', body: JSON.stringify({ value: '1.2' }) });
        else return json({ error: 'Say what to switch on: dnssec, https or tls.' }, 400, h);
        await logChange(env, zone, email, 'security', { what });
        return json({ ok: true }, 200, h);
      }
    }

    if (m[2] === 'log' && !m[3] && method === 'GET') {
      if (!env.PROJECTS) return json({ log: [] }, 200, h);
      const l = await env.PROJECTS.list({ prefix: `dnslog/${zone.name}/`, limit: 1000 });
      const keys = (l.objects || []).map((o) => o.key).sort().reverse().slice(0, 40);
      const log = (await Promise.all(keys.map(async (k) => { const o = await env.PROJECTS.get(k); return o ? o.json().catch(() => null) : null; }))).filter(Boolean);
      return json({ log }, 200, h);
    }
  } catch (e) { return fail(e); }
  return json({ error: 'Not found' }, 404, h);
}
