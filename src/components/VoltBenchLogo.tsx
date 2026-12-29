import React, { useId } from 'react';

interface VoltBenchLogoProps {
  size?: number;
  animated3d?: boolean;
  className?: string;
}

export function VoltBenchLogo({
  size = 32,
  animated3d = false,
  className = '',
}: VoltBenchLogoProps) {
  const uid = useId().replace(/:/g, '');
  const bodyGradId = `vb-body-${uid}`;
  const rimGradId = `vb-rim-${uid}`;
  const boltGradId = `vb-bolt-${uid}`;
  const shineGradId = `vb-shine-${uid}`;

  const svgMark = (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`block shrink-0 ${className}`}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={bodyGradId} x1="8" y1="6" x2="56" y2="58" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#0f2942" />
          <stop offset="52%" stopColor="#0e4a66" />
          <stop offset="100%" stopColor="#062233" />
        </linearGradient>
        <linearGradient id={rimGradId} x1="6" y1="6" x2="58" y2="58" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#67e8f9" />
          <stop offset="50%" stopColor="#0284c7" />
          <stop offset="100%" stopColor="#0f766e" />
        </linearGradient>
        <linearGradient id={boltGradId} x1="18" y1="14" x2="46" y2="50" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="48%" stopColor="#67e8f9" />
          <stop offset="100%" stopColor="#fbbf24" />
        </linearGradient>
        <linearGradient id={shineGradId} x1="12" y1="8" x2="42" y2="38" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.32" />
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
      </defs>

      {/* Subtle IC chip pins around outer perimeter */}
      <g fill="#eab308" opacity="0.92">
        <rect x="20" y="2.5" width="4" height="5.5" rx="1.4" />
        <rect x="30" y="2.5" width="4" height="5.5" rx="1.4" />
        <rect x="40" y="2.5" width="4" height="5.5" rx="1.4" />
        <rect x="20" y="56" width="4" height="5.5" rx="1.4" />
        <rect x="30" y="56" width="4" height="5.5" rx="1.4" />
        <rect x="40" y="56" width="4" height="5.5" rx="1.4" />
        <rect x="2.5" y="20" width="5.5" height="4" rx="1.4" />
        <rect x="2.5" y="30" width="5.5" height="4" rx="1.4" />
        <rect x="2.5" y="40" width="5.5" height="4" rx="1.4" />
        <rect x="56" y="20" width="5.5" height="4" rx="1.4" />
        <rect x="56" y="30" width="5.5" height="4" rx="1.4" />
        <rect x="56" y="40" width="5.5" height="4" rx="1.4" />
      </g>

      {/* Machined chamfered chip body */}
      <rect
        x="7"
        y="7"
        width="50"
        height="50"
        rx="13"
        fill={`url(#${bodyGradId})`}
        stroke={`url(#${rimGradId})`}
        strokeWidth="2.5"
      />

      {/* Specular top glass bevel highlight */}
      <path
        d="M19 8.5H45C50.799 8.5 55.5 13.201 55.5 19V25C44.5 29.5 26 24.5 8.5 31V19C8.5 13.201 13.201 8.5 19 8.5Z"
        fill={`url(#${shineGradId})`}
      />

      {/* Inner precision circuit frame */}
      <rect
        x="12"
        y="12"
        width="40"
        height="40"
        rx="8.5"
        stroke="#38bdf8"
        strokeOpacity="0.28"
        strokeWidth="1.2"
      />

      {/* Sculpted V + Voltage lightning circuit trace mark */}
      <path
        d="M19.5 20.5L28.5 41.5L32.8 32.2L37.5 32.2L30.5 47.5L17.5 20.5H19.5Z"
        fill="#22d3ee"
        opacity="0.35"
      />
      <path
        d="M19 19.5H25.2L32 36.2L36.2 26.8H32.2L36.8 19.5H45.2L33.2 46.2H29.4L19 19.5Z"
        fill={`url(#${boltGradId})`}
      />

      {/* Corner solder terminal nodes */}
      <circle cx="17.5" cy="17.5" r="2" fill="#38bdf8" />
      <circle cx="46.5" cy="46.5" r="2" fill="#fbbf24" />
    </svg>
  );

  if (!animated3d) {
    return svgMark;
  }

  return (
    <div className="logo-3d-shell relative inline-flex flex-col items-center justify-center">
      <div className="logo-3d-cube relative inline-flex items-center justify-center">
        {/* Back depth extrusion layer for true 3D thickness during rotation */}
        <span
          aria-hidden="true"
          className="logo-3d-back absolute inset-0 rounded-[14px] bg-gradient-to-b from-cyan-800 to-slate-900 opacity-90"
        />
        <span className="logo-3d-face relative block overflow-hidden rounded-[14px]">
          {svgMark}
          <span
            aria-hidden="true"
            className="logo-3d-sheen pointer-events-none absolute inset-y-0 left-0 w-2/5 bg-gradient-to-r from-transparent via-white/40 to-transparent"
          />
        </span>
      </div>
      <span
        aria-hidden="true"
        className="logo-3d-shadow mt-1.5 h-2 w-10 rounded-full bg-cyan-950/30 dark:bg-cyan-400/25"
      />
    </div>
  );
}
