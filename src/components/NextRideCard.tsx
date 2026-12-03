'use client';
// Am Ende einer Fahrt: „Geht weiter auf der Strecke – weiterschauen?“, wenn eine andere Fahrt dort
// beginnt, wo diese aufhört (siehe lib/nextRide.ts).
import { ArrowRight, X } from 'lucide-react';
import type { NextRide } from '@/lib/nextRide';
import { t } from '@/lib/i18n';

function gapText(km: number) {
  return km < 0.05 ? t('startet genau hier') : km < 1 ? t('startet {m} m vom Ziel', { m: Math.round(km * 1000 / 10) * 10 }) : t('startet {km} km vom Ziel', { km: km.toFixed(1) });
}

export default function NextRideCard({ next, onContinue, onDismiss }: { next: NextRide; onContinue: () => void; onDismiss: () => void }) {
  const r = next.route;
  return (
    <div role="dialog" aria-label={t('Geht weiter auf der Strecke')}
      className="rc-next-ride fixed z-[90] left-1/2 -translate-x-1/2 top-[72px] md:top-auto md:bottom-8 w-[min(380px,calc(100vw-24px))] rounded-2xl border border-[#CCFF00]/30 bg-[#141414] shadow-2xl p-3 text-white">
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
