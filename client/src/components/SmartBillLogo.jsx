const VARIANTS = {
  mint: {
    tile: '#c9edb0',
    sheet: '#143a29',
    fold: '#1b523d',
    line: '#c9edb0',
    badge: '#0b2525',
    check: '#c9edb0',
  },
  dark: {
    tile: '#0b2525',
    sheet: '#ffffff',
    fold: '#d5e5cf',
    line: '#1b523d',
    badge: '#c9edb0',
    check: '#0b2525',
  },
};

export function SmartBillMark({ size = 36, variant = 'mint', className = '' }) {
  const p = VARIANTS[variant] || VARIANTS.mint;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      focusable="false"
      className={`shrink-0 ${className}`}
    >
      <rect width="32" height="32" rx="8" fill={p.tile} />
      <path
        d="M8.5 5H16.5L21 9.5V24.5C21 25.33 20.33 26 19.5 26H8.5C7.67 26 7 25.33 7 24.5V6.5C7 5.67 7.67 5 8.5 5Z"
        fill={p.sheet}
      />
      <path d="M16.5 5V8.5C16.5 9.05 16.95 9.5 17.5 9.5H21L16.5 5Z" fill={p.fold} />
      <rect x="9.5" y="11" width="7.5" height="2" rx="1" fill={p.line} />
      <rect x="9.5" y="15.2" width="5.5" height="2" rx="1" fill={p.line} />
      <circle cx="20.5" cy="21.5" r="7.5" fill={p.tile} />
      <circle cx="20.5" cy="21.5" r="5.8" fill={p.badge} />
      <path
        d="M17.8 21.6L19.7 23.5L23.5 19.6"
        stroke={p.check}
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function SmartBillBrand({ subtitle = '', tone = 'dark', size = 36, className = '' }) {
  const isDark = tone === 'dark';
  return (
    <div className={`flex items-center gap-3 ${className}`}>
      <SmartBillMark size={size} variant={isDark ? 'mint' : 'dark'} />
      <div className="min-w-0 leading-none">
        <span
          className={`block text-[18px] font-semibold tracking-[-0.02em] ${
            isDark ? 'text-white' : 'text-[#0b2525]'
          }`}
        >
          SmartBill
        </span>
        {subtitle && (
          <span
            className={`mt-1 block text-[9.5px] font-medium tracking-[0.16em] uppercase ${
              isDark ? 'text-[#c9edb0]/80' : 'text-[#1b523d]'
            }`}
          >
            {subtitle}
          </span>
        )}
      </div>
    </div>
  );
}
