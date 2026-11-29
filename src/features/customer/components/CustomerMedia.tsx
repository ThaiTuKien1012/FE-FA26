import { useState, type ReactNode } from 'react';
import { Package } from 'lucide-react';

export function StoreImage({ src, alt, className, fallback = null }: {
  src: string | null; alt: string; className: string; fallback?: ReactNode;
}) {
  const [failedSource, setFailedSource] = useState<string | null>(null);
  if (!src || failedSource === src) return fallback;
  return <img src={src} alt={alt} className={className} onError={() => setFailedSource(src)} />;
}

export function ProductImage({ src, name, className = '' }: { src: string | null; name: string; className?: string }) {
  const [failedSource, setFailedSource] = useState<string | null>(null);
  return src && failedSource !== src
    ? <img src={src} alt={name} className={className} loading="lazy" onError={() => setFailedSource(src)} />
    : <span className="customer-image-empty" role="img" aria-label={`Chưa có ảnh ${name}`}><Package size={34} /><span>Chưa có ảnh</span></span>;
}
