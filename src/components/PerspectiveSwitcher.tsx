'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Layers, ArrowLeftRight, ChevronDown } from 'lucide-react';
import type { RouteOverlap } from '@/lib/routeOverlap';
import { t, rich, useT, locale } from '@/lib/i18n';

const thumb = (videoId: string) => `https://img.youtube.com/vi/${videoId}/mqdefault.jpg`;

// Appears at the top of the map while the vehicle is on a stretch that other rides share.
// One click switches to the other ride – at the same point on the road, not the same second.
// `box`: grid view – the map is only one tile there, so the bar sits inside it, right of the button column.
export default function PerspectiveSwitcher({ overlaps, box, onSwitch }: {
  overlaps: RouteOverlap[];
  box?: { x: number; y: number; w: number; clipTop: number } | null;
  onSwitch: (o: RouteOverlap) => void;
}) {
  useT();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  if (!overlaps.length) return null;
  const first = overlaps[0];
  const many = overlaps.length > 1;
  const COLUMN = 80, EDGE = 12; // width of the round buttons incl. gap, distance to the tile's edge
  const room = box ? box.w - COLUMN - EDGE : null;
  const showText = room === null || room >= 300; // very narrow tile: button only
  // full sentence, or just the ride's name; without a box the screen width decides
  const nameOnly = room === null ? 'sm:hidden' : room < 520 ? '' : 'hidden';
  const sentence = room === null ? 'hidden sm:block' : room < 520 ? 'hidden' : 'block';

  return (
    <div ref={ref}
      className={`absolute -translate-x-1/2 z-[55] pointer-events-auto w-max ${box ? '' : 'top-3 sm:top-[68px] left-1/2 max-w-[calc(100vw-24px)] sm:max-w-[clamp(480px,100vw-720px,680px)]'} ${box && box.clipTop > 0 ? 'opacity-0 !pointer-events-none' : ''}`}
      style={box && room !== null ? { left: box.x + COLUMN + room / 2, top: box.y + 18, maxWidth: Math.min(room, 680) } : undefined}>
      <div className={`flex items-center gap-2 rounded-full bg-black/80 [@media(pointer:fine)]:backdrop-blur-md border border-white/15 shadow-2xl pr-1.5 py-1.5 ${showText ? 'pl-3' : 'pl-1.5'}`}>
        {showText && <Layers size={16} className="text-[#CCFF00] shrink-0" />}
        {/* langer Fahrtname wird gekürzt, der Knopf bleibt immer einzeilig; auf dem Smartphone nur der Name */}
        {!many && showText && <b className={`${nameOnly} min-w-0 truncate text-sm text-white`}>{first.route.name}</b>}
        {showText && <span className={`min-w-0 text-white/80 ${many ? (room !== null && room < 520 ? 'text-xs leading-tight' : 'text-xs leading-tight sm:text-sm sm:truncate') : `${sentence} text-sm truncate`}`}>
          {many
            ? rich('Diese Stelle gibt es in <0>{n} weiteren Fahrten</0>', [s => <b className="text-white">{s}</b>], { n: overlaps.length })
            : rich('Auch gefahren: <0>{name}</0>', [s => <b className="text-white">{s}</b>], { name: first.route.name })}
        </span>}
        {many ? (
          <button onClick={() => setOpen(o => !o)} className="shrink-0 whitespace-nowrap inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-white/10 hover:bg-white/20 text-sm font-medium text-white">
            {t('Auswählen')} <ChevronDown size={14} className={open ? 'rotate-180 transition-transform' : 'transition-transform'} />
          </button>
        ) : (
          <button onClick={() => onSwitch(first)} className="shrink-0 whitespace-nowrap inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-[#CCFF00] text-black text-sm font-semibold hover:brightness-110">
            <ArrowLeftRight size={14} /> {t('Perspektive wechseln')}
          </button>
        )}
      </div>

      {open && (
        <div className={`absolute top-full mt-2 w-80 rounded-xl border border-white/10 bg-[#212121] shadow-2xl p-1.5 ${room !== null && room < 520 ? 'right-0' : 'left-1/2 -translate-x-1/2'}`}>
          {overlaps.map(o => {
            const dir = o.sections[0].direction;
            return (
              <button key={o.route.id} onClick={() => { setOpen(false); onSwitch(o); }} className="w-full flex items-center gap-3 p-2 rounded-lg hover:bg-white/10 text-left">
                <img src={thumb(o.route.videoId)} alt="" className="w-20 aspect-video object-cover rounded-md bg-white/5 shrink-0" />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-white truncate">{o.route.name}</span>
                  <span className="block text-xs text-white/50">
                    {t('{km} km gemeinsam', { km: o.sharedKm.toLocaleString(locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 }) })} · {dir === 'same' ? t('gleiche Richtung') : t('Gegenrichtung')}
                  </span>
                </span>
                <ArrowLeftRight size={16} className="text-[#CCFF00] shrink-0" />
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
