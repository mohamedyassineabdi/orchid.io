export function OrchidMark({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <linearGradient id="orchid-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#f07dd0" />
          <stop offset="1" stopColor="#9b5de5" />
        </linearGradient>
      </defs>
      <g fill="url(#orchid-g)" transform="translate(32 33)">
        {[0, 72, 144, 216, 288].map((r) => (
          <ellipse key={r} rx="9" ry="17" transform={`rotate(${r}) translate(0 -9)`} />
        ))}
      </g>
      <circle cx="32" cy="33" r="6" fill="#ffd166" />
    </svg>
  );
}

export function Logo({ size = 32 }: { size?: number }) {
  return (
    <span className="logo">
      <OrchidMark size={size} />
      <span className="logo-text">
        Orchid<span className="logo-dot">.io</span>
      </span>
    </span>
  );
}
