/** The ThyroCare mark: two thyroid lobes joined by the isthmus. Same artwork as app/icon.svg. */
export default function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" className="logo-mark">
      <defs>
        <linearGradient id="logo-bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#0f3542" /><stop offset="1" stopColor="#041b24" /></linearGradient>
        <linearGradient id="logo-gl" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#ffc48f" /><stop offset="1" stopColor="#ff9b57" /></linearGradient>
      </defs>
      <rect width="64" height="64" rx="15" fill="url(#logo-bg)" />
      <g fill="url(#logo-gl)">
        <path d="M30 23C25 13 12 15.5 12.5 29.5 13 43 24 50.5 30 42.5 31.8 39 31.8 28 30 23Z" />
        <path d="M34 23C39 13 52 15.5 51.5 29.5 51 43 40 50.5 34 42.5 32.2 39 32.2 28 34 23Z" />
        <rect x="27" y="31" width="10" height="5" rx="2.5" />
      </g>
      <path d="M21 26c1.5-3 4.5-4 6.5-2.5" fill="none" stroke="#fff" strokeOpacity=".45" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}
