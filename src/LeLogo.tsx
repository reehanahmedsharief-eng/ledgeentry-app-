export function LeLogo({ size = 96, glow = false, badge = false }: { size?: number; glow?: boolean; badge?: boolean }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      style={{
        filter: [
          badge ? 'drop-shadow(3px 3px 6px rgba(12, 15, 22, 0.85)) drop-shadow(-2.5px -2.5px 6px rgba(58, 69, 96, 0.7))' : '',
          glow ? 'drop-shadow(0 0 16px rgba(139, 152, 240, 0.55))' : '',
        ].filter(Boolean).join(' '),
      }}
      role="img"
      aria-label="LedgerEntry logo"
    >
      {badge && (
        <rect x="2.5" y="2.5" width="27" height="27" rx="6" fill="#1E2430" />
      )}
      <g
        style={{
          filter:
            'drop-shadow(-1.1px -1.2px 1.4px rgba(158, 170, 240, 0.38)) drop-shadow(1.3px 1.4px 1.6px rgba(7, 10, 15, 0.9))',
        }}
      >
        <path d="M10,6.6 H14.5 V20.6 H23 V25.6 H10 Z" fill="#8B98F0" />
        <circle cx="25.4" cy="23.5" r="2.1" fill="#D9B679" />
      </g>
    </svg>
  );
}