'use client';

import React, { useEffect, useState } from 'react';
import { LocateFixed } from 'lucide-react';

/**
 * „Zurück zur Position“ wie bei Google Maps: immer unten rechts auf der Karte.
 * Grau, solange die Kamera der Fahrt folgt; neongrün, sobald man die Karte selbst verschoben hat.
 * Weicht schwebenden Fenstern (Kommentare, Höhenprofil, Video …) nach links aus, auch wenn man sie verschiebt.
 */
export default function RecenterButton({ detached, onClick, label, containerRef, extraBottom = 0 }: {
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
