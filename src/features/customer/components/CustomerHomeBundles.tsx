import { useTranslate } from '../../../i18n/LanguageProvider';
import { useId, useState } from 'react';
import type { AuthUser } from '../../../services/authService';
import type { StoreData } from '../customerHomeModel';
import { isCombo } from '../customerRecommendationPlacements';
import type { InteractionSource } from '../customerInteractions';
import type { Placement } from '../customer.types';
import { useCustomerCart } from '../hooks/useCustomerCart';
import { containerClass } from './CustomerCommerce';
import { CustomerBundleResult, CustomerComboCard } from './CustomerPlacementModules';
import { ShowAllButton, useShowAll } from './CustomerShowAll';
import { COMBO_LIMIT } from '../customerHomeModel';

type BundleNavigation = {
  user: AuthUser | null | undefined;
  onLogin: () => void;
  onReload: () => void;
  onBundle: (slug: string, blockNo: number, source?: InteractionSource) => void;
  onProduct: (slug: string, productId: number, source?: InteractionSource) => void;
  loading: boolean;
  storeCart?: ReturnType<typeof useCustomerCart>;
};

export function homeBundlePlacements(home: StoreData['home']): Placement[] {
  return home?.fallbackType === null
    ? home.zones.flatMap(zone => zone.name === 'BUNDLE' ? zone.placements.filter(isCombo) : [])
    : [];
}

export function CustomerHomeBundles({ bundles, ...navigation }: BundleNavigation & { bundles: StoreData[] }) {
  return <div className="customer-combo-list customer-home-bundle-grid">
    {bundles.map(({ store, home }) => <StoreBundles key={store.storeSlug} {...navigation} store={store} placements={homeBundlePlacements(home)} />)}
  </div>;
}

/** The combos on the home of a Store, in the order of the layout: the first four, and all of them after "View all". */
export function CustomerHomeCombos({ store, home, ...navigation }: BundleNavigation & StoreData) {
  const t = useTranslate();
  const id = useId();
  const placements = homeBundlePlacements(home);
  const { shown, button } = useShowAll(placements.length, COMBO_LIMIT);
  if (!placements.length) return null;
  return <section id="fm-bundles" className="freshora-combos" aria-labelledby="fm-bundles-title" data-module="BUNDLE"><div className={`${containerClass} freshora-shell`}>
    <div className="freshora-section-heading"><h2 id="fm-bundles-title">{t('home.combos')}</h2><ShowAllButton button={button} title={t('home.combos')} controls={id} /></div>
    <div className="freshora-combo-content">
      <div id={id} className="customer-combo-list customer-home-bundle-grid">
        <StoreBundles {...navigation} store={store} placements={placements.slice(0, shown)} />
      </div>
    </div>
  </div></section>;
}

function StoreBundles({ store, placements, user, onLogin, onReload, onBundle, onProduct, loading, storeCart }: BundleNavigation & {
  store: StoreData['store'];
  placements: Placement[];
}) {
  const t = useTranslate();
  const slug = store.storeSlug;
  const ownCart = useCustomerCart(storeCart ? '' : slug, user);
  const cart = storeCart ?? ownCart;
  const [selected, setSelected] = useState<Placement | null>(null);
  const addBundle = (placement: Placement) => {
    if (!user) { onLogin(); return; }
    if (!placement.bundleKey) return;
    setSelected(placement);
    void cart.mutate({ kind: 'bundle', bundleKey: placement.bundleKey }).then(error => {
      if (error?.code === 'BUNDLE_UNAVAILABLE') onReload();
    });
  };
  // One controller per Store keeps all of its cards on the same cart version.
  const feedbackBlock = placements.some(placement => placement.blockNo === selected?.blockNo)
    ? selected?.blockNo
    : placements[0]?.blockNo;
  return <>{placements.map(placement => <CustomerComboCard key={placement.blockNo} storeSlug={slug}
    placement={placement} user={user} blocked={cart.blocked || loading} onAdd={addBundle}
    onOpen={(blockNo, source) => onBundle(slug, blockNo, source)} onProduct={(productId, source) => onProduct(slug, productId, source)}
    feedback={placement.blockNo === feedbackBlock && (cart.notice || (selected && cart.pending)) ? <div role="status" className="customer-reco-feedback">
      {cart.pending && !cart.notice ? <p>{t('combo.adding')}</p> : <>
        <p>{cart.notice && t(cart.notice)}</p>
        {cart.components && selected && <CustomerBundleResult components={cart.components} products={selected.products} />}
        {cart.signInRequired && <button type="button" onClick={onLogin}>{t('common.signIn')}</button>}
        {cart.needsReload && !cart.signInRequired && !cart.pending && <button type="button" onClick={() => void cart.load()}>{t('home.reloadCart')}</button>}
      </>}
    </div> : null} />)}</>;
}
