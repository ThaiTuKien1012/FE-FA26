import { describe, expect, it } from 'vitest';
import { validateProductImage } from '../../src/features/store/productImage';

const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
const decode = async () => ({ width: 4000, height: 4000 });
const jpeg = new Uint8Array([255, 216, 255, 224, 0, 16, 74, 70]);
describe('product image validation limits (same as the Backend: PNG/JPEG, 2 MiB, 4000 x 4000)', () => {
  it('accepts JPEG, exactly 2 MiB and exactly 4000 x 4000', async () => {
    await expect(validateProductImage(new File([jpeg], 'a.jpg', { type: 'image/jpeg' }), decode)).resolves.toBeUndefined();
    const exact = new Uint8Array(2 * 1024 * 1024); exact.set(png);
    await expect(validateProductImage(new File([exact], 'a.png', { type: 'image/png' }), decode)).resolves.toBeUndefined();
  });
  it('rejects SVG, GIF, WebP, empty files and a picture that cannot be decoded, each with a readable message', async () => {
    for (const type of ['image/svg+xml', 'image/gif', 'image/webp', '']) {
      await expect(validateProductImage(new File([png], 'a', { type }), decode)).rejects.toThrow('Choose a PNG or JPEG image.');
    }
    await expect(validateProductImage(new File([], 'empty.png', { type: 'image/png' }), decode)).rejects.toThrow('PNG or JPEG');
    await expect(validateProductImage(new File([png], 'a.png', { type: 'image/png' }), async () => { throw new Error('bad'); })).rejects.toThrow('could not be decoded');
    await expect(validateProductImage(new File([png], 'a.png', { type: 'image/png' }), async () => ({ width: 1, height: 4001 }))).rejects.toThrow('4000');
  });
  it('checks size before decoding (an oversize file is never decoded)', async () => {
    let decoded = false;
    await expect(validateProductImage(new File([new Uint8Array(2 * 1024 * 1024 + 1)], 'a.png', { type: 'image/png' }), async () => { decoded = true; return { width: 1, height: 1 }; })).rejects.toThrow('2 MiB');
    expect(decoded).toBe(false);
  });
});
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
