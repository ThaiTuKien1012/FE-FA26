import { useTranslate } from '../../../i18n/LanguageProvider';
import { CustomerSurface } from './CustomerSurface';
import { ArrowLeft } from 'lucide-react';
import { ProfileView } from '../../auth/components/ProfileView';
import type { AuthUser } from '../../../services/authService';
import { isStoreSlug } from '../customer.api';
import { useCustomerCart } from '../hooks/useCustomerCart';
import { containerClass } from './CustomerCommerce';
import { CustomerHeader } from './CustomerHeader';
import type { CustomerNavigation } from '../customerNavigation';

type Props = CustomerNavigation & { user: AuthUser; storeSlug: string | null; onLogoutAll: () => void };

/** A customer's Profile, under the customer header. Staff keep the staff shell. */
export function CustomerProfileView({ storeSlug, onLogoutAll, ...navigation }: Props) {
  const t = useTranslate();
  const store = isStoreSlug(storeSlug) ? storeSlug : null;
  const cart = useCustomerCart(store ?? '', navigation.user);
  return <CustomerSurface industry={cart.cart?.store.industry} className="customer-profile min-h-dvh bg-white">
    <CustomerHeader {...navigation} storeSlug={store} cartCount={store ? cart.count : null} openCart={() => navigation.onCartForStore?.(store)} />
    <main className={`${containerClass} py-6`}>
      <button type="button" className="mb-4 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-[#06494D] hover:underline" onClick={() => navigation.onStore(store)}>
        <ArrowLeft size={16} aria-hidden="true" />{t('common.continueShopping')}
      </button>
      <ProfileView currentUser={navigation.user} onLogout={navigation.onLogout!} onLogoutAll={onLogoutAll} />
    </main>
  </CustomerSurface>;
}
