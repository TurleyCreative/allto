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
function body(s: Section, figs: Partial<Record<FigureKind, Figure>>, pics: Map<FigureKind, string>, modelOn = true): string {
  const out: string[] = [];
  if (s.lead) out.push(`<p><strong>${esc(s.lead)}</strong></p>`);
  let facts = 0;
  for (const b of s.blocks as Blk[]) {
    if (b.k === 'p') out.push(`<p>${esc(b.t)}</p>`);
    else if (b.k === 'h' && !/ input$|^Questions for /.test(b.t)) out.push(`<h3>${esc(b.t)}</h3>`);
    else if (b.k === 'facts' && facts < 3) {
      const rows = b.rows.filter(([, v]) => v && v !== '–' && v.length < 220).slice(0, 6);
      if (rows.length) (facts++, out.push(`<ul>${rows.map(([k, v]) => `<li><strong>${esc(k)}:</strong> ${esc(v)}</li>`).join('')}</ul>`));
    } else if (b.k === 'bullets') out.push(`<ul>${b.items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`);
    else if (b.k === 'input' && b.text.trim()) out.push(...b.text.split(/\n+/).map((x) => x.replace(/^\s*[-•*]\s*/, '').trim()).filter(Boolean).map((x) => `<p>${esc(x)}</p>`));
    else if (b.k === 'fig' && figs[b.id] && pics.get(b.id) && !onMap(b.id, figs[b.id]) && !(MODEL.includes(b.id) && modelOn)) out.push(`<p><img src="${pics.get(b.id)}" alt="${esc(b.caption)}" style="width:100%;height:auto;display:block;border-radius:4px"><em>${esc(b.caption)}. Source: ${esc(b.source)}.</em></p>`);
  }
  // Tables stay in the brief; the slide keeps to what reads at a glance.
  return out.join('').replace(/<h3>[^<]*<\/h3>(?=<h3>|$)/g, '');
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
export async function presentation(sections: Section[], figs: Partial<Record<FigureKind, Figure>>, a: { project: string; client: string; type: string }, geo: PresentGeo, place: string, token = '') {
  const pics = new Map<FigureKind, string>();
  for (const [k, f] of Object.entries(figs) as [FigureKind, Figure][]) pics.set(k, await jpeg(f));
  const stamp = Date.now().toString(36);
  const zoom = { site: geo.zoomSite, context: geo.zoomSite - 1.6, wide: geo.zoomSite - 3.2 };
  const overlays: any[] = [];
  const sceneOf = (sec: Section, i: number) => ({
    id: `pa-${sec.id}-${stamp}`,
    label: sec.kicker,
    title: sec.title,
    body: body(sec, figs, pics, geo.buildings.length > 0),
    camera: { zoom: +zoom[sec.map.view].toFixed(2), pitch: sec.map.three ? 50 : sec.map.view === 'site' ? 30 : 0, bearing: sec.map.three ? -20 : 0, duration: 2200, center: null as number[] | null },
    layers: { redline: true, context: false, constraints: sec.map.layers.length > 0, buildings3d: !!sec.map.three || sec.map.view === 'site', orbit: false, buildings: true, feedback: false },
    codesignGroupId: null,
    questions: [],
    _i: i,
  });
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
    const flat = figBlocks.filter((b) => onMap(b.id, figs[b.id]));
    // The axonometric or the 3D view: Place's model on the map, on this scene (or one of its own if a plan already has it).
    const three = figBlocks.find((b) => b.id === '3d' || b.id === 'axo');
    // Each flat figure on the map: the first on the section's own scene, any more on scenes that follow it.
    for (const [j, fb] of flat.entries()) {
      const f = figs[fb.id]!, url = await overlayImage(f);
      if (!url) continue;
      const target = j === 0 ? sc : sceneOf({ ...sec, id: `${sec.id}-${fb.id}`, title: fb.caption, lead: undefined, blocks: [] }, i);
      if (j > 0) scenes.push(target);
      target.camera = { ...target.camera, ...frameOn(f), duration: 2200 };
      target.layers.buildings3d = false;
      target.body += `<p><em>On the map: ${esc(fb.caption)}. Source: ${esc(fb.source)}.</em></p>`;
      overlays.push({ id: `pa-ov-${fb.id}-${stamp}`, name: fb.caption, url, opacity: 1, scenes: [target.id], global: false, coords: f.geo!.corners.map((c) => [+c[0].toFixed(7), +c[1].toFixed(7)]) });
    }
    if (three && geo.buildings.length) {
      const target = flat.length ? sceneOf({ ...sec, id: `${sec.id}-${three.id}`, title: three.caption, lead: undefined, blocks: [] }, i) : sc;
      if (flat.length) scenes.push(target);
      const axo = three.id === 'axo';
      target.camera = { ...target.camera, pitch: axo ? 55 : 60, bearing: axo ? -35 : -25, zoom: modelZoom, center: modelCentre };
      Object.assign(target.layers, { buildings3d: false, orbit: axo, modelOnly: true, constraints: true });
      modelScenes.push(target.id);
      target.body = (flat.length ? '' : target.body) + `<p><em>On the map: ${axo ? 'the site and its study area as a model, turning' : 'the site and its surroundings in 3D'}. Buildings at their recorded or measured heights; the site’s in red, listed buildings in purple. Source: allto: Place; OpenStreetMap; Environment Agency LIDAR where measured.</em></p>`;
    }
  }
  // Designations as zones (areas) and markers (points), shown on the scenes of the services that look at them.
  const zones: any[] = [], markers: any[] = [];
  for (const d of geo.datasets) {
    const on = scenes.filter((sc) => sections[sc._i].map.layers.includes(d.id)).map((sc) => sc.id);
    if (!on.length) continue;
    const feats = geo.designations.features.filter((f) => f.properties?.dataset === d.id).slice(0, 80);
    feats.forEach((f, j) => {
      const name = String(f.properties?.name || f.properties?.reference || d.label);
      if (d.kind === 'point' || f.geometry?.type === 'Point') {
        const c = pointOf(f);
        if (c) markers.push({ id: `pa-m-${d.id}-${j}-${stamp}`, name, desc: d.label, icon: '', color: d.color, coords: [c[0], c[1]], style: 'pin', lightbox: { enabled: false, layout: 'card', heading: '', subheading: '', body: '', img: '', images: [], imgCaption: '', embedUrl: '' }, scenes: on, groupId: null, showInDrawer: false });
      } else
        rings(f).slice(0, 6).forEach((ring, k) => zones.push({ id: `pa-z-${d.id}-${j}-${k}-${stamp}`, name, popup: d.label, color: d.color, opacity: 0.18, smoothRadius: 0, render3d: false, height3d: 20, base3d: 0, interactive: true, clipMap: false, scenes: on, codesignGroupId: null, lightbox: { enabled: false, layout: 'popover', heading: '', subheading: '', body: '', img: '', imgCaption: '', embedUrl: '' }, coordinates: ring.map((c) => [+c[0].toFixed(6), +c[1].toFixed(6)]), groupId: null }));
    });
  }
  // The model's zones: each building in the study area at its height, rising in nearest the site first, and a pale
  // wash over everything outside the study area. Grouped, so the editor lists them as one item.
  const zoneGroups: any[] = [];
  if (modelScenes.length) {
    const gid = `pa-model-${stamp}`;
    zoneGroups.push({ id: gid, name: 'Model of the study area (from Place)', collapsed: true });
    const bz = (r: number[][]) => r.map((c) => [+c[0].toFixed(7), +c[1].toFixed(7)]);
    const lb = { enabled: false, layout: 'popover', heading: '', subheading: '', body: '', img: '', imgCaption: '', embedUrl: '' };
    if (geo.study) zones.push({ id: `pa-mask-${stamp}`, name: 'Outside the study area', popup: '', color: '#ffffff', opacity: 0.62, smoothRadius: 0, render3d: false, height3d: 0, base3d: 0, interactive: false, clipMap: false, scenes: modelScenes, codesignGroupId: null, lightbox: lb, coordinates: keyhole(geo.study), groupId: gid, showInDrawer: false, anim: 'fade' });
    [...geo.buildings].sort((a, b) => a.d - b.d).forEach((b, j) => b.rings.filter(isRing).forEach((r, k) => zones.push({
      id: `pa-b${j}-${k}-${stamp}`, name: b.name || (b.site ? 'Building on the site' : 'Building'), popup: `${Math.round(b.h)} m`,
      color: b.site ? '#d9878b' : b.listed ? '#b89ad1' : '#e4e1da', opacity: 0.9, smoothRadius: 0,
      render3d: true, height3d: +b.h.toFixed(1), base3d: +b.minH.toFixed(1), interactive: false, clipMap: false,
      scenes: modelScenes, codesignGroupId: null, lightbox: lb, coordinates: bz(r), groupId: gid, showInDrawer: false, anim: 'rise',
    })));
  }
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
