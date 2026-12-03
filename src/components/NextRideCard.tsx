'use client';
// Am Ende einer Fahrt: „Geht weiter auf der Strecke – weiterschauen?“, wenn eine andere Fahrt dort
// beginnt, wo diese aufhört (siehe lib/nextRide.ts). Eine gelbe Linie läuft einmal um die Karte –
// ist sie geschlossen, geht es automatisch weiter. Maus auf der Karte hält an, „Nein, danke“ bricht ab.
import { useLayoutEffect, useRef, useState } from 'react';
import { ArrowRight, X } from 'lucide-react';
import type { NextRide } from '@/lib/nextRide';
import { t } from '@/lib/i18n';

function gapText(km: number) {
  return km < 0.05 ? t('startet genau hier') : km < 1 ? t('startet {m} m vom Ziel', { m: Math.round(km * 1000 / 10) * 10 }) : t('startet {km} km vom Ziel', { km: km.toFixed(1) });
}

/** so lange läuft die Linie um die Karte, bis es weitergeht */
const AUTO_SECONDS = 8;

export default function NextRideCard({ next, onContinue, onDismiss }: { next: NextRide; onContinue: () => void; onDismiss: () => void }) {
  const r = next.route;
  // Größe messen: die Linie folgt exakt dem abgerundeten Rand
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  useLayoutEffect(() => {
    const el = box.current; if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.offsetWidth, h: el.offsetHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={box} role="dialog" aria-label={t('Geht weiter auf der Strecke')}
      className="rc-next-ride group fixed z-[90] left-1/2 -translate-x-1/2 top-[72px] md:top-auto md:bottom-8 w-[min(380px,calc(100vw-24px))] rounded-2xl border border-white/10 bg-[#141414] shadow-2xl p-3 text-white">
      {/* Countdown: Linie läuft im Uhrzeigersinn um den Rand; voll = weiter */}
      {size && <svg className="absolute pointer-events-none" style={{ left: -1, top: -1 }} width={size.w} height={size.h} aria-hidden>
        <rect x="1.25" y="1.25" width={size.w - 2.5} height={size.h - 2.5} rx="15" ry="15" pathLength={100}
          fill="none" stroke="#CCFF00" strokeWidth="2.5" strokeLinecap="round" strokeDasharray="100"
          className="rc-next-ride-ring" style={{ animationDuration: `${AUTO_SECONDS}s` }}
          onAnimationEnd={onContinue} />
      </svg>}
      <div className="flex items-center justify-between gap-2 px-1">
        <p className="text-[11px] font-bold uppercase tracking-[0.05em] text-[#CCFF00]">{t('Geht weiter auf der Strecke')}</p>
        <button type="button" onClick={onDismiss} aria-label={t('Schließen')} className="w-7 h-7 rounded-full flex items-center justify-center text-white/50 hover:text-white hover:bg-white/10"><X size={15} /></button>
      </div>
      <div className="mt-2 flex gap-3">
        <img src={`https://img.youtube.com/vi/${r.videoId}/mqdefault.jpg`} alt="" className="w-[112px] h-[63px] rounded-lg object-cover shrink-0 bg-white/5" />
        <div className="min-w-0">
          <p className="text-sm font-semibold leading-snug line-clamp-2">{r.name}</p>
          <p className="mt-0.5 text-xs text-white/50 truncate">{gapText(next.gapKm)}{r.owner?.name ? ` · ${r.owner.name}` : ''}</p>
        </div>
      </div>
      <div className="mt-3 flex items-center justify-end gap-2">
        <button type="button" onClick={onDismiss} className="h-9 px-3.5 rounded-full text-sm text-white/70 hover:bg-white/10">{t('Nein, danke')}</button>
        <button type="button" onClick={onContinue} autoFocus className="h-9 px-4 rounded-full text-sm font-semibold bg-[#CCFF00] text-black hover:brightness-110 inline-flex items-center gap-1.5">
          {t('Weiterschauen')} <ArrowRight size={15} />
        </button>
      </div>
    </div>
  );
}
