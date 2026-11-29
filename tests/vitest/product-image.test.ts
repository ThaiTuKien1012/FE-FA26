import { describe, expect, it } from 'vitest';
import { validateProductImage } from '../../src/features/store/productImage';

const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
const decode = async () => ({ width: 4000, height: 4000 });
describe('product image validation', () => {
  it('accepts PNG within the limits', async () => {
    await expect(validateProductImage(new File([png], 'a.png', { type: 'image/png' }), decode)).resolves.toBeUndefined();
  });
  it('rejects unsupported types, misleading signatures, oversize and large dimensions', async () => {
    await expect(validateProductImage(new File([png], 'a.gif', { type: 'image/gif' }), decode)).rejects.toThrow('PNG or JPEG');
    await expect(validateProductImage(new File([png], 'a.jpg', { type: 'image/jpeg' }), decode)).rejects.toThrow('PNG or JPEG');
    await expect(validateProductImage(new File([new Uint8Array(2 * 1024 * 1024 + 1)], 'a.png', { type: 'image/png' }), decode)).rejects.toThrow('2 MiB');
    await expect(validateProductImage(new File([png], 'a.png', { type: 'image/png' }), async () => ({ width: 4001, height: 1 }))).rejects.toThrow('4000');
  });
});

it('renders managed relative URLs unchanged for storefront and cart media', async () => {
  const React = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { ProductImage } = await import('../../src/features/customer/components/CustomerMedia');
  const path = '/api/public/products/1/images/example.png';
  const html = renderToStaticMarkup(React.createElement(ProductImage, { src: path, name: 'Product' }));
  expect(html).toContain('src="' + path + '"');
});
