import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { F08ReportDetails } from '../src/features/f07f08/components/F08ReportDetails';
import { comparisonLabel, formatPriorityCoverage, simulationUnavailableReason } from '../src/features/f07f08/f08.simulation';
import type { CampaignReport, CampaignStatus, LayoutStatus } from '../src/features/f07f08/f07f08.api';

const state = {
  campaign: { status: 'DRAFT' as CampaignStatus },
  a: { status: 'READY' as LayoutStatus, valid: true },
  b: { status: 'READY' as LayoutStatus, valid: true },
  merchant: true, busy: false, dirty: false
};

test('a saved, valid READY A/B pair can be simulated by a Merchandiser in DRAFT', () => {
  assert.equal(simulationUnavailableReason(state), null);
});

for (const status of ['PUBLISHED', 'ACTIVE', 'ENDED'] as const) {
  test(status + ' campaigns cannot be simulated even when both layouts are READY and valid', () => {
    const reason = simulationUnavailableReason({ ...state, campaign: { status } });
    assert.ok(reason);
    assert.match(reason, status === 'PUBLISHED' ? /Withdraw it to draft/ : /new draft campaign/);
  });
}

test('withdrawal to DRAFT enables simulation again without changing the saved layouts', () => {
  assert.notEqual(simulationUnavailableReason({ ...state, campaign: { status: 'PUBLISHED' } }), null);
  assert.equal(simulationUnavailableReason({ ...state, campaign: { status: 'DRAFT' } }), null);
});

test('Store Admin read access does not authorize simulation', () => {
  assert.match(simulationUnavailableReason({ ...state, merchant: false })!, /Only a Merchandiser/);
});

test('unsaved changes, in-progress actions and unready or invalid layouts block simulation', () => {
  assert.match(simulationUnavailableReason({ ...state, dirty: true })!, /Save or discard/);
  assert.match(simulationUnavailableReason({ ...state, busy: true })!, /current action/);
  for (const role of ['a', 'b'] as const) {
    assert.equal(simulationUnavailableReason({ ...state, [role]: { ...state[role], status: 'DRAFT' } }),
      `Mark Layout ${role.toUpperCase()} ready before comparing.`);
    assert.equal(simulationUnavailableReason({ ...state, [role]: { ...state[role], valid: false } }),
      `Resolve the issues in Layout ${role.toUpperCase()} before comparing.`);
  }
});

test('unavailable priorityCoverage renders as "Unavailable", never 0', () => {
  assert.equal(formatPriorityCoverage(null), 'Unavailable');
  assert.equal(formatPriorityCoverage(undefined), 'Unavailable');
  assert.equal(formatPriorityCoverage(0), '0%');
  assert.equal(formatPriorityCoverage(0.5), '50%');
});

test('offline V2–V4 reports use equal-size comparison and show actual counts when B is larger', () => {
  for (const version of [2, 3, 4]) {
    assert.match(comparisonLabel({ algorithmVersion: 'OFFLINE_REPLAY_V' + version, assumptions: {} }), /Equal-size/);
  }
  assert.match(comparisonLabel({ algorithmVersion: 'OFFLINE_REPLAY_V1', assumptions: {} }), /measured in full/);
  assert.match(comparisonLabel({ algorithmVersion: 'OFFLINE_REPLAY_V4',
    assumptions: { nExceedsBaseline: true, baselineProductsCompared: 3, comparedProductCountN: 5 } }), /A: 3 products, B: 5 products/);
});

test('BB-001: zero denominator has no coverage even when the numerator rate is zero', () => {
  assert.equal(formatPriorityCoverage(null, 0), 'N/A');
  assert.equal(formatPriorityCoverage(0, 0), 'N/A');
  assert.equal(formatPriorityCoverage(0, 4), '0%');
  assert.equal(formatPriorityCoverage(0.25, 4), '25%');
});

const reportIdentity = {
  campaignId: 1, snapshotId: 2, miningRunId: null, createdBy: 1,
  rangeStart: '2026-11-01', rangeEnd: '2026-11-30', sourceNamespace: 'TEST',
  datasetHash: 'fixture', evaluationCount: 2, simulated: true, createdAt: '2026-12-01T00:00:00Z',
};

test('BB-002: report shows snapshot utility separately from captured utility', () => {
  const metric = { numerator: 1, denominator: 2, rate: 0.5 };
  const report: CampaignReport = {
    ...reportIdentity, reportId: 1, algorithmVersion: 'OFFLINE_REPLAY_V4', assumptions: {}, layouts: [{
      layoutId: 7, layoutVersion: 1, role: 'A', hitRate: metric, bundleConversion: metric, capturedUtility: metric,
      priorityCoverage: 0.25, priorityCoverageDenominator: 4,
    }],
  };
  const props = { report, snapshotUtility: { A: 840, B: 500 } };
  const html = renderToStaticMarkup(createElement(F08ReportDetails, props));
  assert.match(html, /<dt>Weighted utility \(snapshot\)<\/dt><dd>840<\/dd>/);
  assert.match(html, /<dt>Captured utility<\/dt><dd>50%<\/dd>/);
  const unavailable = renderToStaticMarkup(createElement(F08ReportDetails, { report }));
  assert.match(unavailable, /<dt>Weighted utility \(snapshot\)<\/dt><dd>N\/A<\/dd>/);
});

test('Phase 3 replay shows saved unequal counts and frozen HUIM utility on Layout B alone', () => {
  const metric = { numerator: 1, denominator: 2, rate: 0.5 };
  const report: CampaignReport = {
    ...reportIdentity, reportId: 5, algorithmVersion: 'OFFLINE_REPLAY_V5',
    assumptions: { layoutAPlacementCount: 6, layoutADistinctProductCount: 4, layoutBPlacementCount: 3,
      layoutBDistinctProductCount: 2, weightedUtilityScore: 120, evaluatedHuimProductCount: 1,
      weightedUtilityExplanation: 'Weighted utility is calculated from distinct HUIM products covered by the frozen Utility Snapshot.' },
    layouts: (['A', 'B'] as const).map((role, index) => ({ layoutId: index + 1, layoutVersion: 1, role, hitRate: metric,
      bundleConversion: metric, capturedUtility: metric, priorityCoverage: null, priorityCoverageDenominator: null })),
  };

  assert.match(comparisonLabel(report), /A: 4 products, B: 2 products/);
  const html = renderToStaticMarkup(createElement(F08ReportDetails, {
    report, snapshotUtility: { A: 888, B: 999 },
  }));
  assert.match(html, /<dt>Placements<\/dt><dd>6<\/dd><dt>Distinct products<\/dt><dd>4<\/dd>/);
  assert.match(html, /<dt>Placements<\/dt><dd>3<\/dd><dt>Distinct products<\/dt><dd>2<\/dd>/);
  assert.match(html, /<dt>Weighted utility \(HUIM\)<\/dt><dd>120<\/dd>/);
  assert.match(html, /<dt>Evaluated HUIM products<\/dt><dd>1<\/dd>/);
  assert.match(html, /<dt>Captured base utility rate<\/dt><dd>50%<\/dd>/i);
  assert.doesNotMatch(html, /<dd>(888|999)<\/dd>/);
  assert.equal((html.match(/<dt>Weighted utility/g) ?? []).length, 1);
});

test('Phase 3 distinguishes a recorded zero HUIM score from unavailable report metadata', () => {
  const metric = { numerator: 0, denominator: 2, rate: 0 };
  const report: CampaignReport = {
    ...reportIdentity, reportId: 6, algorithmVersion: 'OFFLINE_REPLAY_V5',
    assumptions: { weightedUtilityScore: 0, evaluatedHuimProductCount: 0,
      weightedUtilityExplanation: 'No HUIM products are evaluated.' },
    layouts: [{ layoutId: 2, layoutVersion: 1, role: 'B', hitRate: metric,
      bundleConversion: metric, capturedUtility: metric, priorityCoverage: null, priorityCoverageDenominator: null }],
  };

  const html = renderToStaticMarkup(createElement(F08ReportDetails, { report }));
  assert.match(html, /<dt>Weighted utility \(HUIM\)<\/dt><dd>0<\/dd>/);
  assert.match(html, /No HUIM products are evaluated\./);
  const unavailable = renderToStaticMarkup(createElement(F08ReportDetails, { report: { ...report, assumptions: {} } }));
  assert.match(unavailable, /<dt>Weighted utility \(HUIM\)<\/dt><dd>N\/A<\/dd>/);
});
