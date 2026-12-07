// Detailgrad der Routenlinien nach Zoom: je weiter draußen, desto weniger Punkte.
//
// Jede Linie wird je Zoomstufe einmal vereinfacht (Douglas-Peucker) – so stark, dass die Abweichung
// unter etwa einem Bildschirmpixel bleibt, also nicht zu sehen ist. Beim Bewegen der Karte werden
// dann nur noch diese Punkte umgerechnet. Ab Zoom MAX_LEVEL wird die volle Linie gezeichnet.
// Die Ergebnisse werden je Linie (Array) und Stufe zwischengespeichert.

type Coord = number[]; // [lng, lat]

const MAX_LEVEL = 17;   // ab hier volle Genauigkeit
const TOL_PX = 0.8;     // erlaubte Abweichung in Bildschirmpixeln

const cache = new WeakMap<Coord[], (Coord[] | undefined)[]>();

/** Grad pro Bildschirmpixel bei Zoom z (MapLibre: 512-px-Kacheln) */
const degPerPx = (z: number) => 360 / (512 * Math.pow(2, z));

/** Douglas-Peucker in Grad, Länge mit cos(Breite) gestaucht; ohne Rekursion */
export function simplify(coords: Coord[], tolDeg: number): Coord[] {
  const n = coords.length;
  if (n <= 2) return coords;
  const k = Math.cos((coords[0][1] * Math.PI) / 180) || 1;
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const tol2 = tolDeg * tolDeg;
  const stack: number[] = [0, n - 1];
  while (stack.length) {
    const last = stack.pop()!, first = stack.pop()!;
    const ax = coords[first][0] * k, ay = coords[first][1];
    const bx = coords[last][0] * k, by = coords[last][1];
    const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
    let maxD = -1, idx = -1;
    for (let i = first + 1; i < last; i++) {
      const px = coords[i][0] * k, py = coords[i][1];
      let d2: number;
      if (len2 === 0) d2 = (px - ax) ** 2 + (py - ay) ** 2;
      else {
        const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
        d2 = (ax + t * dx - px) ** 2 + (ay + t * dy - py) ** 2;
      }
      if (d2 > maxD) { maxD = d2; idx = i; }
    }
    if (maxD > tol2 && idx > 0) {
      keep[idx] = 1;
      stack.push(first, idx, idx, last);
    }
  }
  const out: Coord[] = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(coords[i]);
  return out;
}

/** Linie im passenden Detailgrad für diesen Zoom */
export function lineAtZoom(coords: Coord[], zoom: number): Coord[] {
  if (coords.length <= 2) return coords;
  const level = Math.max(0, Math.min(MAX_LEVEL, Math.floor(zoom)));
  if (level >= MAX_LEVEL) return coords;
  let levels = cache.get(coords);
  if (!levels) { levels = []; cache.set(coords, levels); }
  let s = levels[level];
  if (!s) {
    // eine Stufe genauer als nötig rechnen (Zoom kann bis level+1 gehen, ohne neu zu rechnen)
    s = simplify(coords, degPerPx(level + 1) * TOL_PX);
    levels[level] = s;
  }
  return s;
}
