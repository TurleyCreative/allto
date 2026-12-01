// Planning and market for the red line, from Landstack, through the allto Worker's /landstack route.
// The Worker holds the Landstack key; this module asks, keeps the answer for the site, and draws it.
// Landstack's data is licensed to Turley: it shows here for staff and is kept out of exports and project files.
import type { Feature, Polygon, MultiPolygon, Position } from 'geojson';
import { toBNG } from './bng';

export interface LandstackDigest {
  ok: true; at: string; ref: string; cached?: boolean;
  site: { district: string | null; wards: string[]; areaHa: number | null };
  planning: { onSite: number | null; onSiteMajor: number | null; nearMajor: number | null; nearMinor: number | null; major: App[]; nearby: App[] };
  policy: {
    policies: { category: string; name: string; plan: string; cover: number | null; url: string | null }[];
    settlement: string | null; article4: string[]; cil: string | null;
    affordable: { pct: number | null; policy: string | null; url: string | null } | null;
    supply: { years: number | null; asAt: string | null; url: string | null } | null;
    delivery: { year: string; pct: number | null; consequence: string | null } | null;
  };
  constraints: { type: string; count: number; items: { name: string; grade: string | null; cover: number | null }[] }[];
  movement: { summary: string; stations: { name: string; mode: string; m: number; perHour: number | null }[]; stops: Record<string, number> | null; connectivity: { area: string; cover: number | null; overall: number | null; walking: number | null; weakest: [string, number] | null }[] };
  people: { code: string; name: string; cover: number | null; residents: number | null; income: number | null; employed: number | null; professional: number | null; neverWorked: number | null; loneParent: number | null; notDeprived: number | null; price: number | null; flats: number | null }[];
  market: { sales: { count: number | null; medianPerSqft: number | null; since: string | null; radius: number | null } | null; listings: { count: number | null; medianPerSqm: number | null; radius: number | null } | null };
  energy: { dno: string | null; crossing: number; substations: { name: string; m: number; headroomMVA: number | null }[]; summary: string };
  nature: { habitats: { type: string; band: string; ha: number | null; pct: number | null }[]; linear: { kind: string; band: string; m: number }[]; lnrs: { name: string; status: string } | null };
  ownership: { titles: number; owners: { name: string; titles: number }[] };
  errors: Record<string, string>;
}
interface App { ref: string | null; what: string; type: string | null; decision: string | null; decided: string | null; homes: number | null; url: string | null }

type State =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'off' }
  | { status: 'connect'; canConnect: boolean; storeReady: boolean }
  | { status: 'error'; error: string }
  | { status: 'done'; data: LandstackDigest };

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const r1 = (n: number) => Math.round(n * 10) / 10;
const bng = (p: Position) => toBNG(p).map((v) => r1(v)).join(' ');
const ring = (r: Position[]) => `(${r.map(bng).join(', ')})`;

/** The red line as British National Grid WKT, for Landstack. */
export function redLineWkt(f: Feature<Polygon | MultiPolygon>): string {
  const g = f.geometry;
  if (g.type === 'Polygon') return `POLYGON(${g.coordinates.map(ring).join(', ')})`;
  return `MULTIPOLYGON(${g.coordinates.map((p) => `(${p.map(ring).join(', ')})`).join(', ')})`;
}

/**
 * The Landstack panel for one site. key() says what the current answer is for (the red line, or a planning
 * reference); a different key means the answer is stale and the panel offers to read again.
 */
export function createLandstack(opts: { siteId: () => string; redLine: () => Feature<Polygon | MultiPolygon> | null; onChange: () => void }) {
  let state: State = { status: 'idle' };
  let forKey = '';
  // The summary redraws as late data arrives: keep what's typed in the reference box.
  const refBox = { open: false, ref: '', district: '' };
  const storeKey = () => 'ultrahand:landstack:' + opts.siteId();
  const keyOf = (body: Record<string, string>) => JSON.stringify(body);

  function load() {
    try {
      const j = JSON.parse(localStorage.getItem(storeKey()) || 'null');
      if (j?.data?.ok) ((state = { status: 'done', data: j.data }), (forKey = j.key || ''));
      else ((state = { status: 'idle' }), (forKey = ''));
    } catch {
      state = { status: 'idle' };
    }
  }
  load();

  async function read(body: Record<string, string>) {
    state = { status: 'loading' };
    opts.onChange();
    try {
      const res = await fetch(new URL('../landstack', location.href).href, { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify(body) });
      const j = await res.json().catch(() => ({}));
      if (res.status === 503 && j.notConfigured) state = { status: 'off' };
      else if (res.status === 401 && j.needsConnect) state = { status: 'connect', canConnect: !!j.canConnect, storeReady: j.storeReady !== false };
      else if (!res.ok || !j.ok) state = { status: 'error', error: j.error || `The allto Worker answered ${res.status}.` };
      else {
        state = { status: 'done', data: j };
        forKey = keyOf(body);
        try { localStorage.setItem(storeKey(), JSON.stringify({ key: forKey, data: j })); } catch { /* storage full: keep it for this visit */ }
      }
    } catch {
      state = { status: 'error', error: 'Couldn’t reach the allto Worker. Landstack works on the allto site, not on a copy opened from a file.' };
    }
    opts.onChange();
  }

  const redBody = () => {
    const r = opts.redLine();
    return r ? { wkt: redLineWkt(r) } : null;
  };

  function html(): string {
    const intro = `<p class="muted">Planning history, policy, constraints, connectivity, people, market, energy, biodiversity and ownership for the red line, from Landstack.</p>`;
    const ask = `<div class="row wrap"><button class="ghost" id="lsRead">${state.status === 'done' ? 'Read again' : 'Read from Landstack'}</button></div>
      <details class="ls-ref"${refBox.open ? ' open' : ''}><summary>Or use a planning reference or title number</summary>
        <div class="row wrap"><input id="lsRef" placeholder="e.g. 2011/07399/PA or WM123456" aria-label="Planning reference or title number" value="${esc(refBox.ref)}"><input id="lsDistrict" placeholder="Council (optional)" aria-label="Council" value="${esc(refBox.district)}"><button class="ghost" id="lsRefGo">Read</button></div>
      </details>`;
    let body = '';
    if (state.status === 'idle') body = intro + ask;
    else if (state.status === 'loading') body = `<p class="muted">Reading Landstack… this usually takes 10 to 30 seconds.</p>`;
    else if (state.status === 'off') body = `<p class="muted">Landstack isn’t set up on allto yet.</p>`;
    else if (state.status === 'connect')
      body = !state.storeReady
        ? `<p class="muted">Landstack can’t be connected until the allto Worker has its store for the connection (see the setup notes).</p>`
        : state.canConnect
          ? `<p class="muted">Landstack isn’t connected yet. Connect it once with your Landstack login and everyone at Turley can read sites here.</p><div class="row wrap"><button class="solid" id="lsConnect">Connect Landstack</button></div>`
          : `<p class="muted">Landstack isn’t connected yet. Ask an allto admin to connect it.</p>`;
    else if (state.status === 'error') body = `<p class="muted">${esc(state.error)}</p>` + ask;
    else {
      const red = redBody();
      const stale = red && forKey && forKey.includes('"wkt"') && forKey !== keyOf(red);
      body = (stale ? `<p class="hint">The red line has changed since this was read.</p>` : '') + render(state.data) + ask;
    }
    return `<h4>Planning and market · Landstack</h4><div id="lsBody">${body}</div>`;
  }

  function bind() {
    document.getElementById('lsConnect')?.addEventListener('click', () => {
      location.href = new URL(`../landstack/connect?next=${encodeURIComponent(location.pathname)}`, location.href).href;
    });
    document.getElementById('lsManage')?.addEventListener('click', async () => {
      const st = await fetch(new URL('../landstack/status', location.href).href, { credentials: 'same-origin' }).then((r) => r.json()).catch(() => null);
      if (!st) return;
      if (!st.canConnect) return alert(`Landstack is connected${st.by ? ` by ${st.by}` : ''}. Only an allto admin can change it.`);
      if (!confirm(`Landstack is connected${st.by ? ` with ${st.by}’s login` : ''}${st.at ? ` since ${new Date(st.at).toLocaleDateString('en-GB')}` : ''}. Disconnect it? Nobody can read Landstack here until it’s connected again.`)) return;
      await fetch(new URL('../landstack/disconnect', location.href).href, { method: 'POST', credentials: 'same-origin' });
      state = { status: 'idle' };
      opts.onChange();
    });
    document.getElementById('lsRead')?.addEventListener('click', () => {
      const b = redBody();
      if (b) read(b);
    });
    const det = document.querySelector<HTMLDetailsElement>('#lsWrap .ls-ref');
    det?.addEventListener('toggle', () => (refBox.open = det.open));
    document.getElementById('lsRef')?.addEventListener('input', (e) => (refBox.ref = (e.target as HTMLInputElement).value));
    document.getElementById('lsDistrict')?.addEventListener('input', (e) => (refBox.district = (e.target as HTMLInputElement).value));
    document.getElementById('lsRefGo')?.addEventListener('click', () => {
      const v = (document.getElementById('lsRef') as HTMLInputElement).value.trim(), d = (document.getElementById('lsDistrict') as HTMLInputElement).value.trim();
      if (!v) return;
      read(/\//.test(v) ? { application_number: v, ...(d ? { district: d } : {}) } : { title_number: v });
    });
  }

  /** A short version for the site agent's context. */
  function context() {
    if (state.status !== 'done') return null;
    const d = state.data;
    return { source: 'Landstack (licensed to Turley; internal use)', readAt: d.at, for: d.ref, site: d.site, planning: { ...d.planning, nearby: d.planning.nearby.slice(0, 4) }, policy: d.policy, constraints: d.constraints, movement: d.movement, people: d.people, market: d.market, energy: d.energy, nature: d.nature, ownership: d.ownership };
  }

  /** Read the red line (for the Place Diagnostic); resolves when the answer is in. */
  const readRedLine = async () => {
    const b = redBody();
    if (b) await read(b);
  };
  return { html, bind, context, readRedLine, reload: () => (load(), opts.onChange()), get status() { return state.status; }, get error() { return state.status === 'error' ? state.error : null; } };
}

// ------------------------------------------------------------------ drawing the digest

const pct = (n: number | null) => (n == null ? '–' : `${Math.round(n)}%`);
const gbp = (n: number | null) => (n == null ? '–' : `£${Math.round(n).toLocaleString('en-GB')}`);
const NAMES: Record<string, string> = {
  aqma: 'Air quality management area', aonb: 'National Landscape (AONB)', sssi: 'SSSI', floodzone_2: 'Flood zone 2', floodzone_3: 'Flood zone 3',
  tree_preservation_orders: 'Tree preservation orders', crow_section_15_land: 'Access land (CROW section 15)', crow_section_16_land: 'Access land (CROW section 16)',
  special_areas_of_conservation: 'Special areas of conservation', special_protection_areas: 'Special protection areas', ramsar: 'Ramsar sites',
  national_record_historic_environment: 'Historic environment record', coal_mining_reporting_areas: 'Coal mining reporting area', radon_gas: 'Radon',
};
const nice = (s: string) => NAMES[s] ?? s.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
const date = (s: string | null) => (s ? new Date(s).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' }) : '');

function render(d: LandstackDigest): string {
  const out: string[] = [];
  const pl = d.planning, po = d.policy;
  out.push(`<p>${esc(d.site.district || '')}${d.site.wards.length ? ` · ${esc(d.site.wards.join(', '))}` : ''}${d.site.areaHa != null ? ` · ${r1(d.site.areaHa)} ha` : ''}</p>`);

  out.push(`<h5>Planning history</h5><p>${pl.onSite ?? 0} applications on the site (${pl.onSiteMajor ?? 0} major); ${pl.nearMajor ?? 0} major and ${pl.nearMinor ?? 0} minor within 500 m in the last three years.</p>`);
  if (pl.major.length)
    out.push(`<ul class="ls-list">${pl.major.slice(0, 6).map((a) => `<li>${a.url ? `<a href="${esc(a.url)}" target="_blank" rel="noopener">${esc(a.ref)}</a>` : esc(a.ref)} · ${esc(a.type || '')}${a.decision ? ` · ${esc(a.decision.toLowerCase())} ${date(a.decided)}` : ''}<small>${esc(a.what)}</small></li>`).join('')}</ul>`);

  const pol: string[] = [];
  if (po.policies.length) pol.push(`<ul class="ls-list">${po.policies.slice(0, 8).map((p) => `<li>${esc(p.name)}${p.cover != null ? ` <span class="muted">${pct(p.cover)} of the site</span>` : ''}<small>${esc(p.plan)}</small></li>`).join('')}</ul>`);
  const facts: string[] = [];
  if (po.settlement) facts.push(`Settlement boundary: ${esc(po.settlement)}`);
  if (po.affordable?.pct != null) facts.push(`Affordable housing ${po.affordable.pct}%${po.affordable.policy ? ` (${esc(po.affordable.policy)})` : ''}`);
  if (po.supply?.years != null) facts.push(`Housing land supply ${po.supply.years} years${po.supply.asAt ? ` (${date(po.supply.asAt)})` : ''}`);
  if (po.delivery?.pct != null) facts.push(`Delivery ${Math.round(po.delivery.pct)}% of the requirement in ${esc(po.delivery.year)}${po.delivery.consequence ? `: ${esc(po.delivery.consequence.toLowerCase())}` : ''}`);
  if (po.cil) facts.push(`CIL: ${esc(po.cil)}`);
  if (po.article4.length) facts.push(`Article 4: ${esc(po.article4.join('; '))}`);
  out.push(`<h5>Policy</h5>${pol.join('')}${facts.length ? `<p class="fine">${facts.join(' · ')}</p>` : ''}`);

  if (d.constraints.length)
    out.push(`<h5>Constraints</h5><ul class="ls-list">${d.constraints.map((c) => `<li>${esc(nice(c.type))}${c.count > 1 ? ` (${c.count})` : ''}<small>${c.items.slice(0, 3).map((i) => esc(i.name + (i.grade ? ` (${i.grade})` : ''))).filter(Boolean).join('; ')}</small></li>`).join('')}</ul>`);

  const mv = d.movement;
  if (mv.stations.length || mv.connectivity.length)
    out.push(`<h5>Movement</h5>${mv.stations.length ? `<p>${mv.stations.slice(0, 3).map((s) => `${esc(s.name)} ${s.m.toLocaleString('en-GB')} m${s.perHour ? ` (${s.perHour} an hour)` : ''}`).join(' · ')}</p>` : ''}${mv.connectivity.length ? `<p class="fine">Connectivity scores (DfT, higher is better): ${mv.connectivity.map((c) => `${c.overall ?? '–'} overall, ${c.walking ?? '–'} walking${c.weakest ? `, weakest on foot: ${esc(c.weakest[0])} ${c.weakest[1]}` : ''} <span class="muted">(${esc(c.area)})</span>`).join('; ')}</p>` : ''}`);

  if (d.people.length)
    out.push(`<h5>People</h5><table class="metrics ls-people"><tr><th></th>${d.people.map((a) => `<th>${esc(a.name)}<small>${pct(a.cover)} of site</small></th>`).join('')}</tr>
      <tr><th>Household income</th>${d.people.map((a) => `<td>${gbp(a.income)}</td>`).join('')}</tr>
      <tr><th>In work</th>${d.people.map((a) => `<td>${pct(a.employed)}</td>`).join('')}</tr>
      <tr><th>Lone parents</th>${d.people.map((a) => `<td>${pct(a.loneParent)}</td>`).join('')}</tr>
      <tr><th>Not deprived</th>${d.people.map((a) => `<td>${pct(a.notDeprived)}</td>`).join('')}</tr>
      <tr><th>House price</th>${d.people.map((a) => `<td>${gbp(a.price)}</td>`).join('')}</tr></table>`);

  const mk = d.market;
  if (mk.sales || mk.listings)
    out.push(`<h5>Market</h5><p>${mk.sales ? `${mk.sales.count} sales within ${mk.sales.radius ?? 500} m since ${date(mk.sales.since)}, median £${Math.round(mk.sales.medianPerSqft ?? 0)} per sq ft.` : ''} ${mk.listings ? `${mk.listings.count} listings, median £${Math.round(mk.listings.medianPerSqm ?? 0).toLocaleString('en-GB')} per m².` : ''}</p>`);

  const en = d.energy;
  if (en.dno || en.substations.length)
    out.push(`<h5>Energy</h5><p>${en.crossing ? `${en.crossing} power line${en.crossing > 1 ? 's' : ''} cross the site. ` : ''}${en.substations.map((s) => `${esc(s.name)}, ${s.m.toLocaleString('en-GB')} m: estimated ${s.headroomMVA} MVA demand headroom`).join('; ')}${en.dno ? ` <span class="muted">(${esc(en.dno)})</span>` : ''}</p>`);

  const na = d.nature;
  if (na.habitats.length)
    out.push(`<h5>Biodiversity baseline (mapped)</h5><p>${na.habitats.map((h) => `${esc(h.type)} ${pct(h.pct)}`).join(' · ')}${na.linear.length ? ` · ${na.linear.map((l) => `${esc(l.kind)} ${l.m} m`).join(', ')}` : ''}</p>${na.lnrs ? `<p class="fine">Nature recovery strategy: ${esc(na.lnrs.name)}, ${esc(na.lnrs.status.toLowerCase())}.</p>` : ''}<p class="fine">A mapped starting point, not a survey or a net gain score.</p>`);

  if (d.ownership.titles)
    out.push(`<h5>Ownership</h5><p>${d.ownership.titles} Land Registry title${d.ownership.titles > 1 ? 's' : ''}${d.ownership.owners.length ? `, including ${d.ownership.owners.map((o) => esc(o.name)).join(', ')}` : ''}.</p>`);

  const errs = Object.keys(d.errors || {});
  out.push(`<p class="fine muted">Landstack, read ${new Date(d.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}${d.cached ? ' (from earlier today)' : ''}${errs.length ? `. Not available this time: ${errs.join(', ')}` : ''}. Licensed to Turley: for internal use, not for consultation pages. <button class="link" id="lsManage">Manage the Landstack connection</button></p>`);
  return out.join('');
}
