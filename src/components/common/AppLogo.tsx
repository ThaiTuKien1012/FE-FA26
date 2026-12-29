import { APP_BRAND } from '../../app/branding';

export function AppLogo({ className = 'size-8', decorative = false }: { className?: string; decorative?: boolean }) {
  return <img src="/paspm.svg" className={`shrink-0 select-none ${className}`} alt={decorative ? '' : `${APP_BRAND.name} logo`} />;
}

const wordmarkVariants = {
  homepage: { icon: 'size-[45px]', name: 'text-[27px] leading-[28px]', tagline: 'text-[13px] leading-[15px]', spacing: 'gap-0.5' },
  overlay: { icon: 'size-[43px]', name: 'text-lg leading-[24px]', tagline: 'text-xs leading-[17px]', spacing: 'gap-0.5' },
  compact: { icon: 'size-[41px]', name: 'text-lg leading-[23px]', tagline: 'text-xs leading-[17px]', spacing: 'gap-px' },
  // The customer header shows the name alone.
  customer: { icon: 'size-10', name: 'text-2xl leading-10', tagline: null, spacing: '' },
} as const;

export function AppWordmark({ variant = 'compact' }: { variant?: keyof typeof wordmarkVariants }) {
  const styles = wordmarkVariants[variant];
  const inverse = variant === 'overlay';
  return (
    <span data-brand-variant={variant} className={`inline-flex shrink-0 items-center gap-2.5 ${inverse ? 'text-white' : 'text-[var(--hupm-forest)]'}`}>
      <AppLogo decorative className={styles.icon} />
      <span className={`flex flex-col whitespace-nowrap ${styles.spacing}`}>
        <strong className={`font-bold tracking-tight ${styles.name}`}>{APP_BRAND.name}</strong>
        {styles.tagline && <span className={`font-semibold tracking-normal ${styles.tagline} ${inverse ? 'text-white/90' : 'text-[var(--hupm-info)]'}`}>
          {APP_BRAND.tagline}
        </span>}
      </span>
    </span>
  );
}
