import { ArrowRight, PackageOpen } from 'lucide-react';
import type { StoreData } from '../customerHomeModel';
import { formatCustomerMoney } from '../customerMoney';
import { StoreImage } from './CustomerMedia';
import { storeCombos } from '../customerRecommendationPlacements';

export function homeBundlePlacements(home: StoreData['home']) {
  return home?.fallbackType === null ? storeCombos(home) : [];
}

export function CustomerHomeBundles({ bundles, onBundle, onProduct }: {
  bundles: StoreData[];
  onBundle: (slug: string, blockNo: number) => void;
  onProduct: (slug: string, productId: number) => void;
}) {
  return <div className="customer-home-bundle-grid">{bundles.flatMap(({ store, home }) =>
    homeBundlePlacements(home).map(placement => {
      const products = placement.products;
      const available = products.filter(product => product.availability === 'AVAILABLE').length;
      const total = products.reduce((sum, product) => sum + product.sellingPrice, 0);
      return <article key={`${store.storeSlug}/${placement.blockNo}`} className="customer-home-bundle-card" data-store={store.storeSlug} data-placement={placement.blockNo}>
        <div className="customer-home-bundle-media">
          <span className="customer-home-bundle-badge">Combo pick</span>
          {products.slice(0, 4).map(product => <button key={product.productId} aria-label={`View ${product.name}`} onClick={() => onProduct(store.storeSlug, product.productId)} className="customer-home-bundle-image">
            <span className="customer-home-bundle-photo"><StoreImage src={product.imageUrl} alt="" className="size-full object-contain" fallback={<PackageOpen size={30} aria-hidden="true" />} /></span>
            <span className="customer-home-bundle-product-name">{product.name}</span>
          </button>)}
        </div>
        <div className="customer-home-bundle-body">
          <span className="customer-home-bundle-kicker">FROM {store.name}</span>
          <h3>{products.slice(0, 2).map(product => product.name).join(' + ') || 'Store bundle'}{products.length > 2 ? ` + ${products.length - 2} more` : ''}</h3>
          <p>{products.length} items in this combo</p>
          <div className="customer-home-bundle-summary"><span>Combined price<strong>{formatCustomerMoney(total)}</strong></span><span>{available < products.length ? `${available} of ${products.length} available` : 'All items available'}</span></div>
          <button className="customer-home-bundle-cta" aria-label={`View combo: ${products.slice(0, 2).map(product => product.name).join(' and ')}`} onClick={() => onBundle(store.storeSlug, placement.blockNo)}>View combo <ArrowRight size={18} aria-hidden="true" /></button>
        </div>
      </article>;
    }))}</div>;
}
