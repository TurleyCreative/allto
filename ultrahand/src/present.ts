// The place appraisal as a presentation: each section of the brief becomes a scene in allto: Present, which is the
// consultation editor without the consultation (no questions, feedback or co-design). The words go in the scene's
// text panel; the map on the right flies to the site, its surroundings or the wider area, showing the designations
// each service looks at. Flat figures (figure-ground, flood risk, deprivation, walking reach) are laid on the map
// itself, trimmed to the area they show. The axonometric and the 3D view become Place's model on the map: the study
// area's buildings at their measured heights, rising out of the ground, with the map's own buildings off and the
// surroundings faded (the axonometric scene also turns slowly). Present picks the scenes up from "present:project:incoming" when it next opens.
import type { Feature, FeatureCollection } from 'geojson';
import type { Blk, FigureKind, Section } from './appraisal';
import type { Figure } from './placediag';

export const INCOMING_KEY = 'present:project:incoming';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Figures that go on the map rather than in the text. */
const ON_MAP: FigureKind[] = ['plan', 'flood', 'imd', 'walk'];
const onMap = (k: FigureKind, f?: Figure) => ON_MAP.includes(k) && !!f?.geo;

/** A scene's words: the lead, then the evidence kept short (facts and paragraphs, not big tables), the team's input and figures. */
const MODEL: FigureKind[] = ['axo', '3d'];
/** How a service's scene is written: the team's input with the evidence behind a drop-down, or everything open. */
export type EvidenceMode = 'dropdown' | 'open';
const TCELL = 'padding:5px 6px;border-bottom:1px solid rgba(0,0,0,.12);text-align:left;vertical-align:top;';

function body(s: Section, figs: Partial<Record<FigureKind, Figure>>, pics: Map<FigureKind, string>, modelOn = true, mode: EvidenceMode = 'dropdown', live: Set<FigureKind> = new Set()): string {
  const dropdown = mode === 'dropdown' && !!s.service;
  const input: string[] = [], evidence: string[] = [];
  let facts = 0;
  for (const b of s.blocks as Blk[]) {
    if (b.k === 'p') evidence.push(`<p>${esc(b.t)}</p>`);
    else if (b.k === 'h' && !/ input$|^Questions for /.test(b.t)) evidence.push(`<h3>${esc(b.t)}</h3>`);
    else if (b.k === 'facts' && (dropdown || facts < 3)) {
      const rows = b.rows.filter(([, v]) => v && v !== '–' && (dropdown || v.length < 220)).slice(0, dropdown ? 12 : 6);
      if (rows.length) (facts++, evidence.push(`<ul>${rows.map(([k, v]) => `<li><strong>${esc(k)}:</strong> ${esc(v)}</li>`).join('')}</ul>`));
    } else if (b.k === 'table' && dropdown)
      // Behind the drop-down there's room for the tables too: the data, for those who want it.
      evidence.push(`<table style="width:100%;border-collapse:collapse;font-size:12px;line-height:1.4;margin:4px 0 12px"><tr>${b.head.map((h) => `<th style="${TCELL}font-weight:600">${esc(h)}</th>`).join('')}</tr>${b.rows.slice(0, 12).map((r) => `<tr>${r.map((x) => `<td style="${TCELL}">${esc(x)}</td>`).join('')}</tr>`).join('')}</table>`);
    else if (b.k === 'note' && dropdown) evidence.push(`<p><em>${esc(b.t)}</em></p>`);
    else if (b.k === 'bullets') evidence.push(`<ul>${b.items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`);
    else if (b.k === 'input' && b.text.trim()) input.push(...b.text.split(/\n+/).map((x) => x.replace(/^\s*[-•*]\s*/, '').trim()).filter(Boolean).map((x) => `<p>${esc(x)}</p>`));
    else if (b.k === 'fig' && figs[b.id] && pics.get(b.id) && !onMap(b.id, figs[b.id]) && !live.has(b.id) && !(MODEL.includes(b.id) && modelOn)) evidence.push(`<p><img src="${pics.get(b.id)}" alt="${esc(b.caption)}" style="width:100%;height:auto;display:block;border-radius:4px"><em>${esc(b.caption)}. Source: ${esc(b.source)}.</em></p>`);
  }
  const tidy = (html: string) => html.replace(/<h3>[^<]*<\/h3>(?=<h3>|$)/g, '');
  const lead = s.lead ? `<p><strong>${esc(s.lead)}</strong></p>` : '';
  if (!dropdown) return lead + tidy(evidence.join('') + input.join(''));
  // The team's conclusions up front; how they got there, and the data, a click away.
  const ev = tidy(evidence.join(''));
  return lead + (input.length ? input.join('') : `<p><em>Input from ${esc(s.title)} to follow.</em></p>`)
    + (ev ? `<details style="margin:14px 0 6px;border-top:1px solid rgba(0,0,0,.15);padding-top:10px"><summary style="cursor:pointer;font-weight:600">How did we reach this? Show the evidence</summary><div style="margin-top:10px">${ev}</div></details>` : '');
}

/** A figure as a smaller JPEG for the scene (the brief keeps the full-size PNG). */
function jpeg(f: Figure, maxW = 1400): Promise<string> {
  return new Promise((res) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, maxW / img.width), c = document.createElement('canvas');
      c.width = Math.round(img.width * k);
      c.height = Math.round(img.height * k);
      const g = c.getContext('2d')!;
      g.fillStyle = '#fff';
      g.fillRect(0, 0, c.width, c.height);
      g.drawImage(img, 0, 0, c.width, c.height);
      res(c.toDataURL('image/jpeg', 0.84));
    };
    img.onerror = () => res('');
    img.src = f.src;
  });
}

/** Web Mercator y for a latitude (0 to 1 down the world), so the trim lines up with the map exactly. */
const mercY = (lat: number) => { const s = Math.sin((lat * Math.PI) / 180); return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI); };

/**
 * A flat figure as a map overlay: the picture, transparent outside the area it shows, with a fine white edge so it
 * reads as a sheet laid on the map. WebP keeps the transparency at a fraction of PNG's size.
 */
function overlayImage(f: Figure, maxW = 1800): Promise<string> {
  return new Promise((res) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, maxW / img.width), W = Math.round(img.width * k), H = Math.round(img.height * k);
      const c = document.createElement('canvas');
      c.width = W;
      c.height = H;
      const g = c.getContext('2d')!;
      g.drawImage(img, 0, 0, W, H);
      const [tl, , br] = f.geo!.corners;
      const x = (lng: number) => ((lng - tl[0]) / (br[0] - tl[0])) * W;
      const y = (lat: number) => ((mercY(lat) - mercY(tl[1])) / (mercY(br[1]) - mercY(tl[1]))) * H;
      const path = new Path2D();
      f.geo!.area.forEach(([lng, lat], i) => (i ? path.lineTo(x(lng), y(lat)) : path.moveTo(x(lng), y(lat))));
      path.closePath();
      g.globalCompositeOperation = 'destination-in';
      g.fill(path);
      g.globalCompositeOperation = 'source-over';
      g.strokeStyle = 'rgba(255,255,255,0.95)';
      g.lineWidth = Math.max(2, W / 500);
      g.stroke(path);
      const webp = c.toDataURL('image/webp', 0.86);
      res(webp.startsWith('data:image/webp') ? webp : c.toDataURL('image/png'));
    };
    img.onerror = () => res('');
    img.src = f.src;
  });
}

/** The camera that frames a figure laid on the map: straight down, its corners filling the map half (some 820 px). */
function frameOn(f: Figure) {
  const [tl, , br] = f.geo!.corners, lat = (tl[1] + br[1]) / 2;
  const span = Math.max(Math.abs(br[0] - tl[0]) * 111320 * Math.cos((lat * Math.PI) / 180), Math.abs(tl[1] - br[1]) * 110574 * 1.5);
  // Mapbox GL draws 512 px tiles: 78271.52 m a pixel at zoom 0 on the equator. The capture box has its own margin
  // round the area, so the sheet can be framed a little larger than the map half (some 820 px).
  const zoom = Math.log2((78271.52 * Math.cos((lat * Math.PI) / 180) * 1050) / span);
  return { center: [(tl[0] + br[0]) / 2, lat], zoom: +Math.min(18, Math.max(11, zoom)).toFixed(2), pitch: 0, bearing: 0 };
}

export interface PresentGeo {
  red: number[][] | null;
  centre: [number, number];
  zoomSite: number; // zoom that frames the red line
  designations: FeatureCollection;
  datasets: { id: string; label: string; color: string; kind: string }[];
  study: number[][] | null; // the study area's outline
  buildings: { rings: number[][][]; h: number; minH: number; site: boolean; listed: boolean; name: string; d: number }[];
  /** Place's own map layers as data, drawn in Present with Place's styles (an image is used only where one is missing). */
  layers?: {
    plan: FeatureCollection | null; imd: FeatureCollection | null; imdColours: string[]; flood: string;
    walk: { fc: FeatureCollection; colours: string[]; on: number[]; limit: number } | null; walkAreas: FeatureCollection | null;
    pois?: FeatureCollection | null; // stations, stops and everyday places, as Place shows them
  };
}

/** Coordinates to 6 places (about 10 cm), to keep the presentation small. */
const r6 = (c: any): any => (typeof c[0] === 'number' ? [+c[0].toFixed(6), +c[1].toFixed(6)] : c.map(r6));
const slim = (fc: FeatureCollection, keep: string[]): FeatureCollection => ({
  type: 'FeatureCollection',
  features: fc.features.filter((f) => f.geometry && (f.geometry as any).coordinates).map((f) => ({
    type: 'Feature', geometry: { ...f.geometry, coordinates: r6((f.geometry as any).coordinates) } as any,
    properties: Object.fromEntries(keep.map((k) => [k, f.properties?.[k] ?? null])),
  })),
});

/**
 * The walking reach is thousands of short street pieces; as one line set per time band and 20 m of distance it draws
 * the same, spreads out from the site the same, and is a fraction of the size.
 */
function mergeWalk(fc: FeatureCollection): FeatureCollection {
  const groups = new Map<string, { band: number; d: number; lines: number[][][] }>();
  const r5 = (c: number[]) => [+c[0].toFixed(5), +c[1].toFixed(5)];
  for (const f of fc.features) {
    const g = f.geometry as any, band = +f.properties?.band, d = Math.ceil((+f.properties?.d || 0) / 20) * 20;
    if (!g || !band) continue;
    const key = `${band}:${d}`;
    const grp = groups.get(key) ?? (groups.set(key, { band, d, lines: [] }), groups.get(key)!);
    const parts: number[][][] = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
    for (const line of parts) if (line.length > 1) grp.lines.push(line.map(r5));
  }
  return { type: 'FeatureCollection', features: [...groups.values()].map((x) => ({ type: 'Feature', properties: { band: x.band, d: x.d }, geometry: { type: 'MultiLineString', coordinates: x.lines } })) };
}

/** The data layers for a kind of figure, in the styles Place uses for them; null if Place has no data for it. */
function liveLayers(kind: FigureKind, L: NonNullable<PresentGeo['layers']>, study: number[][] | null): { name: string; source: any; layers: any[]; animate?: any }[] | null {
  const mask = study ? [{ name: 'Outside the study area', source: { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [keyhole(study)] } } }, layers: [{ type: 'fill', paint: { 'fill-color': '#ffffff', 'fill-opacity': 0.55 } }] }] : [];
  if (kind === 'plan' && L.plan)
    // Figure-ground, as Place's plan view: black buildings in the study area, the site's darkest, grey beyond.
    return [{ name: 'Figure-ground (from Place)', source: { type: 'geojson', data: slim(L.plan, ['inStudy', 'inSite', 'listed']) }, layers: [{ type: 'fill', paint: { 'fill-color': ['case', ['all', ['get', 'listed'], ['get', 'inStudy']], '#5d3d7d', ['get', 'inSite'], '#1a1a1a', ['get', 'inStudy'], '#232323', '#c9c9c9'], 'fill-opacity': 1 } }] }, ...mask];
  if (kind === 'flood' && L.flood)
    return [{ name: 'Surface water flood risk (Environment Agency)', source: { type: 'raster', tiles: [L.flood], tileSize: 256, attribution: 'Surface water: © Environment Agency' }, layers: [{ type: 'raster', paint: { 'raster-opacity': 0.7 } }] }, ...mask];
  if (kind === 'imd' && L.imd)
    return [{ name: 'Deprivation, IMD 2019 (from Place)', source: { type: 'geojson', data: slim(L.imd, ['decile', 'name', 'code']) }, layers: [
      { type: 'fill', paint: { 'fill-color': ['match', ['get', 'decile'], ...L.imdColours.slice(1).flatMap((c, i) => [i + 1, c]), '#e4e3df'], 'fill-opacity': 0.45 } },
      { type: 'line', paint: { 'line-color': '#6d1a36', 'line-width': 0.8, 'line-opacity': 0.6 } },
    ] }];
  if (kind === 'walk' && L.walk) {
    const w = L.walk;
    // The streets coloured by how long they take to walk to, spreading out from the site as the scene opens.
    const out: { name: string; source: any; layers: any[]; animate?: any }[] = [{ name: 'Walking reach (from Place)', source: { type: 'geojson', data: mergeWalk(w.fc) }, animate: { prop: 'd', max: w.limit, ms: 2600 }, layers: [{
      type: 'line', filter: ['in', ['get', 'band'], ['literal', w.on]], layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': ['match', ['get', 'band'], 5, w.colours[0], 10, w.colours[1], w.colours[2]], 'line-width': ['interpolate', ['linear'], ['zoom'], 14, ['match', ['get', 'band'], 5, 1.8, 10, 1.2, 0.9], 18, ['match', ['get', 'band'], 5, 4.5, 10, 3, 2.2]] },
    }] }];
    if (L.walkAreas) out.push({ name: 'Walking 5, 10 and 15 minutes (outlines)', source: { type: 'geojson', data: slim(L.walkAreas, ['contour']) }, layers: [{ type: 'line', paint: { 'line-color': '#f08a1c', 'line-width': ['match', ['get', 'contour'], 5, 1.6, 10, 1.3, 1], 'line-dasharray': [1, 2] } }] });
    return out;
  }
  return null;
}

/** One ring that covers a wide box round the area with the area cut out of it (outer one way, the hole the other,
 * joined by a seam), so a single zone can fade everything outside the study area. */
function keyhole(area: number[][], padDeg = 0.03): number[][] {
  const ring = area[0][0] === area[area.length - 1][0] && area[0][1] === area[area.length - 1][1] ? area.slice(0, -1) : area.slice();
  const xs = ring.map((c) => c[0]), ys = ring.map((c) => c[1]);
  const W = Math.min(...xs) - padDeg, E = Math.max(...xs) + padDeg, S = Math.min(...ys) - padDeg, N = Math.max(...ys) + padDeg;
  // The hole runs the opposite way round to the outer box (clockwise against anticlockwise).
  const signed = ring.reduce((a, c, i) => { const d = ring[(i + 1) % ring.length]; return a + (d[0] - c[0]) * (d[1] + c[1]); }, 0); // > 0: clockwise
  const hole = signed > 0 ? ring : ring.slice().reverse();
  const k = hole.reduce((best, c, i) => (c[0] < hole[best][0] ? i : best), 0);
  const fromWest = [...hole.slice(k), ...hole.slice(0, k), hole[k]];
  const mid = [W, hole[k][1]];
  return [[W, S], [E, S], [E, N], [W, N], mid, ...fromWest, mid, [W, S]].map((c) => [+c[0].toFixed(7), +c[1].toFixed(7)]);
}

/** Outer rings of a polygon or multipolygon, leaving out any that are empty or broken (some records have none). */
const isRing = (r: unknown): r is number[][] => Array.isArray(r) && r.length >= 4 && r.every((c) => Array.isArray(c) && typeof c[0] === 'number' && typeof c[1] === 'number');
const rings = (f: Feature): number[][][] => {
  const g = f.geometry as any, c = g?.coordinates;
  const out = g?.type === 'Polygon' && Array.isArray(c) ? [c[0]] : g?.type === 'MultiPolygon' && Array.isArray(c) ? c.map((p: any) => (Array.isArray(p) ? p[0] : null)) : [];
  return out.filter(isRing);
};
/** Where to put a marker for a feature: its point, or the middle of its first outline. */
const pointOf = (f: Feature): number[] | null => {
  const g = f.geometry as any;
  if (g?.type === 'Point' && typeof g.coordinates?.[0] === 'number') return g.coordinates;
  const r = rings(f)[0];
  if (!r) return null;
  const xs = r.map((c) => c[0]), ys = r.map((c) => c[1]);
  return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
};

/** The presentation, in the consultation editor's project format (only the parts that differ from its defaults). */
export async function presentation(sections: Section[], figs: Partial<Record<FigureKind, Figure>>, a: { project: string; client: string; type: string }, geo: PresentGeo, place: string, token = '', mode: EvidenceMode = 'dropdown', contacts: { name: string; role: string }[] = []) {
  const pics = new Map<FigureKind, string>();
  for (const [k, f] of Object.entries(figs) as [FigureKind, Figure][]) pics.set(k, await jpeg(f));
  const stamp = Date.now().toString(36);
  const zoom = { site: geo.zoomSite, context: geo.zoomSite - 1.6, wide: geo.zoomSite - 3.2 };
  const overlays: any[] = [];
  const sceneOf = (sec: Section, i: number) => ({
    id: `pa-${sec.id}-${stamp}`,
    label: sec.kicker,
    title: sec.title,
    body: body(sec, figs, pics, geo.buildings.length > 0, mode, live),
    camera: { zoom: +zoom[sec.map.view].toFixed(2), pitch: sec.map.three ? 50 : sec.map.view === 'site' ? 30 : 0, bearing: sec.map.three ? -20 : 0, duration: 2200, center: null as number[] | null },
    layers: { redline: true, context: false, constraints: sec.map.layers.length > 0, buildings3d: !!sec.map.three || sec.map.view === 'site', orbit: false, buildings: true, feedback: false },
    codesignGroupId: null,
    questions: [],
    _i: i,
  });
  // Place's layers as live data, one set per kind of figure, shared by the scenes that show it.
  const dataLayers: any[] = [], liveByKind = new Map<FigureKind, any[]>(), live = new Set<FigureKind>();
  if (geo.layers) for (const k of ON_MAP) {
    const ls = liveLayers(k, geo.layers, geo.study);
    if (!ls) continue;
    const made = ls.map((l, n) => {
      // The study-area wash is one layer, whichever figures use it.
      const same = l.name === 'Outside the study area' ? dataLayers.find((d) => d.name === l.name) : null;
      if (same) return same;
      const d = { id: `pa-dl-${k}-${n}-${stamp}`, scenes: [] as string[], ...l };
      dataLayers.push(d);
      return d;
    });
    liveByKind.set(k, made);
    live.add(k);
  }
  const scenes: ReturnType<typeof sceneOf>[] = [];
  // Place's model: framed on the study area, seen at an angle.
  const modelScenes: string[] = [];
  const sx = (geo.study || geo.red || [geo.centre]).map((c) => c[0]), sy = (geo.study || geo.red || [geo.centre]).map((c) => c[1]);
  const modelCentre = [(Math.min(...sx) + Math.max(...sx)) / 2, (Math.min(...sy) + Math.max(...sy)) / 2];
  const spanM = Math.max((Math.max(...sx) - Math.min(...sx)) * 111320 * Math.cos((modelCentre[1] * Math.PI) / 180), (Math.max(...sy) - Math.min(...sy)) * 110574, 100);
  const modelZoom = +Math.min(18, Math.max(13, Math.log2((78271.52 * Math.cos((modelCentre[1] * Math.PI) / 180) * 820) / spanM))).toFixed(2);
  for (const [i, sec] of sections.entries()) {
    const sc = sceneOf(sec, i);
    scenes.push(sc);
    const figBlocks = sec.blocks.filter((b): b is Extract<Blk, { k: 'fig' }> => b.k === 'fig' && !!figs[b.id]);
    const flat = figBlocks.filter((b) => live.has(b.id) || onMap(b.id, figs[b.id]));
    // The axonometric or the 3D view: Place's model on the map, on this scene (or one of its own if a plan already has it).
    const three = figBlocks.find((b) => b.id === '3d' || b.id === 'axo');
    // Each flat figure on the map: the first on the section's own scene, any more on scenes that follow it.
    for (const [j, fb] of flat.entries()) {
      const f = figs[fb.id]!, data = live.has(fb.id) ? liveByKind.get(fb.id)! : null;
      const url = data ? '' : await overlayImage(f);
      if (!data && !url) continue;
      const target = j === 0 ? sc : sceneOf({ ...sec, id: `${sec.id}-${fb.id}`, title: fb.caption, lead: undefined, blocks: [], service: undefined }, i);
      if (j > 0) scenes.push(target);
      if (f?.geo) target.camera = { ...target.camera, ...frameOn(f), duration: 2200 };
      else target.camera = { ...target.camera, pitch: 0, bearing: 0, zoom: +(zoom.context - (fb.id === 'walk' ? 1.4 : fb.id === 'imd' ? 0.6 : 0)).toFixed(2) };
      target.layers.buildings3d = false;
      target.body += `<p><em>On the map: ${esc(fb.caption)}. Source: ${esc(fb.source)}.</em></p>`;
      // The data itself, in Place's styles; a picture only where Place had no data to send.
      if (data) data.forEach((d) => (d.scenes.includes(target.id) || d.scenes.push(target.id)));
      else overlays.push({ id: `pa-ov-${fb.id}-${stamp}`, name: fb.caption, url, opacity: 1, scenes: [target.id], global: false, coords: f.geo!.corners.map((c) => [+c[0].toFixed(7), +c[1].toFixed(7)]) });
    }
    // Sections seen in 3D (heritage and townscape) without a model figure of their own still show Place's model.
    if (!three && sec.map.three && geo.buildings.length && !flat.length) {
      Object.assign(sc.layers, { buildings3d: false, modelOnly: true, constraints: true });
      sc.camera = { ...sc.camera, center: modelCentre, zoom: modelZoom, pitch: 55, bearing: -25 };
      modelScenes.push(sc.id);
    }
    if (three && geo.buildings.length) {
      const target = flat.length ? sceneOf({ ...sec, id: `${sec.id}-${three.id}`, title: three.caption, lead: undefined, blocks: [], service: undefined }, i) : sc;
      if (flat.length) scenes.push(target);
      const axo = three.id === 'axo';
      target.camera = { ...target.camera, pitch: axo ? 55 : 60, bearing: axo ? -35 : -25, zoom: modelZoom, center: modelCentre };
      Object.assign(target.layers, { buildings3d: false, orbit: axo, modelOnly: true, constraints: true });
      modelScenes.push(target.id);
      target.body = (flat.length ? '' : target.body) + `<p><em>On the map: ${axo ? 'the site and its study area as a model, turning' : 'the site and its surroundings in 3D'}. Buildings at their recorded or measured heights; the site’s in red, listed buildings in purple. Source: allto: Place; OpenStreetMap; Environment Agency LIDAR where measured.</em></p>`;
    }
  }
  // Designations as Place draws them, shown on the scenes of the services that look at them: areas with a light tint
  // and a dashed edge, listed buildings as circles coloured by grade, brownfield sites as brown circles. A click names
  // the designation.
  const zones: any[] = [], markers: any[] = [];
  for (const d of geo.datasets) {
    const on = scenes.filter((sc) => sections[sc._i].map.layers.includes(d.id)).map((sc) => sc.id);
    if (!on.length) continue;
    const feats = geo.designations.features.filter((f) => f.properties?.dataset === d.id);
    const props = (f: Feature) => ({ name: String(f.properties?.name || f.properties?.reference || d.label), grade: f.properties?.['listed-building-grade'] ?? null, level: f.properties?.['flood-risk-level'] != null ? String(f.properties['flood-risk-level']) : null, kind: d.label });
    if (d.kind === 'point') {
      const pts = feats.map((f) => ({ f, c: pointOf(f) })).filter((x) => x.c).map(({ f, c }) => ({ type: 'Feature', properties: props(f), geometry: { type: 'Point', coordinates: [+c![0].toFixed(6), +c![1].toFixed(6)] } }));
      if (!pts.length) continue;
      const paint = d.id === 'listed-building'
        ? { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 14, 2.5, 18, 6], 'circle-color': ['match', ['get', 'grade'], 'I', '#3b1066', 'II*', '#6a32a0', '#a57cc9'], 'circle-stroke-color': '#fff', 'circle-stroke-width': 1 }
        : { 'circle-radius': 5, 'circle-color': d.color, 'circle-opacity': 0.8, 'circle-stroke-color': '#fff', 'circle-stroke-width': 1 };
      dataLayers.push({ id: `pa-dl-${d.id}-${stamp}`, name: `${d.label} (from Place)`, scenes: on, popup: 'name', source: { type: 'geojson', data: { type: 'FeatureCollection', features: pts } }, layers: [{ type: 'circle', paint }] });
    } else {
      const polys = feats.map((f) => ({ f, r: rings(f) })).filter((x) => x.r.length).map(({ f, r }) => ({ type: 'Feature', properties: props(f), geometry: { type: 'MultiPolygon', coordinates: r.map((ring) => [ring.map((c) => [+c[0].toFixed(6), +c[1].toFixed(6)])]) } }));
      if (!polys.length) continue;
      const color: any = d.id === 'flood-risk-zone' ? ['match', ['get', 'level'], '3', '#1f5fc4', '#7fb2f0'] : d.color;
      dataLayers.push({ id: `pa-dl-${d.id}-${stamp}`, name: `${d.label} (from Place)`, scenes: on, popup: 'name', source: { type: 'geojson', data: { type: 'FeatureCollection', features: polys } }, layers: [
        { type: 'fill', paint: { 'fill-color': color, 'fill-opacity': 0.08 } },
        { type: 'line', paint: { 'line-color': color, 'line-width': 1.5, 'line-dasharray': [3, 2] } },
      ] });
    }
  }
  // Stations, bus stops and everyday places, as Place draws them, on the scene about movement and access: stations
  // larger and named, bus stops small and grey, shops, schools, health and parks in their own colours.
  if (geo.layers?.pois?.features.length) {
    const on = scenes.filter((sc) => sc.id === `pa-${sections[sc._i].id}-${stamp}` && sections[sc._i].blocks.some((b) => b.k === 'h' && b.t === 'Movement and access')).map((sc) => sc.id);
    if (on.length) dataLayers.push({ id: `pa-dl-pois-${stamp}`, name: 'Stations, stops and everyday places (from Place)', scenes: on, popup: 'name', source: { type: 'geojson', data: geo.layers.pois }, layers: [
      { type: 'circle', paint: { 'circle-radius': ['match', ['get', 'cat'], 'rail', 6, 'bus', 3, 3.5], 'circle-color': ['match', ['get', 'cat'], 'rail', '#141414', 'bus', '#555', 'shop', '#f08a1c', 'school', '#2b7bb9', 'health', '#c0392b', 'park', '#3f8f3f', '#888'], 'circle-stroke-color': '#fff', 'circle-stroke-width': 1.2 } },
      { type: 'symbol', filter: ['==', ['get', 'cat'], 'rail'], layout: { 'text-field': ['get', 'name'], 'text-size': 11, 'text-offset': [0, 1.1], 'text-anchor': 'top', 'text-font': ['DIN Pro Medium', 'Arial Unicode MS Regular'] }, paint: { 'text-color': '#141414', 'text-halo-color': '#fff', 'text-halo-width': 1.5 } },
    ] });
  }
  // The model's zones: each building in the study area at its height, rising in nearest the site first, and a pale
  // wash over everything outside the study area. Grouped, so the editor lists them as one item.
  const zoneGroups: any[] = [];
  if (modelScenes.length) {
    const gid = `pa-model-${stamp}`;
    zoneGroups.push({ id: gid, name: 'Model of the study area (from Place)', collapsed: true });
    const bz = (r: number[][]) => r.map((c) => [+c[0].toFixed(7), +c[1].toFixed(7)]);
    const lb = { enabled: false, layout: 'popover', heading: '', subheading: '', body: '', img: '', imgCaption: '', embedUrl: '' };
    if (geo.study) zones.push({ id: `pa-mask-${stamp}`, name: 'Outside the study area', popup: '', color: '#ffffff', opacity: 0.55, smoothRadius: 0, render3d: false, height3d: 0, base3d: 0, interactive: false, clipMap: false, scenes: modelScenes, codesignGroupId: null, lightbox: lb, coordinates: keyhole(geo.study), groupId: gid, showInDrawer: false, anim: 'fade' });
    [...geo.buildings].sort((a, b) => a.d - b.d).forEach((b, j) => b.rings.filter(isRing).forEach((r, k) => zones.push({
      id: `pa-b${j}-${k}-${stamp}`, name: b.name || (b.site ? 'Building on the site' : 'Building'), popup: `${Math.round(b.h)} m`,
      // Place's 3D model colours: white buildings, the site's pink, listed buildings lilac.
      color: b.site ? '#f1b2b5' : b.listed ? '#c9b2de' : '#ffffff', opacity: 0.97, smoothRadius: 0,
      render3d: true, height3d: +b.h.toFixed(1), base3d: +b.minH.toFixed(1), interactive: false, clipMap: false,
      scenes: modelScenes, codesignGroupId: null, lightbox: lb, coordinates: bz(r), groupId: gid, showInDrawer: false, anim: 'rise',
    })));
  }
  // The last scene: key contacts on the right in place of the map, starting from the service leads named in the wizard.
  const people = contacts.filter((c) => c.name.trim()).map((c) => ({ name: c.name.trim(), role: c.role, org: '', email: '', phone: '', photo: '' }));
  const kc = { heading: 'Key contacts', intro: 'The team behind this place appraisal, and who to speak to about each part of it.', people: people.length ? people : [{ name: '', role: '', org: '', email: '', phone: '', photo: '' }] };
  const last = scenes.find((sc) => sections[sc._i]?.id === 'next');
  if (last) Object.assign(last, { panel: 'contacts', contacts: kc });
  else scenes.push(Object.assign(sceneOf({ id: 'contacts', kicker: 'Contacts', title: 'Key contacts', blocks: [], figs: [], map: { view: 'site', layers: [] } }, sections.length - 1), { panel: 'contacts', contacts: kc, body: '<p>Get in touch with the team.</p>' }));
  scenes.forEach((sc) => delete (sc as any)._i);
  return {
    name: `${a.project} place appraisal`,
    siteTitle: a.project || place,
    siteSubtitle: [a.type, a.client].filter(Boolean).join(' · ') || place,
    siteCentre: geo.centre,
    sitePinLabel: 'The site',
    redLine: geo.red ? { coordinates: geo.red.map((c) => [+c[0].toFixed(7), +c[1].toFixed(7)]) } : undefined,
    scenes,
    overlays,
    dataLayers: dataLayers.filter((d) => d.scenes.length),
    zones,
    zoneGroups,
    markers,
    // Used only if the presentation has no Mapbox token of its own (from its settings or the consultation's).
    mapboxTokenFallback: token,
    // A light map, with light buildings, suits a presentation of the appraisal (Settings > Map to change).
    mapboxStyle: 'mapbox://styles/mapbox/light-v11',
    buildingColor: '#dcd9d2',
    feedbackEnabled: false,
    codesignEnabled: false,
    source: 'place-appraisal',
    sentAt: new Date().toISOString(),
  };
}
