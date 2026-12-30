import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { Wallet } from 'lucide-react';
import { DashboardMetricCard } from '../../src/features/f11/DashboardMetricCard';

it.each([
  ['ready', 0, '<strong>0</strong>'], ['ready', null, 'Unavailable'],
  ['ready', undefined, 'Unavailable'], ['partial', 12, 'Partial'],
  ['loading', undefined, 'Loading'], ['error', undefined, 'Unable to load'],
  ['empty', undefined, 'No data'], ['unavailable', undefined, 'Unavailable'],
  ['ready', '932.000.000.000', '932.000.000.000'],
] as const)('renders %s with %s', (status, value, expected) => {
  const props = Object.freeze({ status, value, title: 'Store revenue', variant: 'revenue' as const,
    icon: Wallet, scope: 'Selected dates', unit: 'VND' });
  const fetchSpy = vi.spyOn(globalThis, 'fetch');
  try {
    const html = renderToStaticMarkup(createElement(DashboardMetricCard, props));
    for (const text of [expected, 'Store revenue', '<svg', 'Selected dates']) expect(html).toContain(text);
    if (value != null) expect(html).toContain('VND');
    if (value == null) expect(html).not.toContain('<strong>0</strong>');
    expect(fetchSpy).not.toHaveBeenCalled();
  } finally { fetchSpy.mockRestore(); }
});

it('keeps the no-campaign scope distinct from unavailable metrics', () => {
  const html = renderToStaticMarkup(createElement(DashboardMetricCard, {
    title: 'Store Revenue', icon: Wallet, variant: 'revenue', status: 'empty',
    emptyLabel: '—', scope: 'No active campaign', unit: 'VND',
  }));
  expect(html).toContain('<strong>—</strong>');
  expect(html).toContain('No active campaign');
  expect(html).not.toMatch(/Unavailable|VND/);
});
