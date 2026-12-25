import { ArrowRight, PackageOpen } from 'lucide-react';
import type { AuthUser } from '../../../services/authService';
import type { Placement } from '../customer.types';
import { placementInteractionSource, recordCustomerInteraction, type OpenCustomerBundle, type OpenCustomerProduct } from '../customerInteractions';
import { customerBundleOffer, customerBundlePrice, formatCustomerMoney } from '../customerMoney';
import { CustomerOfferDetails } from './CustomerOfferDetails';
import { StoreImage } from './CustomerMedia';
import { comboTitle } from './CustomerPlacementModules';

export function CustomerRelatedCombos({ combos, storeSlug, user, onBundle, onProduct }: {
  combos: Placement[];
  storeSlug: string;
  user?: AuthUser | null;
  onBundle: OpenCustomerBundle;
  onProduct: OpenCustomerProduct;
}) {
  if (!combos.length) return null;
  return <section className="customer-product-related customer-related-combos" aria-labelledby="product-combos-title" data-module="BUNDLE">
    <div className="customer-product-related-heading">
      <span className="customer-product-category">SHOP TOGETHER</span>
      <h2 id="product-combos-title">More to enjoy together</h2>
      <p>Explore products paired with this item.</p>
    </div>
    <div className="customer-related-combo-grid">{combos.map(placement => {
      const products = placement.products;
      const title = comboTitle(products);
      return <article className="customer-related-combo" key={placement.blockNo}>
        <div className="customer-related-combo-media">
          {products.slice(0, 4).map(product => <button type="button" key={product.productId} className="customer-related-combo-product" onClick={() => {
            const source = placementInteractionSource(storeSlug, placement, product.productId);
            recordCustomerInteraction(user, 'CLICK', source);
            onProduct(product.productId, source);
          }} aria-label={`View ${product.name}`}>
            <StoreImage src={product.imageUrl} alt="" className="customer-related-combo-image" fallback={<PackageOpen size={30} aria-hidden="true" />} />
            <span>{product.name}</span>
          </button>)}
        </div>
        <div className="customer-related-combo-content">
          <h3>{title}</h3>
          <p>{products.length} items in this combo</p>
          <div className="customer-related-combo-total"><span>Combo total</span><strong>{formatCustomerMoney(customerBundlePrice(placement))}</strong></div>
          <CustomerOfferDetails offer={customerBundleOffer(placement)} />
          <button type="button" className="customer-related-combo-cta" onClick={() => {
            const source = placementInteractionSource(storeSlug, placement);
            recordCustomerInteraction(user, 'CLICK', source);
            onBundle(placement.blockNo, source);
          }} aria-label={`View combo: ${title}`}>View combo <ArrowRight size={20} aria-hidden="true" /></button>
        </div>
      </article>;
    })}</div>
  </section>;
}
