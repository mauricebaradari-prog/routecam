import React from 'react';
import { t } from '@/lib/i18n';
import { SKILL_LEVELS } from '@/lib/skill';

/** Legende unten in der Karte – nur sichtbar, solange „Skill“ an ist. `phoneBottom`: Abstand auf dem Smartphone (über dem Fahrt-Fenster). */
export default function SkillLegend({ phoneBottom }: { phoneBottom?: string }) {
  return (
    <div
      className={`pointer-events-none items-center border border-white/10 bg-black/80 text-white font-medium ${phoneBottom
        ? 'fixed z-30 right-[76px] grid grid-cols-[auto_auto] gap-x-3 gap-y-1 px-3 py-1.5 rounded-2xl text-xs'
        : 'flex absolute z-[42] left-1/2 -translate-x-1/2 bottom-6 h-10 gap-6 px-5 rounded-full text-[13px] whitespace-nowrap [@media(pointer:fine)]:backdrop-blur-md'}`}
      style={{ bottom: phoneBottom }}>
      {SKILL_LEVELS.map(l => (
        <span key={l.label} className={`flex items-center whitespace-nowrap ${phoneBottom ? 'gap-1' : 'gap-2'}`}>
          <span className={`h-[5px] rounded-full ${phoneBottom ? 'w-2' : 'w-5'}`} style={{ background: l.color }} />
          {t(l.label)}
        </span>
      ))}
    </div>
  );
}
