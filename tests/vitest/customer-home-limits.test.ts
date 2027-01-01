import { describe, expect, it } from 'vitest';
import { COMBO_LIMIT, pageItems, SECTION_LIMIT } from '../../src/features/customer/customerHomeModel';

describe('limits and page numbers', () => {
  it('has the limits of the PO', () => expect([SECTION_LIMIT, COMBO_LIMIT]).toEqual([8, 4]));

  it.each([
    [1, 1, '1'], [2, 2, '1 2'], [4, 7, '1 2 3 4 5 6 7'],
    [1, 130, '1 2 3 … 130'], [3, 130, '1 2 3 4 … 130'], [4, 130, '1 2 3 4 5 … 130'], [5, 130, '1 … 4 5 6 … 130'],
    [65, 130, '1 … 64 65 66 … 130'], [126, 130, '1 … 125 126 127 … 130'], [127, 130, '1 … 126 127 128 129 130'],
    [130, 130, '1 … 128 129 130'],
  ])('page %i of %i: %s', (page, total, expected) => {
    expect(pageItems(page, total).map(item => item === null ? '…' : item).join(' ')).toBe(expected);
  });

  it('always holds the first, the current and the last page once, at most seven places', () => {
    for (let total = 1; total <= 40; total++) for (let page = 1; page <= total; page++) {
      const numbers = pageItems(page, total).filter(item => item !== null);
      expect(numbers).toEqual([...new Set(numbers)].sort((x, y) => x - y));
      expect(numbers).toEqual(expect.arrayContaining([1, page, total]));
      expect(pageItems(page, total).length).toBeLessThanOrEqual(7);
    }
  });
});
