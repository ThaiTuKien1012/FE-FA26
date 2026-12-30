import { createElement, type ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { CurrentCampaignSummary } from '../../src/features/f11/CurrentCampaignSummary';

type Current = ComponentProps<typeof CurrentCampaignSummary>['current'];

function render(activatedAt: string | null | undefined, timeZone?: string, appliedLayout?: unknown) {
  const current = {
    campaign: { campaignId: 42, name: 'Weekend essentials', status: 'ACTIVE', activatedAt },
    layout: { settled: true }, appliedLayout, data: { timeZone }, analytics: { loading: false },
    metrics: { addToCartClicks: 1234, interactionCoverage: 'PARTIAL' },
  } as Current;
  return renderToStaticMarkup(createElement(CurrentCampaignSummary, { current, onOpen: () => {} }));
}

it('uses the analytics zone or the store fallback for midnight and year boundaries', () => {
  const instant = '2026-12-31T17:03:55Z';
  expect(render(instant)).toContain('01-01-2027 · 00:03');
  expect(render(instant, 'Invalid/Zone')).toContain('01-01-2027 · 00:03');
  expect(render(instant, 'UTC')).toContain('31-12-2026 · 17:03');
});

it.each([undefined, null, 'invalid', '2026-11-19', '2026-02-30T00:00:00Z', '2026-11-19T10:30:00'])(
  'rejects missing or invalid deployment time %s', value => {
    expect(render(value)).toContain('Deployed</dt><dd>Unavailable');
  });

it.each([undefined, { campaignId: 43, role: 'B' }, { campaignId: 42, role: 'X' }])(
  'does not infer missing or conflicting applied layouts', layout => {
    expect(render(null, undefined, layout)).toContain('Applied layout</dt><dd>Unavailable');
  });

it('keeps only three summary rows and formats partial clicks', () => {
  const html = render('2026-11-18T17:00:00Z', undefined, { campaignId: 42, role: 'B' });
  expect(html.match(/<dt>/g)).toHaveLength(3);
  expect(html).toContain('Layout B');
  expect(html).toContain('1.234<small>Partial</small>');
  expect(html).not.toMatch(/Revenue|Paid Orders/);
});
