import React from 'react';
import { t } from '@/lib/i18n';
import { SKILL_LEVELS } from '@/lib/skill';

/** Legende unten in der Karte – nur sichtbar, solange „Skill“ an ist. `phoneBottom`: Abstand auf dem Smartphone (über dem Fahrt-Fenster).
 *  Handy quer: das Fahrt-Fenster füllt die linke Hälfte, die Mitte der Karte liegt dann bei 75 %.
 *  `tileWidth`: Raster-Ansicht – Breite der Karten-Kachel; in einer schmalen Kachel zweizeilig und links von „Zurück zur Position“. */
export default function SkillLegend({ phoneBottom, landscape, tileWidth }: { phoneBottom?: string; landscape?: boolean; tileWidth?: number }) {
  const narrow = tileWidth !== undefined && tileWidth < 700; // einzeilig passt nicht hinein
  const wide = tileWidth === undefined ? 'min-[1360px]:flex min-[1360px]:h-10 min-[1360px]:gap-6 min-[1360px]:px-5 min-[1360px]:py-0 min-[1360px]:rounded-full min-[1360px]:text-[13px]' : narrow ? (tileWidth! < 370 ? '!grid-cols-1' : '') : '!flex h-10 !gap-6 !px-5 !py-0 !rounded-full !text-[13px]';
  return (
    <div
      className={`pointer-events-none items-center border border-white/10 bg-black/80 text-white font-medium ${phoneBottom
        ? 'fixed z-30 -translate-x-1/2 grid grid-cols-[auto_auto] gap-x-3 gap-y-1 px-3 py-1.5 rounded-2xl text-xs'
        : `absolute z-[42] -translate-x-1/2 bottom-6 whitespace-nowrap grid grid-cols-[auto_auto] gap-x-3 gap-y-1 px-3 py-1.5 rounded-2xl text-xs [@media(pointer:fine)]:backdrop-blur-md ${wide}`}`}
      style={phoneBottom ? { bottom: phoneBottom, left: landscape ? '75%' : '50%' } : { left: narrow ? 'calc(50% - 32px)' : '50%' }}>
      {SKILL_LEVELS.map(l => (
        <span key={l.label} className="flex items-center whitespace-nowrap gap-1.5 min-[1360px]:gap-2">
          <span className="w-2 h-2 rounded-full shrink-0" style={{ background: l.color }} />
          {t(l.label)}
        </span>
      ))}
    </div>
  );
}
