// „Weiter auf der Strecke“: Am Ende einer Fahrt die Fahrt finden, die dort beginnt, wo diese aufhört –
// z. B. der nächste Abschnitt einer Reise, aufgenommen kurz danach.
import type { RouteConfig } from '@/hooks/useEditorState';
import { distanceKm } from '@/lib/track';

/** so nah muss der Start der nächsten Fahrt am Ziel dieser liegen */
export const NEXT_RIDE_MAX_KM = 2.5;

export interface NextRide { route: RouteConfig; gapKm: number }

export function findNextRide(current: RouteConfig | undefined, routes: RouteConfig[]): NextRide | null {
  const end = current?.cities[current.cities.length - 1];
  const start = current?.cities[0];
  if (!current || !end || !start || !current.videoId) return null;
  const mine = current.owner?.id;
  const madeAt = current.createdAt ? Date.parse(current.createdAt) : NaN;
  let best: (NextRide & { score: number }) | null = null;
  for (const r of routes) {
    if (r.id === current.id || !r.videoId || r.videoId === current.videoId || r.cities.length < 2) continue;
    const rStart = r.cities[0];
    const gapKm = distanceKm(end, rStart);
    if (gapKm > NEXT_RIDE_MAX_KM) continue;
    // gleiche Strecke aus anderer Perspektive (startet auch am selben Start) – keine Fortsetzung
    if (distanceKm(start, rStart) <= NEXT_RIDE_MAX_KM && distanceKm(end, r.cities[r.cities.length - 1]) <= NEXT_RIDE_MAX_KM) continue;
    // näher ist besser; gleicher Kanal und später aufgenommen bevorzugt
    let score = gapKm;
    if (mine && r.owner?.id === mine) score -= 1;
    const t = r.createdAt ? Date.parse(r.createdAt) : NaN;
    if (!isNaN(madeAt) && !isNaN(t) && t >= madeAt) score -= 0.5;
    if (!best || score < best.score) best = { route: r, gapKm, score };
  }
  return best ? { route: best.route, gapKm: best.gapKm } : null;
}
