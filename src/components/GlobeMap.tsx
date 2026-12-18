'use client';

import React, { useRef, useEffect, useState } from 'react';
import { placeLabel } from '@/lib/placeNames';
import { GripHorizontal, Gauge, Mountain, LocateFixed } from 'lucide-react';
//  { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import { Rnd } from 'react-rnd';
import { lineAtZoom } from '@/lib/lineLod';
import { stackRef, stackDragged } from '@/lib/windowStack';
import { useBentoRect, bentoStyle } from '@/lib/bento';
import { lockIframes, unlockIframes } from '@/lib/dragGuard';
type MaplibreMap = maplibregl.Map;
type GeoJSONSource = maplibregl.GeoJSONSource;
import { City, VehicleConfig, MapStyleId } from '@/hooks/useEditorState';
import { greatCircleArc } from '@/lib/geo';
import { loadRoadCache, saveRoadCache } from '@/lib/roadGeometry';
import { buildMapStyle } from '@/lib/mapStyles';
import { formatCommentTime, type RouteComment } from '@/lib/routeComments';
import { fillAvatarEl } from '@/lib/avatar';
import { mapCamera } from '@/lib/mapCamera';
import PeaceHand from '@/components/icons/PeaceHand';
import { createPortal } from 'react-dom';
import { SHEET_ELEV_H, SHEET_H, sheetPx, phoneLayout, sheetPadding, SPEEDO_H } from '@/lib/mobileSheet';
import { t, useT, useLang } from '@/lib/i18n';

function getDistance(p1: [number, number], p2: [number, number]) {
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


interface GlobeMapProps {
  cities: City[];
  routes?: { id: string; name: string; cities: City[]; videoId?: string; forceStraight?: boolean; source?: 'track'; }[];
  vehicle: VehicleConfig;
  mapStyle: MapStyleId;
  animationProgress: number; // 0-1
  isAnimating: boolean;
  cameraMode: 'static' | 'follow' | 'orbit';
  globeAtmosphere: boolean;
  routeColor: string;
  routeWidth: number;
  durationSeconds: number;
  /** start of the active route on screen + a point a little further along it (for the video window), key = route geometry */
  onPoint1Projected?: (x: number, y: number, dirX: number, dirY: number, key: string) => void;
  showElevation?: boolean;
  /** Likes mit Stelle im Video – als Peace-Symbol auf der Route */
  likeMarks?: { userId: string; seconds: number; name: string; picture: string | null }[];
  /** Höhenprofil aus der GPX-Datei (über die Strecke); fehlt es, kommt es von Open-Meteo */
  gpxElevation?: number[] | null;
  showVelocity?: boolean;
  useGpsTrace?: boolean;
  onSeek?: (progress: number) => void;
  /** click on the route line: jump there and play */
  onSeekPlay?: (progress: number) => void;
  /** click on a ride's line that is not open: open it at that point and play */
  onRoutePointPlay?: (routeId: string, progress: number) => void;
  comments?: RouteComment[]; // timed comments of the active route, shown as avatars on the line
  activeCommentIds?: string[]; // comments the vehicle is near – their bubbles are shown
  overlapBadges?: { progress: number; count: number; names: string[] }[]; // stretches other rides share
  onOverlapBadgeClick?: (progress: number) => void;
  focus?: { routeId: string; progress: number } | null; // fly the camera to this point of that route once its geometry is loaded (deep link ?t=)
  activeWindow?: 'video' | 'elevation' | 'velocity' | 'compass' | 'community' | null;
  setActiveWindow?: (w: 'video' | 'elevation' | 'velocity' | 'compass' | 'community') => void;
  onPlayRoute?: (routeId: string) => void;
  onStopRoute?: () => void;
  /** Click on empty map (not on the route, a marker or a badge) */
  onBackgroundClick?: () => void;
  // video ↔ route mapping (src/lib/trackSync.ts); identity when the ride isn't synced.
  // animationProgress already arrives as a route fraction – these convert comment times and hovers.
  timeToRoute?: (videoFraction: number) => number;
  routeToTime?: (routeFraction: number) => number;
  speedAt?: ((routeFraction: number) => number) | null; // real GPS speed, km/h
  /** Tempo an der aktuellen Videostelle (km/h) – null ohne GPS-Zeitachse oder vor dem Start */
  speedNow?: number | null;
  /** Ø (ohne Standzeiten) und Höchsttempo der ganzen Fahrt – fürs Tacho-Fenster */
  rideSpeedStats?: { avgKmh: number; maxKmh: number } | null;
}


// Below this zoom the other rides are shown as count bubbles instead of lines + pins
const CLUSTER_ZOOM = 9;
const CLUSTER_RADIUS_PX = 72;

// Start view without a selected route: Paphos region, western Cyprus
const OVERVIEW_VIEW = { center: [32.47, 34.83] as [number, number], zoom: 10.2, pitch: 30, bearing: 0 };

// Smooths a polyline using Chaikin's algorithm
function smoothCoords(coords: [number, number][], iterations = 2): [number, number][] {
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
const IS_COARSE = () => typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;
/** Sichtbarer Kartenausschnitt plus Sicherheitsrand (je eine halbe Breite/Höhe ringsum) als [minLng, minLat, maxLng, maxLat] */
function viewWithMargin(map: MaplibreMap): [number, number, number, number] {
  const b = map.getBounds();
  const w = b.getEast() - b.getWest(), h = b.getNorth() - b.getSouth();
  return [b.getWest() - w * 0.5, b.getSouth() - h * 0.5, b.getEast() + w * 0.5, b.getNorth() + h * 0.5];
}
function bboxOf(pts: [number, number][]): [number, number, number, number] {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (const [x, y] of pts) { if (x < a) a = x; if (y < b) b = y; if (x > c) c = x; if (y > d) d = y; }
  return [a, b, c, d];
}
const bboxHits = (bb: [number, number, number, number], v: [number, number, number, number]) =>
  bb[0] <= v[2] && bb[2] >= v[0] && bb[1] <= v[3] && bb[3] >= v[1];

/** Peace-Hand (wie PeaceHand.tsx) als SVG-Text für die Kartenmarker */
const PEACE_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M10.1 10.5L7.9 3.3A1.8 1.8 0 0 0 4.5 4.3L6.7 11.5"/><path d="M14 11.3L17.2 4.3A1.8 1.8 0 0 0 14 2.9L10.8 9.9"/><path d="M6.7 11.5C5.4 12 5 13.4 5.2 15c.4 3.2 2.6 5 5.6 5h1.6c3 0 5.4-2.4 5.4-5.5V13a2 2 0 0 0-4 0v-1.7"/><path d="M5.4 14.4c1.8-1.2 4.6-1.4 6.4-.2"/></svg>';

export default function GlobeMap({

  cities,
  gpxElevation,
  likeMarks,
  routes,
  mapStyle,
  animationProgress,
  isAnimating,
  cameraMode,
  globeAtmosphere,
  routeColor,
  routeWidth,
  durationSeconds,
  onPoint1Projected,
  showElevation = true,
  showVelocity = true,
  useGpsTrace = false,
  onSeek,
  onSeekPlay,
  onRoutePointPlay,
  comments = [],
  focus = null,
  activeCommentIds = [],
  overlapBadges = [],
  onOverlapBadgeClick,
  activeWindow,
  setActiveWindow,
  onPlayRoute,
  onStopRoute,
  onBackgroundClick,
  timeToRoute = (p: number) => p,
  routeToTime = (p: number) => p,
  speedAt = null,
  speedNow = null,
  rideSpeedStats = null,
}: GlobeMapProps) {
  useT();
  const lang = useLang(); // pins carry translated labels ("Start"/"Ziel")
  const timeToRouteRef = useRef(timeToRoute);
  const routeToTimeRef = useRef(routeToTime);
  const speedAtRef = useRef(speedAt);
  timeToRouteRef.current = timeToRoute;
  routeToTimeRef.current = routeToTime;
  speedAtRef.current = speedAt;
  const speedNowRef = useRef<number | null>(speedNow);
  speedNowRef.current = speedNow;
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MaplibreMap | null>(null);
  const prevStyleRef = useRef<string | null>(null);
  const routeInitializedRef = useRef(false);
  const markersRef = useRef<maplibregl.Marker[]>([]);
  const cullMarkersRef = useRef<() => void>(() => {});
  cullMarkersRef.current = () => {
    const map = mapRef.current;
    if (!map || !IS_COARSE()) return;
    const view = viewWithMargin(map);
    for (const m of [...markersRef.current, ...inactiveMarkersRef.current]) {
      const { lng, lat } = m.getLngLat();
      const inside = lng >= view[0] && lng <= view[2] && lat >= view[1] && lat <= view[3];
      const attached = !!(m as unknown as { _map?: unknown })._map;
      if (inside && !attached) m.addTo(map);
      else if (!inside && attached) m.remove();
    }
  };
  const inactiveMarkersRef = useRef<maplibregl.Marker[]>([]);
  // per inactive ride: id, centre and bounds – used for the zoomed-out count bubbles
  const inactiveInfoRef = useRef<{ id: string; center: [number, number]; bbox: [[number, number], [number, number]] }[]>([]);
  const clusterMarkersRef = useRef<maplibregl.Marker[]>([]);
  const clusteredRef = useRef(false);
  const updateClustersRef = useRef<() => void>(() => {});
  const clusterPassRef = useRef(0);
  const initialCameraRef = useRef<{center: {lng: number, lat: number}, zoom: number, pitch: number, bearing: number, timestamp: number} | null>(null);
  // follow camera: last target + pending glide frame, so jumps (seek in the elevation profile,
  // click on the route, comments) animate instead of snapping
  const lastFollowTargetRef = useRef<[number, number] | null>(null);
  const glideFrameRef = useRef<number | null>(null);
  
  const renderPassRef = useRef<number>(0);
  const [elevationProfile, setElevationProfile] = React.useState<number[] | null>(null);
  // Tempo über die Strecke (nur Fahrten mit GPS-Zeitachse) – gepunktete Linie im Höhenprofil
  const speedProfile = React.useMemo(() => {
    if (!speedAt) return null;
    const raw = Array.from({ length: 161 }, (_, i) => Math.max(0, speedAt(i / 160)));
    const sm = raw.map((_, i) => { const a = raw.slice(Math.max(0, i - 2), i + 3); return a.reduce((x, y) => x + y, 0) / a.length; });
    const top = Math.max(...sm);
    return top > 1 ? sm.map(v => v / top) : null;
  }, [speedAt]);
  const gpxElevationRef = useRef<number[] | null>(null);
  gpxElevationRef.current = gpxElevation ?? null;
  const inactiveRouteCoordsRef = useRef<[number, number][][]>([]);
  /** Rahmen (minLng, minLat, maxLng, maxLat) je Linie – um Linien außerhalb des Sichtfelds zu überspringen */
  const inactiveBBoxRef = useRef<[number, number, number, number][]>([]);
  // per inactive ride: its whole line – a click on it opens the ride at that point
  const inactiveLinesRef = useRef<{ id: string; coords: [number, number][]; bbox: [number, number, number, number] }[]>([]);
  const animProgressRef = useRef(animationProgress);

  // "Detached" = the user moved the map themselves. While detached, the camera stops
  // following the vehicle, and a button offers the way back to the current position.
  const [followDetached, setFollowDetachedState] = useState(false);
  const followDetachedRef = useRef(false);
  const setFollowDetached = (v: boolean) => {
    if (followDetachedRef.current === v) return;
    followDetachedRef.current = v;
    setFollowDetachedState(v);
  };
  const durationRef = useRef(durationSeconds);

  // per-map state that used to live on window (only this component uses it)
  const updateSvgOverlayRef = useRef<(() => void) | null>(null);
  const smoothHeadingRef = useRef<number | undefined>(undefined);
  const lastP1Ref = useRef<{ x: number; y: number; key: string } | undefined>(undefined);

  // ── Timed comments on the route (SoundCloud-style) ──
  const commentsRef = useRef<RouteComment[]>(comments);
  const likeMarksRef = useRef<NonNullable<GlobeMapProps['likeMarks']>>([]);
  likeMarksRef.current = likeMarks ?? [];
  const likeMarkersRef = useRef<maplibregl.Marker[]>([]);
  const onSeekRef = useRef(onSeek);
  const onSeekPlayRef = useRef(onSeekPlay);
  const onRoutePointPlayRef = useRef(onRoutePointPlay);
  const onBackgroundClickRef = useRef(onBackgroundClick);
  const onPoint1ProjectedRef = useRef(onPoint1Projected);
  onPoint1ProjectedRef.current = onPoint1Projected;
  onBackgroundClickRef.current = onBackgroundClick;
  // deselecting by clicking the map keeps the current camera (no fly-out to the overview)
  const keepCameraRef = useRef(false);
  onSeekRef.current = onSeek;
  onSeekPlayRef.current = onSeekPlay;
  onRoutePointPlayRef.current = onRoutePointPlay;
  const commentMarkersRef = useRef<{ id: string; marker: maplibregl.Marker; el: HTMLDivElement; progress: number }[]>([]);
  const activeCommentIdsRef = useRef<string[]>(activeCommentIds);

  // Position on the drawn route line at a fraction (0–1) of its length – the same
  // distance-linear mapping the vehicle uses.
  function pointOnRoute(p: number): [number, number] | null {
    const pts = fullRouteCoordsRef.current;
    if (pts.length < 2) return null;
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + distance(pts[i - 1], pts[i]));
    const target = Math.max(0, Math.min(1, p)) * cum[cum.length - 1];
    let i = 1;
    while (i < cum.length - 1 && cum[i] < target) i++;
    const seg = cum[i] - cum[i - 1] || 1;
    const t = (target - cum[i - 1]) / seg;
    return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t];
  }

  // Peace-Symbole: wo auf der Route jemand die Fahrt geliked hat
  function rebuildLikeMarkers() {
    const map = mapRef.current;
    likeMarkersRef.current.forEach(m => m.remove());
    likeMarkersRef.current = [];
    const duration = durationRef.current;
    if (!map || !duration || fullRouteCoordsRef.current.length < 2) return;
    for (const l of likeMarksRef.current) {
      const progress = timeToRouteRef.current(Math.min(1, l.seconds / duration));
      const at = pointOnRoute(progress);
      if (!at) continue;
      const el = document.createElement('div');
      el.className = 'rc-like';
      el.title = `${l.name ? l.name + ' · ' : ''}${formatCommentTime(l.seconds)}`;
      el.innerHTML = PEACE_SVG;
      el.addEventListener('click', e => { e.stopPropagation(); onSeekRef.current?.(progress); });
      likeMarkersRef.current.push(new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat(at).addTo(map));
    }
  }

  function rebuildCommentMarkers() {
    rebuildLikeMarkers();
    const map = mapRef.current;
    commentMarkersRef.current.forEach(m => m.marker.remove());
    commentMarkersRef.current = [];
    const duration = durationRef.current;
    // keine Fahrt (mehr) → auch die gestapelten Kommentar-Punkte weg, sonst bleiben sie auf der Karte stehen
    if (!map || !duration || fullRouteCoordsRef.current.length < 2) { clusterComments(); return; }
    for (const c of commentsRef.current) {
      const progress = timeToRouteRef.current(Math.min(1, c.seconds / duration));
      const at = pointOnRoute(progress);
      if (!at) continue;

      const el = document.createElement('div');
      el.className = 'rc-comment';
      const avatar = document.createElement('div');
      avatar.className = 'rc-avatar';
      fillAvatarEl(avatar, c.author, c.picture, c.authorId);
      const bubble = document.createElement('div');
      bubble.className = 'rc-bubble';
      const head = document.createElement('div');
      head.className = 'rc-head';
      const who = document.createElement('span');
      who.textContent = c.author;
      const when = document.createElement('span');
      when.className = 'rc-time';
      when.textContent = formatCommentTime(c.seconds);
      head.append(who, when);
      const body = document.createElement('div');
      body.textContent = c.text;
      bubble.append(head, body);
      el.append(bubble, avatar);
      // Click: jump video + map to this moment
      el.addEventListener('click', e => { e.stopPropagation(); onSeekRef.current?.(progress); });

      const marker = new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat(at).addTo(map);
      if (activeCommentIdsRef.current.includes(c.id)) el.classList.add('is-active');
      commentMarkersRef.current.push({ id: c.id, marker, el, progress });
    }
    clusterComments();
  }

  // Many comments close together on screen become one stacked avatar with a count. Comments the
  // vehicle is passing always stay single (their bubble shows). Recomputed after every move/zoom.
  const commentClustersRef = useRef<maplibregl.Marker[]>([]);
  const clusterListenerRef = useRef<maplibregl.Map | null>(null);
  const clusterViewRef = useRef('');
  const viewKeyOf = (m: maplibregl.Map) => `${m.getZoom().toFixed(1)}|${Math.round(m.getPitch() / 5)}|${Math.round(m.getBearing() / 10)}`;
  function clusterComments() {
    const map = mapRef.current;
    commentClustersRef.current.forEach(m => m.remove());
    commentClustersRef.current = [];
    if (!map) return;
    if (clusterListenerRef.current !== map) {
      // Grouping only depends on zoom / tilt / rotation, not on panning – and the follow camera
      // moves every frame. So: re-group after a move only when the view really changed, debounced.
      let timer = 0;
      map.on('moveend', () => {
        const v = viewKeyOf(map);
        if (v === clusterViewRef.current) return;
        window.clearTimeout(timer);
        timer = window.setTimeout(clusterComments, 150);
      });
      clusterListenerRef.current = map;
    }
    clusterViewRef.current = viewKeyOf(map);
    const RADIUS = 26; // px
    const groups: { at: maplibregl.Point; items: typeof commentMarkersRef.current }[] = [];
    for (const m of [...commentMarkersRef.current].sort((a, b) => a.progress - b.progress)) {
      m.el.style.display = '';
      if (m.el.classList.contains('is-active')) continue;
      const pt = map.project(m.marker.getLngLat());
      const g = groups.find(x => Math.hypot(x.at.x - pt.x, x.at.y - pt.y) < RADIUS);
      if (g) g.items.push(m); else groups.push({ at: pt, items: [m] });
    }
    for (const g of groups) {
      if (g.items.length < 2) continue;
      g.items.forEach(m => { m.el.style.display = 'none'; });
      const cs = g.items.map(m => commentsRef.current.find(c => c.id === m.id)).filter((c): c is RouteComment => !!c);
      const el = document.createElement('div');
      el.className = 'rc-comment rc-comment-group';
      const stack = document.createElement('div');
      stack.className = 'rc-stack';
      cs.slice(0, 2).forEach(c => {
        const a = document.createElement('div');
        a.className = 'rc-avatar';
        fillAvatarEl(a, c.author, c.picture, c.authorId);
        stack.append(a);
      });
      const count = document.createElement('span');
      count.className = 'rc-count';
      count.textContent = String(cs.length);
      stack.append(count);
      // hover: the first few comments of the group
      const bubble = document.createElement('div');
      bubble.className = 'rc-bubble';
      cs.slice(0, 3).forEach(c => {
        const row = document.createElement('div');
        row.className = 'rc-group-row';
        const head = document.createElement('div');
        head.className = 'rc-head';
        const who = document.createElement('span'); who.textContent = c.author;
        const when = document.createElement('span'); when.className = 'rc-time'; when.textContent = formatCommentTime(c.seconds);
        head.append(who, when);
        const body = document.createElement('div'); body.textContent = c.text;
        row.append(head, body);
        bubble.append(row);
      });
      if (cs.length > 3) {
        const more = document.createElement('div');
        more.className = 'rc-more';
        more.textContent = t('+ {n} weitere – heranzoomen', { n: cs.length - 3 });
        bubble.append(more);
      }
      el.append(bubble, stack);
      el.title = t('{n} Kommentare – klicken zum Heranzoomen', { n: cs.length });
      const center = g.items[0].marker.getLngLat();
      el.addEventListener('click', e => {
        e.stopPropagation();
        // zoom in until they separate; at the closest zoom, jump to the first one instead
        if (map.getZoom() < map.getMaxZoom() - 1.5) map.easeTo({ center, zoom: Math.min(map.getMaxZoom(), map.getZoom() + 2.5), duration: 700 });
        else onSeekRef.current?.(g.items[0].progress);
      });
      commentClustersRef.current.push(new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat(center).addTo(map));
    }
  }

  // Deep link focus: remembered until the route geometry is ready, then the camera flies there
  const focusRef = useRef<{ routeId: string; progress: number } | null>(null);
  useEffect(() => {
    if (!focus) return;
    focusRef.current = focus;
    // route already on screen (e.g. next comment of the same ride) → fly right away
    tryFocus(cities, 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus]);
  function tryFocus(cs: City[], delay = 1300) {
    const f = focusRef.current;
    const map = mapRef.current;
    if (!f || !map) return;
    // only once the geometry on screen is the target route's
    const target = routes?.find(r => r.id === f.routeId);
    if (!target || target.cities[0]?.id !== cs[0]?.id || target.cities.length !== cs.length) return;
    if (!fullRouteCoordsRef.current.length || geometryKeyRef.current !== `${cs[0]?.id}:${cs.length}`) return;
    const at = pointOnRoute(f.progress);
    if (!at) return;
    focusRef.current = null;
    // after the initial fitBounds of the route has finished (delay 0: same route, fly now)
    setTimeout(() => {
      setFollowDetached(false);
      map.flyTo({ center: at, zoom: 15, pitch: 50, duration: 1800 });
    }, delay);
  }

  // ── Badges where other rides share the road ("⧉ 2") ──
  const overlapBadgesRef = useRef(overlapBadges);
  const onOverlapBadgeClickRef = useRef(onOverlapBadgeClick);
  onOverlapBadgeClickRef.current = onOverlapBadgeClick;
  const overlapMarkersRef = useRef<maplibregl.Marker[]>([]);
  function rebuildOverlapMarkers() {
    const map = mapRef.current;
    overlapMarkersRef.current.forEach(m => m.remove());
    overlapMarkersRef.current = [];
    if (!map) return;
    for (const b of overlapBadgesRef.current) {
      const at = pointOnRoute(b.progress);
      if (!at) continue;
      const el = document.createElement('button');
      el.className = 'rc-overlap';
      el.title = t('Auch gefahren: {names} – hierhin springen', { names: b.names.join(', ') });
      el.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z"/><path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65"/><path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65"/></svg>';
      const label = document.createElement('span');
      label.textContent = String(b.count + 1); // incl. the active ride
      el.appendChild(label);
      el.addEventListener('click', e => { e.stopPropagation(); onOverlapBadgeClickRef.current?.(b.progress); });
      overlapMarkersRef.current.push(new maplibregl.Marker({ element: el, anchor: 'center', offset: [0, -22] }).setLngLat(at).addTo(map));
    }
  }
  const overlapKey = overlapBadges.map(b => `${b.progress.toFixed(3)}:${b.count}`).join('|');
  useEffect(() => {
    overlapBadgesRef.current = overlapBadges;
    rebuildOverlapMarkers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [overlapKey]);

  useEffect(() => {
    commentsRef.current = comments;
    durationRef.current = durationSeconds;
    rebuildCommentMarkers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [comments, durationSeconds, timeToRoute]);
  const likeKey = (likeMarks ?? []).map(l => `${l.userId}@${l.seconds}`).join('|');
  useEffect(() => {
    rebuildLikeMarkers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [likeKey]);

  // Show the bubbles of the comments the vehicle is currently near (decided by the page)
  const activeKey = activeCommentIds.join(',');
  useEffect(() => {
    activeCommentIdsRef.current = activeCommentIds;
    for (const m of commentMarkersRef.current) m.el.classList.toggle('is-active', activeCommentIds.includes(m.id));
    clusterComments(); // a passed comment leaves / rejoins its group
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeKey]);
  
  const [isMobile, setIsMobile] = React.useState(false);
  // Bento-Ansicht: feste Kacheln statt verschiebbarer Fenster (null = frei)
  const mapRect = useBentoRect('M', !isMobile);
  const speedRect = useBentoRect('S', !!showVelocity && !isMobile);
  const elevRect = useBentoRect('E', !!showElevation && !!elevationProfile && !isMobile);
  /** Handy quer: Fahrt-Fenster links statt unten, kein Höhenprofil */
  const [landscape, setLandscape] = React.useState(false);
  // Touch-Gerät: teure Effekte (Leuchtfilter auf der Routenlinie) weglassen – der Filter wird bei jedem Bild neu gerechnet
  const [coarsePointer, setCoarsePointer] = React.useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- erst im Browser bekannt
    setCoarsePointer(window.matchMedia('(pointer: coarse)').matches);
  }, []);
  const sheetOpen = isMobile && cities.length >= 2;
  function applySheetPadding(map: MaplibreMap, open: boolean) {
    const pad = open ? sheetPadding() : { top: 0, left: 0, right: 0, bottom: 0 };
    const cur = map.getPadding();
    if (cur.bottom === pad.bottom && cur.left === pad.left) return;
    // Fenster geht zu: Polster bleibt erst einmal – sonst würde das Bild verrutschen. Es fällt weg, sobald die Karte
    // die Kamera selbst wieder bewegt (Übersicht anfliegen, nächste Fahrt).
    if (!open) return;
    map.setPadding(pad);
  }
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    applySheetPadding(map, sheetOpen);
    const onResize = () => applySheetPadding(map, sheetOpen);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [sheetOpen, landscape]);
  useEffect(() => {
    const handleResize = () => { const l = phoneLayout(); setIsMobile(l.phone); setLandscape(l.landscape); };
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);
  
  useEffect(() => {
    animProgressRef.current = animationProgress;
    durationRef.current = durationSeconds;
  }, [animationProgress, durationSeconds]);

  const velocityTextRef = React.useRef<HTMLSpanElement>(null);
  const velocityArcRef = React.useRef<SVGPathElement>(null);
  const gaugeSpeedRef = React.useRef<number | null>(null);
  const headingTextRef = React.useRef<HTMLSpanElement>(null);
  const compassNeedleRef = React.useRef<SVGGElement>(null);
  const vehicleDotRef = React.useRef<HTMLDivElement>(null);
  const distanceBadgeRef = React.useRef<HTMLDivElement>(null);
  const distanceSpeedRef = React.useRef<HTMLSpanElement>(null);
  const badgeSpeedRef = React.useRef<number | null>(null);
  const distanceTextRef = React.useRef<HTMLSpanElement>(null);
  const distanceTimeRef = React.useRef<HTMLSpanElement>(null);
  const fullSvgPathRef = React.useRef<SVGPathElement>(null);
  const pulseSvgPathRef = React.useRef<SVGPathElement>(null); // light that runs along the open ride, start → end, endlessly
  const inactiveSvgPathRef = React.useRef<SVGPathElement>(null);
  const svgPathRef = React.useRef<SVGPathElement>(null);
  // road course per waypoint pair – built-in rides are bundled, see lib/roadGeometry.ts
  const osrmCacheRef = useRef<Record<string, [number, number][]>>({});
  if (!Object.keys(osrmCacheRef.current).length && typeof window !== 'undefined') osrmCacheRef.current = loadRoadCache();

  const saveOsrmCache = () => {
    try {
      saveRoadCache(osrmCacheRef.current);
      window.dispatchEvent(new Event('routecam:geometry')); // lets the route-overlap detection recompute
    } catch {}
  };

  const osrmDistCacheRef = useRef<Record<string, number[]>>({});
  const midLngLatRef = useRef<[number, number] | null>(null);
  const vehicleLngLatRef = useRef<[number, number] | null>(null);
  const totalDistRef = useRef<number>(0);
  const legDistancesRef = useRef<number[]>([]);
  
  const routeCoordsRef = useRef<GeoJSON.Feature[]>([]);
  const fullRouteCoordsRef = useRef<[number, number][]>([]);
  const geometryKeyRef = useRef(''); // which route the geometry above belongs to

  // Map event handlers (style.load) are registered once and would otherwise keep the
  // functions/values of the render they were created in. When the active route changes
  // while the style is still loading (e.g. returning to the map page in-app), the stale
  // closure drew the previous route. These always point to the latest render.
  const latestRef = useRef<{ cities: City[]; updateRouteData: typeof updateRouteData; rebuildMarkers: typeof rebuildMarkers; updateInactiveRoutes: typeof updateInactiveRoutes; fitAllRoutes: (map: MaplibreMap, duration: number) => void } | null>(null);

  // ── 1. Init Map ─────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!containerRef.current) return;
    if (!mapRef.current) {

      const styleUrl = buildMapStyle(mapStyle);

      // worker is served from public/ (see scripts/copy-maplibre-worker.mjs)
      maplibregl.setWorkerUrl(`${process.env.NEXT_PUBLIC_BASE_PATH || ''}/maplibre/maplibre-gl-worker.mjs`);
      const map = new maplibregl.Map({
        container: containerRef.current,
        style: styleUrl,
        center: cities[0] ? [cities[0].lng, cities[0].lat] : OVERVIEW_VIEW.center,
        zoom: cities[0] ? 4 : OVERVIEW_VIEW.zoom,
        pitch: cities[0] ? 45 : OVERVIEW_VIEW.pitch,
        interactive: true,
        // Touch-Geräte (Handy/Tablet) haben oft Pixeldichte 3 – die Satellitenkarte dann nur mit 2 zeichnen:
        // kaum sichtbar, aber gut die Hälfte weniger Pixel pro Bild
        pixelRatio: Math.min(window.devicePixelRatio || 1, window.matchMedia('(pointer: coarse)').matches ? 2 : 4),
      });

      // Zoom/compass control removed (not needed – zoom via scroll/pinch, compass lives in the Heading window)

      // Only user gestures carry an originalEvent – programmatic camera moves (follow cam, fitBounds) don't.
      const onUserMove = (e: { originalEvent?: unknown }) => { if (e.originalEvent) setFollowDetached(true); };
      map.on('movestart', onUserMove);
      map.on('zoomstart', onUserMove);
      map.on('rotatestart', onUserMove);
      map.on('pitchstart', onUserMove);
      // While the follow cam moves the map every frame, MapLibre cancels drag gestures before
      // 'dragstart' fires – so pressing on the map is already the signal to let go.
      map.on('mousedown', () => setFollowDetached(true));
      map.on('touchstart', () => setFollowDetached(true));
      map.on('wheel', () => setFollowDetached(true));

      // ── Click anywhere on the active route → jump video + vehicle there ──
      // Nearest point on the drawn line in screen space; hovering shows a dot with the target time.
      const hoverEl = document.createElement('div');
      hoverEl.className = 'rc-route-hover';
      hoverEl.innerHTML = '<span class="rc-route-hover-dot"></span><span class="rc-route-hover-time"></span>';
      map.getContainer().appendChild(hoverEl);
      const hoverTime = hoverEl.querySelector('.rc-route-hover-time') as HTMLSpanElement;

      const nearestOnRoute = (pt: { x: number; y: number }, tolerancePx = 14, coords: [number, number][] = fullRouteCoordsRef.current) => {
        if (coords.length < 2) return null;
        const step = Math.max(1, Math.floor(coords.length / 1500));
        let best: { d: number; x: number; y: number; dist: number } | null = null;
        let acc = 0;
        let prev = coords[0];
        let prevPx = map.project(prev as [number, number]);
        for (let i = step; i < coords.length + step - 1; i += step) {
          const cur = coords[Math.min(i, coords.length - 1)];
          const curPx = map.project(cur as [number, number]);
          const segLen = distance(prev, cur);
          const dx = curPx.x - prevPx.x, dy = curPx.y - prevPx.y;
          const len2 = dx * dx + dy * dy;
          // skip segments wrapped across the globe's horizon
          if (len2 < (window.innerWidth / 2) ** 2) {
            const t = len2 ? Math.max(0, Math.min(1, ((pt.x - prevPx.x) * dx + (pt.y - prevPx.y) * dy) / len2)) : 0;
            const x = prevPx.x + t * dx, y = prevPx.y + t * dy;
            const d = Math.hypot(pt.x - x, pt.y - y);
            if (d <= tolerancePx && (!best || d < best.d)) best = { d, x, y, dist: acc + t * segLen };
          }
          acc += segLen;
          prev = cur;
          prevPx = curPx;
          if (i >= coords.length - 1) break;
        }
        return best && acc > 0 ? { x: best.x, y: best.y, progress: best.dist / acc, d: best.d } : null;
      };
      // Lines of the rides that are not open (overview): nearest one within the tolerance
      const nearestOnInactive = (pt: { x: number; y: number }, tolerancePx = 14) => {
        if (clusteredRef.current || !onRoutePointPlayRef.current) return null;
        let best: { id: string; x: number; y: number; progress: number; d: number } | null = null;
        for (const r of inactiveLinesRef.current) {
          const a = map.project([r.bbox[0], r.bbox[1]]), b = map.project([r.bbox[2], r.bbox[3]]);
          if (pt.x < Math.min(a.x, b.x) - tolerancePx || pt.x > Math.max(a.x, b.x) + tolerancePx ||
              pt.y < Math.min(a.y, b.y) - tolerancePx || pt.y > Math.max(a.y, b.y) + tolerancePx) continue;
          const hit = nearestOnRoute(pt, tolerancePx, r.coords);
          if (hit && (!best || hit.d < best.d)) best = { id: r.id, ...hit };
        }
        return best;
      };

      let hoverFrame = 0;
      // Touch (Handy): ein Tipp löst auch „mousemove“ aus, aber nie „mouseout“ – die Vorschau bliebe als
      // zweiter Punkt stehen. Darum gibt es sie nur mit echter Maus.
      const canHover = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
      const hideHover = () => { cancelAnimationFrame(hoverFrame); hoverEl.style.display = 'none'; map.getCanvas().style.cursor = ''; };
      map.on('movestart', () => { if (!canHover) hideHover(); }); // Touch: Karte bewegt sich → Punkt weg
      map.on('mousemove', e => {
        if (!canHover || (e.originalEvent as PointerEvent | undefined)?.pointerType === 'touch') return;
        cancelAnimationFrame(hoverFrame);
        hoverFrame = requestAnimationFrame(() => {
          const hit = nearestOnRoute(e.point);
          const other = hit ? null : nearestOnInactive(e.point);
          if (hit) {
            hoverEl.style.display = 'block';
            hoverEl.style.transform = `translate(${hit.x}px, ${hit.y}px)`;
            hoverTime.style.display = '';
            hoverTime.textContent = formatCommentTime(routeToTimeRef.current(hit.progress) * (durationRef.current || 0));
            map.getCanvas().style.cursor = 'pointer';
          } else if (other) {
            hoverEl.style.display = 'block';
            hoverEl.style.transform = `translate(${other.x}px, ${other.y}px)`;
            hoverTime.style.display = 'none';
            map.getCanvas().style.cursor = 'pointer';
          } else {
            hoverEl.style.display = 'none';
            map.getCanvas().style.cursor = '';
          }
        });
      });
      map.on('mouseout', hideHover);
      map.on('click', e => {
        if (!canHover) hideHover();
        const tol = (e.originalEvent as PointerEvent | undefined)?.pointerType === 'touch' ? 24 : 14;
        const hit = nearestOnRoute(e.point, tol);
        if (!hit) {
          const other = nearestOnInactive(e.point, tol);
          if (other) { hideHover(); onRoutePointPlayRef.current?.(other.id, other.progress); return; }
          // only real clicks on the map canvas – marker / badge clicks bubble up here too
          if ((e.originalEvent as Event | undefined)?.target === map.getCanvas() && onBackgroundClickRef.current) {
            keepCameraRef.current = true;
            onBackgroundClickRef.current();
            setTimeout(() => { keepCameraRef.current = false; }, 500); // if nothing was deselected
          }
          return;
        }
        if (!onSeekRef.current) return;
        // follow the vehicle again (pressing the map had detached the camera)
        setFollowDetached(false);
        initialCameraRef.current = null;
        (onSeekPlayRef.current ?? onSeekRef.current)(hit.progress);
      });
      map.on('zoomend', () => updateClustersRef.current());
      map.on('moveend', () => updateClustersRef.current());
      mapRef.current = map;
      prevStyleRef.current = mapStyle;

      const updateSvgOverlay = () => {
        try {
          if (!mapRef.current) return;
          
          const fullPts = fullRouteCoordsRef.current;
          const currentProgress = animProgressRef.current;
          const currentDuration = durationRef.current;
          
          const onP1 = onPoint1ProjectedRef.current;
          if (fullPts.length > 0 && onP1) {
             // Anker fürs Videofenster: vor dem Start der Startpunkt, beim Abspielen der Pin
             const atPin = currentProgress > 0 && vehicleLngLatRef.current;
             const p1 = atPin ? mapRef.current.project(vehicleLngLatRef.current!) : mapRef.current.project([fullPts[0][0], fullPts[0][1]]);
             // ein Punkt ein Stück weiter auf der Route → in welche Richtung es weitergeht
             const fromIdx = atPin ? Math.floor(currentProgress * (fullPts.length - 1)) : 0;
             const ahead = fullPts[Math.min(fullPts.length - 1, fromIdx + Math.max(1, Math.floor(fullPts.length * 0.05)))];
             const pa = mapRef.current.project([ahead[0], ahead[1]]);
             const key = geometryKeyRef.current;
             const last = lastP1Ref.current;
             const minMove = atPin ? 30 : 10; // am Pin nicht bei jedem kleinen Ruckeln nachziehen
             if (!last || last.key !== key || Math.abs(last.x - p1.x) > minMove || Math.abs(last.y - p1.y) > minMove) {
               lastP1Ref.current = { x: p1.x, y: p1.y, key };
               Promise.resolve().then(() => onP1(p1.x, p1.y, pa.x, pa.y, key));
             }
          }
          
          // Detailgrad nach Zoom: weit draußen wenige Punkte, nah dran die volle Linie (lib/lineLod.ts)
          const zoomNow = mapRef.current.getZoom();
          const drawPts = lineAtZoom(fullPts, zoomNow);
          const step = 1;
          const screenPts: string[] = [];
          let lastP: { x: number; y: number } | null = null;
          const pushPt = (p: { x: number; y: number }, arr: string[]) => {
              if (!lastP) arr.push(`M ${p.x},${p.y}`);
              else if (Math.hypot(p.x - lastP.x, p.y - lastP.y) > window.innerWidth / 2) arr.push(`M ${p.x},${p.y}`);
              else arr.push(`L ${p.x},${p.y}`);
              lastP = p;
          };
          for (let i = 0; i < drawPts.length; i += step) {
             const p = mapRef.current.project([drawPts[i][0], drawPts[i][1]]);
             pushPt(p, screenPts);
          }
          if (fullSvgPathRef.current) {
             if (screenPts.length > 0) {
               fullSvgPathRef.current.setAttribute('d', screenPts.join(' '));
               pulseSvgPathRef.current?.setAttribute('d', screenPts.join(' '));
             } else {
               fullSvgPathRef.current.setAttribute('d', '');
               pulseSvgPathRef.current?.setAttribute('d', '');
             }
          }

          const inactiveSegments: string[] = [];
          // nur Linien im Sichtfeld (plus Rand) umrechnen – auf allen Geräten
          const view = viewWithMargin(mapRef.current);
          const segs = clusteredRef.current ? [] : inactiveRouteCoordsRef.current;
          for (let si = 0; si < segs.length; si++) {
            const seg = segs[si];
            const bb = inactiveBBoxRef.current[si];
            if (view && bb && !bboxHits(bb, view)) continue;
            const segPts: string[] = [];
            let lastP: { x: number; y: number } | null = null;
            const lod = lineAtZoom(seg, zoomNow);
            for (let ci = 0; ci < lod.length; ci++) {
              const c = lod[ci];
              if (!mapRef.current) continue;
              const p = mapRef.current.project([c[0], c[1]]);
              // Schritte unter einem Pixel weglassen (außer dem Endpunkt)
              if (lastP && ci < lod.length - 1 && Math.abs(p.x - lastP.x) < 1 && Math.abs(p.y - lastP.y) < 1) continue;
              if (!lastP) segPts.push(`M ${p.x},${p.y}`);
              else if (Math.hypot(p.x - lastP.x, p.y - lastP.y) > window.innerWidth / 2) segPts.push(`M ${p.x},${p.y}`);
              else segPts.push(`L ${p.x},${p.y}`);
              lastP = p;
            }
            if (segPts.length > 0) inactiveSegments.push(segPts.join(' '));
          }
          if (inactiveSvgPathRef.current) {
             inactiveSvgPathRef.current.setAttribute('d', inactiveSegments.join(' '));
          }

          const pts: string[] = [];
          let lastActiveP: { x: number; y: number } | null = null;
          routeCoordsRef.current.forEach((feat) => {
            if (feat.geometry.type === 'LineString') {
               const coords = feat.geometry.coordinates as [number, number][];
               const rStep = Math.max(1, Math.floor(coords.length / 500));
               for (let i = 0; i < coords.length; i += rStep) {
                 const p = mapRef.current!.project([coords[i][0], coords[i][1]]);
                 if (!lastActiveP) pts.push(`M ${p.x},${p.y}`);
                 else if (Math.hypot(p.x - lastActiveP.x, p.y - lastActiveP.y) > window.innerWidth / 2) pts.push(`M ${p.x},${p.y}`);
                 else pts.push(`L ${p.x},${p.y}`);
                 lastActiveP = p;
               }
               if (coords.length > 0 && (coords.length - 1) % rStep !== 0) {
                 const p = mapRef.current!.project([coords[coords.length - 1][0], coords[coords.length - 1][1]]);
                 if (!lastActiveP) pts.push(`M ${p.x},${p.y}`);
                 else if (Math.hypot(p.x - lastActiveP.x, p.y - lastActiveP.y) > window.innerWidth / 2) pts.push(`M ${p.x},${p.y}`);
                 else pts.push(`L ${p.x},${p.y}`);
                 lastActiveP = p;
               }
            }
          });
          if (svgPathRef.current) {
            if (pts.length > 0) {
              svgPathRef.current.setAttribute('d', pts.join(' '));
            } else {
              svgPathRef.current.setAttribute('d', '');
            }
          }

          if (vehicleLngLatRef.current) {
             const p = mapRef.current.project(vehicleLngLatRef.current);
             
             if (vehicleDotRef.current) {
                 vehicleDotRef.current.style.transform = `translate(${p.x}px, ${p.y}px)`;
                 vehicleDotRef.current.style.display = 'block';
             }
             
             let displayDist = totalDistRef.current / 1000;
             let displaySecs = currentDuration;
             
             if (currentProgress > 0) {
               displayDist = displayDist * currentProgress;
               displaySecs = currentDuration * (1 - routeToTimeRef.current(currentProgress));
             }
             
             const distKm = displayDist.toFixed(0);
             const m = Math.floor(displaySecs / 60);
             const s = Math.floor(displaySecs % 60);

             if (velocityTextRef.current) {
                 // Tacho: Tempo aus der GPS-Zeitachse an der Videostelle, sanft nachgeführt (bei Sprüngen sofort)
                 const live = speedNowRef.current;
                 const target = live === null || !isFinite(live) ? 0 : Math.max(0, live);
                 const prev = gaugeSpeedRef.current;
                 const v = prev === null || Math.abs(prev - target) > 40 ? target : prev * 0.9 + target * 0.1;
                 gaugeSpeedRef.current = v;
                 velocityTextRef.current.textContent = `${Math.round(v)}`;
                 if (velocityArcRef.current) velocityArcRef.current.style.strokeDasharray = `${(Math.min(GAUGE_MAX_KMH, v) / GAUGE_MAX_KMH) * 100} 100`;
             }

             if (headingTextRef.current || compassNeedleRef.current) {
                 const exactIdx = currentProgress * (fullPts.length - 1);
                 const pIdx = Math.min(Math.floor(exactIdx), fullPts.length - 2);
                 const wp1 = fullPts[pIdx];
                 const wp2 = fullPts[pIdx + 1];
                 if (wp1 && wp2) {
                     const rawHeading = headingOnPath(fullPts, currentProgress);
                     const normalized = rawHeading < 0 ? rawHeading + 360 : rawHeading;
                     
                     if (smoothHeadingRef.current === undefined) {
                         smoothHeadingRef.current = normalized;
                     } else {
                         let diff = normalized - smoothHeadingRef.current;
                         // Handle wraparound for shortest path
                         while (diff > 180) diff -= 360;
                         while (diff < -180) diff += 360;
                         smoothHeadingRef.current += diff * 0.05;
                     }
                     
                     const currentHeading = smoothHeadingRef.current;

                     if (compassNeedleRef.current) {
                         compassNeedleRef.current.style.transform = `rotate(${currentHeading}deg)`;
                     }
                     if (headingTextRef.current) {
                         const dirs = ["N", "NE", "E", "SE", "S", "SW", "W", "NW", "N"];
                         let displayHeading = Math.round(currentHeading) % 360;
                         if (displayHeading < 0) displayHeading += 360;
                         const idx = Math.round(displayHeading / 45) % 8;
                         headingTextRef.current.textContent = `${dirs[idx]} ${displayHeading}°`;
                     }
                 }
             }
             
             if (distanceBadgeRef.current && distanceTextRef.current && distanceTimeRef.current) {
                 distanceBadgeRef.current.style.transform = `translate(${p.x}px, ${p.y}px)`;
                 distanceBadgeRef.current.style.display = 'flex';
                 distanceTextRef.current.textContent = `${distKm} km`;
                 distanceTimeRef.current.textContent = `${m}m ${s}s`;
                 // aktuelles Tempo an dieser Stelle – nur mit echter GPS-Zeitachse und sobald das Video läuft
                 const speedEl = distanceSpeedRef.current;
                 if (speedEl) {
                   const live = speedNowRef.current;
                   if (live === null || !isFinite(live)) {
                     speedEl.style.display = 'none';
                     distanceBadgeRef.current.style.marginTop = '-50px';
                     badgeSpeedRef.current = null;
                   } else {
                     // sanft nachführen, bei Sprüngen (Spulen) sofort
                     const prev = badgeSpeedRef.current;
                     const v = prev === null || Math.abs(prev - live) > 40 ? live : prev * 0.9 + live * 0.1;
                     badgeSpeedRef.current = v;
                     speedEl.textContent = `${Math.max(0, Math.round(v))} km/h`;
                     speedEl.style.display = 'block';
                     distanceBadgeRef.current.style.marginTop = '-76px';
                   }
                 }
             }
          } else {
             if (velocityTextRef.current) velocityTextRef.current.textContent = "0";
             if (velocityArcRef.current) velocityArcRef.current.style.strokeDasharray = '0 100';
             gaugeSpeedRef.current = null;
             if (vehicleDotRef.current) vehicleDotRef.current.style.display = 'none';
             if (distanceBadgeRef.current) distanceBadgeRef.current.style.display = 'none';
          }
        } catch (e) {
           console.error(e);
        }
      };
      updateSvgOverlayRef.current = updateSvgOverlay;

      map.on('move', updateSvgOverlay);
      // Touch: Marker (Ortsnamen, Symbole, Vorschaubilder) außerhalb des Sichtfelds samt Rand abhängen
      let cullAt = 0;
      map.on('move', () => { const now = performance.now(); if (now - cullAt > 200) { cullAt = now; cullMarkersRef.current(); } });
      map.on('moveend', () => cullMarkersRef.current());
      map.on('zoom', updateSvgOverlay);
      map.on('pitch', updateSvgOverlay);
      // map.on('render', updateSvgOverlay); removed to prevent infinite loops

      map.once('style.load', () => {
        map.setProjection({ type: 'globe' });

        initRouteLayers(map);
        routeInitializedRef.current = true;
        const L = latestRef.current!;
        const cs = L.cities;
        L.updateRouteData(map, ++renderPassRef.current);
        L.rebuildMarkers(map, cs);
        L.updateInactiveRoutes(map).then(() => cullMarkersRef.current());
        if (cs.length >= 2) {
          const lats = cs.map((c) => c.lat);
          const lngs = cs.map((c) => c.lng);
          const minLat = Math.min(...lats);
          const maxLat = Math.max(...lats);
          const minLng = Math.min(...lngs);
          const maxLng = Math.max(...lngs);
          map.fitBounds(
            [
              [minLng, minLat],
              [maxLng, maxLat],
            ],
            { padding: 50, duration: 1200, maxZoom: 13 }
          );
        } else {
          latestRef.current?.fitAllRoutes(map, 0);
        }
      });

      return () => {
        map.remove();
        mapRef.current = null;
      };
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on purpose only when these values change; the map functions it calls are recreated on every render
  }, []);

  function initRouteLayers(map: MaplibreMap) {
    if (!map.getSource('route')) {
      map.addSource('route', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] }
      });
    }
    if (!map.getSource('inactive-routes')) {
      map.addSource('inactive-routes', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] }
      });
    }
    if (!map.getLayer('inactive-routes-line')) {
      map.addLayer({
        id: 'inactive-routes-line',
        type: 'line',
        source: 'inactive-routes',
        layout: {
          'line-join': 'round',
          'line-cap': 'round',
        },
        paint: {
          'line-color': '#ffffff',
          'line-width': 3,
          'line-opacity': 0.6,
          'line-dasharray': [3, 3],
        },
      });
    }
  }

  // ── 2. Style update ──────────────────────────────────────────────────────────
  useEffect(() => {
    const map = mapRef.current;
    if (map && mapStyle && routeInitializedRef.current) {
      const styleUrl = buildMapStyle(mapStyle);

      map.setStyle(styleUrl);
      map.once('style.load', () => {
        map.setProjection({ type: 'globe' });

        initRouteLayers(map);
        const L = latestRef.current!;
        L.updateRouteData(map, ++renderPassRef.current); // Reset to full line
        L.rebuildMarkers(map, L.cities);
      });
    }
  }, [mapStyle, globeAtmosphere]);

  // ── Fetch Inactive Routes ──────────────────────────────────────────────────

  async function updateInactiveRoutes(map: MaplibreMap) {
    if (!routes) return;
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
        if (!osrmCacheRef.current[cacheKey] && !route.forceStraight) {
          const p = fetch(`https://router.project-osrm.org/route/v1/driving/${route.cities[i].lng},${route.cities[i].lat};${route.cities[i+1].lng},${route.cities[i+1].lat}?geometries=geojson`)
            .then(res => res.json())
            .then(data => {
               if (data.routes && data.routes[0]) {
                 osrmCacheRef.current[cacheKey] = data.routes[0].geometry.coordinates;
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
      if (didFetch) saveOsrmCache();
    }

    // Second pass: build segments
    const info: { id: string; center: [number, number]; bbox: [[number, number], [number, number]] }[] = [];
    const lines: { id: string; coords: [number, number][]; bbox: [number, number, number, number] }[] = [];
    for (const route of routes) {
      const isActive = route.cities.length === cities.length && route.cities.every((c, i) => c.id === cities[i].id);
      if (isActive) continue;
      const line: [number, number][] = [];
      let minX = 180, minY = 90, maxX = -180, maxY = -90;
      for (const c of route.cities) { minX = Math.min(minX, c.lng); maxX = Math.max(maxX, c.lng); minY = Math.min(minY, c.lat); maxY = Math.max(maxY, c.lat); }
      if (route.cities.length) info.push({ id: route.id, center: [(minX + maxX) / 2, (minY + maxY) / 2], bbox: [[minX, minY], [maxX, maxY]] });
      for (let i = 0; i < route.cities.length - 1; i++) {
        const cacheKey = `${route.cities[i].id}-${route.cities[i+1].id}`;
        const coords = osrmCacheRef.current[cacheKey] || greatCircleArc(route.cities[i], route.cities[i + 1], route.source === 'track' ? 1 : 120);
        const finalCoords = route.forceStraight ? smoothCoords(coords, 3) : coords;
        allCoordSegments.push(finalCoords);
        for (const c of finalCoords) line.push(c as [number, number]);
        allFeatures.push({
          type: 'Feature',
          properties: {},
          geometry: { type: 'LineString', coordinates: coords }
        });
      }
      if (line.length > 1) {
        let x0 = 180, y0 = 90, x1 = -180, y1 = -90;
        for (const [x, y] of line) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
        lines.push({ id: route.id, coords: line, bbox: [x0, y0, x1, y1] });
      }
    }
    // Store for SVG rendering
    inactiveLinesRef.current = lines;
    inactiveRouteCoordsRef.current = allCoordSegments;
    inactiveBBoxRef.current = allCoordSegments.map(bboxOf);
    inactiveInfoRef.current = info;
    // Also update MapLibre source (as backup)
    if (map.getSource('inactive-routes')) {
      (map.getSource('inactive-routes') as GeoJSONSource).setData({
        type: 'FeatureCollection',
        features: allFeatures,
      });
    }
    // Add start/end markers AND YouTube preview markers for inactive routes
    inactiveMarkersRef.current.forEach(m => m.remove());
    inactiveMarkersRef.current = [];
    import('maplibre-gl').then(({ Marker }) => {
      for (const route of routes) {
        const isActive = route.cities.length === cities.length && route.cities.every((c, i) => c.id === cities[i].id);
        if (isActive) continue;
        
        // --- YOUTUBE PREVIEW MARKER ON EXACT ROUTE MIDPOINT ---
        let allRouteCoords: [number, number][] = [];
        for (let i = 0; i < route.cities.length - 1; i++) {
            const cacheKey = `${route.cities[i].id}-${route.cities[i+1].id}`;
            const coords = osrmCacheRef.current[cacheKey] || greatCircleArc(route.cities[i], route.cities[i + 1], route.source === 'track' ? 1 : 120);
            allRouteCoords = allRouteCoords.concat(coords);
        }
        
        if (allRouteCoords.length > 0) {
            const exactMidCoord = allRouteCoords[Math.floor(allRouteCoords.length / 2)];
            
            const ytEl = document.createElement('div');
            ytEl.className = 'route-preview-marker-container cursor-pointer';
            ytEl.style.zIndex = '40';
            
            const inner = document.createElement('div');
            inner.className = 'relative group transition-transform hover:scale-110 hover:z-50';
            inner.style.width = '90px';
            inner.style.height = '60px';
            inner.style.borderRadius = '8px';
            inner.style.overflow = 'hidden';
            // Touch: dunkler Rahmen, kein Schatten
            inner.style.border = IS_COARSE() ? '2px solid #1a1a1a' : '2px solid rgba(255, 255, 255, 0.4)';
            if (!IS_COARSE()) inner.style.boxShadow = '0 10px 25px -5px rgba(0, 0, 0, 0.5)';
            
            const img = document.createElement('img');
            img.src = route.videoId ? `https://img.youtube.com/vi/${route.videoId}/mqdefault.jpg` : '';
            img.style.width = '100%';
            img.style.height = '100%';
            img.style.objectFit = 'cover';
            inner.appendChild(img);

            // Touch: nur das Vorschaubild – ohne Play-Symbol und Titel darin
            if (!IS_COARSE()) {
              const overlay = document.createElement('div');
              overlay.className = 'absolute inset-0 bg-black/40 flex items-center justify-center opacity-70 group-hover:opacity-100 transition-opacity';
              overlay.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="white" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="5 3 19 12 5 21 5 3"></polygon></svg>`;
              inner.appendChild(overlay);

              const title = document.createElement('div');
              title.className = 'absolute bottom-0 w-full bg-black/70 text-white text-[9px] font-bold px-1 py-0.5 truncate text-center';
              title.innerText = route.name || 'Route';
              inner.appendChild(title);
            }

            ytEl.appendChild(inner);
            
            ytEl.onclick = (e) => {
              e.stopPropagation();
              if (onPlayRoute) onPlayRoute(route.id);
            };

            const ytMarker = new Marker({ element: ytEl })
              .setLngLat(exactMidCoord)
              .addTo(map);
            inactiveMarkersRef.current.push(ytMarker);
        }

        const startCity = route.cities[0];
        const endCity = route.cities[route.cities.length - 1];
        [startCity, endCity].forEach((city, idx) => {
          const el = document.createElement('div');
          el.innerHTML = getCityMarkerHTML(idx === 0 ? 'A' : 'B', placeLabel(city.name), idx === 0, idx === 1, route.id, false);
          // Touch: keine Halbtransparenz (siehe globals.css)
          if (!IS_COARSE()) {
            el.style.opacity = '0.5';
            el.style.transition = 'opacity 0.2s';
            el.addEventListener('mouseenter', () => el.style.opacity = '1');
            el.addEventListener('mouseleave', () => el.style.opacity = '0.5');
          }
          if (idx === 0) {
            el.style.cursor = 'pointer';
            el.addEventListener('click', () => {
              onPlayRoute?.(route.id);
            });
          }
          const marker = new Marker({ element: el, anchor: 'bottom' })
            .setLngLat([city.lng, city.lat])
            .addTo(map);
          inactiveMarkersRef.current.push(marker);
        });
      }
      updateClustersRef.current();
    });
    // Trigger SVG update
    if (updateSvgOverlayRef.current) {
      updateSvgOverlayRef.current();
    }
  }

  useEffect(() => {
    if (mapRef.current && routeInitializedRef.current) {
      updateInactiveRoutes(mapRef.current).then(() => cullMarkersRef.current());
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on purpose only when these values change; the map functions it calls are recreated on every render
  }, [routes, cities, mapStyle, lang]);

  // Zoomed out: replace the other rides (lines, pins, previews) by bubbles with the number of rides.
  // Clicking a bubble zooms in until its rides are visible again.
  updateClustersRef.current = () => {
    const map = mapRef.current;
    if (!map) return;
    const clustered = map.getZoom() < CLUSTER_ZOOM && inactiveInfoRef.current.length > 0;
    const changed = clustered !== clusteredRef.current;
    clusteredRef.current = clustered;
    inactiveMarkersRef.current.forEach(m => { m.getElement().style.display = clustered ? 'none' : ''; });
    clusterMarkersRef.current.forEach(m => m.remove());
    clusterMarkersRef.current = [];
    if (changed) updateSvgOverlayRef.current?.();
    if (!clustered) return;

    // greedy clustering in screen space
    const groups: { pts: { x: number; y: number }[]; items: typeof inactiveInfoRef.current }[] = [];
    for (const r of inactiveInfoRef.current) {
      const p = map.project(r.center);
      let g = groups.find(gr => {
        const cx = gr.pts.reduce((a, q) => a + q.x, 0) / gr.pts.length;
        const cy = gr.pts.reduce((a, q) => a + q.y, 0) / gr.pts.length;
        return Math.hypot(cx - p.x, cy - p.y) < CLUSTER_RADIUS_PX;
      });
      if (!g) { g = { pts: [], items: [] }; groups.push(g); }
      g.pts.push({ x: p.x, y: p.y });
      g.items.push(r);
    }

    const pass = ++clusterPassRef.current; // zoomend + moveend fire together → only the latest pass draws
    import('maplibre-gl').then(({ Marker }) => {
      if (pass !== clusterPassRef.current || !clusteredRef.current || !mapRef.current) return;
      for (const g of groups) {
        const n = g.items.length;
        let minX = 180, minY = 90, maxX = -180, maxY = -90;
        for (const it of g.items) {
          minX = Math.min(minX, it.bbox[0][0]); minY = Math.min(minY, it.bbox[0][1]);
          maxX = Math.max(maxX, it.bbox[1][0]); maxY = Math.max(maxY, it.bbox[1][1]);
        }
        const size = Math.min(56, 34 + Math.log2(n) * 7);
        const el = document.createElement('button');
        el.type = 'button';
        el.title = n === 1 ? t('1 Fahrt – heranzoomen') : t('{n} Fahrten – heranzoomen', { n });
        el.className = 'rc-cluster';
        el.style.width = el.style.height = `${size}px`;
        el.textContent = String(n);
        el.addEventListener('click', e => {
          e.stopPropagation();
          const m = mapRef.current;
          if (!m) return;
          const cam = m.cameraForBounds([[minX, minY], [maxX, maxY]], { padding: 120, maxZoom: 13 });
          const zoom = Math.max(cam?.zoom ?? CLUSTER_ZOOM, CLUSTER_ZOOM + 0.5);
          m.flyTo({ center: (cam?.center as maplibregl.LngLatLike | undefined) ?? [(minX + maxX) / 2, (minY + maxY) / 2], zoom, duration: 1200 });
        });
        const marker = new Marker({ element: el })
          .setLngLat([(minX + maxX) / 2, (minY + maxY) / 2])
          .addTo(mapRef.current);
        clusterMarkersRef.current.push(marker);
      }
    });
  };

  // Rebuild markers when animation state changes (play/pause icon toggle)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !routeInitializedRef.current) return;
    // Find the active route ID
    const activeRoute = routes?.find(r => r.cities.length === cities.length && r.cities.every((c, i) => c.id === cities[i].id));
    rebuildMarkers(map, cities, activeRoute?.id);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on purpose only when these values change; the map functions it calls are recreated on every render
  }, [isAnimating, lang]);

  // ── 3. Cities update ─────────────────────────────────────────────────────────
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !routeInitializedRef.current) return;
    setFollowDetached(false);
    renderPassRef.current += 1;
    legDistancesRef.current = [];
    updateRouteData(map, renderPassRef.current);
    rebuildMarkers(map, cities);

    // Smartphone: das Fahrt-Fenster deckt unten einen Teil der Karte ab → Kamera auf den sichtbaren Teil ausrichten
    applySheetPadding(map, isMobile && cities.length >= 2);
    if (cities.length >= 2) {
      const lats = cities.map((c) => c.lat);
      const lngs = cities.map((c) => c.lng);
      const minLat = Math.min(...lats);
      const maxLat = Math.max(...lats);
      const minLng = Math.min(...lngs);
      const maxLng = Math.max(...lngs);
      map.fitBounds(
        [
          [minLng, minLat],
          [maxLng, maxLat],
        ],
        { padding: 50, duration: 1200, maxZoom: 13 }
      );
    } else {
      // no route selected → overview of all rides
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clears the old profile when another ride is shown
      setElevationProfile(null);
      // Fahrt geschlossen → Position und km-Anzeige der alten Fahrt ausblenden
      fullRouteCoordsRef.current = [];
      vehicleLngLatRef.current = null;
      rebuildCommentMarkers();
      rebuildOverlapMarkers();
      if (distanceBadgeRef.current) distanceBadgeRef.current.style.display = 'none';
      if (vehicleDotRef.current) vehicleDotRef.current.style.display = 'none';
      if (keepCameraRef.current || mapCamera.keepOnNextDeselect) { keepCameraRef.current = false; mapCamera.keepOnNextDeselect = false; }
      else fitAllRoutes(map, 1200);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on purpose only when these values change; the map functions it calls are recreated on every render
  }, [cities]);

  // Overview without a selected route (first load): Cyprus, Paphos region
  function fitAllRoutes(map: MaplibreMap, duration: number) {
    // ein vom Fahrt-Fenster übrig gebliebenes Polster unten mit abbauen
    map.flyTo({ ...OVERVIEW_VIEW, padding: { top: 0, left: 0, right: 0, bottom: 0 }, duration });
  }

  async function updateRouteData(map: MaplibreMap, passId: number) {
    if (!map.getSource('route')) return;
    
    let totalPathDist = 0;
    const lDists: number[] = [];
    const allFeatures: GeoJSON.Feature[] = [];

    let didFetch = false;
    const fetchPromises = [];
    
    const activeRoute = routes?.find(r => r.cities.length === cities.length && r.cities.every((c, idx) => c.id === cities[idx].id));

    for (let i = 0; i < cities.length - 1; i++) {
      const cacheKey = `${cities[i].id}-${cities[i+1].id}`;
      if (!osrmCacheRef.current[cacheKey] && !activeRoute?.forceStraight) {
        const p = fetch(`https://router.project-osrm.org/route/v1/driving/${cities[i].lng},${cities[i].lat};${cities[i+1].lng},${cities[i+1].lat}?geometries=geojson`)
          .then(res => res.json())
          .then(data => {
            if (data.routes && data.routes[0]) {
              osrmCacheRef.current[cacheKey] = data.routes[0].geometry.coordinates;
              didFetch = true;
            }
          }).catch(() => {});
        fetchPromises.push(p);
      }
    }

    if (fetchPromises.length > 0) {
      await Promise.all(fetchPromises);
      if (didFetch) saveOsrmCache();
    }

    if (renderPassRef.current !== passId) return;

    let routeFullCoords: [number, number][] = [];
    const segmentIndices: number[] = [0];

    for (let i = 0; i < cities.length - 1; i++) {
      const cacheKey = `${cities[i].id}-${cities[i+1].id}`;
      let coords = osrmCacheRef.current[cacheKey] || greatCircleArc(cities[i], cities[i + 1], activeRoute?.source === 'track' ? 1 : 120);
      osrmCacheRef.current[cacheKey] = coords; // cache original
      if (i > 0 && coords.length > 0) coords = coords.slice(1);
      routeFullCoords.push(...coords);
      segmentIndices.push(routeFullCoords.length - 1);
    }

    if (activeRoute?.forceStraight) {
      routeFullCoords = smoothCoords(routeFullCoords, 3);
      // Re-map segment distances roughly (smoothing shrinks distance slightly, but close enough for animation)
    }

    let legDist = 0;
    for (let j = 0; j < routeFullCoords.length - 1; j++) {
      legDist += distance(routeFullCoords[j], routeFullCoords[j+1]);
    }
    
    if (activeRoute?.forceStraight && cities.length > 0) {
       // Treat as a single segment for progress animation
       const fullKey = `${cities[0].id}-${cities[cities.length-1].id}`;
       osrmCacheRef.current[fullKey] = routeFullCoords;
       lDists.push(legDist);
    } else {
       // Restore original lDists for non-smoothed segmented routes
       for (let i = 0; i < cities.length - 1; i++) {
          const cacheKey = `${cities[i].id}-${cities[i+1].id}`;
          const segCoords = osrmCacheRef.current[cacheKey];
          let d = 0;
          for(let k=0; k<segCoords.length-1; k++) d += distance(segCoords[k], segCoords[k+1]);
          lDists.push(d);
       }
    }
    totalPathDist = legDist;

    allFeatures.push({
      type: 'Feature',
      properties: {},
      geometry: { type: 'LineString', coordinates: routeFullCoords }
    });

    if (allFeatures.length > 0) {
      const allCoords = allFeatures.flatMap(f => (f.geometry as GeoJSON.LineString).coordinates as [number, number][]);
      fullRouteCoordsRef.current = allCoords;
      geometryKeyRef.current = `${cities[0]?.id}:${cities.length}`;
      rebuildCommentMarkers();
      rebuildOverlapMarkers();
      tryFocus(cities);
      if (allCoords.length > 0) {
        midLngLatRef.current = allCoords[Math.floor(allCoords.length / 2)];
      }
    }
    
    totalDistRef.current = totalPathDist;
    legDistancesRef.current = lDists;
    
    if (map.getSource('route')) {
      (map.getSource('route') as GeoJSONSource).setData({
        type: 'FeatureCollection',
        features: allFeatures,
      });
    }
    
    updateRouteProgress(map, cities, animProgressRef.current, totalPathDist, lDists);
    if (updateSvgOverlayRef.current) {
      updateSvgOverlayRef.current();
    }
    

    
    // Fetch elevation profile (not in the overview without a route)
    if (allFeatures.length > 0 && cities.length >= 2) {
      const allCoords = allFeatures.flatMap(f => (f.geometry as GeoJSON.LineString).coordinates as [number, number][]);
      const sampledPts = [];
      const numSamples = 60;
      for (let i = 0; i < numSamples; i++) {
        const idx = Math.floor((i / (numSamples - 1)) * (allCoords.length - 1));
        sampledPts.push(allCoords[idx]);
      }
      const lats = sampledPts.map(p => p[1].toFixed(5)).join(',');
      const lngs = sampledPts.map(p => p[0].toFixed(5)).join(',');
      // Höhen aus der GPX-Datei, wenn die Fahrt welche hat – sonst aus dem Geländemodell (Open-Meteo)
      const gpx = gpxElevationRef.current;
      if (gpx && gpx.length > 1) setElevationProfile(gpx);
      else fetch(`https://api.open-meteo.com/v1/elevation?latitude=${lats}&longitude=${lngs}`)
        .then(r => r.json())
        .then(d => {
          if (d.elevation) setElevationProfile(d.elevation);
        })
        .catch(e => console.error("Elevation fetch failed", e));
    }

    updateRouteProgress(map, (useGpsTrace || activeRoute?.forceStraight) && cities.length > 0 ? [cities[0], cities[cities.length-1]] : cities, animProgressRef.current, totalPathDist, lDists); // ref, not the closure value – progress may have been set (deep link) while the route was loading
  }

  function updateRouteProgress(
    map: MaplibreMap,
    cs: City[],
    progress: number,
    totalDist: number,
    legDists: number[]
  ) {
    
    if (!map.getSource('route') || legDists.length !== cs.length - 1) {
      return;
    }

    let remaining = progress;
    let vehiclePoint = (progress === 0 && midLngLatRef.current) ? midLngLatRef.current : (cs[0] ? [cs[0].lng, cs[0].lat] : [0,0]);
    const newActiveFeatures: GeoJSON.Feature[] = [];

    for (let i = 0; i < cs.length - 1; i++) {
      const legFrac = legDists[i] / totalDist;
      const legProgress = Math.min(1, remaining / legFrac);
      remaining -= legFrac;

      const cacheKey = `${cs[i].id}-${cs[i+1].id}`;
      const fullArc = osrmCacheRef.current[cacheKey] || greatCircleArc(cs[i], cs[i + 1], 120);
      
      let accDists = osrmDistCacheRef.current[cacheKey];
      if (!accDists) {
         accDists = [0];
         let total = 0;
         for(let k = 1; k < fullArc.length; k++) {
            total += getDistance(fullArc[k-1], fullArc[k]);
            accDists.push(total);
         }
         osrmDistCacheRef.current[cacheKey] = accDists;
      }
      
      const arcTotalDist = accDists[accDists.length - 1];
      const targetDist = legProgress * arcTotalDist;
      
      let numCompletePoints = 1;
      for (let k = 1; k < accDists.length; k++) {
         if (accDists[k] <= targetDist) {
            numCompletePoints = k + 1;
         } else {
            break;
         }
      }
      
      const partialArc = fullArc.slice(0, numCompletePoints);
      
      if (legProgress > 0 && legProgress < 1 && numCompletePoints < fullArc.length) {
         const p1 = fullArc[numCompletePoints - 1];
         const p2 = fullArc[numCompletePoints];
         const d1 = accDists[numCompletePoints - 1];
         const d2 = accDists[numCompletePoints];
         const frac = (d2 - d1) === 0 ? 0 : (targetDist - d1) / (d2 - d1);
         vehiclePoint = [
           p1[0] + (p2[0] - p1[0]) * frac,
           p1[1] + (p2[1] - p1[1]) * frac
         ];
         partialArc.push(vehiclePoint as [number, number]);
      } else if (legProgress === 1) {
         vehiclePoint = fullArc[fullArc.length - 1];
      }

      if (partialArc.length > 1) {
         newActiveFeatures.push({
           type: 'Feature',
           properties: {},
           geometry: { type: 'LineString', coordinates: partialArc }
         });
      }

      if (remaining <= 0) break;
    }

    vehicleLngLatRef.current = vehiclePoint as [number, number];
    routeCoordsRef.current = newActiveFeatures;

    
    if (cameraMode !== 'static' && progress > 0 && progress < 1 && !followDetachedRef.current) {
      let targetBearing = map.getBearing();
      if (cameraMode === 'orbit') {
        targetBearing = progress * 360;
      } else if (cameraMode === 'follow') {
        // User requested no rotation for Follow mode, keep the current bearing or reset to 0
        // targetBearing = map.getBearing(); 
      }
      
      // Zoom significantly closer to the pin
      const targetZoom = Math.max(map.getZoom(), 14);
      const targetPitch = Math.max(map.getPitch(), 45);
      const targetCenter = vehiclePoint as [number, number];
      
      const TRANSITION_DURATION = 1.5; // 1.5 seconds smooth transition
      const currentRealTime = Date.now() / 1000;

      // Jump detected (target moved far since the last frame) → glide from the current view
      const last = lastFollowTargetRef.current;
      lastFollowTargetRef.current = targetCenter;
      if (last && initialCameraRef.current) {
        const a = map.project(last as [number, number]);
        const b = map.project(targetCenter);
        if (Math.hypot(a.x - b.x, a.y - b.y) > 80) initialCameraRef.current = null;
      }
      
      if (!initialCameraRef.current) {
        initialCameraRef.current = {
          center: map.getCenter(),
          zoom: map.getZoom(),
          pitch: map.getPitch(),
          bearing: map.getBearing(),
          timestamp: currentRealTime
        };
      }
      
      const tElapsed = currentRealTime - initialCameraRef.current.timestamp;
      const t = Math.min(1, tElapsed / TRANSITION_DURATION);
      
      // smoothstep easing
      const ease = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      
      if (t < 1) {
        const init = initialCameraRef.current;
        const cZoom = init.zoom + (targetZoom - init.zoom) * ease;
        const cPitch = init.pitch + (targetPitch - init.pitch) * ease;
        
        let db = targetBearing - init.bearing;
        while (db > 180) db -= 360;
        while (db < -180) db += 360;
        const cBearing = init.bearing + db * ease;
        
        const cLng = init.center.lng + (targetCenter[0] - init.center.lng) * ease;
        const cLat = init.center.lat + (targetCenter[1] - init.center.lat) * ease;
        
        map.jumpTo({
          center: [cLng, cLat],
          zoom: cZoom,
          pitch: cPitch,
          bearing: cBearing
        });
        // keep gliding even when paused (no animation loop drives this function then)
        if (glideFrameRef.current === null) {
          glideFrameRef.current = requestAnimationFrame(() => {
            glideFrameRef.current = null;
            updateRouteProgress(map, cs, animProgressRef.current, totalDist, legDists);
          });
        }
      } else {
        map.jumpTo({
          center: targetCenter,
          bearing: targetBearing,
          pitch: targetPitch,
          zoom: targetZoom
        });
      }
    } else {
      initialCameraRef.current = null;
      lastFollowTargetRef.current = null;
    }

    if (updateSvgOverlayRef.current) {
      updateSvgOverlayRef.current();
    }
  }

  function rebuildMarkers(map: MaplibreMap, cs: City[], activeRouteId?: string) {
    // Callers often pass no id – without it the play pin would call onPlayRoute(''), which
    // deselects the ride and flies the camera back to the overview (Cyprus).
    if (!activeRouteId) activeRouteId = routes?.find(r => r.cities.length === cs.length && r.cities.every((c, i) => c.id === cs[i]?.id))?.id;
    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];
    import('maplibre-gl').then(({ Marker }) => {
      cs.forEach((city, i) => {
        if (i !== 0 && i !== cs.length - 1) return;
        const label = i === 0 ? 'A' : 'B';
        const el = document.createElement('div');
        el.innerHTML = getCityMarkerHTML(label, placeLabel(city.name), i === 0, i === cs.length - 1, activeRouteId, isAnimating);
        if (i === 0) {
          el.style.cursor = 'pointer';
          el.addEventListener('click', () => {
            if (isAnimating) {
              onStopRoute?.();
            } else {
              onPlayRoute?.(activeRouteId || '');
            }
          });
        }
        const marker = new Marker({ element: el, anchor: 'bottom' })
          .setLngLat([city.lng, city.lat])
          .addTo(map);
        markersRef.current.push(marker);
      });
    });
    cullMarkersRef.current();
  }

  useEffect(() => {
    if (mapRef.current && routeInitializedRef.current) {
      const activeRoute = routes?.find(r => r.cities.length === cities.length && r.cities.every((c, idx) => c.id === cities[idx].id));
      const cs = (useGpsTrace || activeRoute?.forceStraight) && cities.length > 0 ? [cities[0], cities[cities.length-1]] : cities;
      updateRouteProgress(mapRef.current, cs, animationProgress, totalDistRef.current, legDistancesRef.current);
      if (updateSvgOverlayRef.current) {
        updateSvgOverlayRef.current();
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on purpose only when these values change; the map functions it calls are recreated on every render
  }, [animationProgress]);


  // Back to the current video position (or the whole route if playback hasn't started)
  function recenter() {
    const map = mapRef.current;
    if (!map) return;
    setFollowDetached(false);
    initialCameraRef.current = null;
    const vehicle = vehicleLngLatRef.current;
    const progress = animProgressRef.current;
    if (progress > 0 && vehicle) {
      // While playing with a moving camera, the follow cam glides back by itself
      if (isAnimating && cameraMode !== 'static') return;
      map.flyTo({ center: vehicle, zoom: Math.max(map.getZoom(), 14), pitch: Math.max(map.getPitch(), 45), duration: 1200 });
    } else if (cities.length >= 2) {
      const lats = cities.map(c => c.lat), lngs = cities.map(c => c.lng);
      map.fitBounds([[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]], { padding: 50, duration: 1200, maxZoom: 13 });
    }
  }

  // Kartenfläche ändert die Größe (z. B. Smartphone: Übersicht ↔ Fahrt) → MapLibre neu ausmessen
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => mapRef.current?.resize());
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  latestRef.current = { cities, updateRouteData, rebuildMarkers, updateInactiveRoutes, fitAllRoutes };

  return (
    <div className="w-full h-full absolute inset-0 pointer-events-none z-0">
      {/* Smartphone: ohne gewählte Fahrt füllt die Karte den ganzen Bildschirm, mit Fahrt die obere Hälfte über dem Video */}
      <div className={`${mapRect ? 'absolute overflow-hidden rounded-xl border border-white/[0.08]' : 'w-full relative'} pointer-events-auto ${sheetOpen ? 'rc-under-sheet' : ''}`}
        style={mapRect ? bentoStyle(mapRect, 0) : { height: "100%", ['--rc-sheet-h' as string]: landscape ? '0px' : SHEET_H }} ref={containerRef}>
            
      <svg xmlns="http://www.w3.org/2000/svg" style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', pointerEvents: 'none', zIndex: 10 }}>
        <defs>
          <linearGradient id="routeGrad" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="100%" stopColor="#CCFF00" />
          </linearGradient>
        </defs>
        {/* Touch: alle Routen deckend in der Routenfarbe (Neongrün) – auch während der Wiedergabe, ohne Transparenz */}
        <path ref={fullSvgPathRef} fill="none" stroke={animationProgress === 0 || coarsePointer ? routeColor : 'rgba(255, 255, 255, 0.3)'} strokeWidth={routeWidth * 1.5 + 2} strokeLinecap="round" strokeLinejoin="round" />
        <path ref={inactiveSvgPathRef} fill="none" stroke={routeColor} strokeWidth={routeWidth * 1.5 + 2} strokeLinecap="round" strokeLinejoin="round" opacity={coarsePointer ? 1 : 0.5} />
        <path ref={svgPathRef} fill="none" stroke="url(#routeGrad)" strokeWidth={routeWidth * 1.5} strokeLinecap="round" strokeLinejoin="round" style={{ filter: coarsePointer ? undefined : 'drop-shadow(0 0 8px rgba(204,255,0,0.8))' }} />
        <path ref={pulseSvgPathRef} className="rc-route-pulse" pathLength={1} fill="none" stroke="#FFFFFF" strokeWidth={routeWidth * 1.5 + 1} strokeLinecap="round" strokeLinejoin="round" style={{ filter: coarsePointer ? undefined : 'drop-shadow(0 0 6px rgba(204,255,0,0.9))' }} />
      </svg>
      <div 
        ref={vehicleDotRef}
        className="absolute w-4 h-4 bg-[#CCFF00] rounded-full border-2 border-black pointer-events-none z-[41]"
        style={{ 
          top: 0, left: 0,
          marginLeft: '-8px', marginTop: '-8px',
          display: 'none',
          boxShadow: '0 0 10px rgba(204,255,0,0.5)',
          willChange: 'transform'
        }}
      />
      
      <div 
        ref={distanceBadgeRef}
        className="absolute pointer-events-none z-40 flex flex-col items-center justify-center bg-black/80 [@media(pointer:fine)]:backdrop-blur-md rounded-lg border border-white/10 [@media(pointer:fine)]:shadow-xl"
        style={{
          top: 0, left: 0,
          marginLeft: '-35px', marginTop: '-50px',
          width: '70px', padding: '4px',
          display: 'none',
          willChange: 'transform'
        }}
      >
        <span ref={distanceTextRef} className="text-[#CCFF00] font-bold text-xs">0 km</span>
        <span ref={distanceTimeRef} className="text-white/70 text-[10px] font-medium uppercase tracking-wider">0m 0s</span>
        <span ref={distanceSpeedRef} className="text-white font-bold text-[11px] font-mono" style={{ display: 'none' }}>0 km/h</span>
      </div>

      {cities.length >= 2 && (
        <RecenterButton detached={followDetached} onClick={recenter} containerRef={containerRef} extraBottom={sheetOpen && !landscape ? sheetPx() : 0}
          label={animationProgress > 0 ? t('Zurück zum Video') : t('Zurück zur Route')} />
      )}

      </div>
      {showElevation && elevationProfile && (() => {
        const content = (
          <div style={{ width: '100%', height: '100%', background: isMobile ? 'transparent' : 'linear-gradient(180deg, rgba(17,17,17,0.6) 0%, rgba(17,17,17,0.4) 100%)', borderRadius: isMobile ? '0' : '12px', border: isMobile ? 'none' : '1px solid rgba(255,255,255,0.08)', padding: '16px', backdropFilter: isMobile ? 'none' : 'blur(12px)', boxShadow: isMobile ? 'none' : '0 8px 32px rgba(0,0,0,0.4)', pointerEvents: 'auto', cursor: isMobile || elevRect ? 'default' : 'grab', ...(elevRect ? { display: 'flex', flexDirection: 'column' } : {}) }} className={isMobile || elevRect ? "" : "active:cursor-grabbing"}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '16px' }} className="pointer-events-none">
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                <Mountain size={14} className="text-[#CCFF00]" />
                {/* Smartphone: keine Überschrift – rechts daneben sitzt die Leiste mit Kommentaren, Likes … */}
                {!isMobile && <h3 style={{ color: '#fff', fontSize: '11px', fontWeight: 700, letterSpacing: '0.05em', margin: 0, fontFamily: 'sans-serif', textTransform: 'uppercase' }}>{t('Höhenprofil')}</h3>}
                {isMobile && <span style={{ color: '#9ca3af', fontSize: '11px', fontWeight: 600, fontFamily: 'sans-serif' }}>{(totalDistRef.current / 1000).toFixed(0)} KM · {Math.floor(durationSeconds / 60)}M {durationSeconds % 60}S</span>}
              </div>
              <div style={{ color: '#9ca3af', fontSize: '10px', fontWeight: 500, fontFamily: 'sans-serif', display: isMobile ? 'none' : 'flex', alignItems: 'center', gap: '6px' }}>
                <span>{(totalDistRef.current / 1000).toFixed(0)} KM</span>
                <span style={{ color: '#4b5563' }}>•</span>
                <span>{Math.floor(durationSeconds / 60)}M {durationSeconds % 60}S</span>
              </div>
            </div>
            {!isMobile && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                {/* Mini compass (replaces the former Heading window) */}
                <svg width="26" height="26" viewBox="0 0 26 26" style={{ overflow: 'visible' }} aria-label={t('Fahrtrichtung')}>
                  <circle cx="13" cy="13" r="11.5" fill="rgba(255,255,255,0.04)" stroke="rgba(255,255,255,0.18)" strokeWidth="1" />
                  <text x="13" y="5.2" fill="#9ca3af" fontSize="5" fontWeight="700" fontFamily="sans-serif" textAnchor="middle">N</text>
                  <g ref={compassNeedleRef} style={{ transformOrigin: '13px 13px', transform: 'rotate(0deg)', willChange: 'transform' }}>
                    <polygon points="13,6 17,18 13,15.5 9,18" fill="#ef4444" stroke="#ffffff" strokeWidth="1" strokeLinejoin="round" />
                  </g>
                </svg>
                <span ref={headingTextRef} style={{ color: '#fff', fontSize: '12px', fontWeight: 800, fontFamily: 'monospace', letterSpacing: '-0.03em', minWidth: '52px', textAlign: 'right' }}>N 0°</span>
                {!elevRect && <span data-tip={t('Ziehen zum Verschieben')} style={{ color: '#9ca3af', padding: '4px', pointerEvents: 'auto', cursor: 'grab', display: 'inline-flex' }}><GripHorizontal size={14} /></span>}
              </div>
            )}
          </div>
          
          <div style={elevRect?.auto ? { position: 'relative', height: '110px', marginBottom: 16, width: '100%' } : elevRect ? { position: 'relative', flex: 1, minHeight: 60, marginBottom: 16, width: '100%' } : { position: 'relative', height: '60px', width: '100%' }}>
            <div style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', pointerEvents: 'none' }}>
              <div style={{ borderBottom: '1px dashed rgba(255,255,255,0.1)', height: '1px', width: '100%' }} />
              <div style={{ borderBottom: '1px dashed rgba(255,255,255,0.1)', height: '1px', width: '100%' }} />
              <div style={{ borderBottom: '1px solid rgba(255,255,255,0.2)', height: '1px', width: '100%' }} />
            </div>
            <div style={{ position: 'absolute', left: 0, bottom: '-16px', color: '#6b7280', fontSize: '9px', fontWeight: 600, fontFamily: 'sans-serif' }}>
              0m
            </div>
            {(() => {
              if (!elevationProfile || elevationProfile.length === 0) return null;
              const max = Math.max(...elevationProfile);
              const min = Math.min(...elevationProfile);
              const range = max - min || 1;
              
              const exactIdx = animationProgress * (elevationProfile.length - 1);
              const i1 = Math.floor(exactIdx);
              const i2 = Math.min(Math.ceil(exactIdx), elevationProfile.length - 1);
              const frac = exactIdx - i1;
              const currentElev = elevationProfile[i1] + frac * (elevationProfile[i2] - elevationProfile[i1]);
              
              const leftPct = animationProgress * 100;
              const bottomPct = ((currentElev - min) / range) * 100;
              
              const elevAt = (p: number) => {
                const x = Math.max(0, Math.min(1, p)) * (elevationProfile.length - 1);
                const a = Math.floor(x), b = Math.min(a + 1, elevationProfile.length - 1);
                return elevationProfile[a] + (x - a) * (elevationProfile[b] - elevationProfile[a]);
              };

              return (
                <>
                  {/* comment positions – dots in the commenter's colour, ringed while the vehicle passes them */}
                  {durationSeconds > 0 && comments.map(c => {
                    const p = timeToRoute(Math.min(1, c.seconds / durationSeconds));
                    const active = activeCommentIds.includes(c.id);
                    return (
                      <div key={c.id} style={{
                        position: 'absolute', left: `${p * 100}%`, bottom: `${((elevAt(p) - min) / range) * 100}%`,
                        transform: 'translate(-50%, 50%)', width: active ? '10px' : '7px', height: active ? '10px' : '7px',
                        borderRadius: '50%', background: c.color, border: '1px solid rgba(0,0,0,0.85)',
                        boxShadow: active ? `0 0 0 2px #CCFF00, 0 0 10px ${c.color}` : 'none',
                        zIndex: 19, pointerEvents: 'none', transition: 'width 150ms, height 150ms, box-shadow 150ms',
                      }} />
                    );
                  })}
                  {/* Likes – Peace-Symbol an der Stelle, an der geliked wurde */}
                  {durationSeconds > 0 && (likeMarks ?? []).map((l, i) => {
                    const p = timeToRoute(Math.min(1, l.seconds / durationSeconds));
                    return (
                      <div key={`like-${l.userId}-${i}`} title={formatCommentTime(l.seconds)} style={{
                        position: 'absolute', left: `${p * 100}%`, bottom: `${((elevAt(p) - min) / range) * 100}%`,
                        transform: 'translate(-50%, 50%)', width: '18px', height: '18px', borderRadius: '50%',
                        background: '#0b0d10', color: '#CCFF00', border: '1.5px solid #CCFF00',
                        display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 19, pointerEvents: 'none',
                      }}>
                        <PeaceHand size={11} strokeWidth={2.6} />
                      </div>
                    );
                  })}
                  <div style={{
                    position: 'absolute', left: `${leftPct}%`, bottom: `${bottomPct}%`,
                    transform: 'translate(-50%, 50%)',
                    width: '10px', height: '10px', backgroundColor: '#CCFF00', borderRadius: '50%', border: '2px solid black', zIndex: 21, pointerEvents: 'none', transition: 'none'
                  }} />
                  <div style={{ 
                    position: 'absolute', left: `${leftPct}%`, bottom: `${bottomPct}%`, 
                    transform: 'translate(-50%, -13px)', whiteSpace: 'nowrap',
                    color: '#fff', fontSize: '10px', fontWeight: 700, fontFamily: 'var(--font-geist-sans), sans-serif', fontVariantNumeric: 'tabular-nums',
                    background: 'rgba(0,0,0,0.85)', padding: '2px 6px', borderRadius: '5px', lineHeight: 1.25,
                    zIndex: 20, pointerEvents: 'none', transition: 'none'
                  }}>
                    {Math.round(currentElev)}m
                    {speedNow !== null && isFinite(speedNow) && <span style={{ color: '#CCFF00', marginLeft: '6px' }}>{Math.max(0, Math.round(speedNow))} km/h</span>}
                  </div>
                </>
              );
            })()}
            
            <div style={{ width: '100%', height: '100%', position: 'relative' }}>
              <div style={{ position: 'absolute', left: 0, bottom: 0, width: '100%', height: '100%' }}>
                {(() => {
                  const max = Math.max(...elevationProfile);
                  const min = Math.min(...elevationProfile);
                  const range = max - min || 1;
                  const pts = elevationProfile.map((v, i) => `${(i / (elevationProfile.length - 1)) * 100},${100 - ((v - min) / range) * 100}`);
                  const path = `M 0,100 L ${pts.map(p => { const [x,y] = p.split(','); return `${x},${y}`; }).join(' L ')} L 100,100 Z`;
                  
                  return (
                    <svg 
                      width="100%" 
                      height="100%" 
                      viewBox="0 0 100 100" 
                      preserveAspectRatio="none" 
                      className="cancel-drag"
                      style={{ overflow: 'visible', cursor: onSeek ? 'pointer' : 'default', pointerEvents: 'auto', touchAction: 'none' }}
                      onClick={(e) => {
                        if (!onSeek) return;
                        const rect = e.currentTarget.getBoundingClientRect();
                        let p = (e.clientX - rect.left) / rect.width;
                        p = Math.max(0, Math.min(1, p));
                        onSeek(p);
                      }}
                      onTouchEnd={(e) => {
                        if (!onSeek) return;
                        const rect = e.currentTarget.getBoundingClientRect();
                        const touch = e.changedTouches[0];
                        if (touch) {
                          let p = (touch.clientX - rect.left) / rect.width;
                          p = Math.max(0, Math.min(1, p));
                          onSeek(p);
                        }
                      }}
                    >
                      <defs>
                        <linearGradient id="elevGrad" x1="0" y1="0" x2="1" y2="0">
                          <stop offset="0%" stopColor="#FFFFFF" stopOpacity={0.3} />
                          <stop offset="100%" stopColor={routeColor} stopOpacity={0.6} />
                        </linearGradient>
                        <linearGradient id="elevLineGrad" x1="0" y1="0" x2="1" y2="0">
                          <stop offset="0%" stopColor="#FFFFFF" />
                          <stop offset="100%" stopColor={routeColor} />
                        </linearGradient>
                      </defs>
                      <path d={path} fill="url(#elevGrad)" opacity={0.5} />
                      <path d={path.replace(' L 100,100 Z', '').replace('M 0,100 L ', 'M ')} fill="none" stroke="url(#elevLineGrad)" strokeWidth="3" vectorEffect="non-scaling-stroke" strokeLinecap="round" strokeLinejoin="round" />
                      {/* Tempo als gepunktete Linie – ohne eigene Skala, 0 unten bis Höchsttempo oben */}
                      {speedProfile && (
                        <path
                          d={'M ' + speedProfile.map((v, i) => `${(i / (speedProfile.length - 1)) * 100},${100 - v * 100}`).join(' L ')}
                          fill="none" stroke="rgba(255,255,255,0.6)" strokeWidth="2" strokeDasharray="0 5" strokeLinecap="round" strokeLinejoin="round"
                          vectorEffect="non-scaling-stroke" style={{ pointerEvents: 'none' }}
                        />
                      )}
                    </svg>
                  );
                })()}
              </div>
            </div>
          </div>
        </div>
        );
        if (isMobile) {
          // Handy quer: kein Höhenprofil
          if (landscape) return null;
          // per Portal: die Karte liegt in einer eigenen Ebene (z-0) – sonst wäre das Profil unter dem Fahrt-Fenster
          return createPortal(
            <div className="rc-sheet-up fixed inset-x-0 bottom-0 pointer-events-auto z-[81] border-t border-white/10" style={{ height: SHEET_ELEV_H, paddingBottom: 'env(safe-area-inset-bottom)' }}>
              {content}
            </div>,
            document.body,
          );
        }
        if (elevRect) return (
          <div ref={elevRect.auto ? elevRect.measure : undefined} style={bentoStyle(elevRect)}>{content}</div>
        );
        return (
          <Rnd
            ref={stackRef(2)}
            default={{ x: typeof window !== 'undefined' ? window.innerWidth - 344 : 0, y: showVelocity ? 80 + SPEEDO_H + 12 : 80, width: 320, height: 'auto' }}
            bounds="parent"
            enableResizing={false}
            className="z-50"
            style={{ zIndex: activeWindow === 'elevation' ? 60 : 50 }}
            onDragStart={() => { lockIframes(); setActiveWindow?.('elevation'); }}
            onDragStop={(_, d) => { unlockIframes(); stackDragged(2, d); }}
            onMouseDown={() => setActiveWindow && setActiveWindow('elevation')}
          >
            {content}
          </Rnd>
        );
      })()}
      {showVelocity && !isMobile && (() => {
        const speedContent = (
        <div style={{ width: '100%', background: 'linear-gradient(180deg, rgba(17,17,17,0.6) 0%, rgba(17,17,17,0.4) 100%)', borderRadius: '12px', border: '1px solid rgba(255,255,255,0.08)', padding: '16px', backdropFilter: 'blur(12px)', boxShadow: '0 8px 32px rgba(0,0,0,0.4)', pointerEvents: 'auto', cursor: speedRect ? 'default' : 'grab', ...(speedRect ? { height: '100%', display: 'flex', flexDirection: 'column' } : {}) }} className={speedRect ? '' : 'active:cursor-grabbing'}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }} className="pointer-events-none">
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Gauge size={14} className="text-[#CCFF00]" />
              <h3 style={{ color: '#fff', fontSize: '11px', fontWeight: 700, letterSpacing: '0.05em', margin: 0, fontFamily: 'sans-serif', textTransform: 'uppercase' }}>{t('Tempo')}</h3>
            </div>
            {!speedRect && <span data-tip={t('Ziehen zum Verschieben')} style={{ color: '#9ca3af', padding: '4px', pointerEvents: 'auto', cursor: 'grab', display: 'inline-flex' }}><GripHorizontal size={14} /></span>}
          </div>
          {/* Tacho 0–150 km/h: Dreiviertelkreis, gefüllter Teil in der Routenfarbe, Rest als Skalenstriche */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 112px 1fr', alignItems: 'center', ...(speedRect ? { flex: 1 } : {}) }} className="pointer-events-none">
            <GaugeStat label={t('Ø Tempo')} value={rideSpeedStats?.avgKmh} align="left" />
            <div style={{ position: 'relative', width: 112, height: 100 }}>
              <svg width="112" height="100" viewBox="0 0 100 90" style={{ overflow: 'visible', display: 'block' }}>
                <path d={GAUGE_ARC} pathLength={100} fill="none" stroke="rgba(255,255,255,0.22)" strokeWidth="6" strokeDasharray="0.55 1.95" />
                <path ref={velocityArcRef} d={GAUGE_ARC} pathLength={100} fill="none" stroke={routeColor} strokeWidth="6" strokeLinecap="round"
                  style={{ strokeDasharray: '0 100', filter: `drop-shadow(0 0 4px ${routeColor}99)`, transition: 'stroke-dasharray 0.12s linear' }} />
                <circle cx={GAUGE_START[0]} cy={GAUGE_START[1]} r="1.6" fill="#fff" />
              </svg>
              <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', paddingTop: '2px' }}>
                <span ref={velocityTextRef} style={{ color: '#fff', fontSize: '30px', fontWeight: 700, fontFamily: 'var(--font-geist-sans), sans-serif', fontVariantNumeric: 'tabular-nums', letterSpacing: '-0.03em', lineHeight: 1 }}>0</span>
                <span style={{ color: '#9ca3af', fontSize: '10px', fontWeight: 600, fontFamily: 'var(--font-geist-sans), sans-serif', marginTop: '3px' }}>km/h</span>
              </div>
            </div>
            <GaugeStat label={t('Max. Tempo')} value={rideSpeedStats?.maxKmh} align="right" />
          </div>
        </div>
        );
        if (speedRect) return (
          <div ref={speedRect.auto ? speedRect.measure : undefined} style={bentoStyle(speedRect)}>{speedContent}</div>
        );
        return (
        <Rnd
          ref={stackRef(1)}
          default={{ x: typeof window !== 'undefined' ? window.innerWidth - 344 : 0, y: 80, width: 320, height: 'auto' }}
          bounds="parent"
          enableResizing={false}
          className="z-50"
          style={{ zIndex: activeWindow === 'velocity' ? 60 : 50 }}
          onDragStart={() => { lockIframes(); setActiveWindow?.('velocity'); }}
          onDragStop={(_, d) => { unlockIframes(); stackDragged(1, d); }}
          onMouseDown={() => setActiveWindow && setActiveWindow('velocity')}
        >
          {speedContent}
        </Rnd>
        );
      })()}
    </div>
  );
}

// ── Helpers ──────────────────────────────────────────────────────────────────

// Tacho: Dreiviertelkreis (Mitte 50/47, Radius 42) von unten links über oben nach unten rechts
const GAUGE_MAX_KMH = 150;
const GAUGE_START: [number, number] = [50 - 42 * Math.SQRT1_2, 47 + 42 * Math.SQRT1_2];
const GAUGE_ARC = `M ${GAUGE_START[0]} ${GAUGE_START[1]} A 42 42 0 1 1 ${50 + 42 * Math.SQRT1_2} ${GAUGE_START[1]}`;

function GaugeStat({ label, value, align }: { label: string; value: number | undefined; align: 'left' | 'right' }) {
  return (
    <div style={{ textAlign: align, fontFamily: 'var(--font-geist-sans), sans-serif' }}>
      <div style={{ color: '#6b7280', fontSize: '9px', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase' }}>{label}</div>
      <div style={{ color: '#fff', fontSize: '15px', fontWeight: 600, fontVariantNumeric: 'tabular-nums', marginTop: '2px' }}>
        {value === undefined ? '–' : Math.round(value)}
        {value !== undefined && <span style={{ color: '#9ca3af', fontSize: '9px', fontWeight: 600, marginLeft: '3px' }}>km/h</span>}
      </div>
    </div>
  );
}

function distance(p1: [number, number], p2: [number, number]) {
  const R = 6371e3;
  const φ1 = (p1[1] * Math.PI) / 180;
  const φ2 = (p2[1] * Math.PI) / 180;
  const Δφ = ((p2[1] - p1[1]) * Math.PI) / 180;
  const Δλ = ((p2[0] - p1[0]) * Math.PI) / 180;
  const a = Math.sin(Δφ / 2) * Math.sin(Δφ / 2) + Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) * Math.sin(Δλ / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

function getCityMarkerHTML(label: string, name: string, isFirst: boolean, isLast: boolean, routeId?: string, isPlaying?: boolean): string {
  let color = '#4ade80';
  let innerHtml = label;
  
  if (isFirst) {
    color = '#CCFF00';
    if (isPlaying) {
      // Stop icon (two vertical bars)
      innerHtml = `
        <svg width="16" height="16" viewBox="0 0 24 24" fill="#111">
          <rect x="6" y="4" width="4" height="16" rx="1" />
          <rect x="14" y="4" width="4" height="16" rx="1" />
        </svg>
      `;
    } else {
      // Play icon (triangle)
      innerHtml = `
        <svg width="16" height="16" viewBox="0 0 24 24" fill="#111" style="transform: translateX(1px)">
          <path d="M8 5v14l11-7z"/>
        </svg>
      `;
    }
  } else if (isLast) {
    color = '#ffffff';
    innerHtml = `
      <svg width="18" height="18" viewBox="0 0 24 24" style="transform: translateX(1px)">
        <rect x="4" y="2" width="2.5" height="20" fill="#111" rx="1" />
        <rect x="6.5" y="3" width="12" height="12" fill="none" stroke="#111" stroke-width="1.5" />
        <rect x="6.5" y="3" width="4" height="4" fill="#111" />
        <rect x="14.5" y="3" width="4" height="4" fill="#111" />
        <rect x="10.5" y="7" width="4" height="4" fill="#111" />
        <rect x="6.5" y="11" width="4" height="4" fill="#111" />
        <rect x="14.5" y="11" width="4" height="4" fill="#111" />
      </svg>
    `;
  } else {
    color = '#CCFF00';
  }
  
  const cursorStyle = isFirst ? 'cursor:pointer;' : '';
  // Touch: keine Schatten (Performance)
  const sh = (v: string) => (IS_COARSE() ? '' : `box-shadow:${v};`);
  const dataAttr = isFirst && routeId ? `data-route-id="${routeId}" data-play-btn="true"` : '';
  
  return `
    <div style="display:flex; flex-direction:column; align-items:center; transform:translateY(-4px);">
      <div ${dataAttr} style="background:${color}; color:#111; font-weight:bold; font-family:sans-serif; width:32px; height:32px; display:flex; align-items:center; justify-content:center; border-radius:50%; border:3px solid #1a1a1a; ${sh('0 4px 6px rgba(0,0,0,0.3)')} z-index:10; ${cursorStyle} transition: transform 0.15s ease;" onmouseover="this.style.transform='scale(1.15)'" onmouseout="this.style.transform='scale(1)'">
        ${innerHtml}
      </div>
      <div style="margin-top:4px; background:#1a1a1a; color:#f3f4f6; padding:2px 8px; border-radius:4px; font-size:12px; font-family:sans-serif; font-weight:600; border:1px solid #333; ${sh('0 2px 4px rgba(0,0,0,0.3)')} white-space:nowrap;">
        ${name}
      </div>
    </div>
  `;
}

function headingOnPath(path: [number, number][], t: number) {
  if (!path || path.length < 2) return 0;
  let exactIdx = t * (path.length - 1);
  if (exactIdx < path.length - 2) exactIdx += 0.5;
  const idx = Math.min(Math.floor(exactIdx), path.length - 2);
  const p1 = path[idx];
  const p2 = path[idx + 1];
  return Math.atan2(p2[0] - p1[0], p2[1] - p1[1]) * (180 / Math.PI);
}

/**
 * „Zurück zur Position“ wie bei Google Maps: immer unten rechts auf der Karte.
 * Grau, solange die Kamera der Fahrt folgt; neongrün, sobald man die Karte selbst verschoben hat.
 * Weicht schwebenden Fenstern (Kommentare, Höhenprofil, Video …) nach links aus, auch wenn man sie verschiebt.
 */
function RecenterButton({ detached, onClick, label, containerRef, extraBottom = 0 }: {
  detached: boolean; onClick: () => void; label: string; containerRef: React.RefObject<HTMLDivElement | null>; extraBottom?: number;
}) {
  const SIZE = 44, EDGE = 20, GAP = 12;
  const BOTTOM = 40 + extraBottom; // über dem Karten-Copyright (und auf dem Handy über dem Rand des Fahrt-Fensters)
  const [right, setRight] = useState(EDGE);
  // ragt die Karte unter den sichtbaren Rand (Handy-Adressleiste), um so viel höher setzen
  const [below, setBelow] = useState(0);
  useEffect(() => {
    let raf = 0;
    const place = () => {
      const box = containerRef.current?.getBoundingClientRect();
      if (!box) return;
      const wins = Array.from(document.querySelectorAll<HTMLElement>('.react-draggable'))
        .map(el => el.getBoundingClientRect())
        .filter(r => r.width > 0 && r.height > 0);
      const hidden = Math.max(0, Math.round(box.bottom - window.innerHeight));
      setBelow(prev => (prev === hidden ? prev : hidden));
      const bottom = box.bottom - hidden - BOTTOM, top = bottom - SIZE;
      let r = EDGE;
      // so lange nach links rücken, bis kein Fenster mehr im Weg ist
      for (let i = 0; i < 6; i++) {
        const rightEdge = box.right - r, leftEdge = rightEdge - SIZE;
        const hit = wins.find(w => w.left < rightEdge + GAP && w.right > leftEdge - GAP && w.top < bottom + GAP && w.bottom > top - GAP);
        if (!hit) break;
        r = Math.max(r, box.right - hit.left + GAP);
      }
      if (box.right - r - SIZE < box.left + EDGE) r = EDGE; // kein Platz – dann eben in der Ecke
      setRight(prev => (prev === r ? prev : r));
    };
    const loop = () => { place(); raf = window.setTimeout(loop, 250) as unknown as number; };
    loop();
    window.addEventListener('resize', place);
    return () => { window.clearTimeout(raf); window.removeEventListener('resize', place); };
  }, [containerRef, BOTTOM]);

  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      aria-pressed={!detached}
      className={`absolute z-30 flex items-center justify-center rounded-full border shadow-xl [@media(pointer:fine)]:backdrop-blur-md transition-[background-color,border-color,color,right,box-shadow] duration-300 ${
        detached
          ? 'bg-[#CCFF00] border-[#CCFF00] text-black shadow-[0_0_18px_rgba(204,255,0,0.45)] hover:brightness-110'
          : 'bg-black/75 border-white/15 text-white/55 hover:text-white hover:bg-black/90'
      }`}
      style={{ width: SIZE, height: SIZE, right, bottom: BOTTOM + below }}
    >
      <LocateFixed size={20} />
    </button>
  );
}
