// Adds the "road difficulty" (Skill) section to the static SEO pages under public/routes and to the
// trip reports in public/blog. Same rating as the app (src/lib/skill.ts), so the colours always match.
//
//   node scripts/route-skill.mjs                 rides come live from Supabase
//   node scripts/route-skill.mjs rides.json      rides from a file: [{ id, cities, elevationSample }]
//
// Run it again after adding a route page or changing a ride: everything between
// <!--skill--> and <!--/skill--> (and the FAQ entry) is replaced, never doubled.
import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, readdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';

const ROOT = join(dirname(new URL(import.meta.url).pathname), '..');
const PUB = join(ROOT, 'public');
const COLORS = ['#4ADE80', '#FFD60A', '#FF9500', '#FF453A'];
const NAMES = ['Relaxed', 'Balanced', 'Twisty', 'Demanding'];
const GRADE_TEXT = [
  'Long straights and wide, open bends set the pace.',
  'Regular bends, nothing that slows you down much.',
  'One bend after the other, some of them tight.',
  'Many tight bends close together, often with hairpins.',
];
const ARTICLE = '/blog/how-demanding-is-the-road-road-difficulty/';

// ── rating code of the app ──
const tmp = mkdtempSync(join(tmpdir(), 'skill-'));
writeFileSync(join(tmp, 'e.ts'), `export { skillRuns } from '${ROOT}/src/lib/skill'; export { smoothLine, cumulative } from '${ROOT}/src/lib/smoothLine';`);
execSync(`npx --yes esbuild ${tmp}/e.ts --bundle --platform=node --format=cjs --outfile=${tmp}/e.cjs --alias:@=${ROOT}/src --log-level=error`, { cwd: ROOT, stdio: 'inherit' });
const { skillRuns, smoothLine, cumulative } = createRequire(import.meta.url)(`${tmp}/e.cjs`);
rmSync(tmp, { recursive: true });

// ── pages ──
const pages = [];
(function walk(dir, url) {
  for (const e of readdirSync(dir, { withFileTypes: true })) if (e.isDirectory() && e.name !== 'assets') walk(join(dir, e.name), `${url}${e.name}/`);
  if (existsSync(join(dir, 'index.html'))) pages.push({ url, file: join(dir, 'index.html'), html: readFileSync(join(dir, 'index.html'), 'utf8') });
})(join(PUB, 'routes'), '/routes/');
const ridePages = pages.filter(p => /\?route=/.test(p.html)).map(p => ({ ...p, ride: p.html.match(/\?route=([\w-]+)/)[1] }));
const REPORTS = [
  { slug: 'kato-pyrgos-tilliria-motorcycle-route', name: 'Kato Pyrgos → Tilliria' },
  { slug: 'pachyammos-mansoura-motorcycle-route', name: 'Pachyammos → Mansoura' },
  { slug: 'kouklia-agios-nikolaos-diarizos-valley-motorcycle-route', name: 'Kouklia → Agios Nikolaos', ride: 'route-3' },
];

// ── rides ──
async function loadRides() {
  if (process.argv[2]) return JSON.parse(readFileSync(process.argv[2], 'utf8'));
  const key = pages.map(p => p.html.match(/sb_publishable_\w+/)).find(Boolean)[0];
  const base = ridePages[0].html.match(/https:\/\/\w+\.supabase\.co/)[0];
  const ids = [...new Set(ridePages.map(p => p.ride))].join(',');
  const r = await fetch(`${base}/rest/v1/routes?id=in.(${ids})&select=id,cities:config->cities,elevationSample:config->elevationSample`, { headers: { apikey: key, Authorization: `Bearer ${key}` } });
  if (!r.ok) throw new Error(`Supabase: ${r.status}`);
  return r.json();
}
const rides = new Map((await loadRides()).map(r => [r.id, { points: r.cities.map(c => [c.lng, c.lat]), elev: r.elevationSample, recorded: true }]));
{ // built-in ride of the Diarizos report: no recording, the road itself from OpenStreetMap
  const geo = JSON.parse(readFileSync(join(ROOT, 'src/data/roadGeometry.json')));
  const legs = [1, 2, 3, 4, 5].map(i => geo[`r3-${i}-r3-${i + 1}`]);
  if (legs.every(Boolean)) rides.set('route-3', { points: legs.flatMap((l, i) => (i ? l.slice(1) : l)), elev: JSON.parse(readFileSync(join(ROOT, 'src/data/sparklines.json')))['route-3'], recorded: false });
}

// ── rating of one ride ──
function rate(ride, km) {
  const drawn = ride.recorded ? smoothLine(ride.points) : ride.points;
  const runs = ride.recorded ? skillRuns(ride.points, drawn) : skillRuns(drawn);
  const share = [0, 1, 2, 3].map(l => runs.filter(r => r.level === l).reduce((a, r) => a + r.to - r.from, 0));
  // grade = the level that at least half of the road reaches or exceeds
  let grade = 3, acc = share[3];
  while (acc < 0.5 && grade > 0) acc += share[--grade];
  const top = [3, 2, 1, 0].find(l => share[l] > 0.005);
  const longest = runs.filter(r => r.level === top).sort((a, b) => (b.to - b.from) - (a.to - a.from))[0];
  // whole percentages that add up to 100
  const pct = share.map(s => Math.floor(s * 100));
  share.map((s, i) => [s * 100 - pct[i], i]).sort((a, b) => b[0] - a[0]).slice(0, 100 - pct.reduce((a, b) => a + b, 0)).forEach(([, i]) => pct[i]++);
  return { drawn, runs, share, pct, grade, top, longest, km };
}

const n1 = x => x.toFixed(1);
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const list = a => a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`;

function sentences({ pct, grade, top, longest, km }) {
  const parts = [3, 2, 1, 0].filter(l => pct[l] > 0).map(l => `${pct[l]}% ${NAMES[l].toLowerCase()}`);
  const a = longest.from * km, b = longest.to * km;
  const first = parts.length === 1
    ? `All of the ${n1(km)} km are rated ${NAMES[grade].toLowerCase()}.`
    : `Of the ${n1(km)} km, ${list(parts.map((p, i) => (i ? p : p.replace('% ', '% are ')))) }.`;
  const second = parts.length === 1 ? ''
    : top === 0 ? '' : ` The longest ${NAMES[top].toLowerCase()} stretch is ${n1(b - a)} km long, from km ${n1(a)} to km ${n1(b)}.`;
  return first + second;
}

// Douglas-Peucker in picture units
function thin(p, tol) {
  const keep = new Set([0, p.length - 1]), st = [[0, p.length - 1]];
  while (st.length) {
    const [a, b] = st.pop(), dx = p[b][0] - p[a][0], dy = p[b][1] - p[a][1], l = dx * dx + dy * dy;
    let m = tol, k = -1;
    for (let i = a + 1; i < b; i++) {
      const t = l ? Math.max(0, Math.min(1, ((p[i][0] - p[a][0]) * dx + (p[i][1] - p[a][1]) * dy) / l)) : 0;
      const d = Math.hypot(p[a][0] + t * dx - p[i][0], p[a][1] + t * dy - p[i][1]);
      if (d > m) { m = d; k = i; }
    }
    if (k > 0) { keep.add(k); st.push([a, k], [k, b]); }
  }
  return p.filter((_, i) => keep.has(i));
}

const W = 640, H = 400, PAD = 34, EW = 1000, EH = 110;
function drawing(r, ride, id) {
  const lat0 = r.drawn[0][1] * Math.PI / 180, flat = c => [c[0] * Math.cos(lat0), -c[1]];
  const all = r.drawn.map(flat), xs = all.map(p => p[0]), ys = all.map(p => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const k = Math.min((W - 2 * PAD) / (x1 - x0 || 1e-9), (H - 2 * PAD) / (y1 - y0 || 1e-9));
  const ox = (W - (x1 - x0) * k) / 2, oy = (H - (y1 - y0) * k) / 2;
  const px = c => { const f = flat(c); return [(f[0] - x0) * k + ox, (f[1] - y0) * k + oy]; };
  const d = pts => 'M' + pts.map(p => `${n1(p[0])},${n1(p[1])}`).join('L');
  const segs = r.runs.map(q => `<path d="${d(thin(q.coords.map(px), .35))}" stroke="${COLORS[q.level]}"/>`).join('');
  const A = px(r.drawn[0]), B = px(r.drawn[r.drawn.length - 1]);
  const map = `<svg class="sk-m" viewBox="0 0 ${W} ${H}" role="img" aria-label="Route coloured by road difficulty"><g class="sk-g">${segs}</g>`
    + `<circle class="sk-s" cx="${n1(A[0])}" cy="${n1(A[1])}" r="6"/><circle class="sk-z" cx="${n1(B[0])}" cy="${n1(B[1])}" r="6"/><circle class="sk-me" r="7" cx="-20" cy="-20"/></svg>`;

  let ele = '';
  const E = ride.elev;
  if (E && E.length > 2) {
    const mn = Math.min(...E), mx = Math.max(...E);
    const at = f => { const x = f * (E.length - 1), i = Math.min(E.length - 2, Math.floor(x)); return E[i] + (E[i + 1] - E[i]) * (x - i); };
    const y = f => EH - 6 - (at(f) - mn) / (mx - mn || 1) * (EH - 16);
    const body = r.runs.map(q => {
      const n = Math.max(2, Math.ceil((q.to - q.from) * 220)), pts = [];
      for (let i = 0; i <= n; i++) { const f = q.from + (q.to - q.from) * i / n; pts.push([f * EW, y(f)]); }
      return `<path class="sk-f" d="${d(pts)}L${n1(q.to * EW)},${EH}L${n1(q.from * EW)},${EH}Z" fill="${COLORS[q.level]}"/><path class="sk-l" d="${d(pts)}" stroke="${COLORS[q.level]}"/>`;
    }).join('');
    ele = `<div class="sk-ew"><svg class="sk-e" viewBox="0 0 ${EW} ${EH}" preserveAspectRatio="none" role="img" aria-label="Elevation profile coloured by road difficulty">${body}<line class="sk-c" x1="-9" x2="-9" y1="0" y2="${EH}"/></svg><div class="sk-ax"><span>km 0 · ${Math.round(E[0])} m</span><span>km ${n1(r.km)} · ${Math.round(E[E.length - 1])} m</span></div></div>`;
  }
  // points for the pointer: position along the way, evenly spaced
  const cum = cumulative(r.drawn), T = cum[cum.length - 1], line = [];
  for (let i = 0, j = 1; i <= 240; i++) {
    const dd = T * i / 240; while (j < cum.length - 1 && cum[j] < dd) j++;
    const f = (dd - cum[j - 1]) / (cum[j] - cum[j - 1] || 1), a = px(r.drawn[j - 1]), b = px(r.drawn[j]);
    line.push([Math.round(a[0] + (b[0] - a[0]) * f), Math.round(a[1] + (b[1] - a[1]) * f)]);
  }
  const data = { p: line, r: r.runs.map(q => [+q.to.toFixed(4), q.level]), km: r.km, e: E || [] };
  return { map, ele, data };
}

const CSS = `<style>
.sk #skill{scroll-margin-top:110px}
.sk{margin:0 0 110px;color:#fff;font-family:var(--sans)}
.sk-box{position:relative;border:1px solid rgba(255,255,255,.08);border-radius:16px;background:#0a0a0a;overflow:hidden}
.sk-top{display:grid;grid-template-columns:1.4fr 1fr}
.sk-map{position:relative;background:linear-gradient(rgba(255,255,255,.035) 1px,transparent 1px) 0 0/28px 28px,linear-gradient(90deg,rgba(255,255,255,.035) 1px,transparent 1px) 0 0/28px 28px,#070707}
.sk-m{display:block;width:100%;height:auto;cursor:crosshair}
.sk-g path,.sk-l{fill:none;stroke-linecap:round;stroke-linejoin:round;vector-effect:non-scaling-stroke}.sk-g path{stroke-width:4}.sk-l{stroke-width:2.6}.sk-f{opacity:.2}
.sk-s{fill:#fff;stroke:#000;stroke-width:3}.sk-z{fill:#000;stroke:#fff;stroke-width:3}.sk-me{fill:var(--neon);stroke:#000;stroke-width:2.5}
.sk-c{stroke:#fff;stroke-width:1.5;vector-effect:non-scaling-stroke;opacity:.8}
.sk-tip{position:absolute;left:0;top:0;pointer-events:none;padding:6px 10px;border-radius:10px;background:#1b1b1b;border:1px solid rgba(255,255,255,.14);font:500 12.5px/1.4 var(--mono);white-space:nowrap;opacity:0;transition:opacity .15s;z-index:2}
.sk-tip i{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:7px}
.sk-in{padding:clamp(20px,2.6vw,32px);display:flex;flex-direction:column;justify-content:center;border-left:1px solid rgba(255,255,255,.08)}
.sk-k{font-size:13px;color:#9ca3af}
.sk .sk-n{margin:6px 0 0;font-size:clamp(28px,3vw,38px);line-height:1.1;font-weight:700;letter-spacing:-.04em;display:flex;align-items:center;gap:12px;color:#fff}
.sk-n i{width:14px;height:14px;border-radius:50%;flex:none}
.sk .sk-d{margin:8px 0 20px;font-size:15px;line-height:1.5;color:#a3a3a3}
.sk-bar{display:flex;gap:2px;height:10px;border-radius:5px;overflow:hidden}.sk-bar i{display:block;min-width:2px}
.sk .sk-r{list-style:none;margin:16px 0 0;padding:0;font-size:15px;color:#ddd}
.sk .sk-r li{display:grid;grid-template-columns:9px 1fr auto 44px;gap:10px;align-items:center;padding:7px 0;margin:0;border-top:1px solid rgba(255,255,255,.06)}.sk .sk-r li:first-child{border-top:0}.sk .sk-r li:before{content:none}
.sk-r i,.sk-lg i{width:9px;height:9px;border-radius:50%}.sk-r b,.sk-r em{font:500 13.5px var(--mono);font-style:normal;text-align:right}.sk-r em{color:#9ca3af}
.sk-ew{padding:20px clamp(16px,2.6vw,28px) 16px;border-top:1px solid rgba(255,255,255,.08)}
.sk-e{display:block;width:100%;height:110px;cursor:crosshair}
.sk-ax{display:flex;justify-content:space-between;font:500 12.5px var(--mono);color:#9ca3af;margin-top:8px}
.sk .sk-t{max-width:760px;margin:22px 0 0;font-size:16px;line-height:1.6;color:#c9c9c9}
.sk .sk-t a{color:var(--neon);text-decoration:none}.sk .sk-t a:hover{text-decoration:underline}
.sk-lg{display:flex;flex-wrap:wrap;gap:6px 18px;font-size:14px;color:#ddd;margin:0 0 14px}.sk-lg span{display:inline-flex;align-items:center;gap:7px}
.sk-row{display:grid;grid-template-columns:minmax(180px,1.3fr) 2fr 104px 64px;gap:20px;align-items:center;padding:16px clamp(16px,2.4vw,26px);border-top:1px solid rgba(255,255,255,.06);text-decoration:none;color:#fff;transition:background .2s}
.sk-row:first-child{border-top:0}.sk-row:hover,.sk-row:focus-visible{background:rgba(255,255,255,.04)}
.sk-row b{font-size:16px;font-weight:600;letter-spacing:-.01em}.sk-row span{font-size:14px;color:#ddd;display:flex;align-items:center;gap:8px}.sk-row span i{width:9px;height:9px;border-radius:50%}
.sk-row em{font:500 13.5px var(--mono);font-style:normal;color:#9ca3af;text-align:right}
@media(max-width:760px){.sk-top{grid-template-columns:1fr}.sk-in{border-left:0;border-top:1px solid rgba(255,255,255,.08)}.sk{margin-bottom:80px}
.sk-row{grid-template-columns:1fr auto;gap:10px 16px}.sk-row .sk-bar{grid-column:1/-1;grid-row:2}.sk-row em{grid-row:3;text-align:right}.sk-row span{grid-row:3}.sk-row b{grid-column:1/-1}}
.prose .sk{margin:36px 0 44px}.prose .sk-top{grid-template-columns:1fr}.prose .sk-in{border-left:0;border-top:1px solid rgba(255,255,255,.08)}
</style>`;

const JS = `<script>
(function(){var s=document.currentScript.closest('.sk'),D=JSON.parse(s.querySelector('.sk-j').textContent),C=${JSON.stringify(COLORS)},N=${JSON.stringify(NAMES)};
var m=s.querySelector('.sk-m'),e=s.querySelector('.sk-e'),me=s.querySelector('.sk-me'),c=s.querySelector('.sk-c'),t=s.querySelector('.sk-tip'),w=s.querySelector('.sk-map');
function show(f){f=Math.max(0,Math.min(1,f));var p=D.p[Math.round(f*(D.p.length-1))],l=0;while(l<D.r.length-1&&D.r[l][0]<f)l++;l=D.r[l][1];
me.setAttribute('cx',p[0]);me.setAttribute('cy',p[1]);if(c){c.setAttribute('x1',f*${EW});c.setAttribute('x2',f*${EW})}
var h=D.e.length?' \\u00b7 '+Math.round(D.e[Math.round(f*(D.e.length-1))])+' m':'';
t.innerHTML='<i style="background:'+C[l]+'"></i>km '+(f*D.km).toFixed(1)+' \\u00b7 '+N[l]+h;t.style.opacity=1;
var r=m.getBoundingClientRect(),x=p[0]/${W}*r.width,y=p[1]/${H}*r.height,tw=t.offsetWidth;
t.style.transform='translate('+Math.max(6,Math.min(w.clientWidth-tw-6,x-tw/2))+'px,'+(y>52?y-46:y+16)+'px)'}
function hide(){t.style.opacity=0;me.setAttribute('cx',-20);if(c){c.setAttribute('x1',-9);c.setAttribute('x2',-9)}}
m.addEventListener('pointermove',function(v){var r=m.getBoundingClientRect(),x=(v.clientX-r.left)/r.width*${W},y=(v.clientY-r.top)/r.height*${H},b=0,d=1e9;D.p.forEach(function(p,i){var q=(p[0]-x)*(p[0]-x)+(p[1]-y)*(p[1]-y);if(q<d){d=q;b=i}});show(b/(D.p.length-1))});
if(e)e.addEventListener('pointermove',function(v){var r=e.getBoundingClientRect();show((v.clientX-r.left)/r.width)});
[m,e].forEach(function(x){if(x)x.addEventListener('pointerleave',hide)})})();
</script>`;

const bar = r => `<div class="sk-bar" aria-hidden="true">${[0, 1, 2, 3].filter(l => r.pct[l]).map(l => `<i style="width:${r.pct[l]}%;background:${COLORS[l]}"></i>`).join('')}</div>`;
const wrap = s => `<!--skill-->${s}<!--/skill-->`;

function rideSection(r, ride, heading) {
  const { map, ele, data } = drawing(r, ride);
  const rows = [3, 2, 1, 0].map(l => `<li><i style="background:${COLORS[l]}"></i><span>${NAMES[l]}</span><b>${n1(r.share[l] * r.km)} km</b><em>${r.pct[l]}%</em></li>`).join('');
  return wrap(`${CSS}<section class="sk" aria-labelledby="skill">
${heading}
<div class="sk-box"><div class="sk-top">
<div class="sk-map">${map}<div class="sk-tip" aria-hidden="true"></div></div>
<div class="sk-in"><span class="sk-k">Overall</span><p class="sk-n"><i style="background:${COLORS[r.grade]}"></i>${NAMES[r.grade]}</p><p class="sk-d">${GRADE_TEXT[r.grade]}</p>${bar(r)}<ul class="sk-r">${rows}</ul></div>
</div>${ele}</div>
<p class="sk-t">${sentences(r)} The rating looks only at the bends, not at surface, gradient or traffic. <a href="${ARTICLE}">How the rating works</a></p>
<script type="application/json" class="sk-j">${JSON.stringify(data)}</script>${JS}
</section>`);
}

function put(html, block, before) {
  const clean = html.replace(/<!--skill-->[\s\S]*?<!--\/skill-->\n*/g, '');
  const at = typeof before === 'string' ? clean.indexOf(before) : clean.search(before);
  if (at < 0) return null;
  return clean.slice(0, at) + block + '\n' + clean.slice(at);
}

// ── route pages ──
const cardName = new Map();
for (const p of pages) for (const m of p.html.matchAll(/<a class="rt[^"]*" href="(\/routes\/[^"]+)"[\s\S]*?<b>(.*?)<\/b>/g)) if (!cardName.has(m[1])) cardName.set(m[1], m[2]);
const rated = new Map();
const problems = [];
for (const p of ridePages) {
  const ride = rides.get(p.ride);
  const km = parseFloat(p.html.match(/<dt>Distance<\/dt><dd>([\d.]+)/)?.[1]);
  if (!ride || !km) { problems.push(`${p.url}: ${ride ? 'distance' : `ride ${p.ride}`} not found`); continue; }
  const r = rate(ride, km), name = cardName.get(p.url) ?? p.html.match(/<h1[^>]*>(.*?)\.?<br>/)[1];
  rated.set(p.url, { r, name });
  let html = put(p.html, rideSection(r, ride, `<h2 id="skill">How demanding is this road?</h2>\n<p class="sub">Every stretch rated by its bends, in the same colours as in the app.</p>`), /<svg[^>]*>(?:(?!<\/svg>)[\s\S])*<\/svg>\s*<section class="trk block"|<section class="trk block"/);
  if (!html) { problems.push(`${p.url}: place for the section not found`); continue; }
  // FAQ, visible and as structured data
  const q = `How difficult is the route ${name}?`, a = `Overall it is rated ${NAMES[r.grade].toLowerCase()}. ${sentences(r)} The rating covers the bends only, not the surface.`;
  html = html.replace(/<details class="skq">[\s\S]*?<\/details>/g, '').replace(/(<div class="faq">[\s\S]*?<\/details>)/, `$1<details class="skq"><summary>${q}</summary><p>${a}</p></details>`);
  let faq = false;
  html = html.replace(/(<script type="application\/ld\+json">)([\s\S]*?)(<\/script>)/g, (all, o, json, c) => {
    const d = JSON.parse(json), f = (d['@graph'] ?? [d]).find(x => x['@type'] === 'FAQPage');
    if (!f) return all;
    faq = true;
    f.mainEntity = f.mainEntity.filter(x => !x.name.startsWith('How difficult is the route '));
    f.mainEntity.splice(1, 0, { '@type': 'Question', name: q.replace(/&amp;/g, '&'), acceptedAnswer: { '@type': 'Answer', text: a } });
    return o + '\n' + JSON.stringify(d).replace(/</g, '\\u003c') + '\n' + c;
  });
  if (!faq) problems.push(`${p.url}: no FAQ data`);
  writeFileSync(p.file, html);
}

// ── overview pages: their routes compared, most demanding first ──
for (const p of pages.filter(x => !ridePages.some(y => y.url === x.url))) {
  const urls = [...new Set([...p.html.replace(/<!--skill-->[\s\S]*?<!--\/skill-->/g, '').matchAll(/<a class="rt[^"]*" href="(\/routes\/[^"]+)"/g)].map(m => m[1]))].filter(u => rated.has(u));
  if (!urls.length) { problems.push(`${p.url}: no rated routes`); continue; }
  const score = r => r.share.reduce((a, s, l) => a + s * l, 0);
  const rows = urls.map(u => ({ u, ...rated.get(u) })).sort((a, b) => b.r.grade - a.r.grade || score(b.r) - score(a.r));
  const block = wrap(`${CSS}<section class="sk" style="margin:110px 0 0" aria-labelledby="skill">
<h2 id="skill">How demanding are the roads?</h2>
<p class="sub">Every stretch rated by its bends, in the same colours as in the app.${rows.length > 1 ? ' Most demanding first.' : ''}</p>
<div class="sk-lg">${NAMES.map((n, l) => `<span><i style="background:${COLORS[l]}"></i>${n}</span>`).join('')}</div>
<div class="sk-box">${rows.map(({ u, r, name }) => `<a class="sk-row" href="${u}#skill"><b>${name}</b>${bar(r)}<span><i style="background:${COLORS[r.grade]}"></i>${NAMES[r.grade]}</span><em>${n1(r.km)} km</em></a>`).join('')}</div>
<p class="sk-t">A road gets the level that at least half of it reaches. The rating looks only at the bends, not at surface, gradient or traffic. <a href="${ARTICLE}">How the rating works</a></p>
</section>`);
  const html = put(p.html, block, '<div style="margin-top:110px">');
  if (!html) { problems.push(`${p.url}: place for the section not found`); continue; }
  writeFileSync(p.file, html);
}

// ── trip reports ──
for (const b of REPORTS) {
  const file = join(PUB, 'blog', b.slug, 'index.html');
  const src = readFileSync(file, 'utf8'), id = b.ride ?? src.match(/\?route=([\w-]+)/)[1], ride = rides.get(id);
  if (!ride) { problems.push(`${b.slug}: ride ${id} not found`); continue; }
  const page = ridePages.find(p => p.ride === id);
  const km = page ? rated.get(page.url).r.km : cumulative(ride.points).at(-1) / 1000;
  let html = put(src, rideSection(rate(ride, km), ride, `<h2 id="skill">How demanding is the road?</h2>\n<p>Every stretch rated by its bends, in the same colours as in the app.</p>`), '<h2 id="good-to-know">');
  if (!html) { problems.push(`${b.slug}: place for the section not found`); continue; }
  if (!html.includes('<a href="#skill">')) html = html.replace('<li><a href="#good-to-know">', '<li><a href="#skill">How demanding is the road?</a></li><li><a href="#good-to-know">');
  writeFileSync(file, html);
}

console.log([...rated].map(([u, { r }]) => `${NAMES[r.grade].padEnd(10)} ${r.pct.join('/').padEnd(12)} ${u}`).join('\n'));
if (problems.length) { console.error('\nNot done:\n' + problems.join('\n')); process.exitCode = 1; }
