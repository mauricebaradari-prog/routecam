import React, { useEffect, useMemo, useRef, useState } from 'react';
import { applyVideoMute } from '@/lib/videoMute';
import { Rnd } from 'react-rnd';
import { useBentoRect } from '@/lib/bento';
import type { EditorState } from '@/hooks/useEditorState';
import type { Visibility } from '@/lib/routeVisibility';
import { lockIframes, unlockIframes } from '@/lib/dragGuard';
import Link from 'next/link';
import { ChevronRight, Maximize2, Minimize2, Play, Pause, X } from 'lucide-react';
import { ownerOf, channelHref, type RouteOwner } from '@/lib/channels';
import { loadAllRoutes } from '@/lib/userRoutes';
import ChannelAvatar from '@/components/ChannelAvatar';
import { leaveWhilePlaying } from '@/lib/nav';
import { waitForYT } from '@/lib/youtubeDuration';
import { useConsent, setConsent, openConsent } from '@/lib/consent';
import { consentCopy } from '@/components/ConsentBanner';
import { SHEET_H, SHEET_HEAD, SHEET_HEAD_BOTTOM, SHEET_VIDEO, SHEET_VIDEO_BOTTOM, SIDE_W, SIDE_VIDEO_H, phoneLayout } from '@/lib/mobileSheet';
import { VisibilityIcon, visibilityLabel } from '@/components/Visibility';
import { useRouteVisibility } from '@/lib/routeVisibility';
import { useAuth } from '@/lib/auth';
import { t, useT } from '@/lib/i18n';
import { setYtPlayer, editorState, setEditorState, isScrubbing, setScrubbing } from '@/lib/playerBridge';

type WindowId = 'video' | 'elevation' | 'velocity' | 'compass' | 'community';
interface Props {
  /** Smartphone: X im Fahrt-Fenster – schließt die Fahrt */
  onClose?: () => void;
  state: EditorState;
  startAnimation: () => void;
  stopAnimation: () => void;
  initialPos: { x: number; y: number; key?: string } | null;
  setActiveWindow?: (w: WindowId) => void;
  visibility?: Visibility;
}

export default function YouTubeOverlay({ state, startAnimation, stopAnimation, initialPos, setActiveWindow, visibility, onClose }: Props) {
  useT();
  const consent = useConsent();
  const playerRef = useRef<YTPlayer | null>(null);
  const [isReady, setIsReady] = useState(false);
  const isInternalChange = useRef(false);
  const currentVideoIdRef = useRef<string>(state.videoId || '5EgtgRoC8NI');

  const [pos, setPos] = useState({ 
    x: 96, // right of the left control column; the right side holds the info windows
    y: 80 
  });
  const [size, setSize] = useState({ width: 320, height: 218 + CHANNEL_BAR_H });
  const hasSetInitial = useRef(false);
  const [isPositioned, setIsPositioned] = useState(false);
  const [videoTitle, setVideoTitle] = useState('');

  // Fallback: the start position is only reported while progress is 0. When the page opens
  // mid-route (deep link ?t=), show the window at its default position anyway.
  useEffect(() => {
    const t = setTimeout(() => {
      // only when opened mid-route; at progress 0 the start position arrives with the map
      if (!hasSetInitial.current && (editorState()?.animationProgress ?? 0) > 0) setIsPositioned(true);
    }, 3000);
    return () => clearTimeout(t);
  }, []);

  // Das Fenster sitzt neben dem Anker: vor dem Abspielen am Startpunkt, beim Abspielen am Pin –
  // und zieht mit, solange man es nicht selbst verschoben hat. Eine neue Fahrt platziert es neu.
  const placedKeyRef = useRef<string | undefined>(undefined);
  const placedAtRef = useRef(0);
  const userMovedRef = useRef(false);
  useEffect(() => {
    if (!initialPos) return;
    const now = Date.now();
    if (initialPos.key !== placedKeyRef.current) {
      placedKeyRef.current = initialPos.key;
      placedAtRef.current = now;
      userMovedRef.current = false;
    } else if (userMovedRef.current) {
      // selbst verschoben → bleibt, wo man es hingelegt hat
      return;
    }
    setPos({ x: initialPos.x, y: initialPos.y });
    if (!hasSetInitial.current) {
      hasSetInitial.current = true;
      // Small delay to ensure the position is applied before fading in
      setTimeout(() => setIsPositioned(true), 100);
    }
  }, [initialPos]);

  useEffect(() => {
    // read at creation time (the isMobile state below is still false on the first render)
    const mobile = () => phoneLayout().phone;
    // The chosen tempo (0.25×–2×) must also apply to a freshly created or switched video –
    // YouTube starts every player at 1×, while the ride would keep running at the chosen tempo.
    const applyRate = () => {
      const want = editorState()?.animSpeed ?? 1;
      try { if (playerRef.current?.getPlaybackRate?.() !== want) playerRef.current?.setPlaybackRate?.(want); } catch {}
    };
    const initPlayer = () => {
      if (playerRef.current) return;
      const YT = window.YT;
      if (!YT) return;
      playerRef.current = new YT.Player('youtube-player', {
        videoId: currentVideoIdRef.current,
        playerVars: {
          autoplay: 0,
          controls: 0,
          modestbranding: 1,
          disablekb: 1,
          rel: 0,
          showinfo: 0,
          origin: window.location.origin,
          vq: mobile() ? 'hd1080' : undefined
        },
        events: {
          'onReady': () => { 
            const p = playerRef.current;
            if (!p) return;
            setIsReady(true); 
            setYtPlayer(p); 
            applyRate();
            applyVideoMute(p);
            // The route (and its video) may have changed while the player was still loading –
            // the switch effect skipped it then, so catch up here (cue = load without playing).
            try {
              const want = currentVideoIdRef.current;
              if (want && p.getVideoData?.()?.video_id !== want) p.cueVideoById(want, 0);
            } catch {}
            try {
              if (mobile()) p.setPlaybackQuality?.('hd1080');
              const data = p.getVideoData();
              if (data && data.title) {
                setVideoTitle(data.title);
              }
            } catch {}
          },
          'onStateChange': (event: { data: number }) => {
            // keep the header title in sync when another video was loaded (route / perspective switch)
            try {
              const t = playerRef.current?.getVideoData?.()?.title;
              if (t) setVideoTitle(prev => (prev === t ? prev : t));
            } catch {}
            try {
              if (mobile() && event.data === 1) playerRef.current?.setPlaybackQuality?.('hd1080');
            } catch {}
            if (event.data === 1) applyRate();
            
            if (isInternalChange.current || isScrubbing()) return;
            const isPlaying = event.data === 1;
            const isPaused = event.data === 2;
            // Buffering no longer stops the ride: the animation loop simply waits while the video
            // buffers (see useEditorState). Stopping here raced with the following "playing" event
            // and left the map stopped while the video played on.
            const currentState = editorState();
            
            if (isPlaying && !currentState?.isAnimating) {
              if (!window.__yt_throttle_play) {
                window.__yt_throttle_play = setTimeout(() => {
                  startAnimation();
                  window.__yt_throttle_play = null;
                }, 100);
              }
            } else if (isPaused && currentState?.isAnimating) {
              if (!window.__yt_throttle_pause) {
                window.__yt_throttle_pause = setTimeout(() => {
                  stopAnimation();
                  window.__yt_throttle_pause = null;
                }, 100);
              }
            }
          }
        }
      });
    };

    // Loads the API script if needed and waits until YT.Player exists (also when another
    // component – e.g. the video-length check in "Anlegen" – started loading it first)
    let cancelled = false;
    waitForYT(15000, { ask: false }).then(() => { if (!cancelled) initPlayer(); }).catch(() => {});

    return () => {
      cancelled = true;
      if (playerRef.current) {
        playerRef.current.destroy();
        playerRef.current = null;
        setIsReady(false);
      }
    };
  }, [startAnimation, stopAnimation]);

  // ── Switch video when route changes ──
  useEffect(() => {
    const newVideoId = state.videoId;
    if (!newVideoId || newVideoId === currentVideoIdRef.current) return;
    currentVideoIdRef.current = newVideoId;
    
    if (playerRef.current && playerRef.current.loadVideoById) {
      isInternalChange.current = true;
      // paused (e.g. opened from a notification): only cue – loadVideoById would start playing
      if (editorState()?.isAnimating) playerRef.current.loadVideoById(newVideoId, 0);
      else playerRef.current.cueVideoById(newVideoId, 0);
      // Wait for the new video to be ready, then update the title
      setTimeout(() => {
        try {
          const data = playerRef.current?.getVideoData();
          if (data && data.title) {
            setVideoTitle(data.title);
          }
        } catch {}
        // Pause it so it doesn't autoplay, but only if we are not animating!
        const currentState = editorState();
        if (!currentState?.isAnimating) {
          try { playerRef.current?.pauseVideo(); } catch {}
        }
        isInternalChange.current = false;
      }, 1500);
    }
  }, [state.videoId]);

  useEffect(() => {
    setEditorState(state);
    
    const btn = document.getElementById('top-left-play-btn');
    if (btn) {
      const handler = () => {
        if (!state.isAnimating && playerRef.current && typeof playerRef.current.playVideo === 'function') {
          playerRef.current.playVideo();
        } else if (state.isAnimating && playerRef.current && typeof playerRef.current.pauseVideo === 'function') {
          playerRef.current.pauseVideo();
        }
      };
      btn.addEventListener('click', handler);
      return () => btn.removeEventListener('click', handler);
    }
  }, [state]);

  useEffect(() => {
    if (!isReady || !playerRef.current) return;
    isInternalChange.current = true;
    if (state.isAnimating) {
      if (typeof playerRef.current.playVideo === 'function') playerRef.current.playVideo();
    } else {
      const playerState = typeof playerRef.current.getPlayerState === 'function' ? playerRef.current.getPlayerState() : -1;
      if (playerState !== -1 && playerState !== 5) {
        if (typeof playerRef.current.pauseVideo === 'function') playerRef.current.pauseVideo();
      }
    }
    setTimeout(() => { isInternalChange.current = false; }, 200);
  }, [state.isAnimating, isReady]);

  const lastProgress = useRef(state.animationProgress);
  useEffect(() => {
    if (!isReady || !playerRef.current) return;
    if (state.animationProgress === 0 && lastProgress.current === 0) return;
    
    // Check if progress jumped significantly (e.g., a manual seek)
    const isManualSeek = Math.abs(state.animationProgress - lastProgress.current) > 0.005;
    
    if (isManualSeek || !state.isAnimating) {
      if (state.animationProgress !== lastProgress.current) {
        const targetTime = state.animationProgress * (state.durationSeconds || 2056);
        const ps = typeof playerRef.current.getPlayerState === 'function' ? playerRef.current.getPlayerState() : -1;
        if (!state.isAnimating && (ps === -1 || ps === 5)) {
          // not started yet: seekTo would START the video (and with it the ride) –
          // cue it at that second instead, it stays paused there (deep link / notification)
          setScrubbing(true);
          playerRef.current.cueVideoById({ videoId: currentVideoIdRef.current, startSeconds: targetTime });
          setTimeout(() => { setScrubbing(false); }, 800);
        } else {
          playerRef.current.seekTo(targetTime, true);
        }
        lastProgress.current = state.animationProgress;
      }
    } else {
      // Natural progression while playing, just update lastProgress so we don't seek next time
      lastProgress.current = state.animationProgress;
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- seeks on progress changes only; the duration is read at that moment
  }, [state.animationProgress, isReady, state.isAnimating]);

  useEffect(() => {
    if (playerRef.current && playerRef.current.setPlaybackRate) {
      playerRef.current.setPlaybackRate(state.animSpeed);
    }
  }, [state.animSpeed]);

  const [isMobile, setIsMobile] = useState(false);
  const [landscape, setLandscape] = useState(false);
  // Bento-Ansicht: feste Kachel – dasselbe Fenster (sonst lädt der Player neu), nur fest platziert
  const bento = useBentoRect('V', !isMobile);
  // Handy quer mit offener Fahrt: Navigation unten rückt in die rechte Hälfte (siehe globals.css)
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('rc-ride-side', isMobile && landscape);
    return () => root.classList.remove('rc-ride-side');
  }, [isMobile, landscape]);
  useEffect(() => {
    const handleResize = () => { const l = phoneLayout(); setIsMobile(l.phone); setLandscape(l.landscape); };
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // ── Fullscreen video ──
  // Native Fullscreen API on the video box (the map keeps running behind it, so the ride stays
  // in sync). Where the API is missing (iPhone Safari only allows <video> elements), the box
  // is pinned over the whole window instead.
  const fsRef = useRef<HTMLDivElement>(null);
  const [fullscreen, setFullscreen] = useState<'off' | 'native' | 'css'>('off');
  useEffect(() => {
    const onChange = () => { if (!document.fullscreenElement) setFullscreen(f => (f === 'native' ? 'off' : f)); };
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);
  useEffect(() => {
    if (fullscreen !== 'css') return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setFullscreen('off'); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [fullscreen]);
  const toggleFullscreen = async () => {
    if (fullscreen === 'native') { try { await document.exitFullscreen(); } catch {} return; }
    if (fullscreen === 'css') { setFullscreen('off'); return; }
    const el = fsRef.current;
    if (el?.requestFullscreen) {
      // some embedded browsers never settle the promise – don't wait forever
      try { await Promise.race([el.requestFullscreen({ navigationUI: 'hide' }), new Promise(r => setTimeout(r, 700))]); } catch {}
      if (document.fullscreenElement) { setFullscreen('native'); return; }
    }
    setFullscreen('css');
  };
  const togglePlay = () => {
    const pl = playerRef.current;
    if (!pl) return;
    if (state.isAnimating) pl.pauseVideo?.(); else pl.playVideo?.();
  };
  // ── End-screen shield ──
  // YouTube shows end-screen elements (next video, subscribe) in the last ~20 s and suggestions
  // when the video has ended. Clicking them in the embed leaves RouteCam, so a transparent layer
  // covers the player then; a click on it still plays / pauses as before.
  const [endShield, setEndShield] = useState(false);
  useEffect(() => {
    if (!isReady) return;
    const id = setInterval(() => {
      const p = playerRef.current;
      if (!p) return;
      try {
        const d = p.getDuration?.() || 0;
        const t = p.getCurrentTime?.() || 0;
        const ended = p.getPlayerState?.() === 0;
        const on = ended || (d > 0 && t >= d - 21);
        setEndShield(prev => (prev === on ? prev : on));
      } catch {}
    }, 500);
    return () => clearInterval(id);
  }, [isReady]);
  const isFull = fullscreen !== 'off';
  const cssFullDesktop = fullscreen === 'css' && !isMobile;
  const [viewport, setViewport] = useState({ w: 0, h: 0 });
  useEffect(() => {
    if (!cssFullDesktop) return;
    const fit = () => setViewport({ w: window.innerWidth, h: window.innerHeight });
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [cssFullDesktop]);
  const fmt = (sec: number) => { const m = Math.floor(sec / 60), x = Math.floor(sec % 60); return `${m}:${String(x).padStart(2, '0')}`; };
  const activeRoute = state.routes?.find(r => r.id === state.activeRouteId);
  const routeName = activeRoute?.name ?? '';
  // rides aligned in the sync editor follow the video exactly; others are spread evenly
  const estimated = !activeRoute?.synced;

  const headerContent = (
    <div className={`drag-handle w-full flex items-center justify-between ${bento ? '' : 'cursor-move'} text-white/50 hover:text-white/90 transition-colors px-3`} style={{ height: '38px', minHeight: '38px', flexShrink: 0 }}>
      {visibility && (
        <span title={t('Sichtbarkeit: {v}', { v: visibilityLabel(visibility) })} className="shrink-0 mr-2.5 flex items-center">
          <VisibilityIcon v={visibility} size={15} />
        </span>
      )}
      <div className="flex-1 min-w-0 flex flex-col justify-center overflow-hidden mr-2 pointer-events-none select-none h-full pt-0.5">
        <span className="text-white text-[11px] font-bold tracking-wide uppercase opacity-80 truncate">
          {videoTitle || routeName}
        </span>
        {(estimated || activeRoute?.estimated) && (
          <span className="text-[#CCFF00]/80 text-[8px] tracking-wider uppercase font-medium truncate mt-[-1px]"
            title={activeRoute?.estimated ? t('Strecke ohne Zeitstempel: die Position ist geschätzt – mit den eingetragenen Pausen') : t('Ohne Zeitstempel wird die Position gleichmäßig über die Strecke verteilt')}>
            {activeRoute?.estimated && activeRoute.anchors?.length ? t('Position mit Pausen geschätzt') : t('Position auf der Karte geschätzt')}
          </span>
        )}
      </div>
      {!isMobile && (
        <button type="button" onClick={toggleFullscreen} title={t('Vollbild')} aria-label={t('Video im Vollbild')}
          className="no-drag shrink-0 mr-1.5 w-7 h-7 rounded-md flex items-center justify-center text-white/60 hover:text-white hover:bg-white/10">
          <Maximize2 size={15} />
        </button>
      )}
      {/* X statt Greif-Symbol: schließt die Fahrt (nichts mehr ausgewählt). Verschieben geht weiter über die ganze Leiste. */}
      {!isMobile && onClose && (
        <button type="button" onClick={onClose} title={t('Schließen')} aria-label={t('Schließen')}
          className="no-drag shrink-0 w-7 h-7 rounded-md flex items-center justify-center text-white/60 hover:text-white hover:bg-white/10">
          <X size={17} />
        </button>
      )}
    </div>
  );

  // whose ride is this → their RouteCam channel (owner is resolved on the client; localStorage)
  // count = what the channel page shows: public rides, or all of them on your own channel
  const { visibilityOf } = useRouteVisibility();
  const { user } = useAuth();
  // (this component only runs in the browser – reading localStorage while rendering is fine)
  const owner = useMemo(() => {
    const route = state.routes?.find(r => r.id === state.activeRouteId);
    if (!route) return null;
    const o = ownerOf(route);
    const mine = !!user && o.id === user.id;
    const rides = loadAllRoutes().filter(r => ownerOf(r).id === o.id && (mine || visibilityOf(r.id, r.visibility) === 'public')).length;
    return { owner: o, rides };
  }, [state.activeRouteId, state.routes, visibilityOf, user]);
  const channelBar = <ChannelBar data={owner} />;

  const videoContent = (
    <div className="w-full relative bg-black" style={{ height: cssFullDesktop ? '100%' : isMobile ? '100%' : `calc(100% - 38px - ${CHANNEL_BAR_H}px)` }}>
      <div ref={fsRef} className={`group/fs bg-black ${fullscreen === 'css' && isMobile ? 'fixed inset-0 z-[200]' : 'absolute inset-0'}`}>
        <div id="youtube-player" className="absolute inset-0 w-full h-full"></div>
        {endShield && <div className="absolute inset-0 z-[5] cursor-pointer" onClick={togglePlay} aria-hidden="true" />}
        {consent !== 'all' && <VideoConsentPlaceholder />}

        {/* phone: small enter-fullscreen button on the video */}
        {isMobile && !isFull && (
          <button type="button" onClick={toggleFullscreen} aria-label={t('Video im Vollbild')}
            className="absolute right-2 top-2 z-10 w-9 h-9 rounded-full bg-black/55 backdrop-blur flex items-center justify-center text-white">
            <Maximize2 size={16} />
          </button>
        )}

        {/* fullscreen controls at the bottom: progress, play/pause, ride name + time, exit */}
        {isFull && (
          <div className="absolute inset-0 z-10 pointer-events-none opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/fs:opacity-100 transition-opacity duration-300">
            <div className="absolute inset-x-0 bottom-0 px-5 pt-12 pb-[max(16px,env(safe-area-inset-bottom))] bg-gradient-to-t from-black/75 to-transparent pointer-events-auto">
              <div className="h-1 rounded-full bg-white/20 overflow-hidden">
                <div className="h-full bg-[#CCFF00]" style={{ width: `${(state.animationProgress || 0) * 100}%` }} />
              </div>
              <div className="mt-3 flex items-center gap-3">
                <button type="button" onClick={togglePlay} aria-label={state.isAnimating ? t('Pause') : t('Abspielen')}
                  className="w-10 h-10 rounded-full bg-[#CCFF00] text-black flex items-center justify-center hover:brightness-110">
                  {state.isAnimating ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" className="ml-0.5" />}
                </button>
                <div className="min-w-0 leading-tight">
                  <div className="text-sm font-semibold text-white truncate">{routeName || videoTitle}</div>
                  <div className="text-xs text-white/70 tabular-nums">
                    {fmt((state.animationProgress || 0) * (state.durationSeconds || 0))} / {fmt(state.durationSeconds || 0)}
                  </div>
                </div>
                <button type="button" onClick={toggleFullscreen} aria-label={t('Vollbild beenden')} title={t('Vollbild beenden (Esc)')}
                  className="ml-auto h-9 px-3 rounded-full bg-white/10 hover:bg-white/20 text-white text-xs font-medium inline-flex items-center gap-1.5">
                  <Minimize2 size={15} /> {t('Beenden')}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );

  // Smartphone: Fenster von unten – Kopfzeile (Kanal + X), Video, darunter das Höhenprofil (GlobeMap)
  // Handy quer: dieselben drei Teile, nur links statt unten (gleiche Elemente – das Video läuft beim Drehen weiter)
  if (isMobile) {
    const anim = landscape ? 'rc-sheet-left' : 'rc-sheet-up';
    return (
      <>
        <div aria-hidden
          className={`${anim} fixed z-[80] bg-[#0b0d10] ${landscape ? 'left-0 top-0 bottom-0 rounded-r-[20px] border-r' : 'inset-x-0 bottom-0 rounded-t-[20px] border-t'} border-white/10`}
          style={landscape ? { width: SIDE_W } : { height: SHEET_H }} />
        <div className={`${anim} fixed z-[81] flex items-center gap-1 pl-1.5 pr-2 ${landscape ? 'left-0 top-0' : 'inset-x-0'}`}
          style={landscape ? { width: SIDE_W, height: SHEET_HEAD } : { bottom: SHEET_HEAD_BOTTOM, height: SHEET_HEAD }}>
          <div className="flex-1 min-w-0"><ChannelBar data={owner} bare /></div>
          {onClose && (
            <button type="button" onClick={onClose} aria-label={t('Schließen')} title={t('Schließen')}
              className="shrink-0 w-10 h-10 rounded-full flex items-center justify-center text-white/70 hover:text-white hover:bg-white/10 transition-colors">
              <X size={22} />
            </button>
          )}
        </div>
        <div className={`${anim} fixed bg-black ${landscape ? 'left-0' : 'inset-x-0'} ${fullscreen === 'css' ? 'z-[200]' : 'z-[81]'}`}
          style={landscape ? { top: SHEET_HEAD, width: SIDE_W, height: SIDE_VIDEO_H } : { bottom: SHEET_VIDEO_BOTTOM, height: SHEET_VIDEO }}>
          {videoContent}
        </div>
      </>
    );
  }

  return (
    <Rnd
      position={cssFullDesktop ? { x: 0, y: 0 } : bento ? { x: bento.x, y: bento.y } : { x: pos.x, y: pos.y }}
      size={cssFullDesktop ? { width: viewport.w || size.width, height: viewport.h || size.height } : bento ? { width: bento.w, height: bento.h } : { width: size.width, height: size.height }}
      disableDragging={cssFullDesktop || !!bento}
      enableResizing={!cssFullDesktop && !bento}
      lockAspectRatio={bento ? false : 16/9}
      onDragStop={(e, d) => { unlockIframes(); userMovedRef.current = true; setPos({ x: d.x, y: d.y }); }}
      onResizeStart={lockIframes}
      onResizeStop={(e, direction, ref, delta, position) => {
        unlockIframes();
        userMovedRef.current = true;
        setSize({ width: parseInt(ref.style.width), height: parseInt(ref.style.height) });
        setPos(position);
      }}
      minWidth={200}
      minHeight={150}
      lockAspectRatioExtraHeight={38 + CHANNEL_BAR_H}
      bounds={cssFullDesktop ? undefined : 'parent'}
      dragHandleClassName="drag-handle"
      cancel=".no-drag"
      className={`rounded-xl overflow-hidden shadow-[0_25px_50px_-12px_rgba(0,0,0,0.8),0_0_30px_rgba(0,0,0,0.5)] border border-white/20 bg-black/60 backdrop-blur-md flex flex-col transition-opacity duration-1000 ${isPositioned || bento ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
      style={{ zIndex: cssFullDesktop ? 200 : state.activeWindow === 'video' ? 60 : 50, ...(cssFullDesktop ? { position: 'fixed', borderRadius: 0, border: 0 } : {}), ...(bento && !cssFullDesktop && (bento.clipTop || bento.clipBottom) ? { clipPath: `inset(${bento.clipTop}px 0 ${bento.clipBottom}px 0)` } : {}) }}
      onDragStart={() => { lockIframes(); setActiveWindow?.('video'); }}
      onMouseDown={() => setActiveWindow?.('video')}
    >
      {!cssFullDesktop && headerContent}
      {videoContent}
      {!cssFullDesktop && channelBar}
    </Rnd>
  );
}

const CHANNEL_BAR_H = 44;

// Whose ride this is – links to their RouteCam channel. Only exists while a ride's video is open.
function ChannelBar({ data, bare = false }: { data: { owner: RouteOwner; rides: number } | null; bare?: boolean }) {
  return (
    <div className={`w-full flex items-center gap-2.5 px-3 ${bare ? '' : 'border-t border-white/10 bg-black/40'}`} style={{ height: CHANNEL_BAR_H, minHeight: CHANNEL_BAR_H, flexShrink: 0 }}>
      {!data ? (
        <>
          <span className="w-7 h-7 rounded-full bg-white/10 animate-pulse shrink-0" />
          <span className="h-2.5 w-28 rounded bg-white/10 animate-pulse" />
        </>
      ) : (
        <Link
          href={channelHref(data.owner.id)}
          onMouseDown={e => e.stopPropagation()}
          onClick={leaveWhilePlaying} // see lib/nav.ts
          className="group flex-1 min-w-0 flex items-center gap-2.5 -mx-1.5 px-1.5 py-1 rounded-lg hover:bg-white/5 transition-colors"
        >
          <ChannelAvatar owner={data.owner} size={28} />
          <div className="flex-1 min-w-0 leading-tight">
            <div className="text-[12px] font-semibold text-white truncate" title={data.owner.name}>{data.owner.name}</div>
            <div className="text-[10px] text-white/45 tabular-nums">{data.rides === 1 ? t('1 Fahrt auf RouteCam') : t('{n} Fahrten auf RouteCam', { n: data.rides })}</div>
          </div>
          <span className="shrink-0 inline-flex items-center gap-0.5 h-7 pl-3 pr-2 rounded-full bg-white/10 group-hover:bg-[#CCFF00] group-hover:text-black text-[11px] font-medium text-white transition-colors">
            {t('Kanal')} <ChevronRight size={14} />
          </span>
        </Link>
      )}
    </div>
  );
}

/** Statt des Videos, solange YouTube nicht erlaubt ist – ein Klick erlaubt es. */
function VideoConsentPlaceholder() {
  const c = consentCopy();
  return (
    <div className="absolute inset-0 z-[5] flex flex-col items-center justify-center gap-3 px-6 text-center bg-[#0c0d11]">
      <p className="m-0 max-w-[320px] text-[13px] leading-relaxed text-white/60">{c.videoNote}</p>
      <button type="button" onClick={() => setConsent('all')}
        className="inline-flex items-center gap-2 h-10 px-5 rounded-full text-sm font-semibold text-black hover:brightness-110 transition" style={{ background: '#CCFF00' }}>
        <Play size={15} fill="currentColor" /> {c.videoLoad}
      </button>
      <button type="button" onClick={openConsent} className="text-xs text-white/40 underline underline-offset-2 hover:text-white/70">{c.settings}</button>
    </div>
  );
}
