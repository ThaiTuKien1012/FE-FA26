import { useContext, useState, type ReactNode } from 'react';
import type { Industry } from '../../storeManagement/storeManagement.api';
import { useTranslate } from '../../../i18n/LanguageProvider';
import { themeFor } from '../customerDesign';
import { StoreIndustry } from './CustomerSurface';

export function StoreImage({ src, alt, className, fallback = null }: {
  src: string | null; alt: string; className: string; fallback?: ReactNode;
}) {
  const [failedSource, setFailedSource] = useState<string | null>(null);
  if (!src || failedSource === src) return fallback;
  return <img src={src} alt={alt} className={className} onError={() => setFailedSource(src)} />;
}

export function ProductImage({ src, name, className = '' }: { src: string | null; name: string; className?: string }) {
  const t = useTranslate();
  const [failedSource, setFailedSource] = useState<string | null>(null);
  const Icon = themeFor(useContext(StoreIndustry)).icon;
  return src && failedSource !== src
    ? <img src={src} alt={name} className={className} loading="lazy" onError={() => setFailedSource(src)} />
    // Customer pages show one small icon; the staff screen that shares this component keeps its words.
    : <span className="customer-image-empty" role="img" aria-label={t('common.noImageFor', { name })}>
      <Icon size={28} aria-hidden="true" className="hidden [.customer-shopping_&]:block" />
      <span className="[.customer-shopping_&]:hidden">{t('common.noImage')}</span>
    </span>;
}

/** A small picture beside a product name. The name is already in the text, so picture and placeholder are decorative. */
export function ItemPicture({ src }: { src?: string | null }) {
  return <StoreImage src={src ?? null} alt="" className="size-12 shrink-0 object-contain"
    fallback={<span aria-hidden="true" className="grid size-12 shrink-0 place-items-center rounded-lg bg-[var(--shop-tint)] text-[var(--shop-deep)]"><IndustryIcon size={22} /></span>} />;
}

export function IndustryIcon({ industry, size }: { industry?: Industry; size: number }) {
  const current = useContext(StoreIndustry);
  const Icon = themeFor(industry ?? current).icon;
  return <Icon size={size} aria-hidden="true" strokeWidth={1.5} />;
}
