import React from 'react';
import { t } from '@/lib/i18n';
import { SKILL_LEVELS } from '@/lib/skill';

/** Legende unten in der Karte – nur sichtbar, solange „Skill“ an ist. `phoneBottom`: Abstand auf dem Smartphone (über dem Fahrt-Fenster).
 *  Handy quer: das Fahrt-Fenster füllt die linke Hälfte, die Mitte der Karte liegt dann bei 75 %. */
export default function SkillLegend({ phoneBottom, landscape }: { phoneBottom?: string; landscape?: boolean }) {
  return (
    <div
      className={`pointer-events-none items-center border border-white/10 bg-black/80 text-white font-medium ${phoneBottom
        ? 'fixed z-30 -translate-x-1/2 grid grid-cols-[auto_auto] gap-x-3 gap-y-1 px-3 py-1.5 rounded-2xl text-xs'
        : 'absolute z-[42] left-1/2 -translate-x-1/2 bottom-6 whitespace-nowrap grid grid-cols-[auto_auto] gap-x-3 gap-y-1 px-3 py-1.5 rounded-2xl text-xs min-[1360px]:flex min-[1360px]:h-10 min-[1360px]:gap-6 min-[1360px]:px-5 min-[1360px]:py-0 min-[1360px]:rounded-full min-[1360px]:text-[13px] [@media(pointer:fine)]:backdrop-blur-md'}`}
      style={phoneBottom ? { bottom: phoneBottom, left: landscape ? '75%' : '50%' } : undefined}>
      {SKILL_LEVELS.map(l => (
        <span key={l.label} className="flex items-center whitespace-nowrap gap-1.5 min-[1360px]:gap-2">
          <span className="w-2 h-2 rounded-full shrink-0" style={{ background: l.color }} />
          {t(l.label)}
        </span>
      ))}
    </div>
  );
}
