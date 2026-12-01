/**
 * Signing allto in to Landstack's MCP server (OAuth 2.1 with PKCE, the standard MCP sign-in).
 *
 * One shared connection: an admin connects once with their Landstack login, and Ultrahand uses that connection for
 * everyone at Turley. The tokens live in Workers KV (binding LANDSTACK_KV), encrypted with a key derived from TEAM_KEY,
 * and refresh themselves. Who may connect or disconnect: the emails in LANDSTACK_ADMINS (a var or secret, comma
 * separated); if that isn't set, anyone who has unlocked allto with the team key.
 *
 * Routes (all behind the Worker's Access check):
 *   GET  /landstack/connect?next=…   start the sign-in (admin)
 *   GET  /landstack/callback         Landstack sends the admin back here
 *   GET  /landstack/status           { connected, by, at, canConnect }
 *   POST /landstack/disconnect       forget the connection (admin)
 *   GET  /landstack/client.json      allto's OAuth client description, for servers that take an https client id
 *
 * Discovery follows the MCP authorisation spec: protected resource metadata (RFC 9728), then authorisation server
 * metadata (RFC 8414 / OpenID), then the client: an https client id document where the server supports one,
 * otherwise dynamic registration (RFC 7591) with allto's callback address.
 */

const KV_KEY = 'shared-connection';
const STATE_COOKIE = 'ls_oauth';
const enc = new TextEncoder();
const b64u = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
const random = (n = 32) => b64u(crypto.getRandomValues(new Uint8Array(n)));

// ------------------------------------------------------------------ sealing (AES-GCM, key from TEAM_KEY)

async function sealKey(env) {
  const base = await crypto.subtle.importKey('raw', enc.encode(env.TEAM_KEY || 'allto-landstack-no-team-key'), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: enc.encode('allto-landstack'), info: enc.encode('tokens-v1') }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
export async function seal(env, obj) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await sealKey(env), enc.encode(JSON.stringify(obj)));
  return `${b64u(iv)}.${b64u(ct)}`;
}
export async function unseal(env, s) {
  try {
    const [iv, ct] = String(s).split('.');
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64u(iv) }, await sealKey(env), unb64u(ct));
    return JSON.parse(new TextDecoder().decode(pt));
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------ discovery

async function getJson(url) {
  const r = await fetch(url, { headers: { Accept: 'application/json' } }).catch(() => null);
  if (!r || !r.ok) return null;
  return r.json().catch(() => null);
}

/** Where to sign in for this MCP server: { resource, as } (as = authorisation server metadata). */
export async function discover(mcpUrl) {
  const u = new URL(mcpUrl);
  let prmUrl = null;
  // 1. The server may say where its metadata is when asked without a token.
  const probe = await fetch(mcpUrl, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'allto-ultrahand', version: '1.0' } } }) }).catch(() => null);
  const how = probe?.headers.get('www-authenticate') || '';
  const m = how.match(/resource_metadata="([^"]+)"/);
  if (m) prmUrl = m[1];
  // 2. Otherwise the well-known places (RFC 9728): path-specific first, then the root.
  const candidates = [prmUrl, `${u.origin}/.well-known/oauth-protected-resource${u.pathname.replace(/\/$/, '')}`, `${u.origin}/.well-known/oauth-protected-resource`].filter(Boolean);
  let prm = null;
  for (const c of candidates) if ((prm = await getJson(c))) break;
  const issuer = prm?.authorization_servers?.[0] || u.origin;
  const resource = prm?.resource || mcpUrl;
  // 3. The authorisation server's metadata (RFC 8414, then OpenID), with any issuer path in the right place.
  const iu = new URL(issuer), path = iu.pathname.replace(/\/$/, '');
  const asCandidates = path
    ? [`${iu.origin}/.well-known/oauth-authorization-server${path}`, `${iu.origin}/.well-known/openid-configuration${path}`, `${iu.origin}${path}/.well-known/openid-configuration`]
    : [`${iu.origin}/.well-known/oauth-authorization-server`, `${iu.origin}/.well-known/openid-configuration`];
  let as = null;
  for (const c of asCandidates) if ((as = await getJson(c))) break;
  if (!as?.authorization_endpoint || !as?.token_endpoint) throw new Error('Couldn’t find Landstack’s sign-in service');
  return { resource, as };
}

export function clientDocument(origin) {
  return {
    client_id: `${origin}/landstack/client.json`,
    client_name: 'allto (Turley)',
    client_uri: origin,
    redirect_uris: [`${origin}/landstack/callback`],
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    token_endpoint_auth_method: 'none',
  };
}

/** A client id for this server: allto's https client document where supported, else dynamic registration. */
async function clientFor(as, origin) {
  const doc = clientDocument(origin);
  if (as.client_id_metadata_document_supported) return { client_id: doc.client_id };
  if (!as.registration_endpoint) return { client_id: doc.client_id }; // the server said any https callback is accepted
  const { client_id: _, ...reg } = doc;
  const r = await fetch(as.registration_endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(reg) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.client_id) throw new Error(`Landstack didn’t register allto (${j.error_description || j.error || r.status})`);
  return { client_id: j.client_id, client_secret: j.client_secret || null };
}

// ------------------------------------------------------------------ the stored connection

export async function readConnection(env) {
  if (!env.LANDSTACK_KV) return null;
  const s = await env.LANDSTACK_KV.get(KV_KEY);
  return s ? unseal(env, s) : null;
}
async function writeConnection(env, c) {
  await env.LANDSTACK_KV.put(KV_KEY, await seal(env, c));
}

async function tokenRequest(conn, params) {
  const body = new URLSearchParams({ ...params, client_id: conn.client_id, ...(conn.resource ? { resource: conn.resource } : {}) });
  const headers = { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' };
  if (conn.client_secret) headers.Authorization = `Basic ${btoa(`${encodeURIComponent(conn.client_id)}:${encodeURIComponent(conn.client_secret)}`)}`;
  const r = await fetch(conn.token_endpoint, { method: 'POST', headers, body });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw Object.assign(new Error(`Landstack sign-in: ${j.error_description || j.error || r.status}`), { code: j.error });
  return j;
}
const withTokens = (conn, t) => ({
  ...conn,
  access_token: t.access_token,
  refresh_token: t.refresh_token || conn.refresh_token || null,
  expires_at: t.expires_in ? Date.now() + (+t.expires_in - 60) * 1000 : null,
});

/**
 * A usable access token for the shared connection, refreshed when it has run out. Null when nobody has
 * connected (or the connection can no longer be refreshed and needs connecting again).
 */
export async function accessToken(env, { force = false } = {}) {
  let conn = await readConnection(env);
  if (!conn?.access_token) return null;
  const fresh = conn.expires_at == null || conn.expires_at > Date.now();
  if (fresh && !force) return conn.access_token;
  if (!conn.refresh_token) return force ? null : conn.access_token;
  try {
    conn = withTokens(conn, await tokenRequest(conn, { grant_type: 'refresh_token', refresh_token: conn.refresh_token }));
    await writeConnection(env, conn);
    return conn.access_token;
  } catch (e) {
    // Another request may have just refreshed (and rotated) the token: use what's stored now if it's newer.
    const now = await readConnection(env);
    if (now?.access_token && now.access_token !== conn.access_token && (now.expires_at == null || now.expires_at > Date.now())) return now.access_token;
    if (e.code === 'invalid_grant') await env.LANDSTACK_KV.delete(KV_KEY);
    return null;
  }
}

// ------------------------------------------------------------------ routes

function cookieOf(request, name) {
  const m = (request.headers.get('Cookie') || '').match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
  return m ? decodeURIComponent(m[1]) : null;
}
const safeNext = (n) => (typeof n === 'string' && /^\/[^/\\]/.test(n) ? n : '/ultrahand/index.html');

/** May this person connect or disconnect the shared Landstack login? */
export function canConnect(env, login, unlocked) {
  const admins = String(env.LANDSTACK_ADMINS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (admins.length) return !!login.email && admins.includes(login.email.toLowerCase());
  return !!unlocked;
}

export async function landstackAuthRoutes(request, env, json, { path, url, login, unlocked, headers }) {
  const origin = url.origin;
  if (path === '/landstack/client.json') return json(clientDocument(origin), 200, { 'Cache-Control': 'public, max-age=3600' });

  if (path === '/landstack/status') {
    const conn = env.LANDSTACK_KV ? await readConnection(env) : null;
    return json({ connected: !!conn?.access_token, by: conn?.by || null, at: conn?.at || null, canConnect: canConnect(env, login, unlocked), storeReady: !!env.LANDSTACK_KV }, 200, headers || {});
  }

  if (path === '/landstack/disconnect') {
    if (request.method !== 'POST') return json({ error: 'Use POST' }, 405, headers || {});
    if (!headers) return json({ error: 'This site is not allowed to use this service.' }, 403);
    if (!canConnect(env, login, unlocked)) return json({ error: 'Only an allto admin can disconnect Landstack.' }, 403, headers);
    if (env.LANDSTACK_KV) await env.LANDSTACK_KV.delete(KV_KEY);
    return json({ ok: true }, 200, headers);
  }

  const page = (title, msg, status = 400) =>
    new Response(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><body style="font:15px/1.5 system-ui,sans-serif;max-width:520px;margin:12vh auto;padding:0 20px"><h1 style="font-size:20px">${title}</h1><p>${msg}</p><p><a href="/ultrahand/index.html">Back to Ultrahand</a></p>`, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });

  if (path === '/landstack/connect') {
    if (!env.LANDSTACK_MCP_URL) return page('Landstack isn’t set up', 'The Worker has no Landstack address (LANDSTACK_MCP_URL).', 503);
    if (!env.LANDSTACK_KV) return page('Landstack isn’t set up', 'The Worker has no store for the Landstack connection yet (the LANDSTACK_KV binding). See docs/cloudflare.md.', 503);
    if (!canConnect(env, login, unlocked)) return page('Ask an admin', 'Only an allto admin can connect Landstack for the team.', 403);
    let found, client;
    try {
      found = await discover(env.LANDSTACK_MCP_URL);
      client = await clientFor(found.as, origin);
    } catch (e) {
      return page('Couldn’t start the Landstack sign-in', String(e.message || e), 502);
    }
    const verifier = random(48), state = random(24);
    const challenge = b64u(await crypto.subtle.digest('SHA-256', enc.encode(verifier)));
    const q = new URLSearchParams({ response_type: 'code', client_id: client.client_id, redirect_uri: `${origin}/landstack/callback`, code_challenge: challenge, code_challenge_method: 'S256', state, resource: found.resource });
    const scopes = found.as.scopes_supported;
    if (Array.isArray(scopes) && scopes.length) q.set('scope', scopes.filter((s) => s !== 'openid' || scopes.length === 1).join(' '));
    const pending = { state, verifier, client_id: client.client_id, client_secret: client.client_secret || null, token_endpoint: found.as.token_endpoint, resource: found.resource, next: safeNext(url.searchParams.get('next')), by: login.email || null, exp: Date.now() + 15 * 60_000 };
    return new Response(null, {
      status: 302,
      headers: {
        Location: `${found.as.authorization_endpoint}?${q}`,
        'Set-Cookie': `${STATE_COOKIE}=${encodeURIComponent(await seal(env, pending))}; Path=/landstack; Max-Age=900; HttpOnly; Secure; SameSite=Lax`,
        'Cache-Control': 'no-store',
      },
    });
  }

  if (path === '/landstack/callback') {
    const pending = await unseal(env, cookieOf(request, STATE_COOKIE) || '');
    const clear = `${STATE_COOKIE}=; Path=/landstack; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;
    if (url.searchParams.get('error')) return page('Landstack sign-in didn’t finish', `Landstack said: ${String(url.searchParams.get('error_description') || url.searchParams.get('error')).replace(/[<>&]/g, '')}`);
    if (!pending || pending.exp < Date.now() || pending.state !== url.searchParams.get('state') || !url.searchParams.get('code'))
      return page('Landstack sign-in expired', 'Start again from Ultrahand: Planning and market, Connect Landstack.');
    if (!canConnect(env, login, unlocked) || (pending.by && login.email && pending.by !== login.email)) return page('Ask an admin', 'Only the admin who started this sign-in can finish it.', 403);
    try {
      const t = await tokenRequest(pending, { grant_type: 'authorization_code', code: url.searchParams.get('code'), redirect_uri: `${origin}/landstack/callback`, code_verifier: pending.verifier });
      const { state: _s, verifier: _v, next: _n, exp: _e, ...base } = pending;
      await writeConnection(env, withTokens({ ...base, by: login.email || pending.by, at: new Date().toISOString() }, t));
    } catch (e) {
      return page('Landstack sign-in didn’t finish', String(e.message || e), 502);
    }
    const next = new URL(pending.next, origin);
    next.searchParams.set('landstack', 'connected');
    return new Response(null, { status: 303, headers: { Location: next.href, 'Set-Cookie': clear, 'Cache-Control': 'no-store' } });
  }
  return null;
}
