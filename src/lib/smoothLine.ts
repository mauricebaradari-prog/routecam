// The one line every view draws for a recorded ride: the stored track points with rounded corners.
// Normal line, skill colours, overview and sync editor all use it – so they lie exactly on top of
// each other and the pin always sits on the line.
import { smoothCoords, getDistance } from '@/components/globe/geometry';

type LngLat = [number, number];

// dense tracks are nearly round already – fewer rounds keep the number of points in check
const rounds = (n: number) => (n > 500 ? 2 : 3);

export const smoothLine = (coords: LngLat[]): LngLat[] => smoothCoords(coords, rounds(coords.length));

/** Which stored point each point of smoothLine() comes from, e.g. 12.25 = a quarter between point 12 and 13. */
export const smoothOrigin = (n: number): number[] =>
  smoothCoords(Array.from({ length: n }, (_, i) => [i, 0] as LngLat), rounds(n)).map(p => p[0]);

/** Metres from the start at every point */
export function cumulative(coords: LngLat[]): number[] {
  const cum = [0];
  for (let i = 1; i < coords.length; i++) cum.push(cum[i - 1] + getDistance(coords[i - 1], coords[i]));
  return cum;
}

/** Value of `list` at a fractional index */
export function atIndex(list: number[], x: number): number {
  const i = Math.max(0, Math.min(list.length - 1, Math.floor(x)));
  return i >= list.length - 1 ? list[list.length - 1] : list[i] + (list[i + 1] - list[i]) * (x - i);
}
