import { describe, expect, it, vi } from 'vitest';
import { createCustomerApi } from '../../src/features/customer/customer.api';
import { recordCustomerInteraction, placementInteractionSource } from '../../src/features/customer/customerInteractions';
import type { Placement } from '../../src/features/customer/customer.types';
import { STOREFRONT_PRODUCT, STOREFRONT_STORE } from '../storefront.fixtures';

const slug = STOREFRONT_STORE.storeSlug;
const productId = STOREFRONT_PRODUCT.productId;
const bundle: Placement = {
  type: 'BUNDLE', blockNo: 2, startPosition: 1, interactionKey: 'signed-bundle', products: [{ ...STOREFRONT_PRODUCT, availability: 'AVAILABLE' }],
};

describe('customer interaction source', () => {
  it('takes the signed context from the actual supported placement, even when a Product is reused', () => {
    expect(placementInteractionSource(slug, bundle, productId)).toEqual({
      storeSlug: slug, placementType: 'BUNDLE', interactionKey: 'signed-bundle', productId,
    });
    expect(placementInteractionSource(slug, { ...bundle, type: 'FBT', interactionKey: 'signed-fbt' }, productId)).toEqual({
      storeSlug: slug, placementType: 'FBT', interactionKey: 'signed-fbt', productId,
    });
  });

  it('omits Product identity for one group click and skips unsupported or absent contexts', () => {
    expect(placementInteractionSource(slug, bundle)).toEqual({ storeSlug: slug, placementType: 'BUNDLE', interactionKey: 'signed-bundle' });
    expect(placementInteractionSource(slug, bundle, productId + 1)).toBeUndefined();
    expect(placementInteractionSource(slug, undefined, productId)).toBeUndefined();
    expect(placementInteractionSource(slug, { ...bundle, interactionKey: undefined }, productId)).toBeUndefined();
    // @ts-expect-error Old responses can contain STOCK, outside the current storefront contract.
    expect(placementInteractionSource(slug, { ...bundle, type: 'STOCK' }, productId)).toBeUndefined();
    for (const type of ['EXPIRY', 'SEASONAL', 'PROMOTION'] as const) {
      expect(placementInteractionSource(slug, { ...bundle, type }, productId)).toBeUndefined();
    }
  });
});

describe('customer interaction transport', () => {
  it('delivers strict request bodies and reuses one identity on a transient failure', async () => {
    const request = vi.fn()
      .mockRejectedValueOnce(new Error('connection closed after sending'))
      .mockResolvedValue(new Response(null, { status: 204 }));
    const api = createCustomerApi(request, request);
    const click = { interactionId: '7ed9c708-1a6b-4734-ad45-51c51e69f064', eventType: 'CLICK' as const, interactionKey: 'signed-banner', productId };
    await api.recordInteraction(slug, click, false);
    expect(request).toHaveBeenCalledTimes(2);
    for (const [path, init] of request.mock.calls) {
      expect(path).toBe(`/api/storefront/${slug}/interactions`);
      expect(init).toMatchObject({ method: 'POST', headers: { 'Content-Type': 'application/json' }, keepalive: true });
      expect(JSON.parse(init.body)).toEqual(click);
    }
    request.mockClear();
    const groupAdd = { interactionId: 'f3f1668c-c5d5-48da-a37c-6967d10a9a1c', eventType: 'ADD_TO_CART_CLICK' as const, interactionKey: 'signed-bundle' };
    await api.recordInteraction(slug, groupAdd, true);
    expect(request).toHaveBeenCalledTimes(1);
    expect(JSON.parse(request.mock.calls[0][1].body)).toEqual(groupAdd);
  });

  it('drops an invalid or stale interaction without retrying', async () => {
    const request = vi.fn().mockResolvedValue(new Response(null, { status: 409 }));
    await createCustomerApi(request, request).recordInteraction(slug, {
      interactionId: '7ed9c708-1a6b-4734-ad45-51c51e69f064', eventType: 'CLICK', interactionKey: 'stale-context', productId,
    }, false);
    expect(request).toHaveBeenCalledTimes(1);
  });
});

describe('banner add intent', () => {
  it('records a signed Banner source on a subsequent add', async () => {
    const send = vi.spyOn((await import('../../src/features/customer/customer.api')).customerApi, 'recordInteraction').mockResolvedValue(undefined);
    const source = placementInteractionSource(slug, { ...bundle, type: 'BANNER', interactionKey: 'signed-banner' }, productId);
    recordCustomerInteraction(null, 'ADD_TO_CART_CLICK', source);
    await vi.waitFor(() => expect(send).toHaveBeenCalledOnce());
    expect(send.mock.calls[0][1]).toMatchObject({ eventType: 'ADD_TO_CART_CLICK', interactionKey: 'signed-banner', productId });
    send.mockRestore();
  });
});
