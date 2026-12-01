import { accessToken, canConnect } from './landstack-auth.js';

/**
 * Landstack for Ultrahand: planning history, policy, constraints, connectivity, people, market, energy,
 * biodiversity baseline and ownership for a red line, read from Landstack's MCP server.
 *
 * POST /landstack  { wkt }                      a red line in British National Grid (EPSG:27700)
 *                  { application_number, district? } or { title_number }   a site Landstack already knows
 *  -> { ok, at, site, sections: { planning, policy, constraints, movement, people, market, energy, nature, ownership }, errors }
 *
 * Settings: LANDSTACK_MCP_URL (var). Sign-in: the shared connection an admin makes through /landstack/connect
 * (src/landstack-auth.js, kept in the LANDSTACK_KV store). A static key (LANDSTACK_KEY secret, sent as
 * "Authorization: Bearer …" or in LANDSTACK_AUTH_HEADER) is used instead when set, for servers that issue keys.
 *
 * Landstack's data is licensed to the account: this route only serves signed-in Turley staff (the Worker's
 * Access check runs first), answers are cached for a day so repeat looks don't cost more calls, and nothing
 * here is written into exports.
 */

const PROTOCOL = '2025-06-18';
const DAY = 86400;

/** A small client for an MCP server over Streamable HTTP: initialise once, then call tools. */
export class Mcp {
  constructor(url, key, header = 'Authorization') {
    this.url = url;
    this.auth = header.toLowerCase() === 'authorization' ? { Authorization: `Bearer ${key}` } : { [header]: key };
    this.sid = null;
    this.n = 0;
    this.ready = null;
  }
  async rpc(method, params, notify = false) {
    const body = notify ? { jsonrpc: '2.0', method, params } : { jsonrpc: '2.0', id: ++this.n, method, params };
    const headers = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': PROTOCOL, ...this.auth };
    if (this.sid) headers['Mcp-Session-Id'] = this.sid;
    let r;
    try {
      r = await fetch(this.url, { method: 'POST', headers, body: JSON.stringify(body) });
    } catch (e) {
      throw new Error(`Couldn’t reach Landstack (${e.message || e})`);
    }
    const sid = r.headers.get('mcp-session-id');
    if (sid) this.sid = sid;
    if (r.status === 401 || r.status === 403) {
      // How the server wants to be signed in to helps tell a wrong key from the wrong kind of key (an OAuth sign-in).
      const how = r.headers.get('www-authenticate');
      throw Object.assign(new Error(`Landstack didn’t accept the sign-in.${how ? ` Landstack asks for: ${how.slice(0, 200)}` : ''}`), { unauthorised: true });
    }
    if (notify) return null;
    if (!r.ok) throw new Error(`Landstack answered ${r.status}`);
    const type = r.headers.get('content-type') || '';
    let msg = null;
    if (type.includes('text/event-stream')) {
      // One or more events; the answer is the message with our id.
      for (const ev of (await r.text()).split(/\r?\n\r?\n/)) {
        const data = ev.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trimStart()).join('\n');
        if (!data) continue;
        try {
          const m = JSON.parse(data);
          if (m && m.id === body.id) msg = m;
        } catch { /* keep-alive or partial event */ }
      }
    } else msg = await r.json().catch(() => null);
    if (!msg) throw new Error('Landstack sent an answer allto couldn’t read');
    if (msg.error) throw new Error(`Landstack: ${msg.error.message || 'error'}`);
    return msg.result;
  }
  init() {
    this.ready ??= (async () => {
      await this.rpc('initialize', { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: 'allto-ultrahand', version: '1.0' } });
      await this.rpc('notifications/initialized', {}, true);
    })();
    return this.ready;
  }
  async tool(name, args) {
    await this.init();
    const res = await this.rpc('tools/call', { name, arguments: args });
    const text = (res?.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('');
    if (res?.isError) throw new Error(text || `${name} failed`);
    if (res?.structuredContent && typeof res.structuredContent === 'object') return res.structuredContent;
    try {
      return JSON.parse(text);
    } catch {
      return { summary: text };
    }
  }
}

// ------------------------------------------------------------------ what Ultrahand asked for

const BNG = /^-?\d+(\.\d+)?$/;
/** The site reference to pass on: a checked BNG polygon, or a Landstack reference. Null if it isn't one. */
export function siteRef(body) {
  if (!body || typeof body !== 'object') return null;
  if (typeof body.wkt === 'string') {
    const wkt = body.wkt.trim();
    if (wkt.length > 200_000 || !/^(MULTI)?POLYGON\s*\(/i.test(wkt)) return null;
    const nums = wkt.replace(/^(MULTI)?POLYGON/i, '').replace(/[(),]/g, ' ').trim().split(/\s+/);
    if (nums.length < 8 || nums.length % 2 || !nums.every((v) => BNG.test(v))) return null;
    // British National Grid covers roughly 0–700 km east, 0–1,300 km north.
    for (let i = 0; i < nums.length; i += 2) if (+nums[i] < -1e4 || +nums[i] > 8e5 || +nums[i + 1] < -1e4 || +nums[i + 1] > 1.35e6) return null;
    // Latitude and longitude by mistake: every number would be under 1,000.
    if (nums.every((v) => Math.abs(+v) < 1000)) return null;
    return { wkt };
  }
  const clean = (s) => String(s).trim().slice(0, 60);
  if (body.application_number) return { application_number: clean(body.application_number), ...(body.district ? { district: clean(body.district) } : {}) };
  if (body.title_number) return { title_number: clean(body.title_number).toUpperCase() };
  return null;
}

// ------------------------------------------------------------------ the digest Ultrahand shows

const arr = (x) => (Array.isArray(x) ? x : []);
const num = (x) => (x == null || x === '' || Number.isNaN(+x) ? null : +x);
const firstLine = (s, n = 200) => (s ? String(s).replace(/\s+/g, ' ').trim().slice(0, n) : '');
const refOf = (a) => a.application_reference || String(a.title || '').split(' — ')[0] || null;

export function digest({ site, transport, people, nature, energy, lnrs, supply, affordable }) {
  const s = site || {};
  const loc = s.location || {}, apps = s.planning_applications || {};
  const app = (a) => ({ ref: refOf(a), what: firstLine(a.notes || a.body || a.subtitle, 220), type: a.application_type || null, decision: a.decision || null, decided: a.decision_date || null, homes: num(a.residential_units_to_be_built), url: a.url || null });
  const policies = [];
  for (const [cat, list] of Object.entries((s.planning_policy || {}).by_category || {}))
    for (const p of arr(list)) policies.push({ category: cat, name: firstLine(p.title, 160), plan: p.local_plan_name || firstLine(p.subtitle, 80), cover: num(p.site_coverage_pct), url: p.url || null });
  policies.sort((a, b) => (b.cover ?? 0) - (a.cover ?? 0));
  const constraints = Object.entries((s.constraints || {}).by_type || {})
    .map(([type, list]) => ({ type, items: arr(list).slice(0, 6).map((c) => ({ name: firstLine(c.name || c.title, 100), grade: c.grade || null, cover: num(c.site_coverage_pct ?? c.geometry_coverage_pct) })), count: arr(list).length }))
    .filter((c) => c.count);
  const titles = arr(s.titles);
  const owners = {};
  for (const t of titles) if (t.name) owners[t.name] = (owners[t.name] || 0) + 1;
  const res = (s.comparables || {}).residential || {}, lis = (s.comparables || {}).listings || {};
  const sb = s.settlement_boundaries || {};
  const supplyRow = arr(supply?.published_supply)[0] || null;
  const delivery = arr(supply?.housing_delivery).slice(-1)[0] || null;

  const conn = arr(transport?.national_connectivity).filter((o) => num(o.geometry_coverage_pct) > 1).slice(0, 3).map((o) => ({
    area: o.output_area, cover: num(o.geometry_coverage_pct), overall: num(o.overall?.overall), walking: num(o.walking?.overall),
    weakest: Object.entries(o.walking || {}).filter(([k]) => k !== 'overall').sort((a, b) => a[1] - b[1])[0] || null,
  }));
  const stations = arr(transport?.rail_stations).slice(0, 4).map((r) => ({ name: r.name, mode: r.mode, m: Math.round(num(r.distance_m) ?? 0), perHour: num(r.trains_per_hour) }));

  const areas = arr(people?.areas).map((a) => ({
    code: a.loc_code, name: a.name, cover: num(a.site_coverage_pct), residents: num(a.population_total), income: num(a.median_household_income),
    employed: num(a.employment_rate), professional: num(a.occupation_higher_managerial_professional), neverWorked: num(a.occupation_never_worked_long_term_unemployed),
    loneParent: num(a.household_single_parent_family), notDeprived: num(a.deprivation_none), price: num(a.median_house_price), flats: num(a.dwellings_flat),
  }));

  const subs = arr(energy?.items).filter((i) => i.kind === 'substations' && num(i.demand_headroom) != null).slice(0, 2).map((i) => ({ name: i.name, m: Math.round(num(i.distance_m) ?? 0), headroomMVA: num(i.demand_headroom) }));
  const crossing = arr(energy?.items).filter((i) => i.kind === 'power_lines' && num(i.distance_m) === 0).length;

  return {
    site: { district: loc.district || null, wards: arr(loc.wards), areaHa: num((s.subject_site || {}).area_ha), wardsNote: loc.wards_and_parishes || null },
    planning: {
      onSite: num(apps.on_site_count), onSiteMajor: num(apps.on_site_major_count), nearMajor: num(apps.surrounding_major_count), nearMinor: num(apps.surrounding_minor_count),
      major: arr(apps.on_site_major).slice(0, 12).map(app), nearby: arr(apps.surrounding_major).slice(0, 8).map(app),
    },
    policy: {
      policies: policies.slice(0, 16),
      settlement: sb.within_boundary ? 'within' : sb.on_edge ? 'on the edge' : sb.adjacent ? 'adjacent' : sb.total ? `${Math.round(num(sb.nearest_boundary_m) ?? 0)} m away` : null,
      article4: arr(s.article_4_directions).map((a) => firstLine(a.title || a.reference, 100)),
      cil: (s.cil_charging_areas || {}).summary || null,
      affordable: arr(affordable?.items).map((a) => ({ pct: num(a.above_dwelling_threshold), policy: a.policy || null, url: a.url || null }))[0] || null,
      supply: supplyRow ? { years: num(supplyRow.projected_supply), asAt: supplyRow.supply_date || null, url: supplyRow.url || null } : null,
      delivery: delivery ? { year: delivery.year_range, pct: num(delivery.delivery_pct), consequence: delivery.consequence || null } : null,
    },
    constraints,
    movement: { summary: firstLine(transport?.summary, 600), stations, stops: transport?.stops_by_mode || null, connectivity: conn },
    people: areas,
    market: {
      sales: res.summary ? { count: num(res.summary.count), medianPerSqft: num(res.summary.median_per_sqft), since: res.summary.earliest_date || null, radius: num(res.radius_m) } : null,
      listings: lis.summary ? { count: num(lis.summary.count), medianPerSqm: num(lis.summary.median_per_sqm), radius: num(lis.radius_m) } : null,
    },
    energy: { dno: energy?.dno?.name || null, crossing, substations: subs, summary: firstLine(energy?.summary, 500) },
    nature: {
      habitats: arr(nature?.habitats).map((h) => ({ type: h.habitat_type, band: h.distinctiveness_band, ha: num(h.area_ha), pct: num(h.share_of_geometry_pct) })),
      linear: arr(nature?.hedgerows_and_watercourses).map((l) => ({ kind: l.form || l.kind, band: l.distinctiveness_band, m: Math.round(num(l.length_m) ?? 0) })),
      lnrs: arr(lnrs?.strategies).map((x) => ({ name: x.name, status: x.status }))[0] || null,
    },
    ownership: { titles: titles.length, owners: Object.entries(owners).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([name, n]) => ({ name, titles: n })) },
  };
}

// ------------------------------------------------------------------ the route

async function cacheKey(ref) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('v1' + JSON.stringify(ref))));
  return new Request(`https://landstack.allto.cache/${[...h].map((b) => b.toString(16).padStart(2, '0')).join('')}`);
}

export async function landstackSite(request, env, json, headers, { login = {}, unlocked = false } = {}) {
  if (request.method !== 'POST') return json({ error: 'Use POST' }, 405, headers);
  if (!env.LANDSTACK_MCP_URL) return json({ error: 'Landstack isn’t set up on allto yet.', notConfigured: true }, 503, headers);
  const notConnected = () => json({ error: 'Landstack isn’t connected yet.', needsConnect: true, canConnect: canConnect(env, login, unlocked), storeReady: !!env.LANDSTACK_KV }, 401, headers);
  const ref = siteRef(await request.json().catch(() => null));
  if (!ref) return json({ error: 'Send a red line as a British National Grid polygon (wkt), or a planning reference or title number.' }, 400, headers);

  const cache = globalThis.caches?.default;
  const key = cache ? await cacheKey(ref) : null;
  if (cache) {
    const hit = await cache.match(key).catch(() => null);
    if (hit) return json({ ...(await hit.json()), cached: true }, 200, headers);
  }

  // The token: a static key if the Worker has one, else the shared connection (refreshed when it runs out).
  const tokenNow = async (force) => (env.LANDSTACK_KEY ? env.LANDSTACK_KEY : env.LANDSTACK_KV ? accessToken(env, { force }) : null);
  let token = await tokenNow(false);
  if (!token) return notConnected();
  const header = env.LANDSTACK_KEY ? env.LANDSTACK_AUTH_HEADER || 'Authorization' : 'Authorization';
  let mcp = new Mcp(env.LANDSTACK_MCP_URL, token, header);
  try {
    await mcp.init();
  } catch (e) {
    if (!e.unauthorised) return json({ error: e.message || String(e) }, 502, headers);
    // Refused: refresh the sign-in once and try again.
    token = env.LANDSTACK_KEY ? null : await tokenNow(true);
    if (!token) return env.LANDSTACK_KEY ? json({ error: 'Landstack didn’t accept the key. Check LANDSTACK_KEY in the Worker’s secrets.' }, 502, headers) : notConnected();
    mcp = new Mcp(env.LANDSTACK_MCP_URL, token, header);
    try {
      await mcp.init();
    } catch (e2) {
      return e2.unauthorised ? notConnected() : json({ error: e2.message || String(e2) }, 502, headers);
    }
  }
  const errors = {};
  const call = (section, name, args) => mcp.tool(name, args).catch((e) => ((errors[section] = e.message || String(e)), null));
  const [site, transport, people, nature, energy, lnrs] = await Promise.all([
    call('site', 'analyse_site', { ...ref, comparables_radius_m: 500 }),
    call('movement', 'get_transport', { ...ref, kinds: ['public_transport', 'national_connectivity'], limit: 8 }),
    call('people', 'get_demographics', {
      ...ref, area_level: 'middle layer super output area', limit: 4,
      metrics: ['population_total', 'median_household_income', 'employment_rate', 'occupation_higher_managerial_professional', 'occupation_never_worked_long_term_unemployed', 'household_single_parent_family', 'deprivation_none', 'median_house_price', 'dwellings_flat'],
    }),
    call('nature', 'get_site_bng', { ...ref, limit: 12 }),
    call('energy', 'get_energy_infrastructure', { ...ref, kinds: ['substations', 'power_lines', 'dno'], limit: 6 }),
    call('nature', 'get_nature_recovery_strategies', { ...ref }),
  ]);
  const did = site?.location?.district_id;
  const [supply, affordable] = did
    ? await Promise.all([
        call('policy', 'get_five_year_supply', { district_id: did, sections: ['published_supply', 'housing_delivery'] }),
        call('policy', 'get_affordable_housing_policy', { district_id: did }),
      ])
    : [null, null];
  if (!site) return json({ error: errors.site || 'Landstack had nothing for this site.', errors }, 502, headers);

  const out = { ok: true, at: new Date().toISOString(), ref: ref.wkt ? 'red line' : ref.application_number || ref.title_number, ...digest({ site, transport, people, nature, energy, lnrs, supply, affordable }), errors };
  if (cache && !Object.keys(errors).length) await cache.put(key, new Response(JSON.stringify(out), { headers: { 'Content-Type': 'application/json', 'Cache-Control': `max-age=${DAY}` } })).catch(() => {});
  return json(out, 200, headers);
}
