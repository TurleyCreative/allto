// The place appraisal as a presentation: each section of the brief becomes a scene in allto: Present, which is the
// consultation editor without the consultation (no questions, feedback or co-design). The words go in the scene's
// text panel; the map on the right flies to the site, its surroundings or the wider area, showing the designations
// each service looks at. Flat figures (figure-ground, flood risk, deprivation, walking reach) are laid on the map
// itself, trimmed to the area they show; the 3D view becomes the map tilted into 3D; the axonometric, a drawing, stays
// in the text. Present picks the scenes up from "present:project:incoming" when it next opens.
import type { Feature, FeatureCollection } from 'geojson';
import type { Blk, FigureKind, Section } from './appraisal';
import type { Figure } from './placediag';

export const INCOMING_KEY = 'present:project:incoming';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Figures that go on the map rather than in the text. */
const ON_MAP: FigureKind[] = ['plan', 'flood', 'imd', 'walk'];
const onMap = (k: FigureKind, f?: Figure) => ON_MAP.includes(k) && !!f?.geo;

/** A scene's words: the lead, then the evidence kept short (facts and paragraphs, not big tables), the team's input and figures. */
function body(s: Section, figs: Partial<Record<FigureKind, Figure>>, pics: Map<FigureKind, string>): string {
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
    else if (b.k === 'fig' && figs[b.id] && pics.get(b.id) && !onMap(b.id, figs[b.id]) && b.id !== '3d') out.push(`<p><img src="${pics.get(b.id)}" alt="${esc(b.caption)}" style="width:100%;height:auto;display:block;border-radius:4px"><em>${esc(b.caption)}. Source: ${esc(b.source)}.</em></p>`);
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
}

/** Outer rings of a polygon or multipolygon. */
const rings = (f: Feature): number[][][] =>
  f.geometry?.type === 'Polygon' ? [(f.geometry.coordinates as number[][][])[0]] : f.geometry?.type === 'MultiPolygon' ? (f.geometry.coordinates as number[][][][]).map((p) => p[0]) : [];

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
    body: body(sec, figs, pics),
    camera: { zoom: +zoom[sec.map.view].toFixed(2), pitch: sec.map.three ? 50 : sec.map.view === 'site' ? 30 : 0, bearing: sec.map.three ? -20 : 0, duration: 2200, center: null as number[] | null },
    layers: { redline: true, context: false, constraints: sec.map.layers.length > 0, buildings3d: !!sec.map.three || sec.map.view === 'site', orbit: false, buildings: true, feedback: false },
    codesignGroupId: null,
    questions: [],
    _i: i,
  });
  const scenes: ReturnType<typeof sceneOf>[] = [];
  for (const [i, sec] of sections.entries()) {
    const sc = sceneOf(sec, i);
    scenes.push(sc);
    const figBlocks = sec.blocks.filter((b): b is Extract<Blk, { k: 'fig' }> => b.k === 'fig' && !!figs[b.id]);
    const flat = figBlocks.filter((b) => onMap(b.id, figs[b.id]));
    // The 3D view: the map itself, tilted, on this scene (or a scene of its own if a plan already has it).
    const three = figBlocks.find((b) => b.id === '3d');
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
    if (three) {
      const target = flat.length ? sceneOf({ ...sec, id: `${sec.id}-3d`, title: three.caption, lead: undefined, blocks: [] }, i) : sc;
      if (flat.length) scenes.push(target);
      target.camera = { ...target.camera, pitch: 58, bearing: -25, zoom: +(zoom.context + 0.6).toFixed(2), center: null };
      target.layers.buildings3d = true;
      if (flat.length) target.body = `<p>${esc(three.caption)}, on the live map.</p>`;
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
        const c = f.geometry?.type === 'Point' ? (f.geometry.coordinates as number[]) : null;
        if (c) markers.push({ id: `pa-m-${d.id}-${j}-${stamp}`, name, desc: d.label, icon: '', color: d.color, coords: [c[0], c[1]], style: 'pin', lightbox: { enabled: false, layout: 'card', heading: '', subheading: '', body: '', img: '', images: [], imgCaption: '', embedUrl: '' }, scenes: on, groupId: null, showInDrawer: false });
      } else
        rings(f).slice(0, 6).forEach((ring, k) => zones.push({ id: `pa-z-${d.id}-${j}-${k}-${stamp}`, name, popup: d.label, color: d.color, opacity: 0.18, smoothRadius: 0, render3d: false, height3d: 20, base3d: 0, interactive: true, clipMap: false, scenes: on, codesignGroupId: null, lightbox: { enabled: false, layout: 'popover', heading: '', subheading: '', body: '', img: '', imgCaption: '', embedUrl: '' }, coordinates: ring.map((c) => [+c[0].toFixed(6), +c[1].toFixed(6)]), groupId: null }));
    });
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
    markers,
    // Used only if the presentation has no Mapbox token of its own (from its settings or the consultation's).
    mapboxTokenFallback: token,
    feedbackEnabled: false,
    codesignEnabled: false,
    source: 'place-appraisal',
    sentAt: new Date().toISOString(),
  };
}
