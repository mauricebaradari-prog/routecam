'use client';

import React from 'react';
import { Gauge, GripHorizontal } from 'lucide-react';
import { t } from '@/lib/i18n';
import { GaugeStat, GAUGE_ARC, GAUGE_START } from './GaugeStat';

/** Tempo-Fenster: Tacho 0–150 km/h mit Ø und Höchsttempo. Zeiger und Zahl setzt die Karte direkt über die Refs (ohne Neu-Rendern). */
export default function SpeedometerPanel({ tiled, routeColor, avgKmh, maxKmh, arcRef, textRef }: {
  tiled: boolean; // Bento-Kachel statt verschiebbares Fenster
  routeColor: string;
  avgKmh?: number;
  maxKmh?: number;
  arcRef: React.Ref<SVGPathElement>;
  textRef: React.Ref<HTMLSpanElement>;
}) {
  return (
    <div style={{ width: '100%', background: 'linear-gradient(180deg, rgba(17,17,17,0.6) 0%, rgba(17,17,17,0.4) 100%)', borderRadius: '12px', border: '1px solid rgba(255,255,255,0.08)', padding: '16px', backdropFilter: 'blur(12px)', boxShadow: '0 8px 32px rgba(0,0,0,0.4)', pointerEvents: 'auto', cursor: tiled ? 'default' : 'grab', ...(tiled ? { height: '100%', display: 'flex', flexDirection: 'column' } : {}) }} className={tiled ? '' : 'active:cursor-grabbing'}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }} className="pointer-events-none">
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Gauge size={14} className="text-[#CCFF00]" />
          <h3 style={{ color: '#fff', fontSize: '11px', fontWeight: 700, letterSpacing: '0.05em', margin: 0, fontFamily: 'sans-serif', textTransform: 'uppercase' }}>{t('Tempo')}</h3>
        </div>
        {!tiled && <span data-tip={t('Ziehen zum Verschieben')} style={{ color: '#9ca3af', padding: '4px', pointerEvents: 'auto', cursor: 'grab', display: 'inline-flex' }}><GripHorizontal size={14} /></span>}
      </div>
      {/* Tacho 0–150 km/h: Dreiviertelkreis, gefüllter Teil in der Routenfarbe, Rest als Skalenstriche */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 112px 1fr', alignItems: 'center', ...(tiled ? { flex: 1 } : {}) }} className="pointer-events-none">
        <GaugeStat label={t('Ø Tempo')} value={avgKmh} align="left" />
        <div style={{ position: 'relative', width: 112, height: 100 }}>
          <svg width="112" height="100" viewBox="0 0 100 90" style={{ overflow: 'visible', display: 'block' }}>
            <path d={GAUGE_ARC} pathLength={100} fill="none" stroke="rgba(255,255,255,0.22)" strokeWidth="6" strokeDasharray="0.55 1.95" />
            <path ref={arcRef} d={GAUGE_ARC} pathLength={100} fill="none" stroke={routeColor} strokeWidth="6" strokeLinecap="round"
              style={{ strokeDasharray: '0 100', filter: `drop-shadow(0 0 4px ${routeColor}99)`, transition: 'stroke-dasharray 0.12s linear' }} />
            <circle cx={GAUGE_START[0]} cy={GAUGE_START[1]} r="1.6" fill="#fff" />
          </svg>
          <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', paddingTop: '2px' }}>
            <span ref={textRef} style={{ color: '#fff', fontSize: '30px', fontWeight: 700, fontFamily: 'var(--font-geist-sans), sans-serif', fontVariantNumeric: 'tabular-nums', letterSpacing: '-0.03em', lineHeight: 1 }}>0</span>
            <span style={{ color: '#9ca3af', fontSize: '10px', fontWeight: 600, fontFamily: 'var(--font-geist-sans), sans-serif', marginTop: '3px' }}>km/h</span>
          </div>
        </div>
        <GaugeStat label={t('Max. Tempo')} value={maxKmh} align="right" />
      </div>
    </div>
  );
}
