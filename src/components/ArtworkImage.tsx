import { useState } from 'react';
import { Disc3 } from 'lucide-react';
import type { ArtworkShape } from '../types/music';

interface ArtworkImageProps {
  src: string;
  alt: string;
  accentHex?: string;
  shape?: ArtworkShape;
  className?: string;
}

export function ArtworkImage({
  src,
  alt,
  accentHex = '#FF4D00',
  shape = 'rounded',
  className = '',
}: ArtworkImageProps) {
  const [failed, setFailed] = useState(false);

  const radiusClass =
    shape === 'circle'
      ? 'rounded-full'
      : shape === 'square'
        ? 'rounded-none'
        : 'rounded-[calc(var(--sonara-radius)*0.7)]';

  if (!src || failed) {
    // Deterministic hash from title/alt so each item gets a unique cover sleeve
    let h = 2166136261;
    const seedStr = `${alt}-${accentHex}`;
    for (let i = 0; i < seedStr.length; i++) {
      h ^= seedStr.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    const seed = h >>> 0;
    const angle = seed % 360;
    const cx1 = 20 + (seed % 60);
    const cy1 = 20 + ((seed >> 4) % 60);
    const cx2 = 15 + ((seed >> 8) % 70);
    const cy2 = 15 + ((seed >> 12) % 70);
    const ringCount = 3 + (seed % 4);
    const patternKind = seed % 3; // 0 = orbital vinyl, 1 = prism waves, 2 = brutalist grid
    const initials = (alt || 'SN')
      .replace(/[^a-zA-Z0-9\s]/g, '')
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() || '')
      .join('') || 'SN';

    return (
      <div
        role="img"
        aria-label={alt}
        className={`relative flex items-center justify-center overflow-hidden select-none ${radiusClass} ${className}`}
        style={{
          background: `linear-gradient(${angle}deg, ${accentHex}66 0%, var(--sonara-surface-elevated) 62%, #090A0F 100%)`,
        }}
      >
        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="xMidYMid slice"
          className="absolute inset-0 w-full h-full pointer-events-none"
        >
          <defs>
            <radialGradient id={`syn-glow-${seed}`} cx={`${cx1}%`} cy={`${cy1}%`} r="65%">
              <stop offset="0%" stopColor={accentHex} stopOpacity="0.85" />
              <stop offset="55%" stopColor={accentHex} stopOpacity="0.22" />
              <stop offset="100%" stopColor="#000000" stopOpacity="0" />
            </radialGradient>
          </defs>

          <circle cx={cx1} cy={cy1} r="58" fill={`url(#syn-glow-${seed})`} />

          {patternKind === 0 &&
            Array.from({ length: ringCount }).map((_, idx) => (
              <circle
                key={idx}
                cx={cx2}
                cy={cy2}
                r={14 + idx * 11}
                fill="none"
                stroke="#FFFFFF"
                strokeOpacity={0.14 - idx * 0.02}
                strokeWidth={idx === 0 ? 1.4 : 0.7}
                strokeDasharray={idx % 2 === 1 ? '4 3' : undefined}
              />
            ))}

          {patternKind === 1 &&
            Array.from({ length: 6 }).map((_, idx) => {
              const y = 18 + idx * 13;
              const amp = 6 + ((seed >> idx) % 10);
              return (
                <path
                  key={idx}
                  d={`M -5 ${y} Q 25 ${y - amp}, 50 ${y} T 105 ${y}`}
                  fill="none"
                  stroke="#FFFFFF"
                  strokeOpacity={0.16}
                  strokeWidth="1.1"
                />
              );
            })}

          {patternKind === 2 && (
            <g stroke="#FFFFFF" strokeOpacity="0.12" strokeWidth="0.7">
              <line x1={cx1} y1="0" x2={cx1} y2="100" />
              <line x1="0" y1={cy1} x2="100" y2={cy1} />
              <rect
                x={Math.min(cx1, cx2)}
                y={Math.min(cy1, cy2)}
                width={Math.abs(cx1 - cx2) + 18}
                height={Math.abs(cy1 - cy2) + 18}
                fill={accentHex}
                fillOpacity="0.18"
              />
            </g>
          )}
        </svg>

        <div className="relative z-10 flex flex-col items-center justify-center">
          <Disc3 className="w-5 h-5 opacity-75 text-white drop-shadow" strokeWidth={1.6} />
          <span className="font-mono-tabular text-[9px] font-bold tracking-widest text-white/80 mt-0.5">
            {initials}
          </span>
        </div>
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`object-cover select-none ${radiusClass} ${className}`}
    />
  );
}
