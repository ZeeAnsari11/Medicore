import { cn } from '@medicore/ui';

/** The Medicore mark: a capsule for medicine over a pulse line for live reporting. */
export function MedicoreMark({ size = 40, className, animate }: { size?: number; className?: string; animate?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" role="img" aria-label="Medicore logo" className={cn('shrink-0', className)}>
      <rect width="48" height="48" rx="14" fill="#4F46E5" />
      <g transform="rotate(-40 24 24)">
        <rect x="8" y="16" width="32" height="16" rx="8" fill="#fff" />
        <path d="M24 16h8a8 8 0 010 16h-8z" fill="#C7D2FE" />
      </g>
      <path
        d="M11 25h6l3-6 4 11 3-5h9"
        stroke="#312E81"
        strokeWidth="2.4"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
        style={animate ? { strokeDasharray: 200, animation: 'mc-beat 2.4s ease-out both' } : undefined}
      />
    </svg>
  );
}

/** Mark plus the "Medicore" wordmark. */
export function MedicoreLogo({ size = 40, className, tone = 'light' }: { size?: number; className?: string; tone?: 'light' | 'dark' }) {
  return (
    <span className={cn('inline-flex items-center gap-3', className)}>
      <MedicoreMark size={size} />
      <span
        className={cn('font-bold tracking-tight', tone === 'light' ? 'text-white' : 'text-foreground')}
        style={{ fontSize: size * 0.55, fontFamily: 'var(--font-space-grotesk), sans-serif' }}
      >
        Medi<span className={tone === 'light' ? 'text-blue-300' : 'text-blue-600'}>core</span>
      </span>
    </span>
  );
}
