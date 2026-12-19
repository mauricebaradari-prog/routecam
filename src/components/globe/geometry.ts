import type * as maplibregl from 'maplibre-gl';

type MaplibreMap = maplibregl.Map;

export function getDistance(p1: [number, number], p2: [number, number]) {
  const R = 6371e3;
  const rad = Math.PI / 180;
  const lat1 = p1[1] * rad;
  const lat2 = p2[1] * rad;
  const dLat = (p2[1] - p1[1]) * rad;
  const dLon = (p2[0] - p1[0]) * rad;
  const a = Math.sin(dLat/2) * Math.sin(dLat/2) + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon/2) * Math.sin(dLon/2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
  return R * c;
}

// Below this zoom the other rides are shown as count bubbles instead of lines + pins
export const CLUSTER_ZOOM = 9;
export const CLUSTER_RADIUS_PX = 72;

// Start view without a selected route: Paphos region, western Cyprus
export const OVERVIEW_VIEW = { center: [32.47, 34.83] as [number, number], zoom: 10.2, pitch: 30, bearing: 0 };

// Smooths a polyline using Chaikin's algorithm
export function smoothCoords(coords: [number, number][], iterations = 2): [number, number][] {
  if (coords.length < 3) return coords;
  let current = [...coords];
  for (let iter = 0; iter < iterations; iter++) {
    const next: [number, number][] = [];
    next.push(current[0]);
    for (let i = 0; i < current.length - 1; i++) {
      const p0 = current[i];
      const p1 = current[i + 1];
      const q = [0.75 * p0[0] + 0.25 * p1[0], 0.75 * p0[1] + 0.25 * p1[1]] as [number, number];
      const r = [0.25 * p0[0] + 0.75 * p1[0], 0.25 * p0[1] + 0.75 * p1[1]] as [number, number];
      next.push(q);
      next.push(r);
    }
    next.push(current[current.length - 1]);
    current = next;
  }
  return current;
}


/** Touch-Gerät (Handy/Tablet)? Dort verzichten wir auf Transparenz und Weichzeichner (Performance). */
export const IS_COARSE = () => typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;
/** Sichtbarer Kartenausschnitt plus Sicherheitsrand (je eine halbe Breite/Höhe ringsum) als [minLng, minLat, maxLng, maxLat] */
export function viewWithMargin(map: MaplibreMap): [number, number, number, number] {
  const b = map.getBounds();
  const w = b.getEast() - b.getWest(), h = b.getNorth() - b.getSouth();
  return [b.getWest() - w * 0.5, b.getSouth() - h * 0.5, b.getEast() + w * 0.5, b.getNorth() + h * 0.5];
}
export function bboxOf(pts: [number, number][]): [number, number, number, number] {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (const [x, y] of pts) { if (x < a) a = x; if (y < b) b = y; if (x > c) c = x; if (y > d) d = y; }
  return [a, b, c, d];
}
export const bboxHits = (bb: [number, number, number, number], v: [number, number, number, number]) =>
  bb[0] <= v[2] && bb[2] >= v[0] && bb[1] <= v[3] && bb[3] >= v[1];

/** same as getDistance (kept as a second name for older call sites) */
export const distance = getDistance;

export function headingOnPath(path: [number, number][], t: number) {
  if (!path || path.length < 2) return 0;
  let exactIdx = t * (path.length - 1);
  if (exactIdx < path.length - 2) exactIdx += 0.5;
  const idx = Math.min(Math.floor(exactIdx), path.length - 2);
  const p1 = path[idx];
  const p2 = path[idx + 1];
  return Math.atan2(p2[0] - p1[0], p2[1] - p1[1]) * (180 / Math.PI);
}
