import { IS_COARSE } from './geometry';

/** Peace-Hand (wie PeaceHand.tsx) als SVG-Text für die Kartenmarker */
export const PEACE_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M10.1 10.5L7.9 3.3A1.8 1.8 0 0 0 4.5 4.3L6.7 11.5"/><path d="M14 11.3L17.2 4.3A1.8 1.8 0 0 0 14 2.9L10.8 9.9"/><path d="M6.7 11.5C5.4 12 5 13.4 5.2 15c.4 3.2 2.6 5 5.6 5h1.6c3 0 5.4-2.4 5.4-5.5V13a2 2 0 0 0-4 0v-1.7"/><path d="M5.4 14.4c1.8-1.2 4.6-1.4 6.4-.2"/></svg>';

export function getCityMarkerHTML(label: string, name: string, isFirst: boolean, isLast: boolean, routeId?: string, isPlaying?: boolean): string {
  let color = '#4ade80';
  let innerHtml = label;
  
  if (isFirst) {
    color = '#CCFF00';
    if (isPlaying) {
      // Stop icon (two vertical bars)
      innerHtml = `
        <svg width="16" height="16" viewBox="0 0 24 24" fill="#111">
          <rect x="6" y="4" width="4" height="16" rx="1" />
          <rect x="14" y="4" width="4" height="16" rx="1" />
        </svg>
      `;
    } else {
      // Play icon (triangle)
      innerHtml = `
        <svg width="16" height="16" viewBox="0 0 24 24" fill="#111" style="transform: translateX(1px)">
          <path d="M8 5v14l11-7z"/>
        </svg>
      `;
    }
  } else if (isLast) {
    color = '#ffffff';
    innerHtml = `
      <svg width="18" height="18" viewBox="0 0 24 24" style="transform: translateX(1px)">
        <rect x="4" y="2" width="2.5" height="20" fill="#111" rx="1" />
        <rect x="6.5" y="3" width="12" height="12" fill="none" stroke="#111" stroke-width="1.5" />
        <rect x="6.5" y="3" width="4" height="4" fill="#111" />
        <rect x="14.5" y="3" width="4" height="4" fill="#111" />
        <rect x="10.5" y="7" width="4" height="4" fill="#111" />
        <rect x="6.5" y="11" width="4" height="4" fill="#111" />
        <rect x="14.5" y="11" width="4" height="4" fill="#111" />
      </svg>
    `;
  } else {
    color = '#CCFF00';
  }
  
  const cursorStyle = isFirst ? 'cursor:pointer;' : '';
  // Touch: keine Schatten (Performance)
  const sh = (v: string) => (IS_COARSE() ? '' : `box-shadow:${v};`);
  const dataAttr = isFirst && routeId ? `data-route-id="${routeId}" data-play-btn="true"` : '';
  
  return `
    <div style="display:flex; flex-direction:column; align-items:center; transform:translateY(-4px);">
      <div ${dataAttr} style="background:${color}; color:#111; font-weight:bold; font-family:sans-serif; width:32px; height:32px; display:flex; align-items:center; justify-content:center; border-radius:50%; border:3px solid #1a1a1a; ${sh('0 4px 6px rgba(0,0,0,0.3)')} z-index:10; ${cursorStyle} transition: transform 0.15s ease;" onmouseover="this.style.transform='scale(1.15)'" onmouseout="this.style.transform='scale(1)'">
        ${innerHtml}
      </div>
      <div style="margin-top:4px; background:#1a1a1a; color:#f3f4f6; padding:2px 8px; border-radius:4px; font-size:12px; font-family:sans-serif; font-weight:600; border:1px solid #333; ${sh('0 2px 4px rgba(0,0,0,0.3)')} white-space:nowrap;">
        ${name}
      </div>
    </div>
  `;
}
