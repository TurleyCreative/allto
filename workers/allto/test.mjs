// Tests for the allto Worker, with Direct Line, the Land Registry, Access and static files stood in for.
// Run: node test.mjs
import assert from 'node:assert/strict';
import worker, { ProjectRoom } from './src/index.js';

const APP = 'https://allto.example.workers.dev';
const PAGES = 'https://turleycreative.github.io';
const TEAM = 'turley.cloudflareaccess.com', AUD = 'aud-123';

// A real RSA key pair stands in for Access's signing key.
const kp = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const pub = { ...(await crypto.subtle.exportKey('jwk', kp.publicKey)), kid: 'k1' };
const b64u = (b) => Buffer.from(b).toString('base64url');
async function jwt(claims, { kid = 'k1', key = kp.privateKey } = {}) {
  const h = b64u(JSON.stringify({ alg: 'RS256', kid })), p = b64u(JSON.stringify(claims));
  const s = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(`${h}.${p}`)));
  return `${h}.${p}.${b64u(s)}`;
}
const good = () => jwt({ aud: [AUD], iss: `https://${TEAM}`, exp: Math.floor(Date.now() / 1000) + 600, email: 'a.person@turley.co.uk' });

let calls = [];
let lastClaude = null, claudeStop = 'end_turn';
const claudeDraft = { summary: 'A small terrace by a green.', streets: [{ name: 'Mill Street', type: 'residential', points: [[100, 800], [900, 800]] }],
  open_spaces: [{ name: 'Green', type: 'park', outline: [[100, 100], [400, 100], [400, 400], [100, 400]] }],
  blocks: [{ name: 'Terrace', use: 'residential', storeys: 2, outline: [[500, 500], [800, 500], [800, 600], [500, 600]] }], trees: [[200, 600]] };
const claudeTraced = { summary: 'Parcels in white, ponds in teal.', colours: [{ id: 0, category: 'residential' }, { id: 1, category: 'water' }, { id: 2, category: 'road' }],
  streets: claudeDraft.streets, open_spaces: claudeDraft.open_spaces, trees: [] };
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  calls.push(u);
  if (u === `https://${TEAM}/cdn-cgi/access/certs`) return Response.json({ keys: [pub] });
  if (u.endsWith('/v3/directline/tokens/generate')) {
    if (init.headers?.Authorization !== 'Bearer s3cret') return new Response('denied', { status: 403 });
    return Response.json({ token: 'dl-token', conversationId: 'c1', expires_in: 3600 });
  }
  if (u.startsWith('https://inspire.landregistry.gov.uk/inspire/ows?')) return new Response(new Uint8Array([137, 80, 78, 71]), { headers: { 'Content-Type': 'image/png' } });
  if (u.startsWith('https://api.anthropic.com/v1/messages')) {
    const hd = new Headers(init.headers);
    lastClaude = { body: JSON.parse(init.body), key: hd.get('x-api-key') || (hd.get('authorization') || '').replace(/^Bearer /, ''), beta: hd.get('anthropic-beta') };
    if (lastClaude.key !== 'sk-test') return Response.json({ type: 'error', error: { type: 'authentication_error', message: 'bad key' } }, { status: 401 });
    return Response.json({ id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-5', stop_reason: claudeStop, stop_sequence: null,
      content: [{ type: 'text', text: JSON.stringify(lastClaude.body.messages[0].content.length > 2 ? claudeTraced : claudeDraft) }], usage: { input_tokens: 1200, output_tokens: 300 } });
  }
  // A stand-in Landstack sign-in service (OAuth with dynamic registration).
  if (u === 'https://mcp.landstack.test/.well-known/oauth-protected-resource/mcp') return Response.json({ resource: 'https://mcp.landstack.test/mcp', authorization_servers: ['https://auth.landstack.test'] });
  if (u === 'https://auth.landstack.test/.well-known/oauth-authorization-server') return Response.json({ issuer: 'https://auth.landstack.test', authorization_endpoint: 'https://auth.landstack.test/authorize', token_endpoint: 'https://auth.landstack.test/token', registration_endpoint: 'https://auth.landstack.test/register', scopes_supported: ['mcp'], code_challenge_methods_supported: ['S256'] });
  if (u === 'https://auth.landstack.test/register') { oauth.registered = JSON.parse(init.body); return Response.json({ client_id: 'client-123', ...oauth.registered }, { status: 201 }); }
  if (u === 'https://auth.landstack.test/token') {
    const f = new URLSearchParams(String(init.body));
    oauth.tokenCalls.push(Object.fromEntries(f));
    if (f.get('grant_type') === 'authorization_code') {
      const ok = f.get('code') === 'code-1' && f.get('client_id') === 'client-123' && f.get('code_verifier') && f.get('resource') === 'https://mcp.landstack.test/mcp';
      return ok ? Response.json({ access_token: 'at-1', refresh_token: 'rt-1', expires_in: 3600, token_type: 'Bearer' }) : Response.json({ error: 'invalid_grant' }, { status: 400 });
    }
    if (f.get('grant_type') === 'refresh_token') return f.get('refresh_token') === 'rt-1' ? Response.json({ access_token: 'at-2', refresh_token: 'rt-2', expires_in: 3600 }) : Response.json({ error: 'invalid_grant' }, { status: 400 });
  }
  if (u === 'https://mcp.landstack.test/mcp') {
    // A stand-in Landstack MCP server. Made-up figures in Landstack's answer shapes (real answers are licensed).
    if (!['Bearer ls-test', 'Bearer at-1', 'Bearer at-2'].includes(new Headers(init.headers).get('authorization'))) return new Response('no', { status: 401, headers: { 'WWW-Authenticate': 'Bearer resource_metadata="https://mcp.landstack.test/.well-known/oauth-protected-resource/mcp"' } });
    const m = JSON.parse(init.body);
    if (m.method === 'initialize') return Response.json({ jsonrpc: '2.0', id: m.id, result: { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'stand-in' } } }, { headers: { 'Mcp-Session-Id': 'sess-1' } });
    if (!m.id) return new Response(null, { status: 202 });
    assert.equal(new Headers(init.headers).get('mcp-session-id'), 'sess-1');
    landstackCalls.push([m.params.name, m.params.arguments]);
    const out = LANDSTACK[m.params.name] ?? {};
    const body = { jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text: JSON.stringify(out) }] } };
    // Some answers come as server-sent events, some as plain JSON.
    if (m.params.name === 'analyse_site') return new Response(`event: message\ndata: ${JSON.stringify(body)}\n\n`, { headers: { 'Content-Type': 'text/event-stream' } });
    return Response.json(body);
  }
  return new Response('?', { status: 500 });
};
let landstackCalls = [];
const oauth = { registered: null, tokenCalls: [] };
const memoryKV = () => { const m = new Map(); return { get: async (k) => m.get(k) ?? null, put: async (k, v) => void m.set(k, v), delete: async (k) => void m.delete(k), _m: m }; };
const LANDSTACK = {
  analyse_site: {
    location: { district_id: 7, district: 'Exampleshire', wards: ['Canal Ward'], wards_and_parishes: 'One ward.' },
    subject_site: { area_ha: 12.5 },
    planning_applications: { on_site_count: 9, on_site_major_count: 1, surrounding_major_count: 2, surrounding_minor_count: 30,
      on_site_major: [{ application_reference: '20/00001/OUT', notes: 'Outline for up to 300 homes and a park', application_type: 'Outline', decision: 'GRANTED', decision_date: '2021-03-01', residential_units_to_be_built: 300, url: 'https://planning.example/20-00001' }],
      surrounding_major: [{ application_reference: '24/00002/FUL', notes: 'A school extension', application_type: 'Full', decision: 'PENDING' }] },
    planning_policy: { by_category: { Allocations: [{ title: 'Adopted Allocations — Canal Quarter', local_plan_name: 'Example Local Plan', site_coverage_pct: 96.5 }], 'Open / Green Space': [{ title: 'Green Corridor', local_plan_name: 'Example Local Plan', site_coverage_pct: 8 }] } },
    constraints: { by_type: { listed_buildings: [{ name: 'Lock keeper’s cottage', grade: 'II' }], aqma: [{ name: 'Example AQMA', site_coverage_pct: 100 }], floodzone_3: [] } },
    settlement_boundaries: { within_boundary: true, total: 1 },
    article_4_directions: [{ title: 'Citywide HMO' }],
    cil_charging_areas: { summary: 'In Example — Zone B.' },
    titles: [{ name: 'EXAMPLE HOMES LIMITED' }, { name: 'EXAMPLE HOMES LIMITED' }, { name: 'CANAL TRUST' }, { name: null }],
    comparables: { residential: { radius_m: 500, summary: { count: 120, median_per_sqft: '310.5', earliest_date: '2023-12-01' } }, listings: { radius_m: 500, summary: { count: 80, median_per_sqm: '3100' } } },
  },
  get_transport: { summary: 'Bus stop on the site.', stops_by_mode: { bus_coach: 40 }, rail_stations: [{ name: 'Example Central', mode: 'rail', distance_m: 900.4, trains_per_hour: 12 }],
    national_connectivity: [{ output_area: 'E0001', geometry_coverage_pct: 70, overall: { overall: 80.1 }, walking: { overall: 77, education: 60.5, shopping: 70 } }, { output_area: 'E0002', geometry_coverage_pct: 0.4, overall: { overall: 70 }, walking: { overall: 60 } }] },
  get_demographics: { areas: [{ loc_code: 'E02000001', name: 'Example 001', site_coverage_pct: 100, population_total: 9000, median_household_income: 41000, employment_rate: 58.2, household_single_parent_family: 12.1, deprivation_none: 40 }] },
  get_site_bng: { habitats: [{ habitat_type: 'Urban - Developed land; sealed surface', distinctiveness_band: 'very low', area_ha: 10, share_of_geometry_pct: 80 }], hedgerows_and_watercourses: [{ form: 'canal', distinctiveness_band: 'medium', length_m: 210.6 }] },
  get_energy_infrastructure: { summary: 'Two cables cross the site.', dno: { name: 'Example DNO' }, items: [{ kind: 'substations', name: 'Example Primary', distance_m: 1200, demand_headroom: 25.5 }, { kind: 'power_lines', distance_m: 0 }, { kind: 'power_lines', distance_m: 0 }, { kind: 'power_lines', distance_m: 40 }] },
  get_nature_recovery_strategies: { strategies: [{ name: 'Example LNRS', status: 'In preparation' }] },
  get_five_year_supply: { published_supply: [{ projected_supply: 5.4, supply_date: '2025-04-01' }], housing_delivery: [{ year_range: '2023-24', delivery_pct: 90 }, { year_range: '2024-25', delivery_pct: 70, consequence: 'Buffer' }] },
  get_affordable_housing_policy: { items: [{ above_dwelling_threshold: 30, policy: 'Policy H5' }] },
};
const ASSETS = { fetch: async (req) => new Response(`file ${new URL(req.url).pathname}`, { headers: { 'Content-Type': 'text/html', 'Cache-Control': 'public, max-age=60' } }) };
const base = { ALLOWED_ORIGINS: PAGES, DIRECTLINE_DOMAIN: 'https://europe.directline.botframework.com', DIRECTLINE_SECRET: 's3cret', TEAM_KEY: 'open sesame', ASSETS };
const withAccess = { ...base, ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD };

function req(path, { method = 'GET', origin = APP, cookie, jwt: token, body, sameOrigin = false } = {}) {
  const h = new Headers();
  if (origin) h.set('Origin', origin);
  if (sameOrigin) h.set('Sec-Fetch-Site', 'same-origin');
  if (cookie) h.set('Cookie', cookie);
  if (token) h.set('Cf-Access-Jwt-Assertion', token);
  return new Request(APP + path, { method, headers: h, body });
}
const form = (o) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
async function unlock(env, opts = {}) {
  const r = await worker.fetch(req('/unlock', { method: 'POST', body: form({ key: 'open sesame', next: '/present/index.html' }), ...opts }), env);
  return { r, cookie: (r.headers.get('Set-Cookie') || '').split(';')[0] };
}

const results = [];
async function test(name, fn) {
  calls = [];
  try { await fn(); results.push(`ok   ${name}`); } catch (e) { results.push(`FAIL ${name}: ${e.message} ${(e.stack.match(/test.mjs:\d+/)||[""])[0]}`); process.exitCode = 1; }
}

await test('Ultrahand and the files it runs on are open without the key', async () => {
  for (const p of ['/ultrahand/index.html', '/ultrahand/', '/shared/allto.js', '/assets/ultrahand-abc.js']) {
    const r = await worker.fetch(req(p, { origin: null }), base);
    assert.equal(r.status, 200, p);
    assert.equal(await r.text(), `file ${p}`);
  }
});

await test('everything else asks for the key and serves no files without it', async () => {
  for (const p of ['/', '/index.html', '/consultation/index.html', '/consultation/', '/present/index.html', '/present', '/examples/thompsons-yard.html', '/robots.txt']) {
    const r = await worker.fetch(req(p, { origin: null }), base);
    const t = await r.text();
    assert.equal(r.status, 200, p);
    assert.match(t, /needs a key/);
    assert.ok(!t.startsWith('file '), p);
  }
});

await test('wrong key: refused, slowed, no cookie', async () => {
  const t = Date.now();
  const r = await worker.fetch(req('/unlock', { method: 'POST', body: form({ key: 'nope', next: '/consultation/index.html' }) }), base);
  assert.equal(r.status, 401);
  assert.equal(r.headers.get('Set-Cookie'), null);
  assert.ok(Date.now() - t >= 500);
});

await test('right key: cookie set (HttpOnly, Secure), then Consultation and Present open, not cached', async () => {
  const { r, cookie } = await unlock(base);
  assert.equal(r.status, 303);
  assert.equal(r.headers.get('Location'), `${APP}/present/index.html`);
  assert.match(r.headers.get('Set-Cookie'), /HttpOnly; Secure; SameSite=Lax/);
  for (const p of ['/consultation/index.html', '/present/index.html']) {
    const page = await worker.fetch(req(p, { origin: null, cookie }), base);
    assert.equal(await page.text(), `file ${p}`);
    assert.equal(page.headers.get('Cache-Control'), 'private, no-store');
  }
});

await test('a forged or expired cookie does not open them; changing the key locks everyone out', async () => {
  const forged = `allto_key=${encodeURIComponent(`${Date.now() + 1e9}.${'0'.repeat(64)}`)}`;
  assert.match(await (await worker.fetch(req('/present/index.html', { cookie: forged }), base)).text(), /needs a key/);
  const { cookie } = await unlock(base);
  assert.match(await (await worker.fetch(req('/present/index.html', { cookie }), { ...base, TEAM_KEY: 'new key' })).text(), /needs a key/);
});

await test('unlock only redirects to locked pages on this site', async () => {
  for (const next of ['https://evil.example/', '//evil.example/present/', '/\\evil.example', '/ultrahand/index.html']) {
    const r = await worker.fetch(req('/unlock', { method: 'POST', body: form({ key: 'open sesame', next }) }), base);
    assert.equal(r.headers.get('Location'), `${APP}/index.html`, next);
  }
  const r = await worker.fetch(req('/unlock', { method: 'POST', body: form({ key: 'open sesame', next: '/examples/thompsons-yard.html' }) }), base);
  assert.equal(r.headers.get('Location'), `${APP}/examples/thompsons-yard.html`);
});

await test('with no key set, everything but Ultrahand stays shut (fails closed)', async () => {
  const noKey = { ...base, TEAM_KEY: undefined };
  const page = await worker.fetch(req('/consultation/index.html', { origin: null }), noKey);
  assert.match(await page.text(), /No key has been set up yet/);
  const r = await worker.fetch(req('/unlock', { method: 'POST', body: form({ key: '', next: '/index.html' }) }), noKey);
  assert.equal(r.headers.get('Set-Cookie'), null);
  assert.equal(await (await worker.fetch(req('/ultrahand/index.html', { origin: null }), noKey)).text(), 'file /ultrahand/index.html');
});

await test('agent token for the app itself (same origin) and allowed sites; others refused', async () => {
  const own = await worker.fetch(req('/token', { method: 'POST' }), base);
  assert.equal(own.status, 200);
  assert.equal((await own.json()).token, 'dl-token');
  const sameSite = await worker.fetch(req('/token', { method: 'POST', origin: null, sameOrigin: true }), base);
  assert.equal(sameSite.status, 200);
  const pages = await worker.fetch(req('/token', { method: 'POST', origin: PAGES }), base);
  assert.equal(pages.status, 200);
  assert.equal(pages.headers.get('Access-Control-Allow-Origin'), PAGES);
  assert.equal((await worker.fetch(req('/token', { method: 'POST', origin: 'https://evil.example' }), base)).status, 403);
});

await test('secret never appears in any response', async () => {
  for (const p of ['/token', '/health', '/me']) assert.ok(!(await (await worker.fetch(req(p, { method: p === '/token' ? 'POST' : 'GET' }), base)).text()).includes('s3cret'));
  assert.ok(!(await (await worker.fetch(req('/health'), base)).text()).includes('open sesame'));
});

await test('parcels tile for the app; bad boxes rejected; only the Land Registry is called', async () => {
  const r = await worker.fetch(req('/inspire-parcels?bbox=-251350,7068650,-250850,7069150', { origin: null, sameOrigin: true }), base);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('Content-Type'), 'image/png');
  assert.equal((await worker.fetch(req('/inspire-parcels?bbox=0,0,50000,50000'), base)).status, 400);
  assert.ok(calls.every((c) => c.startsWith('https://inspire.landregistry.gov.uk/')));
});

await test('with Access configured: no login, a bad login or an expired login is refused', async () => {
  assert.equal((await worker.fetch(req('/token', { method: 'POST' }), withAccess)).status, 401);
  const other = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const forged = await jwt({ aud: [AUD], iss: `https://${TEAM}`, exp: Math.floor(Date.now() / 1000) + 600, email: 'x@turley.co.uk' }, { key: other.privateKey });
  assert.equal((await worker.fetch(req('/token', { method: 'POST', jwt: forged }), withAccess)).status, 401);
  const expired = await jwt({ aud: [AUD], iss: `https://${TEAM}`, exp: Math.floor(Date.now() / 1000) - 10, email: 'x@turley.co.uk' });
  assert.equal((await worker.fetch(req('/token', { method: 'POST', jwt: expired }), withAccess)).status, 401);
  const wrongAud = await jwt({ aud: ['other'], iss: `https://${TEAM}`, exp: Math.floor(Date.now() / 1000) + 600 });
  assert.equal((await worker.fetch(req('/token', { method: 'POST', jwt: wrongAud }), withAccess)).status, 401);
});

await test('with Access configured: a good login works, /me says who, and the key is tied to that person', async () => {
  const token = await good();
  assert.equal((await worker.fetch(req('/token', { method: 'POST', jwt: token }), withAccess)).status, 200);
  const me = await (await worker.fetch(req('/me', { jwt: token }), withAccess)).json();
  assert.deepEqual(me, { email: 'a.person@turley.co.uk', unlocked: false });
  const { cookie } = await unlock(withAccess, { jwt: token });
  assert.equal(await (await worker.fetch(req('/present/index.html', { jwt: token, cookie }), withAccess)).text(), 'file /present/index.html');
  const someoneElse = await jwt({ aud: [AUD], iss: `https://${TEAM}`, exp: Math.floor(Date.now() / 1000) + 600, email: 'b.other@turley.co.uk' });
  assert.match(await (await worker.fetch(req('/present/index.html', { jwt: someoneElse, cookie }), withAccess)).text(), /needs a key/);
});

await test('/draft-masterplan reads a drawing through Claude, and only with the key set', async () => {
  const body = JSON.stringify({ image: 'iVBORw0KGgo=', mediaType: 'image/png', note: 'Phase 1 only' });
  const off = await worker.fetch(req('/draft-masterplan', { method: 'POST', body }), base);
  assert.equal(off.status, 503);
  const env = { ...base, ANTHROPIC_API_KEY: 'sk-test' };
  const r = await worker.fetch(req('/draft-masterplan', { method: 'POST', body }), env);
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.deepEqual(j.draft, claudeDraft);
  assert.equal(lastClaude.body.model, 'claude-opus-5-5');
  assert.equal(lastClaude.body.fallbacks, 'default');
  assert.match(lastClaude.beta, /server-side-fallback-2026-07-01/);
  assert.equal(lastClaude.body.output_config.format.type, 'json_schema');
  assert.equal(lastClaude.body.messages[0].content[0].source.media_type, 'image/png');
  assert.match(lastClaude.body.messages[0].content[1].text, /Phase 1 only/);
  assert.ok(!(await (await worker.fetch(req('/health'), env)).text()).includes('sk-test'));
  // bad input, refusal, wrong key, other sites
  assert.equal((await worker.fetch(req('/draft-masterplan', { method: 'POST', body: '{}' }), env)).status, 400);
  claudeStop = 'refusal';
  assert.equal((await worker.fetch(req('/draft-masterplan', { method: 'POST', body }), env)).status, 422);
  claudeStop = 'end_turn';
  const bad = await worker.fetch(req('/draft-masterplan', { method: 'POST', body }), { ...base, ANTHROPIC_API_KEY: 'wrong' });
  assert.equal(bad.status, 502);
  assert.ok(!(await bad.text()).includes('wrong'));
  assert.equal((await worker.fetch(req('/draft-masterplan', { method: 'POST', body, origin: 'https://evil.example' }), env)).status, 403);
  // with colour swatches: Claude names the colours, Ultrahand traces them
  const tb = JSON.stringify({ image: 'iVBORw0KGgo=', mediaType: 'image/jpeg', swatch: 'data:image/png;base64,iVBORw0KGgo=', palette: [{ id: 0, hex: '#fdfefc', share: 0.17 }, { id: 1, hex: '#7fc0b4', share: 0.03 }, { id: 2, hex: 'nope', share: 0.1 }] });
  const t = await worker.fetch(req('/draft-masterplan', { method: 'POST', body: tb }), env);
  assert.equal(t.status, 200);
  const tj = await t.json();
  assert.equal(tj.traced, true);
  assert.deepEqual(tj.draft.colours, claudeTraced.colours);
  const content = lastClaude.body.messages[0].content;
  assert.equal(content.filter((c) => c.type === 'image').length, 2);
  assert.equal(content[1].source.media_type, 'image/png');
  assert.match(content[2].text, /0 #fdfefc 17%; 1 #7fc0b4 3%$/);
  assert.match(lastClaude.body.system, /numbered swatches/);
  assert.ok(lastClaude.body.output_config.format.schema.properties.colours);
});

await test('/landstack reads a red line from Landstack, digested, and only once it is connected', async () => {
  const wkt = 'POLYGON((404700 286900, 405000 286900, 405000 287200, 404700 287200, 404700 286900))';
  const body = JSON.stringify({ wkt });
  const off = await worker.fetch(req('/landstack', { method: 'POST', body }), base);
  assert.equal(off.status, 503);
  assert.equal((await off.json()).notConfigured, true);
  const env = { ...base, LANDSTACK_MCP_URL: 'https://mcp.landstack.test/mcp', LANDSTACK_KEY: 'ls-test' };
  const bad = await worker.fetch(req('/landstack', { method: 'POST', body: JSON.stringify({ wkt: 'POLYGON((-2.2 53.4, -2.1 53.4, -2.1 53.5, -2.2 53.4))' }) }), env);
  assert.equal(bad.status, 400, 'latitude and longitude are refused');
  landstackCalls = [];
  const r = await worker.fetch(req('/landstack', { method: 'POST', body }), env);
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.deepEqual(Object.keys(j.errors), []);
  assert.equal(j.site.district, 'Exampleshire');
  assert.equal(j.planning.major[0].ref, '20/00001/OUT');
  assert.equal(j.planning.major[0].homes, 300);
  assert.equal(j.policy.policies[0].name, 'Adopted Allocations — Canal Quarter');
  assert.equal(j.policy.settlement, 'within');
  assert.deepEqual([j.policy.affordable.pct, j.policy.supply.years, j.policy.delivery.pct], [30, 5.4, 70]);
  assert.deepEqual(j.constraints.map((c) => c.type), ['listed_buildings', 'aqma']);
  assert.equal(j.movement.connectivity.length, 1, 'slivers under 1% left out');
  assert.deepEqual(j.movement.connectivity[0].weakest, ['education', 60.5]);
  assert.equal(j.people[0].income, 41000);
  assert.deepEqual([j.market.sales.medianPerSqft, j.market.listings.medianPerSqm], [310.5, 3100]);
  assert.deepEqual([j.energy.crossing, j.energy.substations[0].headroomMVA], [2, 25.5]);
  assert.equal(j.nature.linear[0].m, 211);
  assert.deepEqual(j.ownership, { titles: 4, owners: [{ name: 'EXAMPLE HOMES LIMITED', titles: 2 }, { name: 'CANAL TRUST', titles: 1 }] });
  const names = landstackCalls.map((c) => c[0]).sort();
  assert.deepEqual(names, ['analyse_site', 'get_affordable_housing_policy', 'get_demographics', 'get_energy_infrastructure', 'get_five_year_supply', 'get_nature_recovery_strategies', 'get_site_bng', 'get_transport']);
  assert.equal(landstackCalls.find((c) => c[0] === 'analyse_site')[1].wkt, wkt);
  assert.equal(landstackCalls.find((c) => c[0] === 'get_five_year_supply')[1].district_id, 7);
  // a planning reference works too; a wrong key is reported plainly
  const byRef = await worker.fetch(req('/landstack', { method: 'POST', body: JSON.stringify({ application_number: '20/00001/OUT' }) }), env);
  assert.equal((await byRef.json()).ref, '20/00001/OUT');
  const wrong = await worker.fetch(req('/landstack', { method: 'POST', body }), { ...env, LANDSTACK_KEY: 'nope' });
  assert.equal(wrong.status, 502);
  assert.match((await wrong.json()).error, /didn’t accept the key/);
  // other sites can't use it
  const other = await worker.fetch(req('/landstack', { method: 'POST', body, origin: 'https://evil.example' }), env);
  assert.equal(other.status, 403);
});

await test('Landstack sign-in: an admin connects once, everyone reads, the sign-in refreshes itself', async () => {
  const kv = memoryKV();
  const env = { ...base, LANDSTACK_MCP_URL: 'https://mcp.landstack.test/mcp', LANDSTACK_KV: kv };
  const body = JSON.stringify({ wkt: 'POLYGON((404700 286900, 405000 286900, 405000 287200, 404700 287200, 404700 286900))' });
  // nobody connected yet: Ultrahand is told, and who can connect
  let r = await worker.fetch(req('/landstack', { method: 'POST', body }), env);
  assert.equal(r.status, 401);
  assert.deepEqual([(await r.json()).needsConnect, 1], [true, 1]);
  const { cookie } = await unlock(env);
  r = await worker.fetch(req('/landstack', { method: 'POST', body, cookie }), env);
  assert.equal((await r.json()).canConnect, true);
  // without the team key, no connecting
  r = await worker.fetch(req('/landstack/connect?next=/ultrahand/index.html', { origin: null }), env);
  assert.equal(r.status, 403);
  // the admin starts the sign-in: allto registers its callback and sends them to Landstack
  r = await worker.fetch(req('/landstack/connect?next=/ultrahand/index.html', { origin: null, cookie }), env);
  assert.equal(r.status, 302);
  const loc = new URL(r.headers.get('Location'));
  assert.equal(loc.origin + loc.pathname, 'https://auth.landstack.test/authorize');
  assert.deepEqual(oauth.registered.redirect_uris, [`${APP}/landstack/callback`]);
  assert.equal(oauth.registered.token_endpoint_auth_method, 'none');
  for (const [k, v] of [['client_id', 'client-123'], ['code_challenge_method', 'S256'], ['resource', 'https://mcp.landstack.test/mcp'], ['scope', 'mcp'], ['redirect_uri', `${APP}/landstack/callback`]]) assert.equal(loc.searchParams.get(k), v, k);
  const stateCookie = r.headers.get('Set-Cookie').split(';')[0];
  assert.match(r.headers.get('Set-Cookie'), /HttpOnly; Secure; SameSite=Lax/);
  // a wrong state is refused
  r = await worker.fetch(req(`/landstack/callback?code=code-1&state=nope`, { origin: null, cookie: `${cookie}; ${stateCookie}` }), env);
  assert.equal(r.status, 400);
  // Landstack sends them back: tokens stored (sealed), back to Ultrahand
  r = await worker.fetch(req(`/landstack/callback?code=code-1&state=${loc.searchParams.get('state')}`, { origin: null, cookie: `${cookie}; ${stateCookie}` }), env);
  assert.equal(r.status, 303);
  assert.equal(r.headers.get('Location'), `${APP}/ultrahand/index.html?landstack=connected`);
  const stored = kv._m.get('shared-connection');
  assert.ok(stored && !stored.includes('at-1') && !stored.includes('rt-1'), 'tokens are encrypted at rest');
  assert.ok(oauth.tokenCalls[0].code_verifier);
  // now anyone signed in to allto reads Landstack, without the key
  landstackCalls = [];
  r = await worker.fetch(req('/landstack', { method: 'POST', body }), env);
  assert.equal(r.status, 200);
  assert.equal((await r.json()).site.district, 'Exampleshire');
  const st = await (await worker.fetch(req('/landstack/status'), env)).json();
  assert.deepEqual([st.connected, st.canConnect], [true, false]);
  // when the access token runs out, it is refreshed and saved
  const { unseal, seal } = await import('./src/landstack-auth.js');
  const conn = await unseal(env, kv._m.get('shared-connection'));
  kv._m.set('shared-connection', await seal(env, { ...conn, expires_at: Date.now() - 1000 }));
  r = await worker.fetch(req('/landstack', { method: 'POST', body: JSON.stringify({ title_number: 'EX1' }) }), env);
  assert.equal(r.status, 200);
  assert.equal(oauth.tokenCalls.at(-1).grant_type, 'refresh_token');
  assert.equal((await unseal(env, kv._m.get('shared-connection'))).access_token, 'at-2');
  // only an admin can disconnect; then it's gone
  r = await worker.fetch(req('/landstack/disconnect', { method: 'POST' }), env);
  assert.equal(r.status, 403);
  r = await worker.fetch(req('/landstack/disconnect', { method: 'POST', cookie }), env);
  assert.equal(r.status, 200);
  assert.equal(kv._m.size, 0);
  // the client document for servers that take an https client id
  const doc = await (await worker.fetch(req('/landstack/client.json', { origin: null }), env)).json();
  assert.equal(doc.client_id, `${APP}/landstack/client.json`);
});

await test('health reports configuration without secrets', async () => {
  const h = await (await worker.fetch(req('/health'), withAccess)).json();
  assert.deepEqual([h.mode, h.access, h.consultationAndPresentKey], ['directline-secret', 'checked', 'required']);
});

// ------------------------------------------------------------------ team projects (a stand-in R2 bucket)
function fakeR2() {
  const m = new Map();
  let n = 0;
  const bytesOf = async (v) => (v instanceof ReadableStream ? new Uint8Array(await new Response(v).arrayBuffer()) : typeof v === 'string' ? new TextEncoder().encode(v) : new Uint8Array(v instanceof ArrayBuffer ? v : v.buffer));
  const obj = (key, e, body) => ({ key, size: e.bytes.length, etag: e.etag, httpEtag: `"${e.etag}"`, customMetadata: e.meta, httpMetadata: e.http, uploaded: e.uploaded,
    ...(body ? { body: new Response(e.bytes).body, arrayBuffer: async () => e.bytes.buffer, json: async () => JSON.parse(new TextDecoder().decode(e.bytes)) } : {}) });
  return {
    _m: m,
    async head(k) { const e = m.get(k); return e ? obj(k, e, false) : null; },
    async get(k) { const e = m.get(k); return e ? obj(k, e, true) : null; },
    async put(k, v, o = {}) {
      const cur = m.get(k);
      if (o.onlyIf?.etagMatches && (!cur || cur.etag !== o.onlyIf.etagMatches)) return null;
      const e = { bytes: await bytesOf(v), meta: o.customMetadata || {}, http: o.httpMetadata || {}, etag: `e${++n}`, uploaded: new Date() };
      m.set(k, e);
      return obj(k, e, false);
    },
    async delete(ks) { for (const k of [].concat(ks)) m.delete(k); },
    async list({ prefix = '' } = {}) { return { objects: [...m.keys()].filter((k) => k.startsWith(prefix)).sort().map((k) => obj(k, m.get(k), false)), truncated: false }; },
  };
}
const gz = (s) => new Response(new Blob([s]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
const who = (email) => jwt({ aud: [AUD], iss: `https://${TEAM}`, exp: Math.floor(Date.now() / 1000) + 600, email });
async function as(email, env) {
  const token = await who(email);
  const { cookie } = await unlock(env, { jwt: token, origin: null, sameOrigin: true });
  return (path, { method = 'GET', body, headers = {} } = {}) => {
    const h = new Headers({ 'Sec-Fetch-Site': 'same-origin', 'Cf-Access-Jwt-Assertion': token, Cookie: cookie, ...headers });
    if (method !== 'GET') h.set('Origin', APP);
    return worker.fetch(new Request(APP + path, { method, headers: h, body }), env);
  };
}

await test('team projects: without storage the list says so', async () => {
  const a = await as('a.person@turley.co.uk', withAccess);
  const r = await a('/projects');
  assert.equal(r.status, 200);
  assert.equal((await r.json()).storage, false);
  assert.equal((await a('/projects/abc123def', { method: 'PUT', body: 'x', headers: { 'If-None-Match': '*' } })).status, 503);
});

await test('team projects: the key and a sign-in come first', async () => {
  const env = { ...withAccess, PROJECTS: fakeR2() };
  const r = await worker.fetch(new Request(APP + '/projects', { headers: { 'Sec-Fetch-Site': 'same-origin', 'Cf-Access-Jwt-Assertion': await who('x@turley.co.uk') } }), env);
  assert.equal(r.status, 403);
  const r2 = await worker.fetch(new Request(APP + '/projects', { headers: { 'Sec-Fetch-Site': 'same-origin' } }), env);
  assert.equal(r2.status, 401);
});

await test('team projects: first admin, create, list, open, save, conflict, versions, roles, delete', async () => {
  const R2 = fakeR2(), env = { ...withAccess, PROJECTS: R2 };
  const ann = await as('ann@turley.co.uk', env), bob = await as('bob@turley.co.uk', env);
  let j = await (await ann('/projects')).json();
  // nobody is admin yet, so everyone is
  assert.deepEqual([j.storage, j.me.role, j.canClaim, j.projects.length], [true, 'admin', true, 0]);
  // claim admin while there's none; a second claim is refused
  assert.equal((await ann('/projects/team/claim', { method: 'POST' })).status, 200);
  assert.equal((await bob('/projects/team/claim', { method: 'POST' })).status, 409);
  // now bob is an editor, and an editor can't add a project
  const body1 = await gz(JSON.stringify({ format: 'allto-project', store: { a: 1 } }));
  let r = await bob('/projects/proj-000009', { method: 'PUT', body: body1, headers: { 'If-None-Match': '*' } });
  assert.equal(r.status, 403);
  // create
  r = await ann('/projects/proj-000001', { method: 'PUT', body: body1, headers: { 'If-None-Match': '*', 'X-Allto-Name': encodeURIComponent('Flixton – Park'), 'X-Allto-Place': 'Trafford' } });
  assert.equal(r.status, 201);
  const etag1 = (await r.json()).project.etag;
  // not gzip, refused
  assert.equal((await ann('/projects/proj-000002', { method: 'PUT', body: '{}', headers: { 'If-None-Match': '*' } })).status, 415);
  // a save must say what it started from
  assert.equal((await ann('/projects/proj-000001', { method: 'PUT', body: body1 })).status, 428);
  // list and open
  j = await (await bob('/projects')).json();
  assert.deepEqual([j.me.role, j.canClaim, j.projects.length, j.projects[0].name, j.projects[0].place, j.projects[0].updatedBy], ['editor', false, 1, 'Flixton – Park', 'Trafford', 'ann@turley.co.uk']);
  r = await bob('/projects/proj-000001');
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('ETag'), etag1);
  assert.equal(new Uint8Array(await r.arrayBuffer())[0], 0x1f);
  // bob (editor) saves over it; the old one becomes a version
  const body2 = await gz('{"v":2}');
  r = await bob('/projects/proj-000001', { method: 'PUT', body: body2, headers: { 'If-Match': etag1 } });
  assert.equal(r.status, 200);
  const etag2 = (await r.json()).project.etag;
  // ann saves from the first version: refused, and told who saved
  r = await ann('/projects/proj-000001', { method: 'PUT', body: body1, headers: { 'If-Match': etag1 } });
  assert.equal(r.status, 409);
  assert.equal((await r.json()).current.updatedBy, 'bob@turley.co.uk');
  // overwrite on purpose
  assert.equal((await ann('/projects/proj-000001', { method: 'PUT', body: body1, headers: { 'If-Match': '*' } })).status, 200);
  // name and created-by stay when a later save sends no name
  j = await (await ann('/projects')).json();
  assert.deepEqual([j.projects[0].name, j.projects[0].createdBy], ['Flixton – Park', 'ann@turley.co.uk']);
  // versions
  const vs = (await (await ann('/projects/proj-000001/versions')).json()).versions;
  assert.equal(vs.length, 2);
  r = await ann(`/projects/proj-000001/versions/${vs[0].v}`);
  assert.equal(r.status, 200);
  assert.ok(etag2);
  // autosaves: the first keeps a version, the next ones by the same person within 30 minutes don't
  let et = (await (await ann('/projects')).json()).projects[0].etag;
  const auto = async (f, tag) => { const x = await f('/projects/proj-000001', { method: 'PUT', body: await gz('{"a":' + Math.random() + '}'), headers: { 'If-Match': tag, 'X-Allto-Autosave': '1' } }); assert.equal(x.status, 200); return (await x.json()).project.etag; };
  et = await auto(ann, et); et = await auto(ann, et); et = await auto(ann, et);
  let vs2 = (await (await ann('/projects/proj-000001/versions')).json()).versions;
  assert.equal(vs2.length, 3);
  // someone else's autosave, or a manual save, keeps the one before as usual
  et = await auto(bob, et);
  r = await ann('/projects/proj-000001', { method: 'PUT', body: body1, headers: { 'If-Match': et } });
  assert.equal(r.status, 200);
  vs2 = (await (await ann('/projects/proj-000001/versions')).json()).versions;
  assert.equal(vs2.length, 5);
  assert.ok(vs2.some((v) => v.auto));
  // the team: only admins see and change it, and the last admin can't be removed
  assert.equal((await bob('/projects/team')).status, 403);
  assert.equal((await ann('/projects/team', { method: 'PUT', body: JSON.stringify({ members: { 'bob@turley.co.uk': 'editor' } }) })).status, 400);
  assert.equal((await ann('/projects/team', { method: 'PUT', body: JSON.stringify({ members: { 'ann@turley.co.uk': 'admin', 'bob@turley.co.uk': 'admin', 'not an email': 'admin' } }) })).status, 200);
  j = await (await ann('/projects/team')).json();
  assert.deepEqual(Object.keys(j.members).sort(), ['ann@turley.co.uk', 'bob@turley.co.uk']);
  assert.equal((await (await bob('/projects')).json()).me.role, 'admin');
  // delete moves it to the bin
  assert.equal((await bob('/projects/proj-000001', { method: 'DELETE' })).status, 200);
  assert.ok(R2._m.has('bin/proj-000001.allto'));
  assert.equal((await (await ann('/projects')).json()).projects.length, 0);
  // bad ids
  assert.equal((await ann('/projects/..%2Fteam.json')).status, 404);
  assert.equal((await ann('/projects/AB')).status, 404);
});

// A stand-in for a Durable Object's storage and its hibernating WebSockets.
function fakeRoomCtx() {
  const kv = new Map(), sockets = [];
  return {
    sockets,
    acceptWebSocket(ws) { sockets.push(ws); },
    getWebSockets() { return sockets.filter((w) => w.readyState === 1); },
    storage: {
      async get(k) { return kv.has(k) ? structuredClone(kv.get(k)) : undefined; },
      async put(k, v) { if (typeof k === 'object') for (const [a, b] of Object.entries(k)) kv.set(a, structuredClone(b)); else kv.set(k, structuredClone(v)); },
      async delete(ks) { for (const k of [].concat(ks)) kv.delete(k); },
      async list({ prefix = '', start = '' } = {}) { return new Map([...kv.keys()].filter((k) => k.startsWith(prefix) && k >= start).sort().map((k) => [k, structuredClone(kv.get(k))])); },
      _kv: kv,
    },
  };
}
function fakeSocket() {
  return { sent: [], readyState: 1, att: null, send(x) { this.sent.push(JSON.parse(x)); }, serializeAttachment(a) { this.att = structuredClone(a); }, deserializeAttachment() { return this.att; }, close() { this.readyState = 3; },
    take(t) { const out = this.sent.filter((m) => !t || m.t === t); this.sent = this.sent.filter((m) => t && m.t !== t); return out; } };
}

await test('pictures: stored once by their SHA-256, checked, and read back; which are missing', async () => {
  const R2 = fakeR2(), env = { ...withAccess, PROJECTS: R2 };
  const ann = await as('ann@turley.co.uk', env);
  const bytes = new Uint8Array([137, 80, 78, 71, 1, 2, 3, 4]);
  const sha = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
  let r = await ann('/projects/assets/missing', { method: 'POST', body: JSON.stringify({ hashes: [sha, 'nonsense'] }), headers: { 'Content-Type': 'application/json' } });
  assert.deepEqual((await r.json()).missing, [sha]);
  // a picture under someone else's name is refused
  r = await ann('/projects/assets/' + 'a'.repeat(64), { method: 'PUT', body: bytes, headers: { 'Content-Type': 'image/png' } });
  assert.equal(r.status, 400);
  r = await ann('/projects/assets/' + sha, { method: 'PUT', body: bytes, headers: { 'Content-Type': 'image/png' } });
  assert.equal(r.status, 200);
  r = await ann('/projects/assets/missing', { method: 'POST', body: JSON.stringify({ hashes: [sha] }) });
  assert.deepEqual((await r.json()).missing, []);
  r = await ann('/projects/assets/' + sha);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('Content-Type'), 'image/png');
  assert.match(r.headers.get('Cache-Control'), /immutable/);
  assert.deepEqual(new Uint8Array(await r.arrayBuffer()), bytes);
  assert.equal((await ann('/projects/assets/' + 'b'.repeat(64))).status, 404);
  // the asset names aren't taken as a project id
  assert.equal((await ann('/projects/assets')).status, 404);
});

await test('live: the room is only for allto pages, signed in, for projects in the list; saves tell it', async () => {
  const R2 = fakeR2(), rooms = [];
  const ROOMS = { idFromName: (n) => n, get: (n) => ({ fetch: async (u, init = {}) => { rooms.push({ n, u: String(u), init, body: init.body ? JSON.parse(init.body) : null, email: new Headers(init.headers).get('X-Allto-Email') }); return new Response('room'); } }) };
  const env = { ...withAccess, PROJECTS: R2, ROOMS };
  const ann = await as('ann@turley.co.uk', env);
  const ws = { Upgrade: 'websocket', Origin: APP };
  assert.equal((await ann('/projects/proj-live01/live', { headers: ws })).status, 404); // not in the list
  let r = await ann('/projects/proj-live01', { method: 'PUT', body: await gz('{}'), headers: { 'If-None-Match': '*' } });
  const etag = (await r.json()).project.etag;
  assert.equal((await ann('/projects/proj-live01/live')).status, 426); // not a WebSocket
  assert.equal((await ann('/projects/proj-live01/live', { headers: { Upgrade: 'websocket', Origin: PAGES } })).status, 403); // another site
  assert.equal((await ann('/projects/proj-live01/live', { headers: ws })).status, 200);
  assert.equal(rooms[0].n, 'proj-live01');
  assert.equal(rooms[0].email, 'ann@turley.co.uk');
  assert.equal((await worker.fetch(new Request(APP + '/projects/proj-live01/live', { headers: { ...ws, 'Sec-Fetch-Site': 'same-origin' } }), env)).status, 401); // no sign-in
  assert.equal((await (await as('ann@turley.co.uk', { ...withAccess, PROJECTS: R2 }))('/projects/proj-live01/live', { headers: ws })).status, 501); // no rooms bound
  // a save says which live changes it has; the room hears of it, and a later save without one keeps it
  r = await ann('/projects/proj-live01', { method: 'PUT', body: await gz('{"a":1}'), headers: { 'If-Match': etag, 'X-Allto-Seq': '42' } });
  const p2 = (await r.json()).project;
  assert.equal(p2.seq, 42);
  const told = rooms.filter((x) => x.u === 'https://room/saved').pop();
  assert.deepEqual([told.body.seq, told.body.etag, told.body.by], [42, p2.etag, 'ann@turley.co.uk']);
  r = await ann('/projects/proj-live01', { method: 'PUT', body: await gz('{"a":2}'), headers: { 'If-Match': p2.etag } });
  assert.equal((await r.json()).project.seq, 42);
  r = await ann('/projects/proj-live01');
  assert.equal(JSON.parse(decodeURIComponent(r.headers.get('X-Allto-Meta'))).seq, 42);
});

await test('live room: who is here, changes put in order and passed on, catch-up, resends, saves, the saver', async () => {
  const ctx = fakeRoomCtx(), room = new ProjectRoom(ctx, {});
  const say = (w, m) => room.webSocketMessage(w, JSON.stringify(m));
  const a = fakeSocket(), b = fakeSocket();
  room.accept(a, 'ann@turley.co.uk', 'admin');
  await say(a, { t: 'ops', b: 1, ops: [{ p: ['x'], v: 1 }] });
  assert.equal(a.take('err').length, 1, 'hello comes first');
  await say(a, { t: 'hello', sid: 'page-ann-1', since: 0, p: { tab: 'landing' } });
  const wa = a.take('welcome')[0];
  assert.deepEqual([wa.head, wa.peers.length, wa.leader], [0, 0, wa.cid]);
  room.accept(b, 'bob@turley.co.uk', 'editor');
  await say(b, { t: 'hello', sid: 'page-bob-1', since: 0, p: { sel: 'b2' } });
  const wb = b.take('welcome')[0];
  assert.deepEqual([wb.peers.length, wb.peers[0].email, wb.peers[0].p.tab, wb.leader], [1, 'ann@turley.co.uk', 'landing', wa.cid], 'bob sees ann; ann, here first, is the saver');
  assert.equal(a.take('join')[0].peer.email, 'bob@turley.co.uk');
  // changes: ordered, confirmed to the sender, passed to the others
  await say(a, { t: 'ops', b: 1, ops: [{ p: ['siteTitle'], v: 'One' }] });
  await say(b, { t: 'ops', b: 1, ops: [{ p: ['siteTitle'], v: 'Two' }] });
  assert.deepEqual(a.take('ack'), [{ t: 'ack', b: 1, seq: 1 }]);
  assert.deepEqual(b.take('ack'), [{ t: 'ack', b: 1, seq: 2 }]);
  assert.deepEqual(a.take('ops').map((m) => [m.seq, m.sid, m.by, m.ops[0].v]), [[2, 'page-bob-1', 'bob@turley.co.uk', 'Two']]);
  assert.deepEqual(b.take('ops').map((m) => m.seq), [1]);
  // sent again after a reconnect: not applied twice, confirmed with its place
  await say(b, { t: 'ops', b: 1, ops: [{ p: ['siteTitle'], v: 'Two' }] });
  assert.deepEqual(b.take('ack'), [{ t: 'ack', b: 1, seq: 2 }]);
  assert.equal(a.take('ops').length, 0);
  // presence and pointers go to the others
  await say(b, { t: 'pres', p: { sel: 'b3', editing: 'b3' } });
  assert.deepEqual(a.take('pres')[0].p, { sel: 'b3', editing: 'b3' });
  await say(b, { t: 'cur', c: { k: 'b3', x: 0.5, y: 0.2 } });
  assert.equal(a.take('cur')[0].c.k, 'b3');
  // someone joining with an older copy gets the changes since it
  const c = fakeSocket(); room.accept(c, 'cat@turley.co.uk', 'editor');
  await say(c, { t: 'hello', sid: 'page-cat-1', since: 1 });
  assert.deepEqual(c.take('ops').map((m) => m.seq), [2]);
  // a save: everyone hears; once enough is saved, the oldest changes go and older copies must reload
  for (let i = 2; i <= 1200; i++) await say(a, { t: 'ops', b: i, ops: [{ p: ['n'], v: i }] });
  assert.equal(ctx.storage._kv.size, 1 + 1201);
  await room.fetch(new Request('https://room/saved', { method: 'POST', body: JSON.stringify({ seq: 1100, etag: 'e9', by: 'ann@turley.co.uk' }) }));
  assert.equal(b.take('saved')[0].etag, 'e9');
  assert.equal(ctx.storage._kv.size, 1 + 500, 'keeps the last 500');
  const d = fakeSocket(); room.accept(d, 'dan@turley.co.uk', 'editor');
  await say(d, { t: 'hello', sid: 'page-dan-1', since: 3 });
  assert.equal(d.take('reload').length, 1);
  // the saver leaves: the next one here longest takes over
  a.readyState = 3; await room.webSocketClose(a);
  const left = b.take('leave')[0];
  assert.deepEqual([left.cid, left.leader], [wa.cid, wb.cid !== undefined ? b.att.cid : null]);
  // messages too big are refused
  await say(b, { t: 'ops', b: 2, ops: [{ p: ['big'], v: 'x'.repeat(210 * 1024) }] });
  assert.match(b.take('err')[0].error, /too big/);
});

await test('team projects: ALLTO_ADMINS are admins from the start, so nobody can claim', async () => {
  const env = { ...withAccess, PROJECTS: fakeR2(), ALLTO_ADMINS: 'Boss@Turley.co.uk' };
  const boss = await as('boss@turley.co.uk', env);
  const j = await (await boss('/projects')).json();
  assert.deepEqual([j.me.role, j.canClaim], ['admin', false]);
});

await test('team library: save, list, open, only the saver or an admin replaces or removes', async () => {
  const env = { ...withAccess, PROJECTS: fakeR2(), ALLTO_ADMINS: 'boss@turley.co.uk' };
  const ann = await as('ann@turley.co.uk', env), bob = await as('bob@turley.co.uk', env), boss = await as('boss@turley.co.uk', env);
  const put = (f, id, body) => f('/projects/library/' + id, { method: 'PUT', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
  assert.equal((await put(ann, 'sec-abc123', { name: 'FAQ block', kind: 'block', data: { type: 'faq', heading: 'Q' } })).status, 200);
  assert.equal((await put(ann, 'sec-abc123', { name: 'no data' })).status, 400);
  let j = await (await bob('/projects/library')).json();
  assert.deepEqual(j.items.map((x) => [x.id, x.name, x.kind, x.type, x.by]), [['sec-abc123', 'FAQ block', 'block', 'faq', 'ann@turley.co.uk']]);
  j = await (await bob('/projects/library/sec-abc123')).json();
  assert.equal(j.data.heading, 'Q');
  assert.equal((await put(bob, 'sec-abc123', { name: 'mine now', kind: 'block', data: { type: 'faq' } })).status, 403);
  assert.equal((await bob('/projects/library/sec-abc123', { method: 'DELETE' })).status, 403);
  assert.equal((await boss('/projects/library/sec-abc123', { method: 'DELETE' })).status, 200);
  assert.equal((await bob('/projects/library/sec-abc123')).status, 404);
  assert.equal((await bob('/projects/library/BAD_id')).status, 404);
});

await test('publishing: not switched on, admins only, project, upload, deploy, domains', async () => {
  const { pagesHash } = await import('./src/publish.js');
  // wrangler's hash: BLAKE3 of the base64 text and the extension, 32 hex characters
  assert.equal(pagesHash('aGVsbG8=', 'index.html'), 'a2b82584e50075886b08927390f2f573');
  const base = { ...withAccess, PROJECTS: fakeR2(), ALLTO_ADMINS: 'boss@turley.co.uk' };
  let boss = await as('boss@turley.co.uk', base);
  assert.equal((await (await boss('/projects/publish')).json()).ready, false);
  assert.equal((await boss('/projects/publish/riverside/project', { method: 'POST' })).status, 503);

  const env = { ...base, CF_PAGES_TOKEN: 'cf-test', CF_ACCOUNT_ID: 'acc1' };
  boss = await as('boss@turley.co.uk', env); const bob = await as('bob@turley.co.uk', env);
  let deployedRedirects = false; const branches = [], workers = [], patches = [];
  const calls = [], stored = new Set(['already']), projects = {}, domains = {};
  const realFetch = globalThis.fetch;
  const ok = (result) => new Response(JSON.stringify({ success: true, result }), { headers: { 'Content-Type': 'application/json' } });
  globalThis.fetch = async (u, init = {}) => {
    const url = String(u);
    if (!url.startsWith('https://api.cloudflare.com/client/v4')) return realFetch(u, init);
    const p = url.slice('https://api.cloudflare.com/client/v4'.length), auth = (init.headers || {}).Authorization;
    calls.push((init.method || 'GET') + ' ' + p);
    let mm;
    if ((mm = p.match(/^\/accounts\/acc1\/pages\/projects\/([^/]+)$/)) && init.method === 'PATCH') { patches.push(JSON.parse(init.body)); return ok(projects[mm[1]]); }
    if ((mm = p.match(/^\/accounts\/acc1\/pages\/projects\/([^/]+)$/)) && (init.method || 'GET') === 'GET')
      return projects[mm[1]] ? ok(projects[mm[1]]) : new Response(JSON.stringify({ success: false, errors: [{ code: 8000007, message: 'Project not found' }] }), { status: 404 });
    if (p === '/accounts/acc1/pages/projects' && init.method === 'POST') { const b = JSON.parse(init.body); assert.equal(auth, 'Bearer cf-test'); projects[b.name] = { name: b.name, subdomain: b.name + '.pages.dev' }; return ok(projects[b.name]); }
    if (p.endsWith('/upload-token')) return ok({ jwt: 'jwt-1' });
    if (p === '/pages/assets/check-missing') { assert.equal(auth, 'Bearer jwt-1'); return ok(JSON.parse(init.body).hashes.filter((x) => !stored.has(x))); }
    if (p === '/pages/assets/upload') { JSON.parse(init.body).forEach((x) => { assert.equal(x.base64, true); stored.add(x.key); }); return ok({}); }
    if (p === '/pages/assets/upsert-hashes') return ok(true);
    if (p === '/accounts/acc1/rum/site_info' && init.method === 'POST') { assert.equal(JSON.parse(init.body).host, 'allto-riverside.pages.dev'); return ok({ site_tag: 'tag1', site_token: 'tok1' }); }
    if (p === '/graphql') {
      const b = JSON.parse(init.body); assert.equal(b.variables.s, 'tag1'); assert.equal(b.variables.a, 'acc1'); assert.ok(b.query.includes('rumPageloadEventsAdaptiveGroups'));
      const row = (n, v, d) => ({ count: n, sum: { visits: v }, dimensions: d });
      return new Response(JSON.stringify({ data: { viewer: { accounts: [{ total: [row(12, 5)], days: [row(12, 5, { date: '2026-12-01' })], pages: [row(8, 4, { requestPath: '/' }), row(4, 1, { requestPath: '/faq/' })], refs: [], countries: [row(12, 5, { countryName: 'GB' })], devices: [] }] } } }), { headers: { 'Content-Type': 'application/json' } });
    }
    if ((mm = p.match(/\/projects\/([^/]+)\/deployments$/))) { const man = JSON.parse(init.body.get('manifest'));
      if (init.body.get('_redirects')) { assert.equal(await init.body.get('_redirects').text(), '/old /faq/ 301'); assert.ok(!man['/_redirects']); deployedRedirects = true; } branches.push(init.body.get('branch')); if (init.body.get('_worker.js')) workers.push(await init.body.get('_worker.js').text()); assert.ok(!man['/_worker.js']); Object.values(man).forEach((hh) => assert.ok(stored.has(hh))); return ok({ id: 'dep1', url: 'https://abc.' + mm[1] + '.pages.dev', manifest: man }); }
    if ((mm = p.match(/\/projects\/([^/]+)\/domains$/))) {
      if (init.method === 'POST') { (domains[mm[1]] = domains[mm[1]] || []).push({ name: JSON.parse(init.body).name, status: 'pending' }); return ok({}); }
      return ok(domains[mm[1]] || []);
    }
    if ((mm = p.match(/\/projects\/([^/]+)\/domains\/([^/]+)$/)) && init.method === 'DELETE') { domains[mm[1]] = (domains[mm[1]] || []).filter((d) => d.name !== mm[2]); return ok({}); }
    return new Response(JSON.stringify({ success: false, errors: [{ message: 'unexpected ' + p }] }), { status: 400 });
  };
  try {
    const post = (f, path, body) => f(path, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
    const b64 = (t) => Buffer.from(t).toString('base64');
    const files = [{ path: 'index.html', type: 'text/html', b64: b64('<h1>Hi</h1>') }, { path: 'faq/index.html', type: 'text/html', b64: b64('<h1>FAQ</h1>') }];
    assert.equal((await post(bob, '/projects/publish/riverside', { name: 'Riverside', files })).status, 403);
    assert.equal((await post(boss, '/projects/publish/riverside', { files: [{ path: '../x', type: 'text/html', b64: '' }] })).status, 400);
    assert.equal((await post(boss, '/projects/publish/riverside', { files: [{ path: 'a.exe', type: 'application/x-msdownload', b64: '' }] })).status, 400);
    assert.equal((await post(boss, '/projects/publish/riverside', { files: [files[1]] })).status, 400);
    let r = await post(boss, '/projects/publish/riverside/project', {}); let j = await r.json();
    assert.equal(j.project.subdomain, 'allto-riverside.pages.dev');
    assert.deepEqual(j.analytics, { tag: 'tag1', token: 'tok1', host: 'allto-riverside.pages.dev' });
    j = await (await post(boss, '/projects/publish/riverside/project', {})).json();
    assert.equal(calls.filter((c) => c.includes('rum/site_info')).length, 1, 'the analytics site is made once');
    r = await post(boss, '/projects/publish/riverside', { name: 'Riverside', files: files.concat([{ path: '_redirects', type: 'text/plain', b64: b64('/old /faq/ 301') }, { path: 'sitemap.xml', type: 'application/xml', b64: b64('<urlset/>') }]) }); j = await r.json();
    assert.ok(deployedRedirects);
    assert.equal(r.status, 200, JSON.stringify(j));
    assert.equal(j.url, 'https://allto-riverside.pages.dev');
    assert.equal(j.record.by, 'boss@turley.co.uk');
    r = await post(boss, '/projects/publish/riverside/domain', { name: 'https://Consult.Example.co.uk/' }); j = await r.json();
    assert.deepEqual(j.cname, { name: 'consult.example.co.uk', target: 'allto-riverside.pages.dev' });
    assert.equal((await post(boss, '/projects/publish/riverside/domain', { name: 'not a domain' })).status, 400);
    j = await (await bob('/projects/publish/riverside')).json();
    assert.deepEqual([j.ready, j.canPublish, j.project.subdomain, j.domains[0].status, j.record.name], [true, false, 'allto-riverside.pages.dev', 'pending', 'Riverside']);
    j = await (await bob('/projects/publish')).json();
    assert.deepEqual(j.sites.map((x) => x.site), ['riverside']);
    assert.equal((await boss('/projects/publish/riverside/domain/consult.example.co.uk', { method: 'DELETE' })).status, 200);
    j = await (await bob('/projects/publish/riverside/stats?days=7')).json();
    assert.deepEqual([j.days, j.views, j.visits, j.pages[1].requestPath, j.byDay[0].date, j.countries[0].countryName], [7, 12, 5, '/faq/', '2026-12-01', 'GB']);
    assert.equal((await bob('/projects/publish/other/stats')).status, 404);
    // the token never comes back in an answer
    assert.ok(!JSON.stringify(j).includes('cf-test'));
    assert.deepEqual(branches, ['main']);

    // a preview for the client, with the comments store bound and the little script deployed with it
    const wjs = { path: '_worker.js', type: 'application/javascript', b64: b64('export default { fetch() {} }') };
    assert.equal((await post(bob, '/projects/publish/riverside/preview', { files })).status, 403);
    j = await (await post(boss, '/projects/publish/riverside/preview', { name: 'Riverside', files: files.concat([wjs]) })).json();
    assert.equal(j.url, 'https://preview.allto-riverside.pages.dev');
    assert.deepEqual(branches, ['main', 'preview']);
    assert.equal(workers[0], 'export default { fetch() {} }');
    assert.deepEqual(patches[0].deployment_configs.preview.r2_buckets.COMMENTS, { name: 'allto-projects' });
    // comments left there: anyone on the team reads and resolves them
    await env.PROJECTS.put('comments/riverside/1764930000000-abcd.json', JSON.stringify({ at: '2026-12-05T10:00:00Z', name: 'Client', text: 'Bigger map please', page: '/', block: 'ld-lb1' }));
    j = await (await bob('/projects/publish/riverside/comments')).json();
    assert.deepEqual(j.comments.map((c) => [c.id, c.text]), [['1764930000000-abcd', 'Bigger map please']]);
    assert.equal((await bob('/projects/publish/riverside/comments/..%2Fpub%2Friverside', { method: 'DELETE' })).status, 404);
    assert.equal((await bob('/projects/publish/riverside/comments/1764930000000-abcd', { method: 'DELETE' })).status, 200);
    assert.equal((await (await bob('/projects/publish/riverside/comments')).json()).comments.length, 0);

    // publish later: kept until it's due, then the cron publishes it
    const { runSchedules } = await import('./src/publish.js');
    assert.equal((await post(boss, '/projects/publish/riverside/schedule', { at: new Date(Date.now() + 1000).toISOString(), files })).status, 400);
    assert.equal((await post(bob, '/projects/publish/riverside/schedule', { at: new Date(Date.now() + 3600e3).toISOString(), files })).status, 403);
    const at = new Date(Date.now() + 3600e3).toISOString();
    j = await (await post(boss, '/projects/publish/riverside/schedule', { at, name: 'Riverside v2', files })).json();
    assert.equal(j.schedule.at, at);
    j = await (await bob('/projects/publish/riverside')).json();
    assert.deepEqual([j.schedule.at, j.schedule.by], [at, 'boss@turley.co.uk']);
    assert.deepEqual(await runSchedules(env), [], 'not due yet');
    const done = await runSchedules(env, Date.now() + 3601e3);
    assert.deepEqual(done, [{ site: 'riverside', ok: true }]);
    assert.deepEqual(branches, ['main', 'preview', 'main']);
    j = await (await bob('/projects/publish/riverside')).json();
    assert.deepEqual([j.schedule, j.record.name, j.record.scheduled], [null, 'Riverside v2', at]);
    // cancelled
    await post(boss, '/projects/publish/riverside/schedule', { at, files });
    assert.equal((await boss('/projects/publish/riverside/schedule', { method: 'DELETE' })).status, 200);
    assert.equal((await (await bob('/projects/publish/riverside')).json()).schedule, null);

    // Webhooks: saved on the project as encrypted variables, never in storage; old ones removed from production
    const HOOK = 'https://prod-01.uksouth.logic.azure.com/workflows/abc/triggers/manual/paths/invoke?api-version=2016-06-01&sig=SECRETSIG';
    assert.equal((await post(boss, '/projects/publish/riverside', { name: 'R', files, hooks: { 'not-an-id': HOOK } })).status, 400);
    assert.equal((await post(boss, '/projects/publish/riverside', { name: 'R', files, hooks: { abcdef012345: 'http://plain.example/x' } })).status, 400);
    projects['allto-riverside'].deployment_configs = { production: { env_vars: { HOOK_0123456789AB: { type: 'secret_text' }, OTHER: { type: 'plain_text', value: 'x' } } } };
    patches.length = 0;
    j = await (await post(boss, '/projects/publish/riverside', { name: 'R', files, hooks: { abcdef012345: HOOK } })).json();
    assert.equal(j.hooks, 1);
    const hp = patches.find((x) => x.deployment_configs && x.deployment_configs.production && x.deployment_configs.production.env_vars);
    assert.deepEqual(hp.deployment_configs.production.env_vars, { HOOK_ABCDEF012345: { type: 'secret_text', value: HOOK }, HOOK_0123456789AB: null });
    assert.deepEqual(hp.deployment_configs.preview.env_vars, { HOOK_ABCDEF012345: { type: 'secret_text', value: HOOK } });
    assert.ok(calls.indexOf('PATCH /accounts/acc1/pages/projects/allto-riverside') < calls.lastIndexOf('POST /accounts/acc1/pages/projects/allto-riverside/deployments'), 'saved before the deploy');
    // scheduled: the webhooks go on the project straight away; storage keeps only the files
    patches.length = 0;
    await post(boss, '/projects/publish/riverside/schedule', { at: new Date(Date.now() + 3600e3).toISOString(), files, hooks: { abcdef012345: HOOK } });
    assert.ok(patches.some((x) => JSON.stringify(x).includes('SECRETSIG')));
    for (const [k, e] of env.PROJECTS._m) assert.ok(!(k + new TextDecoder().decode(e.bytes)).includes('SECRETSIG'), 'the webhook isn’t kept in storage: ' + k);
    assert.ok(env.PROJECTS._m.has('pubsched/riverside.json') && env.PROJECTS._m.has('pub/riverside.json'));
    await boss('/projects/publish/riverside/schedule', { method: 'DELETE' });
  } finally { globalThis.fetch = realFetch; }
});

await test('dns: admins only, only allowed domains, records checked, security switches, changes logged', async () => {
  const { cleanRecord } = await import('./src/dns.js');
  // records are checked and made whole before they reach Cloudflare
  assert.deepEqual(cleanRecord({ type: 'cname', name: 'www', content: 'allto-riverside.pages.dev.', proxied: true }, 'riverside.co.uk').rec,
    { type: 'CNAME', name: 'www.riverside.co.uk', ttl: 1, content: 'allto-riverside.pages.dev', proxied: true });
  assert.equal(cleanRecord({ type: 'TXT', name: '@', content: 'v=spf1 -all' }, 'riverside.co.uk').rec.name, 'riverside.co.uk');
  assert.match(cleanRecord({ type: 'MX', name: '@', content: 'smtp.google.com' }, 'x.co.uk').error, /priority/);
  assert.equal(cleanRecord({ type: 'MX', name: '@', content: 'smtp.google.com', priority: 1 }, 'x.co.uk').rec.priority, 1);
  assert.match(cleanRecord({ type: 'A', name: '@', content: 'not-an-ip' }, 'x.co.uk').error, /IPv4/);
  assert.match(cleanRecord({ type: 'NS', name: '@', content: 'ns1.evil.com' }, 'x.co.uk').error, /A, AAAA/);
  assert.match(cleanRecord({ type: 'A', name: 'bad name!', content: '192.0.2.1' }, 'x.co.uk').error, /name/);
  assert.deepEqual(cleanRecord({ type: 'MX', name: '@', content: '.', priority: 0 }, 'x.co.uk').rec, { type: 'MX', name: 'x.co.uk', ttl: 1, content: '.', priority: 0 }, 'null MX: this domain takes no email');
  assert.deepEqual(cleanRecord({ type: 'CAA', name: '@', content: '0 issue "letsencrypt.org"' }, 'x.co.uk').rec.data, { flags: 0, tag: 'issue', value: 'letsencrypt.org' });
  // DKIM: the selector name keeps its underscore, and a key copied as quoted chunks is joined
  const dk = cleanRecord({ type: 'TXT', name: 'google._domainkey', content: '"v=DKIM1; k=rsa; p=MIIBIjAN" "BgkqhkiG9w0BAQEF"' }, 'x.co.uk').rec;
  assert.deepEqual([dk.name, dk.content], ['google._domainkey.x.co.uk', 'v=DKIM1; k=rsa; p=MIIBIjANBgkqhkiG9w0BAQEF']);
  assert.match(cleanRecord({ type: 'TXT', name: 's1._domainkey', content: 'v=DKIM1; k=rsa;' }, 'x.co.uk').error, /no key/);
  assert.equal(cleanRecord({ type: 'TXT', name: '*._domainkey', content: 'v=DKIM1; p=' }, 'x.co.uk').rec.name, '*._domainkey.x.co.uk');

  const base = { ...withAccess, PROJECTS: fakeR2(), ALLTO_ADMINS: 'boss@turley.co.uk' };
  let boss = await as('boss@turley.co.uk', base);
  assert.equal((await (await boss('/projects/dns')).json()).ready, false);
  const Z1 = 'a'.repeat(32), Z2 = 'b'.repeat(32), Z3 = 'c'.repeat(32), R1 = 'd'.repeat(32);
  const env = { ...base, CF_PAGES_TOKEN: 'cf-test', CF_ACCOUNT_ID: 'acc1', DNS_ZONES: 'riverside.co.uk, other.co.uk' };
  boss = await as('boss@turley.co.uk', env); const bob = await as('bob@turley.co.uk', env);
  const recs = { [Z1]: [{ id: R1, type: 'A', name: 'riverside.co.uk', content: '192.0.2.10', ttl: 1, proxied: false }] };
  const settings = { dnssec: 'disabled', https: 'off', tls: '1.0' };
  const sent = []; let denyDns = false;
  const realFetch = globalThis.fetch;
  const ok = (result) => new Response(JSON.stringify({ success: true, result }), { headers: { 'Content-Type': 'application/json' } });
  globalThis.fetch = async (u, init = {}) => {
    const url = String(u);
    if (!url.startsWith('https://api.cloudflare.com/client/v4')) return realFetch(u, init);
    const p = url.slice('https://api.cloudflare.com/client/v4'.length), m = init.method || 'GET';
    assert.equal((init.headers || {}).Authorization, 'Bearer cf-test');
    if (p.startsWith('/zones?')) { assert.match(p, /account\.id=acc1/); return ok([
      { id: Z1, name: 'riverside.co.uk', status: 'active', name_servers: ['ada.ns.cloudflare.com'], account: { id: 'acc1' } },
      { id: Z2, name: 'turley.co.uk', status: 'active', account: { id: 'acc1' } },          // not in DNS_ZONES
      { id: Z3, name: 'other.co.uk', status: 'pending', account: { id: 'someone-else' } }]); } // not this account
    let mm;
    if (denyDns && p.includes('/dns_records')) return new Response(JSON.stringify({ success: false, errors: [{ code: 10000, message: 'Authentication error' }] }), { status: 403 });
    if ((mm = p.match(/^\/zones\/(\w+)\/dns_records(?:\?.*)?$/))) {
      if (m === 'GET') return ok(recs[mm[1]] || []);
      const b = JSON.parse(init.body); sent.push(b); const r = { id: 'e'.repeat(32), ...b }; (recs[mm[1]] = recs[mm[1]] || []).push(r); return ok(r);
    }
    if ((mm = p.match(/^\/zones\/(\w+)\/dns_records\/(\w+)$/))) {
      const list = recs[mm[1]] || [], i = list.findIndex((r) => r.id === mm[2]);
      if (m === 'GET') return ok(list[i]);
      if (m === 'PATCH') { Object.assign(list[i], JSON.parse(init.body)); return ok(list[i]); }
      if (m === 'DELETE') { list.splice(i, 1); return ok({ id: mm[2] }); }
    }
    if (p === `/zones/${Z1}/dnssec`) { if (m === 'PATCH') settings.dnssec = 'pending'; return ok({ status: settings.dnssec, ds: settings.dnssec === 'pending' ? 'riverside.co.uk. 3600 IN DS 2371 13 2 ABC' : '' }); }
    if (p === `/zones/${Z1}/settings/always_use_https`) { if (m === 'PATCH') settings.https = JSON.parse(init.body).value; return ok({ value: settings.https }); }
    if (p === `/zones/${Z1}/settings/min_tls_version`) {
      if (m === 'PATCH') settings.tls = JSON.parse(init.body).value;
      return settings.tlsDenied ? new Response(JSON.stringify({ success: false, errors: [{ code: 9109, message: 'Unauthorized' }] }), { status: 403 }) : ok({ value: settings.tls });
    }
    throw new Error('unexpected Cloudflare call ' + m + ' ' + p);
  };
  try {
    const post = (f, path, body, method = 'POST') => f(path, { method, body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
    // editors can't see or touch DNS
    assert.equal((await bob('/projects/dns')).status, 403);
    assert.equal((await post(bob, `/projects/dns/${Z1}/records`, { type: 'A', name: '@', content: '192.0.2.1' })).status, 403);
    // only the allowed domains in this account
    let j = await (await boss('/projects/dns')).json();
    assert.deepEqual(j.zones.map((z) => z.name), ['riverside.co.uk']);
    assert.equal((await boss(`/projects/dns/${Z2}/records`)).status, 404);
    assert.equal((await boss(`/projects/dns/${Z3}/records`)).status, 404);
    assert.equal((await boss('/projects/dns/not-a-zone/records')).status, 404);
    // records
    j = await (await boss(`/projects/dns/${Z1}/records`)).json();
    assert.deepEqual(j.records.map((r) => r.content), ['192.0.2.10']);
    assert.equal((await post(boss, `/projects/dns/${Z1}/records`, { type: 'MX', name: '@', content: 'smtp.google.com' })).status, 400);
    assert.equal(sent.length, 0, 'a bad record never reaches Cloudflare');
    j = await (await post(boss, `/projects/dns/${Z1}/records`, { type: 'CNAME', name: 'www', content: 'allto-riverside.pages.dev', proxied: true })).json();
    assert.deepEqual([j.record.name, j.record.proxied], ['www.riverside.co.uk', true]);
    j = await (await post(boss, `/projects/dns/${Z1}/records/${R1}`, { type: 'A', name: '@', content: '192.0.2.20' }, 'PATCH')).json();
    assert.equal(j.record.content, '192.0.2.20');
    assert.equal((await boss(`/projects/dns/${Z1}/records/${R1}`, { method: 'DELETE' })).status, 200);
    assert.deepEqual(recs[Z1].map((r) => r.type), ['CNAME']);
    // security: read, switch on
    j = await (await boss(`/projects/dns/${Z1}/security`)).json();
    assert.deepEqual([j.dnssec.status, j.alwaysHttps.on, j.minTls.ok], ['disabled', false, false]);
    for (const what of ['dnssec', 'https', 'tls']) assert.equal((await post(boss, `/projects/dns/${Z1}/security`, { what })).status, 200);
    assert.equal((await post(boss, `/projects/dns/${Z1}/security`, { what: 'nameservers' })).status, 400);
    j = await (await boss(`/projects/dns/${Z1}/security`)).json();
    assert.deepEqual([j.dnssec.status, j.alwaysHttps.on, j.minTls.value, j.minTls.ok], ['pending', true, '1.2', true]);
    assert.match(j.dnssec.ds, /IN DS/);
    // one setting the token can't read doesn't hide the others
    settings.tlsDenied = true;
    j = await (await boss(`/projects/dns/${Z1}/security`)).json();
    assert.match(j.minTls.error, /Zone Settings → Edit/); assert.equal(j.alwaysHttps.on, true);
    settings.tlsDenied = false;
    // a token without DNS permission: a plain message naming what to add, never the token
    denyDns = true;
    const r = await boss(`/projects/dns/${Z1}/records`); const txt = await r.text();
    assert.equal(r.status, 403); assert.match(txt, /DNS → Edit/); assert.ok(!txt.includes('cf-test'));
    denyDns = false;
    // the log: who changed what, newest first
    j = await (await boss(`/projects/dns/${Z1}/log`)).json();
    assert.deepEqual(j.log.map((x) => x.action).sort(), ['add', 'change', 'remove', 'security', 'security', 'security']);
    assert.ok(j.log.every((x) => x.by === 'boss@turley.co.uk'));
    assert.equal(j.log.find((x) => x.action === 'remove').before.content, '192.0.2.20');
    assert.equal((await bob(`/projects/dns/${Z1}/log`)).status, 403);
  } finally { globalThis.fetch = realFetch; }
});

await test('live room: shout-outs fade or wait until seen, and only their writer removes them', async () => {
  const ctx = fakeRoomCtx(), room = new ProjectRoom(ctx, {});
  const say = (w, m) => room.webSocketMessage(w, JSON.stringify(m));
  const a = fakeSocket(), b = fakeSocket();
  room.accept(a, 'ann@turley.co.uk', 'admin'); await say(a, { t: 'hello', sid: 'page-ann-1', since: 0 });
  room.accept(b, 'bob@turley.co.uk', 'editor'); await say(b, { t: 'hello', sid: 'page-bob-1', since: 0 });
  a.take(); b.take();
  const at = { v: 'pv', k: 'ld-b1', x: 0.5, y: 0.2, pg: 'home' };
  await say(a, { t: 'shout', s: { text: '  Look here  ', mode: 'fade', secs: 999, at } });
  const fa = a.take('shout')[0].s, fb = b.take('shout')[0].s;
  assert.deepEqual([fa.id, fa.text, fa.mode, fa.secs, fa.by, fa.at.k], [fb.id, 'Look here', 'fade', 120, 'ann@turley.co.uk', 'ld-b1'], 'to both, tidied, capped');
  assert.equal([...ctx.storage._kv.keys()].filter((k) => k.startsWith('shout:')).length, 0, 'a fading one is not kept');
  await say(a, { t: 'shout', s: { text: 'x'.repeat(400), mode: 'seen', at } });
  const s1 = b.take('shout')[0].s; a.take();
  assert.equal(s1.text.length, 280);
  assert.equal(a.take('err').length, 0);
  await say(a, { t: 'shout', s: { text: '', at } }); assert.equal(a.take('err').length, 1, 'nothing to say');
  await say(a, { t: 'shout', s: { text: 'hi' } }); assert.equal(a.take('err').length, 1, 'nowhere to pin it');
  // someone joining later gets it; seeing it is recorded and told to everyone
  const c = fakeSocket(); room.accept(c, 'cat@turley.co.uk', 'editor'); await say(c, { t: 'hello', sid: 'page-cat-1', since: 0 });
  assert.deepEqual(c.take('welcome')[0].shouts.map((x) => x.id), [s1.id]);
  await say(b, { t: 'seen', id: s1.id }); await say(b, { t: 'seen', id: s1.id });
  assert.deepEqual(a.take('seen').map((m) => m.by), ['bob@turley.co.uk', 'bob@turley.co.uk']);
  assert.deepEqual((await ctx.storage.get('shout:' + s1.id)).seen, ['bob@turley.co.uk'], 'once each');
  // a reply: kept, told to everyone, and new again for everyone
  await say(b, { t: 'reply', id: s1.id, text: ' On it ' }); await say(b, { t: 'reply', id: s1.id, stamp: 'up' }); await say(b, { t: 'reply', id: s1.id, stamp: 'nope' });
  assert.equal(b.take('err').length, 1, 'not a stamp, no words');
  const rs = a.take('reply');
  assert.deepEqual(rs.map((m) => [m.r.text, m.r.stamp, m.r.by, m.seen]), [['On it', '', 'bob@turley.co.uk', []], ['', 'up', 'bob@turley.co.uk', []]]);
  assert.equal((await ctx.storage.get('shout:' + s1.id)).replies.length, 2);
  await say(c, { t: 'seen', id: s1.id }); c.take();
  // a stamp as the shout-out itself
  await say(a, { t: 'shout', s: { stamp: 'heart', text: 'ignored', mode: 'fade', at } });
  const st = b.take('shout')[0].s; a.take();
  assert.deepEqual([st.stamp, st.text], ['heart', '']);
  // bob can't remove ann's; ann can
  await say(b, { t: 'unshout', id: s1.id }); assert.equal(b.take('err').length, 1);
  assert.ok(await ctx.storage.get('shout:' + s1.id));
  await say(a, { t: 'unshout', id: s1.id });
  assert.equal(c.take('unshout')[0].id, s1.id);
  assert.equal(await ctx.storage.get('shout:' + s1.id), undefined);
  // old ones go
  await ctx.storage.put('shout:old', { id: 'old', ts: Date.now() - 8 * 864e5, text: 'x', seen: [] });
  const d = fakeSocket(); room.accept(d, 'dan@turley.co.uk', 'editor'); await say(d, { t: 'hello', sid: 'page-dan-1', since: 0 });
  assert.deepEqual(d.take('welcome')[0].shouts, []);
  assert.equal(await ctx.storage.get('shout:old'), undefined);
});

console.log(results.join('\n'));
