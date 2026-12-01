// The Place Diagnostic briefing note, as a Word document. Built in the browser with docx (loaded only when a note is
// exported). Plain, editable styles so a team can brand it in Word.
import {
  AlignmentType, BorderStyle, Document, Footer, HeadingLevel, ImageRun, LineRuleType, Packer, PageNumber, Paragraph, ShadingType,
  Table, TableCell, TableRow, TextRun, WidthType,
} from 'docx';
import { FIGURES, type Answers, type Figure } from './placediag';

type Ctx = any;
type Block = Paragraph | Table;

const INK = '1F2A2E', MUTED = '5B6B70', RED = 'C8102E', RULE = 'D5DCDE', TINT = 'F2F5F6';
const FONT = 'Arial';
const pct = (x: number | null | undefined) => (x == null ? '–' : `${Math.round(x * 100)}%`);
const n0 = (x: number | null | undefined) => (x == null ? '–' : Math.round(x).toLocaleString('en-GB'));
const ha = (m2: number | null | undefined) => (m2 == null ? '–' : `${(m2 / 10000).toFixed(2)} ha`);

const p = (text: string, o: { bold?: boolean; italic?: boolean; color?: string; size?: number; after?: number } = {}) =>
  new Paragraph({ spacing: { after: o.after ?? 120 }, children: [new TextRun({ text, bold: o.bold, italics: o.italic, color: o.color, size: o.size })] });
const h1 = (text: string) => new Paragraph({ heading: HeadingLevel.HEADING_1, spacing: { before: 360, after: 120 }, keepNext: true, children: [new TextRun(text)] });
const h2 = (text: string) => new Paragraph({ heading: HeadingLevel.HEADING_2, spacing: { before: 200, after: 80 }, keepNext: true, children: [new TextRun(text)] });
const bullet = (text: string, lead?: string) =>
  new Paragraph({ bullet: { level: 0 }, spacing: { after: 60 }, children: lead ? [new TextRun({ text: lead, bold: true }), new TextRun(text)] : [new TextRun(text)] });
const lines = (s: string) => s.split(/\n+/).map((x) => x.replace(/^\s*[-•*]\s*/, '').trim()).filter(Boolean);
const note = (text: string) => p(text, { italic: true, color: MUTED, size: 18 });

const cellBorders = { top: { style: BorderStyle.SINGLE, size: 4, color: RULE }, bottom: { style: BorderStyle.SINGLE, size: 4, color: RULE }, left: { style: BorderStyle.NIL, size: 0, color: 'FFFFFF' }, right: { style: BorderStyle.NIL, size: 0, color: 'FFFFFF' } };
const cell = (text: string, o: { head?: boolean; width?: number } = {}) =>
  new TableCell({
    borders: cellBorders,
    width: o.width ? { size: o.width, type: WidthType.PERCENTAGE } : undefined,
    shading: o.head ? { type: ShadingType.CLEAR, color: 'auto', fill: TINT } : undefined,
    margins: { top: 60, bottom: 60, left: 100, right: 100 },
    children: [new Paragraph({ children: [new TextRun({ text, bold: o.head, size: 19 })] })],
  });
/** A table with a header row (none when head is null); widths in percent. */
function table(head: string[] | null, rows: string[][], widths?: number[], labelCol = false): Table {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      ...(head ? [new TableRow({ tableHeader: true, children: head.map((h, i) => cell(h, { head: true, width: widths?.[i] })) })] : []),
      ...rows.map((r) => new TableRow({ cantSplit: true, children: r.map((t, i) => cell(t, { width: widths?.[i], head: labelCol && i === 0 })) })),
    ],
  });
}
/** Two columns of facts: a label and its value. */
const facts = (rows: [string, string][]) => table(null, rows.filter(([, v]) => v && v !== '–'), [34, 66], true);
const spacer = () => new Paragraph({ spacing: { after: 120 }, children: [] });

function bytes(dataUrl: string): Uint8Array {
  const b = atob(dataUrl.split(',')[1]);
  const out = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
  return out;
}
let figN = 0;
/** A figure, full text width, with a numbered caption. */
function figure(f: Figure | undefined, caption: string, source: string): Block[] {
  if (!f) return [];
  const w = 600, h = Math.round((w * f.h) / f.w);
  figN++;
  return [
    new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 120, after: 60 }, keepNext: true, children: [new ImageRun({ type: f.src.startsWith('data:image/png') ? 'png' : 'jpg', data: bytes(f.src), transformation: { width: w, height: Math.min(h, 760) } })] }),
    new Paragraph({ spacing: { after: 200 }, children: [new TextRun({ text: `Figure ${figN}. `, bold: true, size: 18, color: MUTED }), new TextRun({ text: `${caption}. `, size: 18, color: MUTED }), new TextRun({ text: `Source: ${source}.`, size: 18, color: MUTED, italics: true })] }),
  ];
}

// ------------------------------------------------------------------ the sections

function siteAtAGlance(c: Ctx, A: Answers): [string, string][] {
  const ls = c?.planningAndMarket, pt = c?.publicTransportAccess;
  return [
    ['Place', c?.place || A.aspire.project],
    ['Council', ls?.site?.district || c?.localPlanningAuthority || '–'],
    ['Wards', (ls?.site?.wards || []).join(', ')],
    ['Site area (red line)', c?.redLine ? `${ha(c.redLine.areaM2)} (${n0(c.redLine.perimeterM)} m boundary)` : '–'],
    ['Study area', c?.studyArea ? `${c.studyArea.kind}, ${ha(c.studyArea.areaM2)}` : '–'],
    ['Location', c?.location ? `${c.location.lat.toFixed(5)}, ${c.location.lng.toFixed(5)}` : '–'],
    ['Nearest station', c?.gettingAbout?.nearestStation ? `${c.gettingAbout.nearestStation.name} (${c.gettingAbout.nearestStation.kind}), ${n0(c.gettingAbout.nearestStation.distanceM)} m` : '–'],
    ['Station within 12 min walk', pt ? (pt.stationsWithin12MinWalk.length ? pt.stationsWithin12MinWalk.map((s: any) => `${s.name} ${Math.round(s.minutes)} min`).join('; ') : 'None') : '–'],
    ['Settlement boundary', ls?.policy?.settlement ? `${ls.policy.settlement[0].toUpperCase()}${ls.policy.settlement.slice(1)}` : '–'],
  ];
}

function townscape(c: Ctx): Block[] {
  const t = c?.townscape, b = c?.buildings;
  if (!t || !b) return [];
  const out: Block[] = [h1('Built form and townscape')];
  out.push(p(`The study area (${c.studyArea.kind}) has ${b.inStudyArea} buildings, ${b.onSite} of them on the site. Buildings cover ${pct(t.studyArea.coverage)} of the land, at about ${t.studyArea.meanStoreys} storeys on average; the median height is ${b.medianHeightM} m and the tallest ${b.tallestM} m.`));
  out.push(table(['', 'Study area', 'Red line'], [
    ['Land', ha(t.studyArea.landM2), ha(t.redLine?.landM2)],
    ['Buildings', n0(t.studyArea.buildings), n0(t.redLine?.buildings)],
    ['Building coverage', pct(t.studyArea.coverage), pct(t.redLine?.coverage)],
    ['Plot ratio (estimate)', String(t.studyArea.plotRatioEstimate ?? '–'), String(t.redLine?.plotRatioEstimate ?? '–')],
    ['Floor area (estimate)', `${n0(t.studyArea.floorAreaEstimateM2)} m²`, `${n0(t.redLine?.floorAreaEstimateM2)} m²`],
    ['Mean storeys', String(t.studyArea.meanStoreys ?? '–'), String(t.redLine?.meanStoreys ?? '–')],
  ], [40, 30, 30]));
  out.push(spacer());
  if (b.heightBands?.length) {
    out.push(h2('Building heights'));
    out.push(table(['Height', 'Buildings', 'Share'], b.heightBands.map((x: any) => [x.label, n0(x.count), pct(x.count / b.inStudyArea)]), [50, 25, 25]));
    out.push(note(`${b.heightsMeasuredByLidar ? `${b.heightsMeasuredByLidar} heights measured by Environment Agency LIDAR; others` : 'Heights'} from OpenStreetMap where recorded. Median footprint ${n0(t.medianFootprintM2)} m²; ${t.streetsAndPathsKmPerKm2} km of streets and paths per km².`));
  }
  return out;
}

function environment(c: Ctx): Block[] {
  const sw = c?.surfaceWaterRiskOnRedLine, g = c?.groundLevelsAOD, d = c?.designations, ls = c?.planningAndMarket;
  const out: Block[] = [h1('Constraints and environment')];
  const rows: [string, string][] = [];
  if (sw) rows.push(['Surface water flood risk on the red line', ['High', 'Medium', 'Low'].map((k) => `${k} ${pct(sw[k]?.share || 0)}`).join(', ')]);
  if (g) rows.push(['Ground levels', `${g.min} to ${g.max} m AOD, a fall of ${g.fall} m${g.over ? ` over ${g.over}` : ''}`]);
  rows.push(['Designations on the red line', (d?.onRedLine || []).length ? d.onRedLine.map((x: any) => `${x.type}: ${x.name}`).join('; ') : 'None found']);
  const around = Object.entries(d?.inStudyArea || {}) as [string, any][];
  if (around.length) rows.push(['In the study area', around.map(([k, v]) => `${k} (${v.count})`).join('; ')]);
  out.push(facts(rows));
  if (ls?.constraints?.length) {
    out.push(h2('Constraints affecting the site (Landstack)'));
    out.push(table(['Constraint', 'Count', 'Examples'], ls.constraints.slice(0, 12).map((x: any) => [x.type.replace(/_/g, ' '), n0(x.count), x.items.slice(0, 3).map((i: any) => `${i.name}${i.grade ? ` (${i.grade})` : ''}`).join('; ')]), [30, 12, 58]));
  }
  const hab = ls?.nature?.habitats || [];
  if (hab.length) {
    out.push(h2('Biodiversity baseline (Landstack)'));
    out.push(table(['Habitat', 'Distinctiveness', 'Area', 'Share'], hab.slice(0, 10).map((x: any) => [x.type, x.band || '–', x.ha != null ? `${x.ha.toFixed(2)} ha` : '–', x.pct != null ? `${Math.round(x.pct)}%` : '–']), [40, 22, 19, 19]));
    if (ls.nature.linear?.length) out.push(note(`Linear features: ${ls.nature.linear.map((l: any) => `${l.kind} ${n0(l.m)} m`).join('; ')}.`));
    if (ls.nature.lnrs) out.push(note(`Local Nature Recovery Strategy: ${ls.nature.lnrs.name} (${ls.nature.lnrs.status}).`));
  }
  return out;
}

function movement(c: Ctx): Block[] {
  const pt = c?.publicTransportAccess, w = c?.walkingReach, ls = c?.planningAndMarket?.movement;
  if (!pt && !w && !ls) return [];
  const out: Block[] = [h1('Movement and access')];
  const rows: [string, string][] = [];
  if (pt) {
    rows.push(['Stations within a 12 min walk', pt.stationsWithin12MinWalk.length ? pt.stationsWithin12MinWalk.map((s: any) => `${s.name} (${s.kind}) ${Math.round(s.minutes)} min`).join('; ') : 'None']);
    rows.push(['Bus stops within a 5 min walk', pt.busStopsWithin5MinWalk.length ? `${pt.busStopsWithin5MinWalk.length}: ${pt.busStopsWithin5MinWalk.slice(0, 4).map((s: any) => s.name).join('; ')}` : 'None']);
  }
  if (c?.gettingAbout) rows.push(['Bus stops within 400 m', n0(c.gettingAbout.busStopsWithin400m)]);
  if (w) rows.push(['Walking reach from the site', w.bands.map((b: any) => `${b.minutes} min: ${b.streetsAndPathsKm} km of streets`).join('; ')]);
  if (ls?.stations?.length) rows.push(['Rail (Landstack)', ls.stations.map((s: any) => `${s.name} ${n0(s.m)} m${s.perHour ? `, ${s.perHour} trains an hour` : ''}`).join('; ')]);
  out.push(facts(rows));
  if (ls?.connectivity?.length) {
    out.push(h2('Connectivity scores (DfT, via Landstack)'));
    out.push(table(['Output area', 'Overall', 'Walking', 'Weakest on foot'], ls.connectivity.map((x: any) => [x.area, n0(x.overall), n0(x.walking), x.weakest ? `${x.weakest[0]} (${x.weakest[1]})` : '–']), [28, 18, 18, 36]));
  }
  if (ls?.summary) out.push(p(ls.summary));
  return out;
}

function people(c: Ctx): Block[] {
  const pp = c?.peopleAndPlace, areas = c?.planningAndMarket?.people || [];
  if (!pp && !areas.length) return [];
  const out: Block[] = [h1('People and community')];
  if (pp) {
    const s = pp.shares;
    out.push(p(`About ${n0(pp.residents)} people in ${n0(pp.households)} households live in the ${pp.neighbourhoods.length} neighbourhoods around the site (${pp.peoplePerHectare} people a hectare).`));
    out.push(facts([
      ['Age', `Under 15 ${pct(s.age?.under15)}; 15 to 64 ${pct(s.age?.age15to64)}; over 65 ${pct(s.age?.over65)}`],
      ['Homes', `Flats ${pct(s.accommodation?.flats)}; terraced or semi ${pct(s.accommodation?.terracedOrSemi)}; detached ${pct(s.accommodation?.detached)}`],
      ['Tenure', `Owned ${pct(s.tenure?.owned)}; shared ownership ${pct(s.tenure?.sharedOwnership)}; social rent ${pct(s.tenure?.socialRented)}; private rent ${pct(s.tenure?.privateRented)}`],
      ['Households without a car', pct(s.householdsWithoutACar)],
      ['Travel to work', `Home ${pct(s.travelToWork?.home)}; walk ${pct(s.travelToWork?.walk)}; cycle ${pct(s.travelToWork?.cycle)}; public transport ${pct(s.travelToWork?.publicTransport)}; car ${pct(s.travelToWork?.car)}`],
    ]));
    out.push(spacer());
    out.push(h2('Deprivation'));
    out.push(table(['Neighbourhood', 'Code', 'IMD 2019 decile'], pp.neighbourhoods.map((x: any) => [x.name, x.code, x.imdDecile2019 ? String(x.imdDecile2019) : '–']), [45, 30, 25]));
    out.push(note('Decile 1 is the most deprived 10% of neighbourhoods in England, 10 the least. Census 2021 figures for the same neighbourhoods.'));
  }
  if (areas.length) {
    out.push(h2('Neighbourhood profiles (Landstack)'));
    out.push(table(['Area', 'Residents', 'Median income', 'Employed', 'House price'], areas.slice(0, 6).map((a: any) => [a.name, n0(a.residents), a.income ? `£${n0(a.income)}` : '–', a.employed != null ? `${Math.round(a.employed)}%` : '–', a.price ? `£${n0(a.price)}` : '–']), [30, 15, 20, 15, 20]));
  }
  return out;
}

function planning(c: Ctx): Block[] {
  const ls = c?.planningAndMarket;
  if (!ls) return [];
  const out: Block[] = [h1('Planning position')];
  const pol = ls.policy || {};
  out.push(facts([
    ['Applications on the site', `${n0(ls.planning?.onSite)} (${n0(ls.planning?.onSiteMajor)} major)`],
    ['Major applications nearby', n0(ls.planning?.nearMajor)],
    ['Five-year housing land supply', pol.supply ? `${pol.supply.years} years${pol.supply.asAt ? ` at ${pol.supply.asAt}` : ''}` : '–'],
    ['Housing Delivery Test', pol.delivery ? `${Math.round(pol.delivery.pct)}% (${pol.delivery.year})${pol.delivery.consequence ? `: ${pol.delivery.consequence}` : ''}` : '–'],
    ['Affordable housing', pol.affordable?.pct != null ? `${pol.affordable.pct}%${pol.affordable.policy ? ` (${pol.affordable.policy})` : ''}` : '–'],
    ['Community Infrastructure Levy', typeof pol.cil === 'string' ? pol.cil : '–'],
    ['Article 4 directions', (pol.article4 || []).join('; ') || '–'],
  ]));
  if (pol.policies?.length) {
    out.push(h2('Policies covering the site'));
    out.push(table(['Policy', 'Plan', 'Covers'], pol.policies.slice(0, 12).map((x: any) => [x.name, x.plan || '–', x.cover != null ? `${Math.round(x.cover)}%` : '–']), [52, 34, 14]));
  }
  const major = [...(ls.planning?.major || []), ...(ls.planning?.nearby || []).slice(0, 4)];
  if (major.length) {
    out.push(h2('Major applications on and near the site'));
    out.push(table(['Reference', 'Proposal', 'Decision'], major.slice(0, 10).map((a: any) => [a.ref || '–', a.what || '–', [a.decision, a.decided].filter(Boolean).join(', ') || '–']), [20, 58, 22]));
  }
  return out;
}

function market(c: Ctx): Block[] {
  const ls = c?.planningAndMarket;
  if (!ls) return [];
  const rows: [string, string][] = [];
  const m = ls.market || {}, e = ls.energy || {};
  if (m.sales) rows.push(['Residential sales', `${n0(m.sales.count)} within ${n0(m.sales.radius)} m${m.sales.since ? ` since ${m.sales.since}` : ''}; median £${n0(m.sales.medianPerSqft)} per sq ft`]);
  if (m.listings) rows.push(['Listings', `${n0(m.listings.count)} within ${n0(m.listings.radius)} m; median £${n0(m.listings.medianPerSqm)} per m²`]);
  if (e.dno) rows.push(['Network operator', e.dno]);
  if (e.substations?.length) rows.push(['Substations', e.substations.map((s: any) => `${s.name}, ${n0(s.m)} m, ${s.headroomMVA} MVA headroom`).join('; ')]);
  if (e.crossing) rows.push(['Power lines crossing the site', n0(e.crossing)]);
  if (ls.ownership?.titles) rows.push(['Ownership', `${n0(ls.ownership.titles)} registered titles${ls.ownership.owners?.length ? `; owners include ${ls.ownership.owners.slice(0, 4).map((o: any) => o.name).join(', ')}` : ''}`]);
  if (!rows.length) return [];
  return [h1('Market and infrastructure'), facts(rows), ...(e.summary ? [p(e.summary)] : [])];
}

function masterplan(c: Ctx): Block[] {
  const mp = c?.masterplan, pb = c?.proposedBlocks;
  if (!mp && !pb) return [];
  const out: Block[] = [h1('The emerging scheme')];
  if (mp?.schedule) {
    const s = mp.schedule;
    out.push(facts([
      ['Homes', `${n0(s.homes)} (${n0(s.houseHomes)} houses, ${n0(s.apartmentHomesFromBlocks)} apartments)`],
      ['Density', `${s.grossDwellingsPerHa ?? '–'} homes a hectare gross, ${s.netDwellingsPerHa ?? '–'} net`],
      ['Affordable', mp.affordable ? `${n0(mp.affordable.homes)} homes (${pct(mp.affordable.share)})` : '–'],
      ['Open space', Object.entries(s.openSpaceM2 || {}).map(([k, v]) => `${k} ${n0(v as number)} m²`).join('; ') || '–'],
      ['Population (estimate)', n0(s.populationEstimate)],
      ['Parking', `about ${n0(s.parkingSpacesEstimate)} spaces needed${s.parkingSpacesDrawn?.total ? `; ${n0(s.parkingSpacesDrawn.total)} drawn` : ''}`],
      ['Trees', mp.trees ? `${n0(mp.trees.count)}, canopy ${pct(mp.trees.canopyCoverShareOfSite)} of the site` : '–'],
    ]));
    out.push(note(mp.note));
  }
  if (pb?.totals) {
    out.push(h2('Massing'));
    out.push(facts([
      ['Floor area', `${n0(pb.totals.floorAreaM2)} m²`],
      ['By use', Object.entries(pb.totals.byUse || {}).map(([k, v]) => `${k} ${n0(v as number)} m²`).join('; ')],
      ['Homes', n0(pb.totals.homes)],
      ['Plot ratio', String(pb.totals.plotRatio ?? '–')],
      ['Tallest', `${pb.totals.tallestM} m`],
    ]));
  }
  return out;
}

// ------------------------------------------------------------------ the document

export async function briefingNote(A: Answers, c: Ctx, figs: Partial<Record<string, Figure>>): Promise<Blob> {
  figN = 0;
  const a = A.aspire, inc = A.include;
  const fig = (k: string) => (A.figures[k as keyof Answers['figures']] ? figs[k] : undefined);
  const figLabel = (k: string) => FIGURES.find((f) => f.id === k)!.label;
  const date = a.date ? new Date(a.date + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
  const body: Block[] = [];

  // Title block
  body.push(new Paragraph({ spacing: { after: 60 }, children: [new TextRun({ text: 'BRIEFING NOTE', bold: true, color: RED, size: 20, characterSpacing: 40 })] }));
  body.push(new Paragraph({ heading: HeadingLevel.TITLE, spacing: { after: 120 }, children: [new TextRun(`Place Diagnostic: ${a.project || c?.place || 'Site'}`)] }));
  body.push(facts([['Client', a.client], ['Kind of place', a.type], ['Prepared by', a.preparedBy], ['Date', date]]));
  body.push(spacer());

  // Purpose and ambition
  body.push(h1('Purpose'));
  body.push(p(`This note sets out the Aspire and Listen stages of a Place Diagnostic for ${a.project || 'the site'}: what the client wants to achieve, what the evidence says about the place, and the questions to test before agreeing a Place Promise. It is drawn from open data and Ultrahand’s analysis of the site, and is a starting point for the Place Workshop, not a conclusion.`));
  body.push(h1('Ambition'));
  if (a.ambition) body.push(...lines(a.ambition).map((x) => p(x)));
  else body.push(note('To agree with the client.'));
  if (a.success) {
    body.push(h2('What success looks like'));
    body.push(...lines(a.success).map((x) => bullet(x)));
  }
  if (a.audiences.length) {
    body.push(h2('Who it is for'));
    body.push(p(a.audiences.join(', ') + '.'));
  }

  // The site
  body.push(h1('The site at a glance'));
  body.push(facts(siteAtAGlance(c, A)));
  body.push(...figure(fig('axo'), `${figLabel('axo')}, ${c?.place || ''}`, 'Ultrahand; OpenStreetMap; Environment Agency LIDAR where measured'));

  if (inc.planning) body.push(...planning(c));
  if (inc.townscape) {
    body.push(...townscape(c));
    body.push(...figure(fig('plan'), 'Figure-ground plan of the study area', 'Ultrahand; OpenStreetMap'));
    body.push(...figure(fig('3d'), '3D view of the site and its surroundings', 'Ultrahand; OpenStreetMap'));
  }
  if (inc.environment) {
    body.push(...environment(c));
    body.push(...figure(fig('flood'), 'Risk of flooding from surface water', 'Environment Agency'));
  }
  if (inc.movement) {
    body.push(...movement(c));
    if (c?.walkingReach) body.push(...figure(fig('walk'), 'Walking reach from the site at 4.8 km/h', 'Ultrahand; OpenStreetMap street network'));
  }
  if (inc.people) {
    body.push(...people(c));
    body.push(...figure(fig('imd'), 'English Indices of Deprivation 2019 around the site', 'MHCLG'));
  }
  if (inc.planning) body.push(...market(c));
  if (inc.masterplan) body.push(...masterplan(c));

  // Listen
  if (A.heard.trim() || A.readyToBecome.trim()) {
    body.push(h1('What we heard'));
    body.push(...lines(A.heard).map((x) => bullet(x)));
    if (A.readyToBecome.trim()) {
      body.push(h2('What the place seems ready to become'));
      body.push(...lines(A.readyToBecome).map((x) => p(x)));
    }
  }

  // Prompts
  const prompts = A.prompts.filter((x) => x.on && (x.title.trim() || x.question.trim()));
  if (prompts.length) {
    body.push(h1('Prompts for the Place Promise'));
    body.push(new Paragraph({ spacing: { after: 120 }, keepNext: true, children: [new TextRun('Questions the evidence raises, to test with the client and the community in the Place Workshop.')] }));
    prompts.forEach((x, i) => {
      body.push(new Paragraph({ spacing: { before: 160, after: 40 }, keepNext: true, children: [new TextRun({ text: `${i + 1}. ${x.title}`, bold: true, color: INK })] }));
      if (x.evidence.trim()) body.push(p(x.evidence, { color: MUTED, after: 40 }));
      if (x.question.trim()) body.push(p(x.question, { italic: true }));
    });
  }

  if (A.nextSteps.trim()) {
    body.push(h1('Next steps'));
    body.push(...lines(A.nextSteps).map((x) => bullet(x)));
  }

  // Sources
  body.push(h1('Sources and limits'));
  const sources: string[] = [...(c?.sources || []), 'Census 2021 (ONS); English Indices of Deprivation 2019 (MHCLG)', 'Surface water flood risk: Environment Agency'];
  if (fig('imd') || fig('flood')) sources.push('Basemap © Mapbox © OpenStreetMap contributors');
  [...new Set(sources)].forEach((s) => body.push(bullet(s)));
  (c?.caveats || []).forEach((s: string) => body.push(bullet(s)));
  if (c?.planningAndMarket) body.push(bullet('Landstack data is licensed for internal use: check the licence before sharing this note outside the team.'));

  const doc = new Document({
    creator: a.preparedBy || 'allto Ultrahand',
    title: `Place Diagnostic: ${a.project}`,
    description: 'Place Diagnostic briefing note from allto Ultrahand',
    styles: {
      default: { document: { run: { font: FONT, size: 21, color: INK }, paragraph: { spacing: { line: 276, lineRule: LineRuleType.AUTO } } } },
      paragraphStyles: [
        { id: 'Title', name: 'Title', basedOn: 'Normal', next: 'Normal', run: { font: FONT, size: 44, bold: true, color: INK } },
        { id: 'Heading1', name: 'Heading 1', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: FONT, size: 30, bold: true, color: INK }, paragraph: { border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: RED, space: 4 } } } },
        { id: 'Heading2', name: 'Heading 2', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: FONT, size: 23, bold: true, color: INK } },
      ],
    },
    sections: [{
      properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 } } },
      footers: {
        default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ text: `Place Diagnostic: ${a.project}  ·  `, size: 16, color: MUTED }), new TextRun({ children: [PageNumber.CURRENT], size: 16, color: MUTED })] })] }),
      },
      children: body,
    }],
  });
  return Packer.toBlob(doc);
}
