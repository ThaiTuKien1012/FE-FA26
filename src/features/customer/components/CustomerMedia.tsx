import { useState, type ReactNode } from 'react';
import { Package } from 'lucide-react';

export function StoreImage({ src, alt, className, fallback = null }: {
  src: string | null; alt: string; className: string; fallback?: ReactNode;
}) {
  const [failedSource, setFailedSource] = useState<string | null>(null);
  if (!src || failedSource === src) return fallback;
  return <img src={src} alt={alt} className={className} onError={() => setFailedSource(src)} />;
}

export function ProductImage({ src, name, className = '', english = true }: { src: string | null; name: string; className?: string; english?: boolean }) {
  const [failedSource, setFailedSource] = useState<string | null>(null);
  return src && failedSource !== src
    ? <img src={src} alt={name} className={className} loading="lazy" onError={() => setFailedSource(src)} />
    // Customer pages show one small icon; the staff screen that shares this component keeps its words.
    : <span className="customer-image-empty" role="img" aria-label={english ? `No image for ${name}` : `Chưa có ảnh ${name}`}>
      <Package size={28} aria-hidden="true" className="hidden [.customer-shopping_&]:block" />
      <span className="[.customer-shopping_&]:hidden">{english ? 'No image' : 'Chưa có ảnh'}</span>
    </span>;
}
