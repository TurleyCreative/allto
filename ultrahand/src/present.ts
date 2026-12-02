// The place appraisal as a presentation: each section of the brief becomes a scene in allto: Present, which is the
// consultation editor without the consultation (no questions, feedback or co-design). The words go in the scene's
// text panel; the map on the right flies to the site, its surroundings or the wider area, showing the designations
// each service looks at. Present picks the scenes up from "present:project:incoming" when it next opens.
import type { Feature, FeatureCollection } from 'geojson';
import type { Blk, FigureKind, Section } from './appraisal';
import type { Figure } from './placediag';

export const INCOMING_KEY = 'present:project:incoming';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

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
    else if (b.k === 'fig' && figs[b.id] && pics.get(b.id)) out.push(`<p><img src="${pics.get(b.id)}" alt="${esc(b.caption)}" style="width:100%;height:auto;display:block;border-radius:4px"><em>${esc(b.caption)}. Source: ${esc(b.source)}.</em></p>`);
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
  const scenes = sections.map((s, i) => ({
    id: `pa-${s.id}-${stamp}`,
    label: s.kicker,
    title: s.title,
    body: body(s, figs, pics),
    camera: { zoom: +zoom[s.map.view].toFixed(2), pitch: s.map.three ? 50 : s.map.view === 'site' ? 30 : 0, bearing: s.map.three ? -20 : 0, duration: 2200, center: null },
    layers: { redline: true, context: false, constraints: s.map.layers.length > 0, buildings3d: !!s.map.three || s.map.view === 'site', orbit: false, buildings: true, feedback: false },
    codesignGroupId: null,
    questions: [],
    _i: i,
  }));
  // Designations as zones (areas) and markers (points), shown on the scenes of the services that look at them.
  const zones: any[] = [], markers: any[] = [];
  for (const d of geo.datasets) {
    const on = scenes.filter((sc, i) => sections[i].map.layers.includes(d.id)).map((sc) => sc.id);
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
