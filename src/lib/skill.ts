// "Skill": how demanding a road is, section by section, from the shape of the line alone
// (curves per km, share of tight bends, hairpins) – not from the speed that was ridden.
// 0–100, shown as four levels from green to red.
import { atIndex, cumulative, smoothOrigin } from '@/lib/smoothLine';

type Coord = [number, number]; // lng, lat

export const SKILL_LEVELS = [
  { label: 'Entspannt', color: '#4ADE80' },
  { label: 'Ausgewogen', color: '#FFD60A' },
  { label: 'Kurvig', color: '#FF9500' },
  { label: 'Anspruchsvoll', color: '#FF453A' },
] as const; // labels are German keys for t()

/** A stretch of one level, as fractions of the route's length, with its own piece of the line. */
export interface SkillRun { from: number; to: number; level: number; coords: Coord[]; dists: number[] }

const LIMITS = [25, 45, 65]; // score from which the next level starts
const STEP = 10;             // m between samples
const SECTION = 250;         // m per rated section …
const WINDOW = 500;          // … looking this far (m) to both sides
const RAD = Math.PI / 180;
const EARTH = 6371000;

const levelOf = (score: number) => LIMITS.filter(l => score >= l).length;

/** Score of a stretch, given the change of direction (rad) at every 10 m. */
function scoreOf(turns: number[]): number {
  if (turns.length < 6) return 0;
  const km = (turns.length * STEP) / 1000;
  let tight = 0, medium = 0, n = 0;
  for (let i = 0; i + 3 <= turns.length; i++) {
    const r = (3 * STEP) / Math.max(1e-6, Math.abs(turns[i] + turns[i + 1] + turns[i + 2])); // radius over 30 m
    if (r < 40) tight++; else if (r < 120) medium++;
    n++;
  }
  let curves = 0, hairpins = 0, acc = 0, sign = 0;
  const close = () => { if (acc > 30 * RAD) curves++; if (acc > 120 * RAD) hairpins++; };
  for (const d of turns) {
    const s = Math.abs(d) < 0.004 ? 0 : Math.sign(d);
    if (s !== 0 && (s === sign || sign === 0)) { acc += Math.abs(d); sign = s; }
    else { close(); acc = s ? Math.abs(d) : 0; sign = s; }
  }
  close();
  const density = Math.min(1, curves / km / 6);
  const radius = Math.min(1, (tight / n + (medium / n) * 0.35) / 0.35);
  const hair = Math.min(1, hairpins / km);
  return (100 * (density * 0.35 + radius * 0.35 + hair * 0.15)) / 0.85;
}

/**
 * Splits a route into stretches of one level each (start → end, without gaps).
 * Rated by the recorded points `coords`; the pieces of line are cut from `drawn` – the line on the map
 * (smoothLine(coords), or the road itself) – so that colours, normal line and pin match exactly.
 */
export function skillRuns(coords: Coord[], drawn: Coord[] = coords): SkillRun[] {
  if (coords.length < 2 || drawn.length < 2) return [];
  const kx = EARTH * RAD * Math.cos(coords[0][1] * RAD), ky = EARTH * RAD;
  const cum = [0];
  for (let i = 1; i < coords.length; i++) {
    cum.push(cum[i - 1] + Math.hypot((coords[i][0] - coords[i - 1][0]) * kx, (coords[i][1] - coords[i - 1][1]) * ky));
  }
  const total = cum[cum.length - 1];
  if (total < 1) return [];

  // even samples, lightly smoothed against GPS jitter, then the turn at each of them
  const samples: Coord[] = [];
  for (let d = 0, i = 1; d <= total; d += STEP) {
    while (i < cum.length - 1 && cum[i] < d) i++;
    const f = (d - cum[i - 1]) / (cum[i] - cum[i - 1] || 1);
    samples.push([(coords[i - 1][0] + (coords[i][0] - coords[i - 1][0]) * f) * kx, (coords[i - 1][1] + (coords[i][1] - coords[i - 1][1]) * f) * ky]);
  }
  const smooth = samples.map((_, i) => {
    let x = 0, y = 0, n = 0;
    for (let k = Math.max(0, i - 2); k <= Math.min(samples.length - 1, i + 2); k++) { x += samples[k][0]; y += samples[k][1]; n++; }
    return [x / n, y / n];
  });
  const turns: number[] = [];
  for (let i = 1; i < smooth.length - 1; i++) {
    const a = Math.atan2(smooth[i][1] - smooth[i - 1][1], smooth[i][0] - smooth[i - 1][0]);
    const b = Math.atan2(smooth[i + 1][1] - smooth[i][1], smooth[i + 1][0] - smooth[i][0]);
    turns.push(Math.atan2(Math.sin(b - a), Math.cos(b - a)));
  }

  const scores: number[] = [];
  for (let d = 0; d < total; d += SECTION) {
    const mid = d + SECTION / 2;
    scores.push(scoreOf(turns.slice(Math.max(0, Math.floor((mid - WINDOW) / STEP)), Math.ceil((mid + WINDOW) / STEP))));
  }
  const levels = scores.map((_, i) => {
    const near = scores.slice(Math.max(0, i - 1), i + 2);
    return levelOf(near.reduce((a, b) => a + b, 0) / near.length);
  });
  // a single section between two equal neighbours only flickers – take their level
  for (let i = 1; i < levels.length - 1; i++) if (levels[i - 1] === levels[i + 1]) levels[i] = levels[i - 1];

  // recorded distance → distance along the drawn line (rounded corners make it a little shorter)
  const drawnCum = cumulative(drawn);
  const drawnTotal = drawnCum[drawnCum.length - 1] || 1;
  const origin = drawn === coords ? coords.map((_, i) => i) : smoothOrigin(coords.length);
  const recorded = origin.map(x => atIndex(cum, x));
  let k = 1;
  const toDrawn = (d: number) => {
    if (d >= total) return drawnTotal;
    while (k < recorded.length - 1 && recorded[k] < d) k++;
    const f = (d - recorded[k - 1]) / (recorded[k] - recorded[k - 1] || 1);
    return drawnCum[k - 1] + (drawnCum[k] - drawnCum[k - 1]) * Math.max(0, Math.min(1, f));
  };

  const runs: SkillRun[] = [];
  let start = 0;
  for (let i = 0; i < levels.length;) {
    let j = i;
    while (j < levels.length && levels[j] === levels[i]) j++;
    const end = j === levels.length ? drawnTotal : toDrawn(j * SECTION);
    runs.push({ from: start / drawnTotal, to: end / drawnTotal, level: levels[i], ...slice(drawn, drawnCum, start, end) });
    start = end;
    i = j;
  }
  return runs;
}

function slice(coords: Coord[], cum: number[], a: number, b: number): { coords: Coord[]; dists: number[] } {
  const total = cum[cum.length - 1];
  const at = (d: number): Coord => {
    let i = 1;
    while (i < cum.length - 1 && cum[i] < d) i++;
    const f = Math.max(0, Math.min(1, (d - cum[i - 1]) / (cum[i] - cum[i - 1] || 1)));
    return [coords[i - 1][0] + (coords[i][0] - coords[i - 1][0]) * f, coords[i - 1][1] + (coords[i][1] - coords[i - 1][1]) * f];
  };
  const out: Coord[] = [at(a)], dists = [a / total];
  for (let i = 0; i < cum.length; i++) if (cum[i] > a && cum[i] < b) { out.push(coords[i]); dists.push(cum[i] / total); }
  out.push(at(b)); dists.push(b / total);
  return { coords: out, dists };
}

/** Cuts a run at the vehicle: what has been ridden and what is still ahead. */
export function splitRun(run: SkillRun, progress: number): { done: Coord[]; ahead: Coord[] } {
  if (progress <= run.from) return { done: [], ahead: run.coords };
  if (progress >= run.to) return { done: run.coords, ahead: [] };
  let i = 1;
  while (i < run.dists.length - 1 && run.dists[i] < progress) i++;
  const f = (progress - run.dists[i - 1]) / (run.dists[i] - run.dists[i - 1] || 1);
  const [p, q] = [run.coords[i - 1], run.coords[i]];
  const cut: Coord = [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f];
  return { done: [...run.coords.slice(0, i), cut], ahead: [cut, ...run.coords.slice(i)] };
}
