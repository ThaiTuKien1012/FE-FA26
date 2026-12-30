import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CustomerProductRow } from '../../src/features/customer/components/CustomerProductRow';

const render = (ids: number[]) => renderToStaticMarkup(createElement(CustomerProductRow, {
  title: 'Store picks', heading: createElement('h2', null, 'Store picks'), count: ids.length,
  children: ids.map(id => createElement('article', { key: id }, `Product ${id}`)),
}));
const shown = (markup: string) => [...markup.matchAll(/Product (\d+)/g)].map(match => Number(match[1]));

describe('home section row', () => {
  it('keeps every product in the order given, however many there are', () => {
    const ids = [9, 3, 7, 1, 8, 2, 6, 4, 5, 10];
    expect(shown(render(ids))).toEqual(ids);
  });
  it('marks a lone product so it is drawn as one wide card', () => {
    expect(render([11])).toContain('is-single');
    expect(render([11, 12])).not.toContain('is-single');
  });
});
