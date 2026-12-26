'use client';

import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { Play, Pause, Video, Volume2, VolumeX } from 'lucide-react';
import SkillRoad from '@/components/icons/SkillRoad';
import { useBentoActive, useBentoTileBox, BENTO_BUTTONS } from '@/lib/bento';
import NextRideCard from '@/components/NextRideCard';
import { findNextRide } from '@/lib/nextRide';
import { BentoScrollbar } from '@/components/BentoPicker';
import { isVideoMuted, setVideoMuted } from '@/lib/videoMute';
import { useEditorState, NO_ROUTE, type RouteConfig } from '@/hooks/useEditorState';
import { useRouteVisibility } from '@/lib/routeVisibility';
import { useRouteComments } from '@/lib/routeComments';
import { useAuth } from '@/lib/auth';
import { useRouteOverlaps, type RouteOverlap } from '@/lib/routeOverlap';
import PerspectiveSwitcher from '@/components/PerspectiveSwitcher';
import AppHeader, { HEADER_HEIGHT } from '@/components/AppHeader';
import CreateRideModal, { type NewRide } from '@/components/CreateRideModal';
import { routeFromTrack, saveUserRoute, loadAllRoutes } from '@/lib/userRoutes';
import { syncMapper } from '@/lib/trackSync';
// import GlobeMap from '@/components/GlobeMap';
import AnimationsPanel from '@/components/panels/AnimationsPanel';
import CameraPanel, { CAMERA_MODES } from '@/components/panels/CameraPanel';
import { t, useT } from '@/lib/i18n';
import { mapCamera } from '@/lib/mapCamera';
import { elevationByDistance } from '@/lib/elevation';
import { announceRideCreated, deferRideCreated, showReleasedRideCreated } from '@/lib/rideCreated';
import FloatingLikes from '@/components/FloatingLikes';
import { useDb } from '@/lib/db';
import { phoneLayout, SPEEDO_H } from '@/lib/mobileSheet';
import { rideSpeed } from '@/lib/speed';
import { ytPlayer, editorState, setEditorState, setScrubbing, seekQuietly } from '@/lib/playerBridge';

const YouTubeOverlay = dynamic(() => import('@/components/YouTubeOverlay'), { ssr: false });
const GlobeMap = dynamic(() => import('@/components/GlobeMap'), { ssr: false });
// client-only: its default position depends on window size
const CommunityWidget = dynamic(() => import('@/components/CommunityWidget'), { ssr: false });
const TrackerTeaser = dynamic(() => import('@/components/TrackerTeaser'), { ssr: false });

export default function Home() {
  useT();
  const router = useRouter();
  const [openModal, setOpenModal] = useState<'none' | 'speed' | 'camera'>('none');
  const bentoOn = useBentoActive();
  const mapBox = useBentoTileBox('M');

  // Speed / camera panel: closes on a click anywhere outside (map, windows …) or Escape
  const panelAreaRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (openModal === 'none') return;
    const onDown = (e: PointerEvent) => { if (!panelAreaRef.current?.contains(e.target as Node)) setOpenModal('none'); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpenModal('none'); };
    document.addEventListener('pointerdown', onDown, true); // capture: MapLibre stops some events from bubbling
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey);
    };
  }, [openModal]);
  const [initialVideoPos, setInitialVideoPos] = useState<{ x: number; y: number; key?: string } | null>(null);
  // der Knopf erscheint erst mit einer Fahrt (nur im Browser) – daher direkt aus dem Speicher lesen
  const [skill, setSkill] = useState(false); // Route nach Anspruch einfärben
  const [muted, setMuted] = useState(() => typeof window !== 'undefined' && isVideoMuted());
  const videoSideRef = useRef<{ key: string; side: number } | null>(null);
  // windows on the map: elevation profile on; the speedometer only for rides with a GPS time axis (desktop)
  const showElevation = true;

  const {
    state,
    set,
    setActiveRoute,
    setActiveWindow,
    startAnimation,
    stopAnimation,
    resetAnimation,
  } = useEditorState();

  // shared with the video overlay (and handy for debugging) – also while no video window is mounted
  useEffect(() => { setEditorState(state); }, [state]);
  const canAnimate = state.cities.length >= 2;
  // First load (and after deleting the active ride): no route selected → globe overview of all rides
  const hasRoute = !!state.activeRouteId && canAnimate;

  // Only public routes appear in the menu and on the map. Unlisted/private ones stay
  // reachable via direct link (/?route=<id>) – the active route is therefore always kept.
  const { visibilityOf } = useRouteVisibility();
  const [createOpen, setCreateOpen] = useState(false);
  const [focus, setFocus] = useState<{ routeId: string; progress: number } | null>(null);
  const { comments: allRouteComments, addComment } = useRouteComments(state.activeRouteId);
  // the map shows a thread once – at its top comment; replies live in the community list
  const routeComments = useMemo(() => allRouteComments.filter(c => !c.parentId), [allRouteComments]);
  // Likes mit Stelle im Video → Peace-Symbol auf der Route
  const { likes: allLikes, profiles: allProfiles } = useDb();
  const routeLikes = useMemo(() => allLikes
    .filter(l => l.route_id === state.activeRouteId && typeof l.seconds === 'number')
    .map(l => ({ userId: l.user_id, seconds: l.seconds as number, name: allProfiles[l.user_id]?.name || '', picture: allProfiles[l.user_id]?.picture ?? null })),
  [allLikes, allProfiles, state.activeRouteId]);
  const { user: authUser } = useAuth(); // signed-in Google user names their comments

  // Comments the vehicle is near: from 3 s before until 6 s after their video position.
  // Shown as bubbles on the map and highlighted in the community list.
  const nowSec = Math.floor(state.animationProgress * state.durationSeconds);
  const activeCommentKey = state.animationProgress > 0
    ? routeComments.filter(c => nowSec >= c.seconds - 3 && nowSec <= c.seconds + 6).map(c => c.id).join(',')
    : '';
  const activeCommentIds = useMemo(() => (activeCommentKey ? activeCommentKey.split(',') : []), [activeCommentKey]);

  async function handleCreateRide(ride: NewRide) {
    const route = routeFromTrack(ride);
    await saveUserRoute({ ...route, visibility: ride.visibility }); // throws on failure – the modal shows the error
    setCreateOpen(false);
    const created = { routeId: route.id, name: route.name, videoId: route.videoId, needsSync: !!route.timeline && !route.synced };
    // direkt ins Sync-Fenster: Toast erst nach „Fertig“ auf der Karte
    if (ride.align && route.timeline) deferRideCreated(created); else announceRideCreated(created);
    if (ride.align && route.timeline) { router.push(`/sync?route=${route.id}`); return; }
    setActiveRoute(route.id);
  }
  // Memoised: GlobeMap rebuilds all inactive-route markers whenever this array changes identity –
  // a fresh array on every animation frame made the start/end markers flicker during playback.
  const listedRoutes = useMemo(
    () => state.routes.filter(r => r.id === state.activeRouteId || visibilityOf(r.id, r.visibility) === 'public'),
    [state.routes, state.activeRouteId, visibilityOf],
  );

  // Deep link: /?route=<id>[&t=<seconds>] from the dashboard, a notification, the sync editor …
  // Opens the ride PAUSED (t: at that second, camera flies there). The parameters are removed
  // from the address bar afterwards, so a reload starts again with the Paphos overview.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const routeId = params.get('route');
    // browser reload of exactly this address (old links still carrying ?route=) → overview.
    // In-app navigations (e.g. "Fertig" in the sync editor) keep the document's first entry, whose URL differs.
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    const isReload = nav?.type === 'reload' && nav.name === window.location.href;
    if (routeId || params.has('t')) window.history.replaceState(null, '', window.location.pathname);
    if (!routeId || isReload) return;
    // user routes are merged into state in an effect, so check storage directly
    const route = loadAllRoutes().find(r => r.id === routeId);
    if (!route) return;
    setActiveRoute(route.id);
    // frisch angelegt und eben im Sync-Fenster fertig ausgerichtet → jetzt „Fahrt angelegt“ zeigen
    window.setTimeout(() => showReleasedRideCreated(route.id), 400);
    const t = Number(params.get('t'));
    if (t > 0 && route.durationSeconds) {
      const progress = Math.min(1, t / route.durationSeconds);
      // while paused, the video overlay moves the (unstarted) video to this second without playing it
      setTimeout(() => set('animationProgress', progress), 400);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- deep link: the address is only known in the browser
      setFocus({ routeId: route.id, progress: syncMapper(route).toRoute(progress) });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Same road, other ride: switch perspective at the current position ──
  const activeRoute = state.routes.find(r => r.id === state.activeRouteId);
  // Ende der Fahrt: geht es auf der Strecke mit einer anderen Fahrt weiter? (nur öffentliche Fahrten)
  const nextRide = useMemo(() => findNextRide(activeRoute, listedRoutes), [activeRoute, listedRoutes]);
  const [nextDismissed, setNextDismissed] = useState<string | null>(null);
  const rideEnded = hasRoute && state.animationProgress >= 1 && !state.isAnimating;
  const showNextRide = !!nextRide && rideEnded && nextDismissed !== state.activeRouteId;
  // animationProgress = video time; the map needs the position along the route.
  // Synced rides map via GPS timestamps, others linearly (see src/lib/trackSync.ts).
  const sync = useMemo(() => syncMapper(activeRoute), [activeRoute]);
  // nur echte Zeitstempel: eine geschätzte Zeitachse gibt kein Tempo und keine Höhe je Zeit her
  const recordedTimeline = activeRoute?.estimated ? undefined : activeRoute?.timeline;
  const rideSpeedStats = useMemo(() => rideSpeed(recordedTimeline), [recordedTimeline]);
  const showVelocity = sync.active && !activeRoute?.estimated; // geschätzte Zeitachse (ohne Zeitstempel): kein Tacho
  // Höhenprofil aus der GPX-Datei (falls die Fahrt Höhenwerte hat)
  const gpxElevation = useMemo(() => elevationByDistance(activeRoute?.elevationSample, recordedTimeline), [activeRoute?.elevationSample, recordedTimeline]);
  // 0 keeps meaning "not started" for the map (full-route view), even if the video starts mid-track
  const routeProgress = state.animationProgress > 0 ? Math.max(1e-4, sync.toRoute(state.animationProgress)) : 0;
  const overlaps = useRouteOverlaps(activeRoute, listedRoutes);
  // rides that share the road at the vehicle's current position
  const perspectivesHere = state.animationProgress > 0
    ? overlaps.filter(o => o.mapToOther(routeProgress) !== null)
    : [];

  // Badges on the map at shared stretches (merged when several rides share the same stretch)
  const overlapBadges = useMemo(() => {
    const out: { progress: number; count: number; names: string[] }[] = [];
    for (const o of overlaps) for (const sec of o.sections) {
      const mid = (sec.fromA + sec.toA) / 2;
      const near = out.find(b => Math.abs(b.progress - mid) < 0.05);
      if (near) { near.count++; near.names.push(o.route.name); }
      else out.push({ progress: mid, count: 1, names: [o.route.name] });
    }
    return out;
  }, [overlaps]);

  // Open another route at a given progress; keeps playing if it was playing.
  function jumpToRouteAt(route: RouteConfig, progress: number, play: boolean) {
    setActiveRoute(route.id);
    setFocus({ routeId: route.id, progress });
    let tries = 0;
    const waitForVideo = () => {
      const yt = ytPlayer();
      // the overlay loads the new video and pauses it ~1.5 s later – seek after that
      if (yt?.getVideoData?.()?.video_id === route.videoId) {
        setTimeout(() => {
          set('animationProgress', syncMapper(route).toVideo(progress)); // while paused the overlay seeks the video to this point
          if (play) setTimeout(() => startAnimation(), 400);
        }, 1700);
      } else if (++tries < 60) setTimeout(waitForVideo, 250);
    };
    setTimeout(waitForVideo, 300);
  }

  // Click on a ride's line in the overview: open the ride, seek the video to that point and play.
  function playRouteAt(route: RouteConfig, progress: number) {
    setActiveRoute(route.id);
    setFocus({ routeId: route.id, progress });
    let tries = 0;
    const waitForVideo = () => {
      const yt = ytPlayer();
      if (yt?.seekTo && yt.getIframe?.()?.isConnected && yt.getVideoData?.()?.video_id === route.videoId) {
        setTimeout(() => {
          const v = syncMapper(route).toVideo(progress);
          set('animationProgress', v);
          setScrubbing(true);
          yt.seekTo(v * (route.durationSeconds || 2056), true);
          setTimeout(() => { setScrubbing(false); }, 500);
          if (!editorState()?.isAnimating) startAnimation();
        }, 500);
      } else if (++tries < 80) setTimeout(waitForVideo, 150);
    };
    setTimeout(waitForVideo, 300);
  }

  // Notification click while the map is open: fly from the current view to the ride / the
  // commented spot and stay paused there (no page reload, no playback).
  const openRideRef = useRef<(routeId: string, seconds?: number) => void>(() => {});
  // keep the handler current – event listeners call it later (updated after each render)
  useLayoutEffect(() => {
    openRideRef.current = (routeId, seconds) => {
      const route = state.routes.find(r => r.id === routeId);
      if (!route) return;
      stopAnimation();
      const videoFraction = seconds && route.durationSeconds ? Math.min(1, seconds / route.durationSeconds) : 0;
      const routeFraction = syncMapper(route).toRoute(videoFraction);
      if (routeId === state.activeRouteId) {
        if (videoFraction > 0) {
          set('animationProgress', videoFraction); // paused → the overlay moves the video there without playing
          setFocus({ routeId, progress: routeFraction });
        }
        return;
      }
      if (videoFraction > 0) jumpToRouteAt(route, routeFraction, false);
      else setActiveRoute(routeId); // like / rating: show the ride
    };
  });
  useEffect(() => {
    const onOpen = (e: Event) => {
      const { routeId, seconds } = (e as CustomEvent<{ routeId: string; seconds?: number }>).detail;
      e.preventDefault(); // tells the bell it was handled here
      openRideRef.current(routeId, seconds);
    };
    window.addEventListener('routecam:open-ride', onOpen);
    return () => window.removeEventListener('routecam:open-ride', onOpen);
  }, []);

  function switchPerspective(o: RouteOverlap) {
    const pB = o.mapToOther(routeProgress) ?? o.sections[0].fromB;
    jumpToRouteAt(o.route, pB, state.isAnimating);
  }

  function handlePlayRoute(routeId: string) {
    if (!routeId) routeId = state.activeRouteId; // pin without id = the ride that is shown
    if (!routeId) return;
    if (routeId !== state.activeRouteId) {
      setActiveRoute(routeId);
      if (hasRoute) { setTimeout(() => startAnimation(), 300); return; }
      // From the overview the video window is only mounted now: wait until its player has
      // loaded this ride's video, then start video + ride together (otherwise the map would
      // run ahead while YouTube is still loading).
      const route = state.routes.find(r => r.id === routeId);
      if (!route) return;
      let tries = 0;
      const waitForPlayer = () => {
        const yt = ytPlayer();
        // still-mounted player (not one destroyed on an earlier visit) with this ride's video
        if (yt?.playVideo && yt.getIframe?.()?.isConnected && yt.getVideoData?.()?.video_id === route.videoId) {
          startAnimation();
          // YouTube sometimes drops the very first play request (buffering → "unstarted"), which
          // also stops the ride again → one more attempt. If the browser blocks autoplay entirely,
          // the video's own play button still starts both.
          setTimeout(() => {
            const st = yt.getPlayerState?.();
            if ((st === -1 || st === 5) && !editorState()?.isAnimating) startAnimation();
          }, 1500);
        } else if (++tries < 80) setTimeout(waitForPlayer, 150);
      };
      setTimeout(waitForPlayer, 300);
    } else {
      if (state.animationProgress >= 1) {
        resetAnimation();
        setTimeout(startAnimation, 50);
      } else {
        startAnimation();
      }
    }
  }

  // map markers keep the handler they were created with → always call the current one
  const playRouteRef = useRef(handlePlayRoute);
  useLayoutEffect(() => { playRouteRef.current = handlePlayRoute; });

  function handleStopRoute() {
    stopAnimation();
  }

  function handlePlayPause() {
    if (state.isAnimating) {
      stopAnimation();
    } else if (state.animationProgress >= 1) {
      resetAnimation();
      setTimeout(startAnimation, 50);
    } else {
      startAnimation();
    }
  }

  // Smartphone: das Fahrt-Fenster fährt erst nach unten, dann wird die Fahrt geschlossen
  function closeRideAnimated(close: () => void) {
    const root = document.documentElement;
    const phone = phoneLayout().phone;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!phone || reduced) { close(); return; }
    root.dataset.sheetClosing = '1';
    window.setTimeout(() => {
      close();
      window.setTimeout(() => { delete root.dataset.sheetClosing; }, 60);
    }, 270);
  }

  function handleSeek(progress: number) {
    set('animationProgress', progress);
    if (ytPlayer()) {
      seekQuietly(progress * (state.durationSeconds || 2056), 500);
    }
  }

  // dvh statt vh: auf dem Handy zählt die Adressleiste nicht mit – sonst reicht die Karte unter den sichtbaren Rand
  return (
    <div className="h-dvh w-full relative overflow-hidden bg-black text-white font-sans">

      {/* ── Top bar (YouTube-style) ── */}
      <AppHeader routes={listedRoutes} activeRouteId={state.activeRouteId} onSelectRoute={setActiveRoute} onCreate={() => setCreateOpen(true)} trackerCta />
      {createOpen && <CreateRideModal onClose={() => setCreateOpen(false)} onCreate={handleCreateRide} />}
      {hasRoute && <FloatingLikes likes={routeLikes} videoSeconds={state.animationProgress * (state.durationSeconds || 0)} playing={state.isAnimating} />}
      
      {/* ── Map area ── */}
      <main className="absolute inset-0">
 {hasRoute && (
        <YouTubeOverlay 
          state={state} 
          startAnimation={startAnimation} 
          stopAnimation={stopAnimation} 
          initialPos={initialVideoPos} 
          setActiveWindow={setActiveWindow}
          visibility={visibilityOf(state.activeRouteId, state.routes.find(r => r.id === state.activeRouteId)?.visibility)}
          onClose={() => closeRideAnimated(() => { if (state.isAnimating) stopAnimation(); mapCamera.keepOnNextDeselect = true; setActiveRoute(NO_ROUTE); })}
        />
        )}
        
        <GlobeMap
          cities={state.cities}
          routes={listedRoutes}
          vehicle={state.vehicle}
          mapStyle={state.mapStyle}
          globeAtmosphere={state.globeAtmosphere}
          animationProgress={routeProgress}
          timeToRoute={sync.toRoute}
          routeToTime={sync.toVideo}
          speedAt={sync.speedAt}
          speedNow={sync.speedAtVideo && state.animationProgress > 0 ? sync.speedAtVideo(state.animationProgress) : null}
          isAnimating={state.isAnimating}
          cameraMode={state.cameraMode}
          routeColor={state.routeColor}
          routeWidth={state.routeWidth}
          showElevation={showElevation && hasRoute}
          gpxElevation={gpxElevation}
          showVelocity={showVelocity && hasRoute}
          rideSpeedStats={rideSpeedStats}
          skill={skill}
          onToggleSkill={() => setSkill(v => !v)}
          durationSeconds={state.durationSeconds}
          onSeek={p => handleSeek(sync.toVideo(p))}
          onSeekPlay={p => { handleSeek(sync.toVideo(p)); if (!state.isAnimating) startAnimation(); }}
          onRoutePointPlay={(id, p) => { const r = state.routes.find(x => x.id === id); if (r) playRouteAt(r, p); }}
          comments={routeComments}
          likeMarks={routeLikes}
          focus={focus}
          activeCommentIds={activeCommentIds}
          overlapBadges={overlapBadges}
          onOverlapBadgeClick={p => handleSeek(sync.toVideo(p))}
          activeWindow={state.activeWindow}
          setActiveWindow={setActiveWindow}
          onPlayRoute={id => playRouteRef.current(id)}
          onStopRoute={handleStopRoute}
          onBackgroundClick={() => {
            // click somewhere on the map → deselect the current ride (not while it is playing)
            if (!state.activeRouteId || state.isAnimating) return;
            closeRideAnimated(() => setActiveRoute(NO_ROUTE));
          }}
          onPoint1Projected={(x: number, y: number, dirX: number, dirY: number, key: string) => {
            if (typeof window === 'undefined') return;
            // Video window right at the start of the ride, preferably on the side the route does NOT
            // go to (route heads north → video below the start). If that side has no room on screen,
            // the next side that fits is used, so the window never lands on the start.
            const w = 320, h = 264, gap = 52, pad = 20; // Fenstergröße inkl. Kopf- und Kanalleiste
            // keep clear of the left control column and the info windows (Elevation, Community) on the right
            const minX = 96, maxX = window.innerWidth - w - 344 - pad;
            const minY = HEADER_HEIGHT + 16, maxY = window.innerHeight - h - pad;
            let ux = dirX - x, uy = dirY - y;
            const len = Math.hypot(ux, uy);
            if (len < 1) { ux = 0; uy = -1; } else { ux /= len; uy /= len; }
            const at = (vx: number, vy: number) => {
              // so weit entlang (vx,vy), dass das Fenster weder Pin noch das Kästchen darüber (km, Zeit, Tempo) verdeckt
              const clearX = w / 2 + 40 + 20;                       // Kästchen ±40 px breit
              const clearY = vy < 0 ? h / 2 + 88 + 16 : h / 2 + gap; // Kästchen reicht bis ~88 px über den Pin
              const t = Math.min(
                Math.abs(vx) > 1e-3 ? clearX / Math.abs(vx) : Infinity,
                Math.abs(vy) > 1e-3 ? clearY / Math.abs(vy) : Infinity,
              );
              return { x: x + vx * t - w / 2, y: y + vy * t - h / 2 };
            };
            const candidates = [at(-ux, -uy), at(0, 1), at(-1, 0), at(1, 0), at(0, -1)];
            const clampCost = (c: { x: number; y: number }) =>
              Math.max(0, minX - c.x) + Math.max(0, c.x - maxX) + Math.max(0, minY - c.y) + Math.max(0, c.y - maxY);
            // beim Abspielen die bisherige Seite behalten, solange sie passt – sonst springt das Fenster hin und her
            const prev = videoSideRef.current?.key === key ? videoSideRef.current.side : -1;
            const side = prev >= 0 && clampCost(candidates[prev]) === 0 ? prev
              : Math.max(0, candidates.findIndex(c => clampCost(c) === 0));
            videoSideRef.current = { key, side };
            const best = candidates.findIndex(c => clampCost(c) === 0) >= 0 ? candidates[side] : candidates.reduce((a, b) => (clampCost(b) < clampCost(a) ? b : a));
            const idealX = Math.max(minX, Math.min(best.x, maxX));
            const idealY = Math.max(minY, Math.min(best.y, maxY));
            setInitialVideoPos({ x: idealX, y: idealY, key });
          }}
        />

        {/* "Also ridden here" – perspective switch at the current position */}
        {hasRoute && <PerspectiveSwitcher overlaps={perspectivesHere} box={mapBox} onSwitch={switchPerspective} />}

        {/* Like / share / rate / report – sits below the Elevation window (compass now lives in its header) */}
        {hasRoute && (
        <CommunityWidget
          routeId={state.activeRouteId}
          routeName={state.routes.find(r => r.id === state.activeRouteId)?.name ?? ''}
          activeWindow={state.activeWindow}
          setActiveWindow={setActiveWindow}
          key={showVelocity ? 'with-speed' : 'no-speed'}
          defaultY={showVelocity ? 248 + SPEEDO_H + 12 : 248}
          currentSeconds={state.animationProgress * state.durationSeconds}
          commentCount={allRouteComments.length}
          onAddComment={(seconds, text, parentId) => addComment(state.activeRouteId, seconds, text, authUser?.name, parentId)}
          comments={allRouteComments}
          activeCommentIds={activeCommentIds}
          onSeekToSeconds={sec => handleSeek(Math.min(1, sec / (state.durationSeconds || 1)))}
        />
        )}

        {/* Teaser für die Tracker-App – kommt verzögert herein, wegklickbar (nicht in der Bento-Ansicht: läge über den Kacheln) */}
        {!bentoOn && <TrackerTeaser />}
        {showNextRide && nextRide && (
          <NextRideCard
            next={nextRide}
            onContinue={() => handlePlayRoute(nextRide.route.id)}
            onDismiss={() => setNextDismissed(state.activeRouteId)}
          />
        )}
        {bentoOn && <BentoScrollbar />}

        {/* Animation progress bar overlay */}
        {(state.isAnimating || state.animationProgress > 0) && (
          <div className="absolute bottom-0 left-0 right-0 h-1 bg-black/40 z-50">
            <div
              className="h-full transition-all duration-100"
              style={{ width: `${state.animationProgress * 100}%`, background: 'linear-gradient(to right, #FFFFFF, #CCFF00)' }}
            />
          </div>
        )}
      </main>




      {/* ── Floating Minimalist UI (Top Left) ── */}
      {/* Smartphone: ausgeblendet – abgespielt wird über das Video im Fahrt-Fenster */}
      {/* Bento-Ansicht: die Spalte sitzt oben links in der Karten-Kachel (das Raster nutzt die ganze Breite) */}
      <div
        className={`absolute z-[70] hidden md:flex flex-col items-center gap-3 md:gap-4 ${mapBox ? '' : 'top-[72px] left-4 md:top-[80px] md:left-6'} ${mapBox && mapBox.clipTop > 0 ? 'opacity-0 pointer-events-none' : ''}`}
        style={mapBox ? {
          left: mapBox.x + 12, top: mapBox.y + 12,
          // flache Kachel (kleines Fenster): Spalte so weit verkleinern, dass sie hineinpasst
          ...(mapBox.h < BENTO_BUTTONS ? { transform: `scale(${Math.max(0.6, mapBox.h / BENTO_BUTTONS).toFixed(3)})`, transformOrigin: '0 0' } : {}),
        } : undefined}
      >

        {/* Play Button */}
        {hasRoute && (
        <button
          id="top-left-play-btn"
          onClick={handlePlayPause}
          aria-label={state.isAnimating ? t('Pause') : t('Abspielen')}
          disabled={!canAnimate}
          className={`w-14 h-14 rounded-full flex items-center justify-center shadow-2xl backdrop-blur-md transition-all border ${
            canAnimate
              ? state.isAnimating
                ? 'bg-[#CCFF00]/20 text-[#CCFF00] border-[#CCFF00]/50 hover:bg-lime-400/30'
                : 'bg-black/60 text-white border-white/20 hover:bg-black/80 hover:border-white/40'
              : 'bg-gray-800 text-gray-600 border-gray-700 cursor-not-allowed'
          }`}
        >
          {state.isAnimating ? <Pause size={24} fill="currentColor" /> : <Play size={24} fill="currentColor" className="ml-1" />}
        </button>
        )}

        {/* Floating Modals Container */}
        <div className="relative" ref={panelAreaRef}>
          
          {/* Action Buttons Row */}
          <div className="flex flex-col gap-2">


            
            
            
            {hasRoute && (<>
            <button
              onClick={() => setOpenModal(openModal === 'speed' ? 'none' : 'speed')}
              className={`w-10 h-10 rounded-full flex items-center justify-center backdrop-blur-md transition-all border ${
                openModal === 'speed' 
                  ? 'bg-[#CCFF00]/20 text-[#CCFF00] border-[#CCFF00]/50' 
                  : 'bg-black/50 text-white border-white/10 hover:bg-black/70'
              }`}
              title={t('Abspielgeschwindigkeit: {x}×', { x: state.animSpeed })}
            >
              {/* the current value says more than a gauge icon */}
              <span className={`font-mono text-[11px] font-semibold tracking-tight ${state.animSpeed !== 1 && openModal !== 'speed' ? 'text-[#CCFF00]' : ''}`}>
                {String(state.animSpeed).replace(/^0\./, '.')}×
              </span>
            </button>
            <button
              onClick={() => setOpenModal(openModal === 'camera' ? 'none' : 'camera')}
              className={`w-10 h-10 rounded-full flex items-center justify-center backdrop-blur-md transition-all border ${
                openModal === 'camera' 
                  ? 'bg-[#CCFF00]/20 text-[#CCFF00] border-[#CCFF00]/50' 
                  : 'bg-black/50 text-white border-white/10 hover:bg-black/70'
              }`}
              title={t('Kamera: {mode}', { mode: t(CAMERA_MODES.find(m => m.value === state.cameraMode)?.label ?? '') })}
            >
              {/* shows the current camera mode, like the speed button shows its value */}
              {(() => { const M = CAMERA_MODES.find(m => m.value === state.cameraMode)?.Icon ?? Video; return <M size={18} />; })()}
            </button>
            {/* Ton des Videos aus/an – gemerkt für die nächsten Fahrten */}
            <button
              onClick={() => { setVideoMuted(!muted); setMuted(!muted); }}
              aria-pressed={muted}
              className="w-10 h-10 rounded-full flex items-center justify-center backdrop-blur-md transition-all border bg-black/50 border-white/10 hover:bg-black/70"
              title={muted ? t('Ton einschalten') : t('Ton ausschalten')}
              aria-label={muted ? t('Ton einschalten') : t('Ton ausschalten')}
            >
              {muted ? <VolumeX size={18} className="text-[#CCFF00]" /> : <Volume2 size={18} className="text-white" />}
            </button>
            {/* „Skill“: Route und Höhenprofil nach Anspruch einfärben (grün → rot), mit Legende unten */}
            <button
              onClick={() => setSkill(v => !v)}
              aria-pressed={skill}
              className={`w-10 h-10 rounded-full flex items-center justify-center backdrop-blur-md transition-all border ${
                skill
                  ? 'bg-[#CCFF00]/20 text-[#CCFF00] border-[#CCFF00]/50'
                  : 'bg-black/50 text-white border-white/10 hover:bg-black/70'
              }`}
              title={skill ? t('Anspruch der Strecke ausblenden') : t('Anspruch der Strecke zeigen')}
              aria-label={skill ? t('Anspruch der Strecke ausblenden') : t('Anspruch der Strecke zeigen')}
            >
              <SkillRoad size={18} />
            </button>
            </>)}
          </div>

          {/* Floating Panels */}
          {openModal !== 'none' && (
            <div 
              className="absolute left-14 w-72 bg-black/80 backdrop-blur-xl border border-white/10 rounded-2xl shadow-2xl overflow-hidden transition-all duration-200"
              style={{
                top: openModal === 'camera' ? 48 : 0
              }}
            >
              
              
              {openModal === 'speed' && (
                <AnimationsPanel
                  animSpeed={state.animSpeed}
                  onChange={set}
                />
              )}
              {openModal === 'camera' && (
                <CameraPanel
                  cameraMode={state.cameraMode}
                  onChange={set}
                />
              )}
            </div>
          )}
        </div>

      </div>
    </div>
  );
}
