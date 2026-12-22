// Kurvige Straße mit Pfeil – „Skill“: zeigt, wie anspruchsvoll die Strecke ist.
// Eigene Zeichnung im Stil der Lucide-Icons (24 × 24, runde Enden).
import React from 'react';

export default function SkillRoad({ size = 24, strokeWidth = 2, className }: { size?: number; strokeWidth?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <path d="M4 21h9.5a3.75 3.75 0 0 0 0-7.5h-4a3.75 3.75 0 0 1 0-7.5H20" />
      <path d="m17 3 3 3-3 3" />
    </svg>
  );
}
