export const GAUGE_MAX_KMH = 150;
export const GAUGE_START: [number, number] = [50 - 42 * Math.SQRT1_2, 47 + 42 * Math.SQRT1_2];
export const GAUGE_ARC = `M ${GAUGE_START[0]} ${GAUGE_START[1]} A 42 42 0 1 1 ${50 + 42 * Math.SQRT1_2} ${GAUGE_START[1]}`;

export function GaugeStat({ label, value, align }: { label: string; value: number | undefined; align: 'left' | 'right' }) {
  return (
    <div style={{ textAlign: align, fontFamily: 'var(--font-geist-sans), sans-serif' }}>
      <div style={{ color: '#6b7280', fontSize: '9px', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase' }}>{label}</div>
      <div style={{ color: '#fff', fontSize: '15px', fontWeight: 600, fontVariantNumeric: 'tabular-nums', marginTop: '2px' }}>
        {value === undefined ? '–' : Math.round(value)}
        {value !== undefined && <span style={{ color: '#9ca3af', fontSize: '9px', fontWeight: 600, marginLeft: '3px' }}>km/h</span>}
      </div>
    </div>
  );
}
