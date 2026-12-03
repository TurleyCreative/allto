// The place appraisal brief as plain data: the sections, each a list of blocks. The wizard shows it for reading
// through, briefing.ts writes it to Word (styled for placing in InDesign) and present.ts turns it into scenes for
// allto: Present. Each Turley service picks the evidence that matters to it from Place's analysis of the site.

type Ctx = any; // the site context Place builds (main.ts siteContext)
export type FigureKind = 'axo' | 'plan' | '3d' | 'imd' | 'flood' | 'walk';

export type Blk =
  | { k: 'p'; t: string }
  | { k: 'note'; t: string }
  | { k: 'h'; t: string }
  | { k: 'facts'; rows: [string, string][] }
  | { k: 'table'; head: string[]; rows: string[][]; widths?: number[] }
  | { k: 'bullets'; items: string[] }
  | { k: 'fig'; id: FigureKind; caption: string; source: string }
  | { k: 'see'; t: string }
  | { k: 'input'; who: string; text: string }
  | { k: 'questions'; items: string[] };

/** A piece of evidence from the analysis, which any service can draw on. */
export interface Module { id: string; title: string; blocks: Blk[]; figs?: FigureKind[] }

/** Where the map goes for a section in Present: the site close up, its surroundings, or the wider area. */
export interface MapHint { view: 'site' | 'context' | 'wide'; three?: boolean; layers: string[] }

export interface Section { id: string; title: string; kicker: string; lead?: string; blocks: Blk[]; figs: FigureKind[]; map: MapHint; service?: string }

export interface ServiceDef { id: string; name: string; blurb: string; modules: string[]; figs: FigureKind[]; map: MapHint; ask: (c: Ctx) => string[] }
export interface ServiceAnswer { on: boolean; name: string; lead: string; input: string; questions: string; custom?: boolean }

const pct = (x: number | null | undefined) => (x == null ? '–' : `${Math.round(x * 100)}%`);
const n0 = (x: number | null | undefined) => (x == null ? '–' : Math.round(x).toLocaleString('en-GB'));
const ha = (m2: number | null | undefined) => (m2 == null ? '–' : `${(m2 / 10000).toFixed(2)} ha`);
const has = (rows: [string, string][]) => rows.filter(([, v]) => v && v !== '–');

// ------------------------------------------------------------------ evidence modules

const HERITAGE = /listed|conservation|monument|park|garden|world heritage/i;
/** A Landstack constraint type as a label: "radon_gas" → "Radon gas", "aqma" → "AQMA". */
const typeLabel = (t: string) => { const s = String(t || '').replace(/_/g, ' ').trim(); return /^(aqma|sssi|tpo|lnr|nnr|spa|sac)$/i.test(s) ? s.toUpperCase() : s.charAt(0).toUpperCase() + s.slice(1); };
/** Up to n named examples of a constraint, leaving out unnamed ones. */
const examples = (items: any[], n: number) => (items || []).filter((i: any) => String(i?.name || '').trim()).slice(0, n).map((i: any) => `${i.name}${i.grade ? ` (${i.grade})` : ''}`).join('; ') || '–';

function modules(c: Ctx): Record<string, Module | null> {
  const ls = c?.planningAndMarket, t = c?.townscape, b = c?.buildings, pp = c?.peopleAndPlace, pt = c?.publicTransportAccess, w = c?.walkingReach;
  const d = c?.designations, sw = c?.surfaceWaterRiskOnRedLine, g = c?.groundLevelsAOD;
  const M: Record<string, Module | null> = {};

  // Planning position (Landstack)
  if (ls) {
    const pol = ls.policy || {}, blocks: Blk[] = [];
    blocks.push({ k: 'facts', rows: has([
      ['Council', ls.site?.district || c?.localPlanningAuthority || '–'],
      ['Settlement boundary', pol.settlement ? `${pol.settlement[0].toUpperCase()}${pol.settlement.slice(1)}` : '–'],
      ['Applications on the site', `${n0(ls.planning?.onSite)} (${n0(ls.planning?.onSiteMajor)} major)`],
      ['Major applications nearby', n0(ls.planning?.nearMajor)],
      ['Five-year housing land supply', pol.supply ? `${pol.supply.years} years${pol.supply.asAt ? ` at ${pol.supply.asAt}` : ''}` : '–'],
      ['Housing Delivery Test', pol.delivery ? `${Math.round(pol.delivery.pct)}% (${pol.delivery.year})${pol.delivery.consequence ? `: ${pol.delivery.consequence}` : ''}` : '–'],
      ['Affordable housing', pol.affordable?.pct != null ? `${pol.affordable.pct}%${pol.affordable.policy ? ` (${pol.affordable.policy})` : ''}` : '–'],
      ['Community Infrastructure Levy', typeof pol.cil === 'string' ? pol.cil : '–'],
      ['Article 4 directions', (pol.article4 || []).join('; ') || '–'],
    ]) });
    if (pol.policies?.length) blocks.push({ k: 'h', t: 'Policies covering the site' }, { k: 'table', head: ['Policy', 'Plan', 'Covers'], rows: pol.policies.slice(0, 12).map((x: any) => [x.name, x.plan || '–', x.cover != null ? `${Math.round(x.cover)}%` : '–']), widths: [52, 34, 14] });
    M.planning = { id: 'planning', title: 'Planning position', blocks };
    const major = [...(ls.planning?.major || []), ...(ls.planning?.nearby || []).slice(0, 4)];
    M.applications = major.length ? { id: 'applications', title: 'Major applications on and near the site', blocks: [{ k: 'table', head: ['Reference', 'Proposal', 'Decision'], rows: major.slice(0, 10).map((a: any) => [a.ref || '–', a.what || '–', [a.decision, a.decided].filter(Boolean).join(', ') || '–']), widths: [20, 58, 22] }] } : null;
  }

  // Designations and constraints
  {
    const blocks: Blk[] = [];
    blocks.push({ k: 'facts', rows: has([
      ['Designations on the red line', (d?.onRedLine || []).length ? d.onRedLine.map((x: any) => `${x.type}: ${x.name}`).join('; ') : 'None found'],
      ['In the study area', Object.entries(d?.inStudyArea || {}).map(([k, v]: [string, any]) => `${k} (${v.count})`).join('; ') || '–'],
    ]) });
    if (ls?.constraints?.length) blocks.push({ k: 'h', t: 'Constraints affecting the site (Landstack)' }, { k: 'table', head: ['Constraint', 'Count', 'Examples'], rows: ls.constraints.slice(0, 12).map((x: any) => [typeLabel(x.type), n0(x.count), examples(x.items, 3)]), widths: [30, 12, 58] });
    M.constraints = { id: 'constraints', title: 'Designations and constraints', blocks };
  }

  // Heritage
  {
    const on = (d?.onRedLine || []).filter((x: any) => HERITAGE.test(x.type));
    const around = Object.entries(d?.inStudyArea || {}).filter(([k]) => HERITAGE.test(k)) as [string, any][];
    const lsH = (ls?.constraints || []).filter((x: any) => /listed|conservation|monument|park|heritage/i.test(x.type));
    const blocks: Blk[] = [];
    blocks.push({ k: 'facts', rows: [
      ['Heritage designations on the red line', on.length ? on.map((x: any) => `${x.type}: ${x.name}`).join('; ') : 'None found'],
      ['In the study area', around.length ? around.map(([k, v]) => `${k} (${v.count})`).join('; ') : 'None found'],
    ] });
    around.forEach(([k, v]) => v.examples?.length && blocks.push({ k: 'note', t: `${k}: ${v.examples.slice(0, 8).join('; ')}${v.count > 8 ? ` and ${v.count - 8} more` : ''}.` }));
    if (lsH.length) blocks.push({ k: 'h', t: 'Heritage assets (Landstack)' }, { k: 'table', head: ['Asset type', 'Count', 'Examples'], rows: lsH.map((x: any) => [typeLabel(x.type), n0(x.count), examples(x.items, 4)]), widths: [30, 12, 58] });
    M.heritage = { id: 'heritage', title: 'Heritage assets', blocks, figs: ['axo'] };
  }

  // Built form and townscape
  if (t && b) {
    M.townscape = { id: 'townscape', title: 'Built form and townscape', figs: ['plan', '3d'], blocks: [
      { k: 'p', t: `The study area (${c.studyArea.kind}) has ${b.inStudyArea} buildings, ${b.onSite} of them on the site. Buildings cover ${pct(t.studyArea.coverage)} of the land, at about ${t.studyArea.meanStoreys} storeys on average; the median height is ${b.medianHeightM} m and the tallest ${b.tallestM} m.` },
      { k: 'table', head: ['', 'Study area', 'Red line'], widths: [40, 30, 30], rows: [
        ['Land', ha(t.studyArea.landM2), ha(t.redLine?.landM2)],
        ['Buildings', n0(t.studyArea.buildings), n0(t.redLine?.buildings)],
        ['Building coverage', pct(t.studyArea.coverage), pct(t.redLine?.coverage)],
        ['Plot ratio (estimate)', String(t.studyArea.plotRatioEstimate ?? '–'), String(t.redLine?.plotRatioEstimate ?? '–')],
        ['Floor area (estimate)', `${n0(t.studyArea.floorAreaEstimateM2)} m²`, `${n0(t.redLine?.floorAreaEstimateM2)} m²`],
        ['Mean storeys', String(t.studyArea.meanStoreys ?? '–'), String(t.redLine?.meanStoreys ?? '–')],
      ] },
      { k: 'note', t: `Median footprint ${n0(t.medianFootprintM2)} m²; ${t.streetsAndPathsKmPerKm2} km of streets and paths per km².` },
    ] };
    M.heights = b.heightBands?.length ? { id: 'heights', title: 'Building heights', blocks: [
      { k: 'table', head: ['Height', 'Buildings', 'Share'], rows: b.heightBands.map((x: any) => [x.label, n0(x.count), pct(x.count / b.inStudyArea)]), widths: [50, 25, 25] },
      { k: 'note', t: `${b.heightsMeasuredByLidar ? `${b.heightsMeasuredByLidar} heights measured by Environment Agency LIDAR; others` : 'Heights'} from OpenStreetMap where recorded.` },
    ] } : null;
  }

  // Topography
  M.topography = g ? { id: 'topography', title: 'Topography', blocks: [{ k: 'facts', rows: [['Ground levels', `${g.min} to ${g.max} m AOD, a fall of ${g.fall} m${g.over ? ` over ${g.over}` : ''}`]] }, { k: 'note', t: 'Environment Agency LIDAR, 1 m.' }] } : null;

  // Water
  {
    const fz = Object.entries(d?.inStudyArea || {}).find(([k]) => /flood/i.test(k)) as [string, any] | undefined;
    const rows: [string, string][] = [];
    if (sw) rows.push(['Surface water flood risk on the red line', ['High', 'Medium', 'Low'].map((k) => `${k} ${pct(sw[k]?.share || 0)}`).join(', ')]);
    if (fz) rows.push(['Flood zones 2 and 3 in the study area', `${fz[1].count} area${fz[1].count === 1 ? '' : 's'}`]);
    const onFz = (d?.onRedLine || []).filter((x: any) => /flood/i.test(x.type));
    if (sw || fz) rows.push(['Flood zone on the red line', onFz.length ? 'Yes' : 'No']);
    M.water = rows.length ? { id: 'water', title: 'Water and flood risk', blocks: [{ k: 'facts', rows }], figs: ['flood'] } : null;
  }

  // Nature
  {
    const hab = ls?.nature?.habitats || [];
    const nat = Object.entries(d?.inStudyArea || {}).filter(([k]) => /tree|SSSI|woodland|nature/i.test(k)) as [string, any][];
    const blocks: Blk[] = [];
    if (nat.length) blocks.push({ k: 'facts', rows: nat.map(([k, v]) => [k, `${v.count} in the study area`]) });
    if (hab.length) {
      blocks.push({ k: 'h', t: 'Biodiversity baseline (Landstack)' }, { k: 'table', head: ['Habitat', 'Distinctiveness', 'Area', 'Share'], rows: hab.slice(0, 10).map((x: any) => [x.type, x.band || '–', x.ha != null ? `${x.ha.toFixed(2)} ha` : '–', x.pct != null ? `${Math.round(x.pct)}%` : '–']), widths: [40, 22, 19, 19] });
      if (ls.nature.linear?.length) blocks.push({ k: 'note', t: `Linear features: ${ls.nature.linear.map((l: any) => `${l.kind} ${n0(l.m)} m`).join('; ')}.` });
    }
    if (ls?.nature?.lnrs) blocks.push({ k: 'note', t: `Local Nature Recovery Strategy: ${ls.nature.lnrs.name} (${ls.nature.lnrs.status}).` });
    M.nature = blocks.length ? { id: 'nature', title: 'Nature and biodiversity', blocks } : null;
  }

  // Energy
  {
    const e = ls?.energy || {}, rows: [string, string][] = [];
    if (e.dno) rows.push(['Network operator', e.dno]);
    if (e.substations?.length) rows.push(['Substations', e.substations.map((s: any) => `${s.name}, ${n0(s.m)} m, ${s.headroomMVA} MVA headroom`).join('; ')]);
    if (e.crossing) rows.push(['Power lines crossing the site', n0(e.crossing)]);
    M.energy = rows.length ? { id: 'energy', title: 'Energy and utilities', blocks: [{ k: 'facts', rows }, ...(e.summary ? [{ k: 'p', t: e.summary } as Blk] : [])] } : null;
  }

  // Movement
  if (pt || w || ls?.movement) {
    const mv = ls?.movement, rows: [string, string][] = [];
    if (pt) {
      rows.push(['Stations within a 12 min walk', pt.stationsWithin12MinWalk.length ? pt.stationsWithin12MinWalk.map((s: any) => `${s.name} (${s.kind}) ${Math.round(s.minutes)} min`).join('; ') : 'None']);
      rows.push(['Bus stops within a 5 min walk', pt.busStopsWithin5MinWalk.length ? `${pt.busStopsWithin5MinWalk.length}: ${pt.busStopsWithin5MinWalk.slice(0, 4).map((s: any) => s.name).join('; ')}` : 'None']);
    }
    if (c?.gettingAbout?.nearestStation) rows.push(['Nearest station', `${c.gettingAbout.nearestStation.name} (${c.gettingAbout.nearestStation.kind}), ${n0(c.gettingAbout.nearestStation.distanceM)} m`]);
    if (w) rows.push(['Walking reach from the site', w.bands.map((b: any) => `${b.minutes} min: ${b.streetsAndPathsKm} km of streets`).join('; ')]);
    if (mv?.stations?.length) rows.push(['Rail (Landstack)', mv.stations.map((s: any) => `${s.name} ${n0(s.m)} m${s.perHour ? `, ${s.perHour} trains an hour` : ''}`).join('; ')]);
    const blocks: Blk[] = [{ k: 'facts', rows }];
    if (mv?.connectivity?.length) blocks.push({ k: 'h', t: 'Connectivity scores (DfT, via Landstack)' }, { k: 'table', head: ['Output area', 'Overall', 'Walking', 'Weakest on foot'], rows: mv.connectivity.map((x: any) => [x.area, n0(x.overall), n0(x.walking), x.weakest ? `${x.weakest[0]} (${x.weakest[1]})` : '–']), widths: [28, 18, 18, 36] });
    if (mv?.summary) blocks.push({ k: 'p', t: mv.summary });
    M.movement = { id: 'movement', title: 'Movement and access', blocks, figs: ['walk'] };
  }

  // Travel behaviour (for sustainability)
  if (pp?.shares) {
    const s = pp.shares;
    M.travel = { id: 'travel', title: 'How people travel', blocks: [{ k: 'facts', rows: [
      ['Households without a car', pct(s.householdsWithoutACar)],
      ['Travel to work', `Home ${pct(s.travelToWork?.home)}; walk ${pct(s.travelToWork?.walk)}; cycle ${pct(s.travelToWork?.cycle)}; public transport ${pct(s.travelToWork?.publicTransport)}; car ${pct(s.travelToWork?.car)}`],
    ] }, { k: 'note', t: 'Census 2021, for the neighbourhoods around the site.' }] };
  }

  // People
  if (pp) {
    const s = pp.shares;
    M.people = { id: 'people', title: 'People and community', figs: ['imd'], blocks: [
      { k: 'p', t: `About ${n0(pp.residents)} people in ${n0(pp.households)} households live in the ${pp.neighbourhoods.length} neighbourhoods around the site (${pp.peoplePerHectare} people a hectare).` },
      { k: 'facts', rows: [
        ['Age', `Under 15 ${pct(s.age?.under15)}; 15 to 64 ${pct(s.age?.age15to64)}; over 65 ${pct(s.age?.over65)}`],
        ['Homes', `Flats ${pct(s.accommodation?.flats)}; terraced or semi ${pct(s.accommodation?.terracedOrSemi)}; detached ${pct(s.accommodation?.detached)}`],
        ['Tenure', `Owned ${pct(s.tenure?.owned)}; shared ownership ${pct(s.tenure?.sharedOwnership)}; social rent ${pct(s.tenure?.socialRented)}; private rent ${pct(s.tenure?.privateRented)}`],
      ] },
    ] };
    M.deprivation = { id: 'deprivation', title: 'Deprivation', blocks: [
      { k: 'table', head: ['Neighbourhood', 'Code', 'IMD 2019 decile'], rows: pp.neighbourhoods.map((x: any) => [x.name, x.code, x.imdDecile2019 ? String(x.imdDecile2019) : '–']), widths: [45, 30, 25] },
      { k: 'note', t: 'Decile 1 is the most deprived 10% of neighbourhoods in England, 10 the least.' },
    ] };
  }
  const areas = ls?.people || [];
  M.profiles = areas.length ? { id: 'profiles', title: 'Neighbourhood profiles (Landstack)', blocks: [
    { k: 'table', head: ['Area', 'Residents', 'Median income', 'Employed', 'House price'], rows: areas.slice(0, 6).map((a: any) => [a.name, n0(a.residents), a.income ? `£${n0(a.income)}` : '–', a.employed != null ? `${Math.round(a.employed)}%` : '–', a.price ? `£${n0(a.price)}` : '–']), widths: [30, 15, 20, 15, 20] },
  ] } : null;

  // Market and ownership
  {
    const m = ls?.market || {}, rows: [string, string][] = [];
    if (m.sales) rows.push(['Residential sales', `${n0(m.sales.count)} within ${n0(m.sales.radius)} m${m.sales.since ? ` since ${m.sales.since}` : ''}; median £${n0(m.sales.medianPerSqft)} per sq ft`]);
    if (m.listings) rows.push(['Listings', `${n0(m.listings.count)} within ${n0(m.listings.radius)} m; median £${n0(m.listings.medianPerSqm)} per m²`]);
    if (ls?.ownership?.titles) rows.push(['Ownership', `${n0(ls.ownership.titles)} registered titles${ls.ownership.owners?.length ? `; owners include ${ls.ownership.owners.slice(0, 4).map((o: any) => o.name).join(', ')}` : ''}`]);
    M.market = rows.length ? { id: 'market', title: 'Market and ownership', blocks: [{ k: 'facts', rows }] } : null;
  }

  // The emerging scheme
  {
    const mp = c?.masterplan, pb = c?.proposedBlocks, blocks: Blk[] = [];
    if (mp?.schedule) {
      const s = mp.schedule;
      blocks.push({ k: 'facts', rows: has([
        ['Homes', `${n0(s.homes)} (${n0(s.houseHomes)} houses, ${n0(s.apartmentHomesFromBlocks)} apartments)`],
        ['Density', `${s.grossDwellingsPerHa ?? '–'} homes a hectare gross, ${s.netDwellingsPerHa ?? '–'} net`],
        ['Affordable', mp.affordable ? `${n0(mp.affordable.homes)} homes (${pct(mp.affordable.share)})` : '–'],
        ['Open space', Object.entries(s.openSpaceM2 || {}).map(([k, v]) => `${k} ${n0(v as number)} m²`).join('; ') || '–'],
        ['Population (estimate)', n0(s.populationEstimate)],
        ['Parking', `about ${n0(s.parkingSpacesEstimate)} spaces needed${s.parkingSpacesDrawn?.total ? `; ${n0(s.parkingSpacesDrawn.total)} drawn` : ''}`],
        ['Trees', mp.trees ? `${n0(mp.trees.count)}, canopy ${pct(mp.trees.canopyCoverShareOfSite)} of the site` : '–'],
      ]) });
      if (mp.note) blocks.push({ k: 'note', t: mp.note });
    }
    if (pb?.totals) blocks.push({ k: 'h', t: 'Massing' }, { k: 'facts', rows: has([
      ['Floor area', `${n0(pb.totals.floorAreaM2)} m²`],
      ['By use', Object.entries(pb.totals.byUse || {}).map(([k, v]) => `${k} ${n0(v as number)} m²`).join('; ')],
      ['Homes', n0(pb.totals.homes)],
      ['Plot ratio', String(pb.totals.plotRatio ?? '–')],
      ['Tallest', `${pb.totals.tallestM} m`],
    ]) });
    M.scheme = blocks.length ? { id: 'scheme', title: 'The emerging scheme', blocks } : null;
  }
  return M;
}

// ------------------------------------------------------------------ the services

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

export const SERVICES: ServiceDef[] = [
  {
    id: 'planning', name: 'Planning', blurb: 'Policy position, planning history and the planning case',
    modules: ['planning', 'constraints', 'applications'], figs: [], map: { view: 'context', layers: ['green-belt', 'article-4-direction-area', 'brownfield-land', 'conservation-area'] },
    ask: (c) => {
      const pol = c?.planningAndMarket?.policy || {}, out: string[] = [];
      if (pol.supply?.years != null) out.push(pol.supply.years < 5 ? `With ${pol.supply.years} years of housing land supply, how much weight does the tilted balance carry here?` : `With ${pol.supply.years} years of supply, what makes the case for this site beyond the plan?`);
      out.push('Which allocations, emerging policies or site briefs should the appraisal align with?', 'What does the planning history on and around the site tell us about what the council will support?');
      return out;
    },
  },
  {
    id: 'sustainability', name: 'Sustainability and ESG', blurb: 'Energy, water, climate, nature and travel',
    modules: ['energy', 'water', 'nature', 'travel'], figs: ['flood'], map: { view: 'context', layers: ['flood-risk-zone', 'site-of-special-scientific-interest', 'local-nature-reserve', 'ancient-woodland'] },
    ask: (c) => {
      const out = ['What net zero, energy and certification ambitions should the place commit to?'];
      if (c?.planningAndMarket?.energy?.substations?.[0]) out.push(`Does the grid headroom at ${c.planningAndMarket.energy.substations[0].name} support an all-electric place, or is on-site generation needed?`);
      if (c?.surfaceWaterRiskOnRedLine) out.push('How should drainage and flood risk shape the layout and its open space?');
      out.push('What biodiversity net gain can be delivered on site, and what would need to go off site?');
      return out;
    },
  },
  {
    id: 'economics', name: 'Economics', blurb: 'Economic need, impact and market context',
    modules: ['people', 'deprivation', 'profiles', 'market', 'scheme'], figs: ['imd'], map: { view: 'wide', layers: [] },
    ask: () => ['What is the economic need the place answers: jobs, skills, homes, investment?', 'Which impacts should be modelled (construction, operation, spending, spillover), and against what baseline?', 'Which local and regional strategies does the place need to show it fits?'],
  },
  {
    id: 'landscapeTownscape', name: 'Landscape & Townscape', blurb: 'Landscape character, topography, green infrastructure and views',
    modules: ['townscape', 'topography', 'nature'], figs: ['3d'], map: { view: 'context', three: true, layers: ['tree-preservation-zone', 'ancient-woodland', 'park-and-garden', 'local-nature-reserve'] },
    ask: (c) => {
      const out = ['What is the landscape character of the site and its setting, and which features should be kept?', 'Which views into and out of the site matter, and from where?'];
      if (c?.groundLevelsAOD?.fall > 3) out.push(`The ground falls ${c.groundLevelsAOD.fall} m across the site: how should levels shape the layout?`);
      return out;
    },
  },
  {
    id: 'heritage', name: 'Heritage and Townscape', blurb: 'Heritage assets, their settings and the townscape',
    modules: ['heritage', 'heights', 'townscape'], figs: ['axo'], map: { view: 'context', three: true, layers: ['conservation-area', 'listed-building', 'scheduled-monument', 'park-and-garden', 'world-heritage-site'] },
    ask: (c) => {
      const n = (c?.designations?.onRedLine || []).filter((x: any) => HERITAGE.test(x.type)).length;
      return [n ? `${plural(n, 'heritage designation')} on the red line: what is their significance and how could the scheme reveal it?` : 'Which heritage assets nearby have settings the scheme could affect?', 'What heights and massing would the townscape accept, and where?', 'Which parts of the place’s history could become part of its identity?'];
    },
  },
  {
    id: 'comms', name: 'Strategic Communications', blurb: 'Who lives and works here, and how to engage them',
    modules: ['people', 'deprivation', 'applications'], figs: [], map: { view: 'wide', layers: [] },
    ask: () => ['Who are the key stakeholders: councillors, community groups, businesses, neighbours?', 'What has local reaction to recent applications nearby been, and what are the likely concerns?', 'What engagement would build trust early: who, when and how?'],
  },
  {
    id: 'design', name: 'Landscape & Design', blurb: 'Urban design, movement, open space and the emerging masterplan',
    modules: ['movement', 'townscape', 'scheme'], figs: ['plan', 'walk'], map: { view: 'site', layers: [] },
    ask: () => ['What are the key routes and connections the place should make or repair?', 'What density, building types and open space suit the place?', 'Which place principles should the framework masterplan test?'],
  },
];

export const freshServices = (): Record<string, ServiceAnswer> =>
  Object.fromEntries(SERVICES.map((s) => [s.id, { on: true, name: s.name, lead: '', input: '', questions: '' }]));

/** A service's questions: the team's own if written, otherwise the ones the data suggests. */
export const questionsFor = (def: ServiceDef | undefined, ans: ServiceAnswer, c: Ctx) =>
  (ans.questions.trim() ? ans.questions.split(/\n+/).map((x) => x.replace(/^\s*[-•*]\s*/, '').trim()).filter(Boolean) : def ? def.ask(c) : []);

/** Everything the analysis offers a service, for reading through in the wizard (no cross-references). */
export function serviceEvidence(id: string, c: Ctx): Module[] {
  const def = SERVICES.find((s) => s.id === id), M = modules(c);
  return def ? def.modules.map((m) => M[m]).filter((m): m is Module => !!m) : [];
}

// ------------------------------------------------------------------ the brief

export interface BriefInput {
  aspire: { project: string; client: string; type: string; ambition: string; success: string; audiences: string[]; preparedBy: string; date: string };
  services: Record<string, ServiceAnswer>;
  order?: string[];
  heard: string; readyToBecome: string;
  prompts: { title: string; evidence: string; question: string; on: boolean }[];
  nextSteps: string;
}

export const lines = (s: string) => s.split(/\n+/).map((x) => x.replace(/^\s*[-•*]\s*/, '').trim()).filter(Boolean);

/** The services switched on, in order, with their definitions (custom services have none). */
export function activeServices(A: BriefInput): { id: string; def?: ServiceDef; ans: ServiceAnswer }[] {
  const ids = A.order?.length ? A.order : Object.keys(A.services);
  return ids.filter((id) => A.services[id]?.on).map((id) => ({ id, def: SERVICES.find((s) => s.id === id), ans: A.services[id] }));
}

/** The whole brief as sections. Evidence shown under one service is referred to, not repeated, under later ones. */
export function buildBrief(A: BriefInput, c: Ctx): Section[] {
  const a = A.aspire, M = modules(c), out: Section[] = [];
  const shown = new Map<string, string>();
  out.push({
    id: 'ambition', kicker: 'Aspire', title: 'Ambition', figs: [], map: { view: 'site', layers: [] },
    lead: a.ambition ? lines(a.ambition)[0] : undefined,
    blocks: [
      ...(a.ambition ? lines(a.ambition).slice(1).map((t) => ({ k: 'p', t }) as Blk) : [{ k: 'note', t: 'To agree with the client.' } as Blk]),
      ...(a.success ? [{ k: 'h', t: 'What success looks like' } as Blk, { k: 'bullets', items: lines(a.success) } as Blk] : []),
      ...(a.audiences.length ? [{ k: 'h', t: 'Who it is for' } as Blk, { k: 'p', t: a.audiences.join(', ') + '.' } as Blk] : []),
    ],
  });
  const glance: [string, string][] = has([
    ['Place', c?.place || a.project],
    ['Council', c?.planningAndMarket?.site?.district || c?.localPlanningAuthority || '–'],
    ['Wards', (c?.planningAndMarket?.site?.wards || []).join(', ')],
    ['Site area (red line)', c?.redLine ? `${ha(c.redLine.areaM2)} (${n0(c.redLine.perimeterM)} m boundary)` : '–'],
    ['Study area', c?.studyArea ? `${c.studyArea.kind}, ${ha(c.studyArea.areaM2)}` : '–'],
    ['Nearest station', c?.gettingAbout?.nearestStation ? `${c.gettingAbout.nearestStation.name} (${c.gettingAbout.nearestStation.kind}), ${n0(c.gettingAbout.nearestStation.distanceM)} m` : '–'],
  ]);
  out.push({ id: 'site', kicker: 'The site', title: 'The site at a glance', figs: ['axo'], map: { view: 'site', three: true, layers: [] }, blocks: [{ k: 'facts', rows: glance }, { k: 'fig', id: 'axo', caption: `Axonometric of the site and study area, ${c?.place || a.project}`, source: 'allto: Place; OpenStreetMap; Environment Agency LIDAR where measured' }] });

  const FIG: Record<FigureKind, [string, string]> = {
    axo: ['Axonometric of the site and study area', 'allto: Place; OpenStreetMap'],
    plan: ['Figure-ground plan of the study area', 'allto: Place; OpenStreetMap'],
    '3d': ['3D view of the site and its surroundings', 'allto: Place; OpenStreetMap'],
    imd: ['English Indices of Deprivation 2019 around the site', 'MHCLG'],
    flood: ['Risk of flooding from surface water', 'Environment Agency'],
    walk: ['Walking reach from the site at 4.8 km/h', 'allto: Place; OpenStreetMap street network'],
  };
  const usedFigs = new Set<FigureKind>(['axo']);
  for (const { id, def, ans } of activeServices(A)) {
    const blocks: Blk[] = [], figs: FigureKind[] = [];
    for (const mid of def?.modules || []) {
      const m = M[mid];
      if (!m) continue;
      if (shown.has(mid)) { blocks.push({ k: 'see', t: `${m.title}: see ${shown.get(mid)}.` }); continue; }
      shown.set(mid, ans.name);
      blocks.push({ k: 'h', t: m.title }, ...m.blocks);
      for (const f of m.figs || []) if (!usedFigs.has(f) && (def?.figs || []).includes(f)) (usedFigs.add(f), figs.push(f), blocks.push({ k: 'fig', id: f, caption: FIG[f][0], source: FIG[f][1] }));
    }
    for (const f of def?.figs || []) if (!usedFigs.has(f)) (usedFigs.add(f), figs.push(f), blocks.push({ k: 'fig', id: f, caption: FIG[f][0], source: FIG[f][1] }));
    blocks.push({ k: 'h', t: `${ans.name} input` }, { k: 'input', who: ans.lead ? `${ans.name} (${ans.lead})` : ans.name, text: ans.input });
    const q = questionsFor(def, ans, c);
    if (q.length) blocks.push({ k: 'h', t: `Questions for ${ans.name}` }, { k: 'questions', items: q });
    out.push({ id: 'svc-' + id, service: id, kicker: ans.name, title: ans.name, lead: def?.blurb, blocks, figs, map: def?.map || { view: 'site', layers: [] } });
  }

  if (A.heard.trim() || A.readyToBecome.trim())
    out.push({ id: 'heard', kicker: 'Listen', title: 'What we heard', figs: [], map: { view: 'context', layers: [] }, blocks: [
      { k: 'bullets', items: lines(A.heard) },
      ...(A.readyToBecome.trim() ? [{ k: 'h', t: 'What the place seems ready to become' } as Blk, ...lines(A.readyToBecome).map((t) => ({ k: 'p', t }) as Blk)] : []),
    ] });
  const prompts = A.prompts.filter((x) => x.on && (x.title.trim() || x.question.trim()));
  if (prompts.length)
    out.push({ id: 'prompts', kicker: 'Promise', title: 'Prompts for the Place Promise', lead: 'Questions the evidence raises, to test with the client and the community in the Place Workshop.', figs: [], map: { view: 'site', layers: [] }, blocks: prompts.flatMap((x, i) => [
      { k: 'h', t: `${i + 1}. ${x.title}` } as Blk,
      ...(x.evidence.trim() ? [{ k: 'note', t: x.evidence } as Blk] : []),
      ...(x.question.trim() ? [{ k: 'p', t: x.question } as Blk] : []),
    ]) });
  if (A.nextSteps.trim()) out.push({ id: 'next', kicker: 'Next', title: 'Next steps', figs: [], map: { view: 'site', layers: [] }, blocks: [{ k: 'bullets', items: lines(A.nextSteps) }] });
  return out;
}
