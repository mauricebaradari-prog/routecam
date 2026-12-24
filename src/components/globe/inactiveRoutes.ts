import type { City } from '@/hooks/useEditorState';

/** what a ride needs here (GlobeMap's `routes` prop) */
export interface LineRoute { id: string; cities: City[]; forceStraight?: boolean; source?: 'track' }
import { greatCircleArc } from '@/lib/geo';
import { smoothLine } from '@/lib/smoothLine';

export interface InactiveLine { id: string; coords: [number, number][]; bbox: [number, number, number, number] }
export interface InactiveInfo { id: string; center: [number, number]; bbox: [[number, number], [number, number]] }

/**
 * Lines of all rides except the open one (`cities`): road geometry from OSRM (cached in `cache`,
 * missing pieces are fetched in parallel and added to it), otherwise a great-circle arc.
 * `fetched` says whether the cache got new entries (then save it).
 */
export async function buildInactiveRoutes(routes: LineRoute[], cities: City[], cache: Record<string, [number, number][]>) {
  const allFeatures: GeoJSON.Feature[] = [];
  const allCoordSegments: [number, number][][] = [];
  
  let didFetch = false;
  const fetchPromises = [];

  // First pass: collect missing fetches
  for (const route of routes) {
    const isActive = route.cities.length === cities.length && route.cities.every((c, i) => c.id === cities[i].id);
    if (isActive) continue;
    for (let i = 0; i < route.cities.length - 1; i++) {
      const cacheKey = `${route.cities[i].id}-${route.cities[i+1].id}`;
      if (!cache[cacheKey] && !route.forceStraight) {
        const p = fetch(`https://router.project-osrm.org/route/v1/driving/${route.cities[i].lng},${route.cities[i].lat};${route.cities[i+1].lng},${route.cities[i+1].lat}?geometries=geojson`)
          .then(res => res.json())
          .then(data => {
             if (data.routes && data.routes[0]) {
               cache[cacheKey] = data.routes[0].geometry.coordinates;
               didFetch = true;
             }
          }).catch(() => {});
        fetchPromises.push(p);
      }
    }
  }
  
  // Wait for all fetches in parallel
  if (fetchPromises.length > 0) {
    await Promise.all(fetchPromises);
  }

  // Second pass: build segments
  const info: { id: string; center: [number, number]; bbox: [[number, number], [number, number]] }[] = [];
  const lines: { id: string; coords: [number, number][]; bbox: [number, number, number, number] }[] = [];
  for (const route of routes) {
    const isActive = route.cities.length === cities.length && route.cities.every((c, i) => c.id === cities[i].id);
    if (isActive) continue;
    let line: [number, number][] = [];
    let minX = 180, minY = 90, maxX = -180, maxY = -90;
    for (const c of route.cities) { minX = Math.min(minX, c.lng); maxX = Math.max(maxX, c.lng); minY = Math.min(minY, c.lat); maxY = Math.max(maxY, c.lat); }
    if (route.cities.length) info.push({ id: route.id, center: [(minX + maxX) / 2, (minY + maxY) / 2], bbox: [[minX, minY], [maxX, maxY]] });
    for (let i = 0; i < route.cities.length - 1; i++) {
      const cacheKey = `${route.cities[i].id}-${route.cities[i+1].id}`;
      const coords = cache[cacheKey] || greatCircleArc(route.cities[i], route.cities[i + 1], route.source === 'track' ? 1 : 120);
      for (const c of line.length ? coords.slice(1) : coords) line.push(c as [number, number]);
    }
    // eine Linie je Fahrt: rundet auch über die Punkte hinweg ab und lässt sich je Zoom vereinfachen
    if (route.forceStraight) line = smoothLine(line);
    if (line.length > 1) {
      allCoordSegments.push(line);
      allFeatures.push({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: line } });
    }
    if (line.length > 1) {
      let x0 = 180, y0 = 90, x1 = -180, y1 = -90;
      for (const [x, y] of line) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      lines.push({ id: route.id, coords: line, bbox: [x0, y0, x1, y1] });
    }
  }
  return { allFeatures, allCoordSegments, info: info as InactiveInfo[], lines: lines as InactiveLine[], fetched: didFetch };
}
