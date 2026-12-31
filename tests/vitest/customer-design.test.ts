import { expect, it } from 'vitest';
import { themeFor, compactRow, descriptionBlocks, progressStep } from '../../src/features/customer/customerDesign';

it.each([
  ['FOOD_BEVERAGE', '#e6f4d7', '#2f5d12', '5/4'],
  ['COSMETICS', '#f9e6ec', '#8a2f4f', '1/1'],
  ['FASHION', '#ebe7f5', '#4d3f86', '4/5'],
  ['ELECTRONICS', '#e2eef8', '#1d4f7c', '4/3'],
  ['HOUSEHOLD', '#f8ecd9', '#7a4b12', '1/1'],
  ['OTHER', '#e6f1ef', '#1f5c56', '1/1'],
  [undefined, '#e6f1ef', '#1f5c56', '1/1'],
] as const)('chooses the palette and picture for %s', (industry, tint, deep, ratio) => {
  expect(themeFor(industry)).toMatchObject({ tint, deep, ratio });
});
it.each([[1,true],[3,true],[4,false],[8,false]] as const)('row of %i', (count, compact) => {
  expect(compactRow(count)).toBe(compact);
});
it.each([['<img onerror=x>'], ['one line'], ['X'.repeat(2000)]])('keeps plain text', text => {
  expect(descriptionBlocks(text)).toEqual([{kind:'paragraph', text}]);
});
it('keeps paragraph breaks and bullet order', () => {
  expect(descriptionBlocks(' \n ')).toEqual([]);
  expect(descriptionBlocks('A\r\nB\n\nC\n- D\n- E')).toEqual([
    {kind:'paragraph', text:'A\nB'}, {kind:'paragraph', text:'C'}, {kind:'list', items:['D','E']},
  ]);
});
it.each(['CONFIRMED','PREPARING','READY','COMPLETED','CANCELLED','EXPIRED','PENDING_PAYMENT','UNKNOWN'])
('order state %s', status => {
  expect(progressStep(status)).toBe(['CONFIRMED','PREPARING','READY','COMPLETED'].indexOf(status));
});
