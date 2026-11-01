// Woordmerk "huurradar" (ontwerp Blip-a): de a van "radar" is een radarscherm met een oranje stip.

export const BRAND_BLUE = '#2563EB';
export const BRAND_ORANGE = '#F97316';

export function Logo({ size = 32, inverted = false }: { size?: number; inverted?: boolean }) {
  const text = inverted ? '#FFFFFF' : '#0F172A';
  const dial = inverted ? '#FFFFFF' : BRAND_BLUE;
  const ink = inverted ? BRAND_BLUE : '#FFFFFF';
  const dialSize = Math.round(size * 0.54);

  return (
    <span
      role="img"
      aria-label="huurradar"
      style={{
        fontFamily: "'Outfit', system-ui, sans-serif",
        fontWeight: 600,
        fontSize: size,
        letterSpacing: '-0.03em',
        lineHeight: 1,
        whiteSpace: 'nowrap',
        color: text,
        display: 'inline-block',
      }}
    >
      <span aria-hidden="true">huurr</span>
      <svg
        width={dialSize}
        height={dialSize}
        viewBox="0 0 100 100"
        aria-hidden="true"
        style={{ display: 'inline-block', verticalAlign: 'baseline', margin: '0 0.02em' }}
      >
        <circle cx="50" cy="50" r="48" fill={dial} />
        <path d="M50 50 L50 2 A48 48 0 0 1 91.6 26 Z" fill={ink} fillOpacity={inverted ? 0.25 : 0.28} />
        {!inverted && <circle cx="50" cy="50" r="28" fill="none" stroke="#FFFFFF" strokeWidth="4" strokeOpacity="0.45" />}
        <line x1="50" y1="50" x2="91.6" y2="26" stroke={ink} strokeWidth="6" strokeLinecap="round" />
        <circle cx="66" cy="22" r="8" fill={BRAND_ORANGE} />
      </svg>
      <span aria-hidden="true">dar</span>
    </span>
  );
}
