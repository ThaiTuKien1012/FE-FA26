import { useTranslate } from '../../../i18n/LanguageProvider';
import type { PickupLocation } from '../customer.types';

export function PickupLocationView({ pickup }: { pickup?: PickupLocation }) {
  const t = useTranslate();
  if (!pickup) return null;
  return <section className="my-3 grid min-w-0 gap-1 wrap-anywhere">
    <h3 className="font-semibold">{t('order.collect')}</h3>
    <strong>{pickup.name}</strong>
    {pickup.address?.trim() && <p>{pickup.address}</p>}
    {pickup.address?.trim() && <a className="w-fit underline" target="_blank" rel="noreferrer"
      href={'https://www.google.com/maps/dir/?api=1&destination='+encodeURIComponent(pickup.address)}>{t('delivery.directions')}</a>}
    {pickup.phone?.trim() && <a className="w-fit underline" href={`tel:${pickup.phone.replace(/[^+0-9]/g, '')}`}>{pickup.phone}</a>}
  </section>;
}
