// The Place Diagnostic: a guided run from Aspire through the evidence once a site is analysed, ending in the place
// appraisal brief: an internal note with a section for each Turley service taking part (placed in the InDesign
// template) and the same sections as a presentation in allto: Present. Answers are kept per site (and travel in the
// .allto project file); figures are captured from the map when asked for, or at export.

import { copyEmail, emlFile, serviceEmail } from './email';
import { SERVICES, buildBrief, freshServices, questionsFor, serviceEvidence, type Blk, type BriefInput, type FigureKind, type ServiceAnswer } from './appraisal';

type Ctx = any; // the site context Place builds for the site assistant (main.ts siteContext)
/** A figure; a flat one also carries where it sits on the ground (corners TL, TR, BR, BL and the area it shows). */
export interface Figure { src: string; w: number; h: number; geo?: { corners: number[][]; area: number[][] } }

export interface Prompt { id: string; title: string; evidence: string; question: string; on: boolean; custom?: boolean }
export interface Answers extends BriefInput {
  prompts: Prompt[];
  figures: Record<FigureKind, boolean>;
  /** In Present, each service's scene shows the team's input with the evidence in a drop-down, or everything open. */
  presentEvidence?: 'dropdown' | 'open';
}

export const FIGURES: { id: FigureKind; label: string; note: string }[] = [
  { id: 'axo', label: 'Axonometric of the site and study area', note: 'The drawing, with the red line' },
  { id: 'plan', label: 'Figure-ground plan', note: 'Buildings and streets' },
  { id: '3d', label: '3D view', note: 'Buildings at their heights' },
  { id: 'imd', label: 'Deprivation map', note: 'English Indices of Deprivation 2019' },
  { id: 'flood', label: 'Surface water flood risk', note: 'Environment Agency' },
  { id: 'walk', label: 'Walking reach', note: '5, 10 and 15 minutes from the site' },
];
const TYPES = ['New neighbourhood', 'Employment district', 'Innovation campus', 'Town centre', 'Destination', 'Regeneration project', 'Mixed-use scheme', 'Other'];
const AUDIENCES = ['Residents', 'Workers', 'Occupiers', 'Investors', 'Visitors', 'Communities'];
const STEPS = [
  { id: 'aspire', title: 'Aspire', sub: 'What the client wants to achieve' },
  { id: 'services', title: 'Services', sub: 'Who contributes to the appraisal' },
  { id: 'evidence', title: 'The evidence', sub: 'What the site analysis gives each service' },
  { id: 'figures', title: 'The place in pictures', sub: 'Figures for the brief' },
  { id: 'inputs', title: 'Service inputs', sub: 'Each service’s section: evidence, input and questions' },
  { id: 'heard', title: 'What we heard', sub: 'From the client and those who know the place' },
  { id: 'prompts', title: 'Prompts for the Place Promise', sub: 'Questions the evidence raises' },
  { id: 'export', title: 'The brief', sub: 'For InDesign, and as a presentation' },
];
export const DEFAULT_NEXT = 'Place Workshop: test the prompts with the client team, live in Place.\nListen: an allto consultation with the people who know the place.\nPromise and Distil: agree what the place will offer, for whom, and the principles and tests that follow.';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const pct = (x: number) => `${Math.round(x * 100)}%`;
const today = () => new Date().toISOString().slice(0, 10);

// ------------------------------------------------------------------ prompts from the evidence

/** Questions the data raises, each with the evidence behind it. Prompts, not conclusions. */
export function suggestPrompts(ctx: Ctx): Prompt[] {
  const out: Prompt[] = [];
  const add = (id: string, title: string, evidence: string, question: string) => out.push({ id, title, evidence, question, on: true });
  const pp = ctx?.peopleAndPlace, ls = ctx?.planningAndMarket, ts = ctx?.townscape, pt = ctx?.publicTransportAccess;
  // Two neighbourhoods: incomes (Landstack) or deprivation (census areas)
  const areas = (ls?.people || []).filter((a: any) => a.income);
  if (areas.length >= 2) {
    const hi = areas.reduce((a: any, b: any) => (b.income > a.income ? b : a)), lo = areas.reduce((a: any, b: any) => (b.income < a.income ? b : a));
    if (hi.income / lo.income >= 1.2)
      add('edges', 'A place between different neighbourhoods', `Median household incomes of £${hi.income.toLocaleString('en-GB')} (${hi.name}) and £${lo.income.toLocaleString('en-GB')} (${lo.name}) in the areas covering the site.`, 'Who is the place for, and how does it connect both edges rather than face one?');
  } else if (pp?.neighbourhoods?.length) {
    const d = pp.neighbourhoods.map((n: any) => n.imdDecile2019).filter((x: any) => x);
    if (d.length && Math.min(...d) <= 3 && Math.max(...d) >= 6)
      add('edges', 'A place between different neighbourhoods', `Neighbourhoods around the site range from deprivation decile ${Math.min(...d)} to ${Math.max(...d)} (1 is the most deprived 10% in England).`, 'Who is the place for, and how does it connect communities with very different circumstances?');
  }
  const sh = pp?.shares;
  if (sh) {
    if (sh.age?.under15 < 0.1 && sh.accommodation?.flats > 0.6)
      add('families', 'Few families nearby', `Only ${pct(sh.age.under15)} of people around the site are under 15, and ${pct(sh.accommodation.flats)} of homes are flats.`, 'Is this a place for families, and if so what would make them choose it and stay?');
    else if (sh.age?.under15 > 0.2)
      add('families', 'A young population', `${pct(sh.age.under15)} of people around the site are under 15.`, 'What do children and families here need from the place: schools, play, safe routes?');
    if (sh.tenure?.privateRented > 0.4)
      add('stay', 'A renting, moving population', `${pct(sh.tenure.privateRented)} of households around the site rent privately.`, 'What would make people put down roots here?');
    if (sh.householdsWithoutACar > 0.4)
      add('carfree', 'Many households without a car', `${pct(sh.householdsWithoutACar)} of households around the site have no car.`, 'Which walking, cycling and public transport links would most change how the place is chosen?');
    if (sh.travelToWork?.home > 0.35)
      add('daytime', 'People working from home', `${pct(sh.travelToWork.home)} of working residents nearby work mainly from home.`, 'What daytime life does the place need: workspace, cafés, services within a short walk?');
  }
  const stations = pt?.stationsWithin12MinWalk || [];
  if (pt && !stations.length) add('transit', 'Rail and tram just out of reach', 'No station or tram stop within a 12-minute walk of the site.', 'Which links to the nearest stations would change who chooses the place?');
  else if (stations.length) add('transit', 'A connected location', `${stations[0].name} (${stations[0].kind}) is about ${Math.round(stations[0].minutes)} minutes’ walk from the site.`, 'How should the place make the most of that connection, and greet people arriving by it?');
  const weak = (ls?.movement?.connectivity || []).map((c: any) => c.weakest).filter(Boolean).sort((a: any, b: any) => a[1] - b[1])[0];
  if (weak && weak[1] < 70) add('access', `Weakest on foot: ${weak[0]}`, `Walking access to ${weak[0]} scores ${weak[1]}, the lowest of the site’s connectivity scores (DfT, higher is better).`, `Should the place provide for ${weak[0]} itself, or connect to it better?`);
  const sw = ctx?.surfaceWaterRiskOnRedLine;
  if (sw) {
    const any = (sw.High?.share || 0) + (sw.Medium?.share || 0) + (sw.Low?.share || 0);
    if (any > 0.1) add('water', 'Water on the site', `${pct(any)} of the red line has some surface water flood risk (high ${pct(sw.High?.share || 0)}).`, 'Can a blue-green structure organise the place and its drainage at once?');
  }
  const canal = (ls?.nature?.linear || []).find((l: any) => /canal|river/i.test(l.kind));
  if (canal) add('waterfront', 'A waterside asset', `${canal.m} m of ${canal.kind} runs through the site.`, 'Is the water the place’s defining asset, and how does the place open onto it?');
  if (ts?.redLine && ts.redLine.plotRatioEstimate < 0.5 && ts.studyArea?.plotRatioEstimate > ts.redLine.plotRatioEstimate)
    add('intensity', 'Room to intensify', `An estimated plot ratio of about ${ts.redLine.plotRatioEstimate} on the site against ${ts.studyArea.plotRatioEstimate} around it.`, 'What density and character suit the place, and what does it need to support?');
  const heritage = (ctx?.designations?.onRedLine || []).length + ((ls?.constraints || []).find((c: any) => /listed|conservation/.test(c.type))?.count || 0);
  if (heritage) add('heritage', 'Heritage to build on', `${heritage} heritage designation${heritage > 1 ? 's' : ''} on or around the site.`, 'How does the place’s history become part of its offer, not only a constraint?');
  const del = ls?.policy?.delivery;
  if (del?.pct != null && del.pct < 100) add('delivery', 'Delivery pressure', `The council delivered ${Math.round(del.pct)}% of its housing requirement in ${del.year}${del.consequence ? ` (${del.consequence.toLowerCase()})` : ''}.`, 'How can the Promise use that momentum without losing quality?');
  const sub = ls?.energy?.substations?.[0];
  if (sub?.headroomMVA > 10) add('energy', 'Power capacity nearby', `${sub.name}, ${sub.m.toLocaleString('en-GB')} m away, has an estimated ${sub.headroomMVA} MVA of demand headroom.`, 'Is a low-carbon, all-electric place part of what it can promise?');
  return out;
}

// ------------------------------------------------------------------ the wizard

export function createPlaceDiagnostic(opts: {
  siteId: () => string; siteName: () => string; ready: () => boolean; context: () => Ctx | null;
  axoSVG: () => string | null; capture: (k: 'plan' | '3d' | 'imd' | 'flood' | 'walk') => Promise<Figure | null>;
  status: () => { walk: boolean; lidar: boolean; landstack: string; people: boolean };
  run: { walk: () => Promise<void>; lidar: () => Promise<void>; landstack: () => Promise<void> };
  whoAmI: () => Promise<string>; toast: (m: string) => void;
  toPresent: (sections: ReturnType<typeof buildBrief>, figs: Partial<Record<FigureKind, Figure>>, A: Answers) => Promise<string>;
}) {
  const key = () => 'ultrahand:placediag:' + opts.siteId();
  let A: Answers | null = null, step = 0, figs: Partial<Record<FigureKind, Figure>> = {}, busy = '', svcTab = '';
  let root: HTMLElement | null = null;

  const fresh = (): Answers => ({
    aspire: { project: opts.siteName(), client: '', type: TYPES[0], ambition: '', success: '', audiences: ['Residents', 'Communities'], preparedBy: '', date: today() },
    services: freshServices(), order: SERVICES.map((s) => s.id),
    figures: { axo: true, plan: true, '3d': false, imd: true, flood: true, walk: true },
    heard: '', readyToBecome: '', prompts: [], nextSteps: DEFAULT_NEXT,
  });
  function load() {
    try {
      const j = JSON.parse(localStorage.getItem(key()) || 'null'), f = fresh();
      if (!j || !j.aspire) A = f;
      else {
        const services = { ...f.services, ...(j.services || {}) };
        const order = [...(j.order || []), ...Object.keys(services)].filter((id, i, all) => services[id] && all.indexOf(id) === i);
        A = { ...f, ...j, aspire: { ...f.aspire, ...j.aspire }, figures: { ...f.figures, ...j.figures }, services, order };
        delete (A as any).include; // answers saved before services came in
      }
    } catch {
      A = fresh();
    }
  }
  const save = () => {
    try { localStorage.setItem(key(), JSON.stringify(A)); } catch { /* storage blocked */ }
  };
  const on = () => A!.order!.filter((id) => A!.services[id]?.on);

  function open() {
    load();
    figs = {};
    step = 0;
    if (!A!.aspire.preparedBy) opts.whoAmI().then((e) => { if (e && A && !A.aspire.preparedBy) ((A.aspire.preparedBy = e), save(), step === 0 && render()); }).catch(() => {});
    root?.remove();
    root = document.createElement('div');
    root.className = 'pd';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-labelledby', 'pdTitle');
    document.body.appendChild(root);
    root.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
    render();
  }
  function close() {
    save();
    root?.remove();
    root = null;
  }

  // ---- step bodies
  const field = (id: string, label: string, value: string, opts2: { area?: boolean; placeholder?: string; type?: string; rows?: number } = {}) =>
    `<label class="pd-field"><span>${label}</span>${opts2.area ? `<textarea id="${id}" rows="${opts2.rows || 4}" placeholder="${esc(opts2.placeholder || '')}">${esc(value)}</textarea>` : `<input id="${id}" type="${opts2.type || 'text'}" value="${esc(value)}" placeholder="${esc(opts2.placeholder || '')}">`}</label>`;

  function aspireHTML() {
    const a = A!.aspire;
    return `<p class="pd-lead">Agree what the client wants to achieve and what success looks like for the scheme and the place.</p>
      <div class="pd-grid2">${field('pdProject', 'Project', a.project)}${field('pdClient', 'Client', a.client, { placeholder: 'Who the appraisal is for' })}</div>
      <label class="pd-field"><span>Kind of place</span><select id="pdType">${TYPES.map((t) => `<option${t === a.type ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
      ${field('pdAmbition', 'What does the client want to achieve?', a.ambition, { area: true, placeholder: 'e.g. A new neighbourhood of around 1,000 homes that the market and the council both back…' })}
      ${field('pdSuccess', 'What would success look like, for the scheme and the place?', a.success, { area: true, placeholder: 'e.g. Sales and lettings ahead of plan; a place local people use and recommend…' })}
      <fieldset class="pd-checks"><legend>Who is it for?</legend>${AUDIENCES.map((x) => `<label><input type="checkbox" data-aud="${x}"${a.audiences.includes(x) ? ' checked' : ''}> ${x}</label>`).join('')}</fieldset>
      <div class="pd-grid2">${field('pdBy', 'Prepared by', a.preparedBy)}${field('pdDate', 'Date', a.date, { type: 'date' })}</div>`;
  }

  function servicesHTML() {
    const ids = A!.order!;
    return `<p class="pd-lead">Choose the services that will contribute to the appraisal. Each gets its own section in the brief, with the evidence it needs from the site analysis, space for the team’s input and questions to answer. Name a lead for each.</p>
      <div class="pd-svcs">${ids.map((id, i) => {
        const s = A!.services[id], def = SERVICES.find((d) => d.id === id);
        return `<div class="pd-svc${s.on ? '' : ' off'}">
          <label class="pd-inc"><input type="checkbox" data-son="${id}"${s.on ? ' checked' : ''}> Include</label>
          <input class="pd-sn" data-sname="${id}" value="${esc(s.name)}" aria-label="Service name">
          <input class="pd-sl" data-slead="${id}" value="${esc(s.lead)}" placeholder="Lead" aria-label="${esc(s.name)} lead">
          <span class="pd-sm"><button class="ghost" data-sup="${i}" aria-label="Move ${esc(s.name)} up"${i ? '' : ' disabled'}>↑</button><button class="ghost" data-sdown="${i}" aria-label="Move ${esc(s.name)} down"${i < ids.length - 1 ? '' : ' disabled'}>↓</button>${s.custom ? `<button class="ghost" data-sdel="${id}" aria-label="Remove ${esc(s.name)}">Remove</button>` : ''}</span>
          <small>${esc(def ? def.blurb : 'Your own section: the team’s input and questions, with no evidence drawn in.')}</small>
        </div>`;
      }).join('')}</div>
      <div class="row"><button class="ghost" id="pdAddSvc">Add a service</button></div>`;
  }

  function evidenceHTML() {
    const c = opts.context(), st = opts.status();
    const row = (name: string, have: boolean, detail: string, action = '') =>
      `<div class="pd-ev${have ? ' have' : ''}"><span class="pd-dot" aria-hidden="true">${have ? '✓' : '·'}</span><div class="pd-ev-t"><b>${name}</b><small>${detail}</small>${action}</div></div>`;
    const t = c?.townscape, pp = c?.peopleAndPlace, pt = c?.publicTransportAccess, sw = c?.surfaceWaterRiskOnRedLine, ls = c?.planningAndMarket;
    const run = (what: string, label: string) => `<button class="ghost pd-run" data-run="${what}"${busy ? ' disabled' : ''}>${busy === what ? 'Working…' : label}</button>`;
    return `<p class="pd-lead">The site analysis each service draws on. Add any that are missing: the more there is, the more each section of the brief fills itself in.</p>
      ${row('Site and townscape', !!t, t ? `${c.buildings.inStudyArea} buildings in the study area (${c.studyArea.kind}); coverage ${pct(t.studyArea.coverage)}, about ${t.studyArea.meanStoreys} storeys on average` : 'From the analysis')}
      ${row('People and place', !!pp, pp ? `Census 2021 for ${pp.neighbourhoods.length} neighbourhoods: ${pp.residents.toLocaleString('en-GB')} residents; deprivation 2019` : st.people ? '' : 'Still reading the census figures…')}
      ${row('Movement', !!pt, `${pt ? `${pt.stationsWithin12MinWalk.length ? `${pt.stationsWithin12MinWalk[0].name} ${Math.round(pt.stationsWithin12MinWalk[0].minutes)} min walk` : 'No station within a 12-minute walk'}; ${c.gettingAbout?.busStopsWithin400m ?? 0} bus stops within 400 m` : 'Public transport access'}. Walking reach: ${c?.walkingReach ? `${c.walkingReach.bands.map((b: any) => `${b.streetsAndPathsKm} km in ${b.minutes} min`).join(', ')}` : 'not yet'}`, c?.walkingReach ? '' : run('walk', 'Add walking reach from the site'))}
      ${row('Environment', !!sw || !!c?.groundLevelsAOD, `${sw ? `Surface water risk on ${pct((sw.High?.share || 0) + (sw.Medium?.share || 0) + (sw.Low?.share || 0))} of the red line` : 'Surface water risk'}; ${c?.groundLevelsAOD ? `ground ${c.groundLevelsAOD.min} to ${c.groundLevelsAOD.max} m AOD` : 'ground levels not measured'}; ${(c?.designations?.onRedLine || []).length} designations on the red line`, c?.groundLevelsAOD ? '' : run('lidar', 'Measure heights and ground with LIDAR'))}
      ${row('Planning, market and infrastructure (Landstack)', !!ls, ls ? `${ls.site?.district || ''}: ${ls.planning?.onSite ?? 0} applications on the site, ${ls.policy?.policies?.length || 0} policies, sales and listings, energy, biodiversity baseline, ownership` : st.landstack === 'connect' || st.landstack === 'off' ? 'Landstack isn’t connected: see Planning and market in the site summary' : 'Planning history, policy, market, energy, biodiversity, ownership', ls ? '' : run('landstack', 'Read from Landstack'))}
      ${row('Masterplan sketch', !!(c?.masterplan || c?.proposedBlocks), c?.masterplan || c?.proposedBlocks ? 'The masterplan and massing drawn in Place, with their schedule' : 'Draw one in Place to bring its schedule into the brief')}`;
  }

  function figuresHTML() {
    const f = A!.figures;
    return `<p class="pd-lead">Pick the figures for the brief. They’re captured from the map as it is now; capture again after changes. Any not captured here are captured at export.</p>
      <div class="pd-figs">${FIGURES.map((x) => `<label class="pd-fig${figs[x.id] ? ' got' : ''}"><input type="checkbox" data-fig="${x.id}"${f[x.id] ? ' checked' : ''}>
        <span class="pd-thumb">${figs[x.id] ? `<img src="${figs[x.id]!.src}" alt="">` : '<span>Not captured</span>'}</span><b>${x.label}</b><small>${x.note}</small></label>`).join('')}</div>
      <div class="row"><button class="solid" id="pdCapture"${busy ? ' disabled' : ''}>${busy === 'figures' ? 'Capturing…' : 'Capture the figures'}</button></div>`;
  }

  /** One block of evidence as HTML, for reading through in the wizard. */
  const blkHTML = (b: Blk): string => {
    if (b.k === 'p') return `<p>${esc(b.t)}</p>`;
    if (b.k === 'note' || b.k === 'see') return `<p class="pd-note">${esc(b.t)}</p>`;
    if (b.k === 'h') return `<h5>${esc(b.t)}</h5>`;
    if (b.k === 'facts') return `<table class="pd-tab facts">${b.rows.filter(([, v]) => v && v !== '–').map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</table>`;
    if (b.k === 'table') return `<table class="pd-tab"><tr>${b.head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr>${b.rows.map((r) => `<tr>${r.map((x) => `<td>${esc(x)}</td>`).join('')}</tr>`).join('')}</table>`;
    if (b.k === 'bullets') return `<ul>${b.items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`;
    return '';
  };
  function inputsHTML() {
    const ids = on();
    if (!ids.length) return '<p class="pd-lead">No services chosen. Go back to step 2 to choose some.</p>';
    if (!ids.includes(svcTab)) svcTab = ids[0];
    const s = A!.services[svcTab], def = SERVICES.find((d) => d.id === svcTab), c = opts.context();
    const ev = def ? serviceEvidence(svcTab, c) : [];
    const q = questionsFor(def, s, c).join('\n');
    return `<p class="pd-lead">Each service’s section of the brief. Read through the evidence drawn from the site, then add the team’s input (or send it to them with <b>Copy for email</b>) and set the questions they need to answer.</p>
      <div class="pd-tabs" role="tablist">${ids.map((id) => `<button role="tab" data-svc="${id}" class="${id === svcTab ? 'on' : ''}${A!.services[id].input.trim() ? ' done' : ''}" aria-selected="${id === svcTab}">${esc(A!.services[id].name)}</button>`).join('')}</div>
      <div class="pd-svcbody">
        <div class="pd-evid">${ev.length ? ev.map((m) => `<section><h4>${esc(m.title)}</h4>${m.blocks.map(blkHTML).join('')}</section>`).join('') : `<p class="pd-note">${def ? 'Nothing from the analysis for this service yet: add evidence at step 3.' : 'A section of your own: no evidence is drawn in.'}</p>`}</div>
        <div class="pd-svcin">
          ${field('pdSvcInput', `${esc(s.name)} input${s.lead ? ` <em>· ${esc(s.lead)}</em>` : ''}`, s.input, { area: true, rows: 8, placeholder: 'The team’s findings, opportunities and constraints. One point per line. Left blank, the brief marks the space for them to fill in.' })}
          ${field('pdSvcQ', 'Questions for the team', q, { area: true, rows: 5 })}
          <div class="row"><button class="ghost" id="pdCopySvc" title="Copies this section as a formatted email: the questions first, then the ambition, the site and the evidence in tables">Copy for email</button><button class="ghost" id="pdEmlSvc" title="Downloads this section as an email draft that opens in Outlook ready to address and send">Email draft (.eml)</button></div>
        </div>
      </div>`;
  }

  function heardHTML() {
    return `<p class="pd-lead">What the client, the council, residents and others who know the place have said, and first thoughts on what it is ready to become.</p>
      ${field('pdHeard', 'Notes from conversations and site visits', A!.heard, { area: true, placeholder: 'One point per line works well in the brief.' })}
      ${field('pdReady', 'What does the place seem ready to become?', A!.readyToBecome, { area: true, placeholder: 'First thoughts, to test in the Place Workshop.' })}`;
  }

  function promptsHTML() {
    if (!A!.prompts.length) A!.prompts = suggestPrompts(opts.context());
    return `<p class="pd-lead">Questions the evidence raises, to test with the client and the community. Edit any, untick those that don’t fit, or add your own.</p>
      <div class="pd-prompts">${A!.prompts.map((p, i) => `<div class="pd-prompt${p.on ? '' : ' off'}" data-i="${i}">
        <label class="pd-inc"><input type="checkbox" data-pon="${i}"${p.on ? ' checked' : ''}> Include</label>
        <input class="pd-pt" data-pt="${i}" value="${esc(p.title)}" aria-label="Prompt title">
        <textarea class="pd-pe" data-pe="${i}" rows="2" aria-label="Evidence">${esc(p.evidence)}</textarea>
        <input class="pd-pq" data-pq="${i}" value="${esc(p.question)}" aria-label="Question">
      </div>`).join('') || '<p class="muted">No prompts suggested from the data yet. Add your own.</p>'}</div>
      <div class="row"><button class="ghost" id="pdAddPrompt">Add a prompt</button><button class="ghost" id="pdRefresh">Suggest again from the data</button></div>`;
  }

  function exportHTML() {
    const a = A!.aspire, ids = on(), np = A!.prompts.filter((p) => p.on).length, nf = Object.values(A!.figures).filter(Boolean).length;
    const waiting = ids.filter((id) => !A!.services[id].input.trim()).map((id) => A!.services[id].name);
    return `<p class="pd-lead">An internal briefing note for the place team, ready to place in the InDesign template, and the same sections as a presentation in allto: Present.</p>
      <ul class="pd-sum"><li><b>${esc(a.project)}</b> · ${esc(a.type)}${a.client ? ` · for ${esc(a.client)}` : ''}${a.preparedBy ? ` · prepared by ${esc(a.preparedBy)}` : ''}</li>
        <li>${ids.length} service${ids.length === 1 ? '' : 's'}: ${esc(ids.map((id) => A!.services[id].name).join(', ') || 'none')}</li>
        ${waiting.length ? `<li>Still to add their input (marked in the brief): ${esc(waiting.join(', '))}</li>` : ''}
        <li>${nf} figure${nf === 1 ? '' : 's'} and ${np} prompt${np === 1 ? '' : 's'}</li></ul>
      ${field('pdNext', 'Next steps', A!.nextSteps, { area: true })}
      <div class="pd-out">
        <div><b>For InDesign</b><small>A zip: the brief in Word, with named paragraph styles to map onto the template, and every figure as a full-size file (the axonometric also as SVG).</small>
          <div class="row"><button class="solid" id="pdExport"${busy ? ' disabled' : ''}>${busy === 'export' ? 'Writing the brief…' : 'Download for InDesign (.zip)'}</button><button class="ghost" id="pdExportDocx"${busy ? ' disabled' : ''}>Word only</button></div></div>
        <div><b>As a presentation</b><small>Each section becomes a scene in allto: Present: the words on the left, the map on the right, showing the site and the designations each service looks at. No questions or feedback.</small>
          <fieldset class="pd-checks pd-radio"><legend>Each service’s scene shows</legend>
            <label><input type="radio" name="pdPev" value="dropdown"${A!.presentEvidence !== 'open' ? ' checked' : ''}> The team’s input, with the evidence in a “How did we reach this?” drop-down</label>
            <label><input type="radio" name="pdPev" value="open"${A!.presentEvidence === 'open' ? ' checked' : ''}> The evidence and the input, all open</label>
          </fieldset>
          <div class="row"><button class="solid" id="pdPresent"${busy ? ' disabled' : ''}>${busy === 'present' ? 'Building the presentation…' : 'Send to allto: Present'}</button></div></div>
      </div>
      <p class="hint" id="pdExportMsg" role="status"></p>`;
  }

  function render() {
    if (!root || !A) return;
    const s = STEPS[step];
    const body = [aspireHTML, servicesHTML, evidenceHTML, figuresHTML, inputsHTML, heardHTML, promptsHTML, exportHTML][step]();
    root.innerHTML = `<div class="pd-card">
      <header class="pd-head"><div><p class="pd-eyebrow">Place appraisal · ${esc(opts.siteName())}</p><h2 id="pdTitle">${s.title}</h2><p class="pd-sub">${s.sub}</p></div><button class="ghost pd-x" id="pdClose">Close</button></header>
      <div class="pd-body"><ol class="pd-steps">${STEPS.map((x, i) => `<li><button data-step="${i}" class="${i === step ? 'on' : ''}${i < step ? ' done' : ''}"><span>${i + 1}</span>${x.title}</button></li>`).join('')}</ol>
      <div class="pd-main" tabindex="-1">${body}</div></div>
      <footer class="pd-foot"><button class="ghost" id="pdBack"${step === 0 ? ' disabled' : ''}>Back</button><span class="pd-count">Step ${step + 1} of ${STEPS.length}</span>${step < STEPS.length - 1 ? '<button class="solid" id="pdNextBtn">Next</button>' : '<span></span>'}</footer></div>`;
    bind();
  }

  const val = (id: string) => (root!.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>('#' + id)?.value ?? '');
  /** Read the step's fields into the answers. */
  function collect() {
    if (!root || !A) return;
    const id = STEPS[step].id;
    if (id === 'aspire') {
      Object.assign(A.aspire, { project: val('pdProject'), client: val('pdClient'), type: val('pdType'), ambition: val('pdAmbition'), success: val('pdSuccess'), preparedBy: val('pdBy'), date: val('pdDate') || today() });
      A.aspire.audiences = [...root.querySelectorAll<HTMLInputElement>('[data-aud]')].filter((x) => x.checked).map((x) => x.dataset.aud!);
    }
    if (id === 'services')
      for (const sid of A.order!) {
        const s = A.services[sid];
        s.on = !!root.querySelector<HTMLInputElement>(`[data-son="${sid}"]`)?.checked;
        s.name = root.querySelector<HTMLInputElement>(`[data-sname="${sid}"]`)?.value.trim() || s.name;
        s.lead = root.querySelector<HTMLInputElement>(`[data-slead="${sid}"]`)?.value ?? s.lead;
      }
    if (id === 'figures') root.querySelectorAll<HTMLInputElement>('[data-fig]').forEach((x) => (A!.figures[x.dataset.fig as FigureKind] = x.checked));
    if (id === 'inputs' && svcTab && A.services[svcTab] && root.querySelector('#pdSvcInput')) {
      const s = A.services[svcTab], def = SERVICES.find((d) => d.id === svcTab);
      s.input = val('pdSvcInput');
      const q = val('pdSvcQ').trim();
      // Keep the suggested questions live (they follow the data) unless the team has changed them.
      s.questions = def && q === def.ask(opts.context()).join('\n') ? '' : q;
    }
    if (id === 'heard') ((A.heard = val('pdHeard')), (A.readyToBecome = val('pdReady')));
    if (id === 'prompts')
      A.prompts.forEach((p, i) => {
        p.on = !!root!.querySelector<HTMLInputElement>(`[data-pon="${i}"]`)?.checked;
        p.title = root!.querySelector<HTMLInputElement>(`[data-pt="${i}"]`)?.value ?? p.title;
        p.evidence = root!.querySelector<HTMLTextAreaElement>(`[data-pe="${i}"]`)?.value ?? p.evidence;
        p.question = root!.querySelector<HTMLInputElement>(`[data-pq="${i}"]`)?.value ?? p.question;
      });
    if (id === 'export') {
      A.nextSteps = val('pdNext');
      const pev = root.querySelector<HTMLInputElement>('input[name="pdPev"]:checked');
      if (pev) A.presentEvidence = pev.value === 'open' ? 'open' : 'dropdown';
    }
    save();
  }
  const go = (i: number) => {
    collect();
    step = Math.max(0, Math.min(STEPS.length - 1, i));
    render();
    root?.querySelector<HTMLElement>('.pd-main')?.focus();
  };

  async function captureAll(only?: FigureKind[]) {
    const want = (only ?? FIGURES.map((f) => f.id)).filter((k) => A!.figures[k]);
    // Walking reach wanted but not yet worked out: work it out from the site first, so it is never left out.
    if (want.includes('walk') && !opts.context()?.walkingReach) {
      try { await opts.run.walk(); } catch (e) { console.warn('Walking reach could not be worked out', e); }
    }
    for (const k of want) {
      if (k === 'axo') {
        const svg = opts.axoSVG();
        const f = svg ? await svgToPng(svg, 2000) : null;
        if (f) figs.axo = f;
      } else {
        if (k === 'walk' && !opts.context()?.walkingReach) continue;
        const f = await opts.capture(k);
        if (f) figs[k] = f;
      }
    }
  }
  /** Capture any chosen figure not yet captured, with the wizard out of the way. */
  async function ensureFigures() {
    const missing = FIGURES.map((f) => f.id).filter((k) => A!.figures[k] && !figs[k]);
    if (!missing.length) return;
    root!.style.visibility = 'hidden';
    try { await captureAll(missing); } finally { root!.style.visibility = ''; }
  }
  const slug = () => (A!.aspire.project || 'site').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'site';
  /** The brief's sections, with only the figures chosen. */
  const sections = () => {
    const ss = buildBrief(A!, opts.context());
    ss.forEach((s) => (s.blocks = s.blocks.filter((b) => b.k !== 'fig' || A!.figures[b.id])));
    return ss;
  };
  const chosenFigs = () => Object.fromEntries(Object.entries(figs).filter(([k]) => A!.figures[k as FigureKind])) as Partial<Record<FigureKind, Figure>>;
  const download = (blob: Blob, name: string) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  };
  /** Run an export step with the buttons busy, then say how it went. */
  async function doing(what: string, fn: () => Promise<string>) {
    collect();
    busy = what;
    render();
    let said = '', stale = false;
    try {
      said = await fn();
    } catch (e) {
      console.error(`Place appraisal: ${what} failed`, e); // the full error, for whoever looks into it
      // allto was updated after this page opened: the export code it asks for has been replaced by a newer version.
      stale = isStaleChunk(e);
      said = stale ? 'allto has been updated since this page was opened. Reload to export: your answers are saved.' : `That didn’t work: ${(e as Error)?.message || e}`;
    }
    busy = '';
    render();
    const m = root?.querySelector<HTMLElement>('#pdExportMsg');
    if (m) {
      m.textContent = said;
      if (stale) {
        const b = document.createElement('button');
        b.className = 'ghost';
        b.textContent = 'Reload';
        b.style.marginLeft = '10px';
        b.onclick = () => (save(), location.reload());
        m.appendChild(b);
      }
    }
  }

  function bind() {
    const r = root!;
    r.querySelector('#pdClose')!.addEventListener('click', close);
    r.querySelector('#pdBack')?.addEventListener('click', () => go(step - 1));
    r.querySelector('#pdNextBtn')?.addEventListener('click', () => go(step + 1));
    r.querySelectorAll<HTMLButtonElement>('[data-step]').forEach((b) => b.addEventListener('click', () => go(+b.dataset.step!)));
    r.addEventListener('change', () => collect(), { once: false });
    r.querySelectorAll<HTMLButtonElement>('[data-run]').forEach((b) =>
      b.addEventListener('click', async () => {
        const what = b.dataset.run as 'walk' | 'lidar' | 'landstack';
        collect();
        busy = what;
        render();
        try {
          await opts.run[what]();
          if (what === 'landstack' && opts.status().landstack !== 'done') opts.toast('Landstack couldn’t be read: see Planning and market in the site summary.');
        } catch (e) {
          opts.toast(String((e as Error)?.message || e));
        }
        busy = '';
        render();
      }),
    );
    // services: reorder, add, remove
    const move = (i: number, d: number) => {
      collect();
      const o = A!.order!, j = i + d;
      if (j < 0 || j >= o.length) return;
      [o[i], o[j]] = [o[j], o[i]];
      render();
    };
    r.querySelectorAll<HTMLButtonElement>('[data-sup]').forEach((b) => b.addEventListener('click', () => move(+b.dataset.sup!, -1)));
    r.querySelectorAll<HTMLButtonElement>('[data-sdown]').forEach((b) => b.addEventListener('click', () => move(+b.dataset.sdown!, 1)));
    r.querySelectorAll<HTMLButtonElement>('[data-sdel]').forEach((b) => b.addEventListener('click', () => {
      collect();
      delete A!.services[b.dataset.sdel!];
      A!.order = A!.order!.filter((x) => x !== b.dataset.sdel);
      render();
    }));
    r.querySelector('#pdAddSvc')?.addEventListener('click', () => {
      collect();
      const id = 'own' + Date.now();
      A!.services[id] = { on: true, name: 'New service', lead: '', input: '', questions: '', custom: true } as ServiceAnswer;
      A!.order!.push(id);
      render();
      r.querySelector<HTMLInputElement>(`[data-sname="${id}"]`)?.select();
    });
    // service inputs: tabs, copy
    r.querySelectorAll<HTMLButtonElement>('[data-svc]').forEach((b) => b.addEventListener('click', () => {
      collect();
      svcTab = b.dataset.svc!;
      render();
    }));
    /** This service's section as an email: what we need from them, the ambition, the site and the evidence. */
    const svcEmail = () => {
      const s = A!.services[svcTab], def = SERVICES.find((d) => d.id === svcTab), c = opts.context(), a = A!.aspire;
      const site = buildBrief(A!, c).find((x) => x.id === 'site')?.blocks.find((x) => x.k === 'facts');
      return serviceEmail({
        project: a.project, client: a.client, type: a.type, ambition: a.ambition, service: s.name, lead: s.lead,
        questions: questionsFor(def, s, c), input: s.input, glance: site && site.k === 'facts' ? site.rows : [],
        evidence: def ? serviceEvidence(svcTab, c) : [], landstack: !!c?.planningAndMarket,
      });
    };
    r.querySelector('#pdCopySvc')?.addEventListener('click', async () => {
      collect();
      const name = A!.services[svcTab].name;
      try {
        const how = await copyEmail(svcEmail());
        opts.toast(how === 'html' ? `Copied the ${name} section as a formatted email: paste it into a new message.` : `Copied the ${name} section as plain text (this browser can’t copy formatting).`);
      } catch {
        opts.toast('Couldn’t copy: your browser blocked the clipboard. Try Email draft instead.');
      }
    });
    r.querySelector('#pdEmlSvc')?.addEventListener('click', () => {
      collect();
      const m = svcEmail();
      download(emlFile(m), `${slug()}-${A!.services[svcTab].name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}.eml`);
      opts.toast('Saved an email draft: open it to address and send (Outlook opens it ready to send).');
    });
    r.querySelector('#pdCapture')?.addEventListener('click', async () => {
      collect();
      busy = 'figures';
      render();
      root!.style.visibility = 'hidden'; // the map shows through while it is framed and captured
      try {
        await captureAll();
      } finally {
        root!.style.visibility = '';
        busy = '';
        render();
      }
    });
    r.querySelector('#pdAddPrompt')?.addEventListener('click', () => {
      collect();
      A!.prompts.push({ id: 'own' + Date.now(), title: 'Your prompt', evidence: '', question: '', on: true, custom: true });
      render();
    });
    r.querySelector('#pdRefresh')?.addEventListener('click', () => {
      collect();
      const own = A!.prompts.filter((p) => p.custom);
      A!.prompts = [...suggestPrompts(opts.context()), ...own];
      render();
    });
    r.querySelector('#pdExport')?.addEventListener('click', () => doing('export', async () => {
      await ensureFigures();
      const { briefingPack } = await import('./briefing');
      const name = `${slug()}-place-appraisal-brief.zip`;
      download(await briefingPack(A!, opts.context(), sections(), chosenFigs(), A!.figures.axo ? opts.axoSVG() : null, slug()), name);
      return `Saved ${name}: the Word brief, the figures and a READ ME on placing it in InDesign.`;
    }));
    r.querySelector('#pdExportDocx')?.addEventListener('click', () => doing('export', async () => {
      await ensureFigures();
      const { briefingNote } = await import('./briefing');
      const name = `${slug()}-place-appraisal-brief.docx`;
      download(await briefingNote(A!, opts.context(), sections(), chosenFigs()), name);
      return `Saved ${name}.`;
    }));
    r.querySelector('#pdPresent')?.addEventListener('click', () => doing('present', async () => {
      await ensureFigures();
      return opts.toPresent(sections(), chosenFigs(), A!);
    }));
  }

  return { open, close, suggestPrompts };
}

/** A failed dynamic import because the site was updated after the page loaded (the old file is gone). */
export const isStaleChunk = (e: unknown) => /dynamically imported module|Importing a module script failed|error loading dynamically imported|Unable to preload CSS/i.test(String((e as Error)?.message || e));

/** An SVG drawing as a PNG (for Word, which needs a picture). */
export function svgToPng(svg: string, maxWidth: number): Promise<Figure | null> {
  return new Promise((res) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, maxWidth / (img.width || maxWidth));
      const c = document.createElement('canvas');
      c.width = Math.round((img.width || maxWidth) * k);
      c.height = Math.round((img.height || maxWidth * 0.6) * k);
      const g = c.getContext('2d')!;
      g.fillStyle = '#fff';
      g.fillRect(0, 0, c.width, c.height);
      g.drawImage(img, 0, 0, c.width, c.height);
      res({ src: c.toDataURL('image/png'), w: c.width, h: c.height });
    };
    img.onerror = () => res(null);
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  });
}
