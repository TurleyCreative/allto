// A recommended street layout for a site: a loop street set in from the red line by one plot depth (so homes
// can back onto the boundary), spine streets inside it spaced for back-to-back plots, staggered links where a
// block would run longer than the longest block allowed, and accesses from the nearest existing roads. Narrow
// sites get a single spine instead. A starting point to edit, not a design.
import * as turf from '@turf/turf';
import type { Feature, MultiPolygon, Polygon, Position } from 'geojson';
import { LocalFrame } from './geo';
import type { StreetType } from './masterplan';

type XY = [number, number];
export interface AutoOpts {
  plotDepthM: number; // building line to the back of the garden: front garden + house depth + rear garden
  streetWidthM: number; // the land a street takes
  maxBlockM: number; // the longest a block may run before a link street crosses it
  access: Position[]; // points on existing roads to connect to
}
export interface AutoStreet { kind: 'loop' | 'spine' | 'link' | 'access'; type: StreetType; name: string; pts: Position[] }
export interface AutoResult { streets: AutoStreet[]; notes: string[] }

const rot = ([x, y]: XY, a: number): XY => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];

/** The angle that lines the site up with its smallest enclosing rectangle (its long side along x). */
function alignAngle(ring: XY[]): number {
  const hull = turf.convex(turf.points(ring))?.geometry.coordinates[0] as XY[] | undefined;
  const pts = hull ?? ring;
  let best = { area: Infinity, a: 0 };
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = -Math.atan2(pts[i + 1][1] - pts[i][1], pts[i + 1][0] - pts[i][0]);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const p of pts) {
      const [x, y] = rot(p, a);
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    const area = (x1 - x0) * (y1 - y0);
    // Keep the long side along x.
    if (area < best.area - 1e-6) best = { area, a: x1 - x0 >= y1 - y0 ? a : a + Math.PI / 2 };
  }
  return best.a;
}

/** Where a horizontal line y crosses a ring: the inside stretches, as [x0, x1] pairs. */
function scanX(ring: XY[], y: number): [number, number][] {
  const xs: number[] = [];
  for (let i = 0; i + 1 < ring.length; i++) {
    const [ax, ay] = ring[i], [bx, by] = ring[i + 1];
    if ((ay <= y && by > y) || (by <= y && ay > y)) xs.push(ax + ((y - ay) / (by - ay)) * (bx - ax));
  }
  xs.sort((a, b) => a - b);
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < xs.length; i += 2) out.push([xs[i], xs[i + 1]]);
  return out;
}
const swap = (r: XY[]): XY[] => r.map(([x, y]) => [y, x]);
const scanY = (ring: XY[], x: number) => scanX(swap(ring), x);

function nearestOnRing(ring: XY[], p: XY): { q: XY; seg: number; t: number; d: number } {
  let best = { q: ring[0], seg: 0, t: 0, d: Infinity };
  for (let i = 0; i + 1 < ring.length; i++) {
    const [ax, ay] = ring[i], [bx, by] = ring[i + 1], dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((p[0] - ax) * dx + (p[1] - ay) * dy) / L2));
    const q: XY = [ax + t * dx, ay + t * dy], d = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (d < best.d) best = { q, seg: i, t, d };
  }
  return best;
}
const lenOf = (pts: XY[]) => pts.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]), 0);

/** Split a closed ring into two open lines at a and at the point half way round from it. */
function splitRing(ring: XY[], at: XY): [XY[], XY[]] {
  const n = nearestOnRing(ring, at);
  // Re-start the ring at the split point.
  const open = ring.slice(0, -1);
  const seq: XY[] = [n.q, ...open.slice(n.seg + 1), ...open.slice(0, n.seg + 1), n.q];
  const total = lenOf(seq);
  let run = 0;
  for (let i = 0; i + 1 < seq.length; i++) {
    const L = Math.hypot(seq[i + 1][0] - seq[i][0], seq[i + 1][1] - seq[i][1]);
    if (run + L >= total / 2) {
      const t = (total / 2 - run) / (L || 1);
      const m: XY = [seq[i][0] + t * (seq[i + 1][0] - seq[i][0]), seq[i][1] + t * (seq[i + 1][1] - seq[i][1])];
      return [[...seq.slice(0, i + 1), m], [m, ...seq.slice(i + 1)]];
    }
    run += L;
  }
  return [seq, []];
}

export function autoLayout(site: Feature<Polygon | MultiPolygon>, o: AutoOpts): AutoResult {
  const notes: string[] = [];
  // One boundary: the largest part.
  const polys = site.geometry.type === 'Polygon' ? [site.geometry.coordinates] : site.geometry.coordinates;
  const outer = polys.map((p) => turf.polygon(p)).sort((a, b) => turf.area(b) - turf.area(a))[0];
  if (polys.length > 1) notes.push('The red line has several parts: the layout is for the largest.');
  const c = turf.centroid(outer).geometry.coordinates;
  const F = new LocalFrame(c[0], c[1]);
  const siteL = outer.geometry.coordinates[0].map((p) => F.toLocal(p) as XY);
  const a = alignAngle(siteL);
  const R = (p: XY) => rot(p, a), U = (p: XY) => F.toLngLat(rot(p, -a));
  const siteR = siteL.map(R);
  const accessR = o.access.map((p) => R(F.toLocal(p) as XY));
  const P = o.plotDepthM, W = o.streetWidthM, pitch = 2 * P + W;
  const streets: AutoStreet[] = [];
  const geo = (pts: XY[]) => pts.map(U);

  // The loop: the red line pulled in so a row of plots fits between it and the boundary.
  let loop: XY[] | null = null;
  try {
    const inset = turf.buffer(outer, -(P + W / 2 + 1.5), { units: 'meters', steps: 6 }); // 1.5 m spare, so the outer plots fit inside the red line
    if (inset) {
      const parts = inset.geometry.type === 'Polygon' ? [inset.geometry.coordinates] : inset.geometry.coordinates;
      const big = parts.map((p) => turf.polygon(p)).sort((x, y) => turf.area(y) - turf.area(x))[0];
      if (big && turf.area(big) > pitch * 30) {
        const simple = turf.simplify(big, { tolerance: 0.8 / 111000, highQuality: true }); // keeps the rounded corners
        loop = simple.geometry.coordinates[0].map((p) => R(F.toLocal(p) as XY));
      }
    }
  } catch { /* too thin to pull in */ }

  if (!loop) {
    // A single spine along the middle of the site, ends kept a plot depth from the boundary.
    const xs = siteR.map((p) => p[0]), x0 = Math.min(...xs), x1 = Math.max(...xs);
    // Too narrow for homes both sides: the street runs along one edge and the homes take the rest.
    const spine: XY[] = [];
    let oneSided = 0, both = 0;
    for (let x = x0 + P * 0.6; x <= x1 - P * 0.6; x += 10) {
      const iv = scanY(siteR, x).sort((p, q) => q[1] - q[0] - (p[1] - p[0]))[0];
      if (!iv || iv[1] - iv[0] <= W) continue;
      const wide = iv[1] - iv[0] >= 2 * P + W + 3;
      wide ? both++ : oneSided++;
      spine.push([x, wide ? (iv[0] + iv[1]) / 2 : iv[0] + W / 2 + 0.5]);
    }
    // Smooth the wiggles out of the mid line.
    const sm = spine.map((p, i) => {
      const w = spine.slice(Math.max(0, i - 2), i + 3);
      return [p[0], w.reduce((s, q) => s + q[1], 0) / w.length] as XY;
    });
    // Only the points it needs (local metres, so a 1 m tolerance), so it edits like a drawn street.
    if (sm.length > 2) sm.splice(0, sm.length, ...(turf.simplify(turf.lineString(sm), { tolerance: 1, highQuality: true }).geometry.coordinates as XY[]));
    if (sm.length < 2 || lenOf(sm) < 30) return { streets: [], notes: ['The site is too small for a street: place the homes off the existing roads.'] };
    streets.push({ kind: 'spine', type: 'residential', name: 'Spine street', pts: geo(sm) });
    for (const [i, A] of accessR.entries()) {
      const n = nearestOnRing(sm, A);
      if (n.d > 0.5) streets.push({ kind: 'access', type: 'residential', name: `Access ${i + 1}`, pts: geo([A, n.q]) });
    }
    notes.push(oneSided > both ? 'The site is too narrow for a loop or for homes both sides, so one street runs along its edge with homes on the other side.' : 'The site is too narrow for a loop, so it has one spine street with homes either side.');
    return { streets, notes };
  }

  const ys = loop.map((p) => p[1]), y0 = Math.min(...ys), y1 = Math.max(...ys), H = y1 - y0;
  // Spines across the loop, as many as fit with back-to-back plots between each.
  const n = Math.max(0, Math.floor(H / pitch) - 1);
  const rowsY = [y0, ...Array.from({ length: n }, (_, k) => y0 + ((k + 1) * H) / (n + 1)), y1];
  const spineSegs: { y: number; x0: number; x1: number }[] = [];
  for (let k = 1; k <= n; k++) {
    for (const [x0, x1] of scanX(loop, rowsY[k])) {
      if (x1 - x0 < 2 * P) continue;
      spineSegs.push({ y: rowsY[k], x0, x1 });
      streets.push({ kind: 'spine', type: 'residential', name: `Street ${String.fromCharCode(65 + spineSegs.length - 1)}`, pts: geo([[x0, rowsY[k]], [x1, rowsY[k]]]) });
    }
  }
  // Links across each row of blocks where a block would run longer than allowed, staggered row to row.
  let links = 0;
  for (let r = 0; r + 1 < rowsY.length; r++) {
    const mid = (rowsY[r] + rowsY[r + 1]) / 2;
    for (const [x0, x1] of scanX(loop, mid)) {
      const ext = x1 - x0;
      const m = Math.ceil(ext / o.maxBlockM) - 1;
      if (m < 1) continue;
      const step = ext / (m + 1), shift = (r % 2 ? 1 : -1) * Math.min(step / 4, 20);
      for (let i = 1; i <= m; i++) {
        const x = x0 + i * step + shift;
        const iv = scanY(loop, x).find(([lo, hi]) => lo <= mid && hi >= mid);
        if (!iv) continue;
        const onSpine = (y: number) => spineSegs.some((s) => Math.abs(s.y - y) < 0.01 && s.x0 <= x && s.x1 >= x);
        const lo = r > 0 && onSpine(rowsY[r]) ? rowsY[r] : iv[0];
        const hi = r + 1 < rowsY.length - 1 && onSpine(rowsY[r + 1]) ? rowsY[r + 1] : iv[1];
        if (hi - lo < 15) continue;
        streets.push({ kind: 'link', type: 'shared', name: `Link ${++links}`, pts: geo([[x, lo], [x, hi]]) });
      }
    }
  }
  // The loop, split in two where the main access meets it (so the halves can be edited like any street).
  const first = accessR[0] ?? loop.reduce((b, p) => (p[0] < b[0] ? p : b));
  const [h1, h2] = splitRing(loop, first);
  for (const [i, h] of [h2, h1].entries()) if (h.length > 1) streets.unshift({ kind: 'loop', type: 'residential', name: `Loop street ${2 - i}`, pts: geo(h) });
  // Accesses: straight in from the existing road to the loop.
  for (const [i, A] of accessR.entries()) {
    const q = nearestOnRing(loop, A).q;
    if (Math.hypot(q[0] - A[0], q[1] - A[1]) < 0.5) continue;
    streets.push({ kind: 'access', type: turf.area(outer) > 100000 ? 'primary' : 'residential', name: `Access ${i + 1}`, pts: geo([A, q]) });
    const outside = Math.round(Math.max(0, nearestOnRing(siteR, A).d));
    if (outside > 20) notes.push(`Access ${i + 1} meets the nearest road about ${outside} m outside the red line, so its street crosses land beyond the site.`);
  }
  if (!accessR.length) notes.push('No existing road was found near the red line: pick the access points on the map, or draw the access street.');
  notes.push(`${n} spine street${n === 1 ? '' : 's'} inside the loop, ${links} link${links === 1 ? '' : 's'}; blocks about ${Math.round(2 * P)} m deep (two plots back to back).`);
  return { streets, notes };
}
