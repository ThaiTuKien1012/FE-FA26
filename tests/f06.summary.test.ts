import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { authService } from '../src/services/authService';
import { f06Api } from '../src/features/f06/f06.api';
import { skipReasonText } from '../src/features/f06/f06.presentation';
import type { RecRunSummary } from '../src/features/f06/f06.types';
import { F06RunSummary } from '../src/features/f06/components/F06RunSummary';
import { user } from './f05.fixtures';
import { runSummary } from './f06.fixtures';

const render = (summary: RecRunSummary | null, error = '', onGenerate?: () => void) => renderToStaticMarkup(createElement(F06RunSummary, { summary, error, onGenerate })).replace(/<!-- -->/g, '');
function respond(t: TestContext, body: unknown, status = 200) {
  t.mock.method(authService, 'getCurrentUser', () => ({ ...user, role: 'Merchandiser', storeId: 1 }));
  t.mock.method(authService, 'getToken', () => 'fixture-access');
  t.mock.method(authService, 'getSessionId', () => 'fixture-session');
  const paths: string[] = [];
  t.mock.method(authService, 'request', async (input: RequestInfo | URL) => { paths.push(String(input)); return Response.json(body, { status }); });
  return paths;
}

test('skip reasons are read again from the server, so they survive a reload', async t => {
  const paths = respond(t, runSummary());
  assert.deepEqual(await f06Api.summary(42), runSummary());
  assert.deepEqual(paths, ['/api/recommendations/summary?miningRunId=42']);
});
test('a summary of another analysis or with a broken shape is refused', async t => {
  respond(t, { ...runSummary(), miningRunId: 43 });
  await assert.rejects(f06Api.summary(42));
  t.mock.restoreAll();
  respond(t, { ...runSummary(), types: [{ type: 'BUNDLE' }] });
  await assert.rejects(f06Api.summary(42));
});
test('the skip table gives the number of groups first and the number of checks second', () => {
  const html = render(runSummary());
  assert.match(html, /Groups<\/th><th[^>]*>Checks<\/th>/);
  assert.match(html, /at least two products[^<]*<\/td><td[^>]*>3<\/td><td[^>]*>3<\/td>/);
  assert.match(html, /more often than expected by chance[^<]*<\/td><td[^>]*>2<\/td><td[^>]*>5<\/td>/);
});
test('every reason of the present rules has a plain sentence', () => {
  for (const reason of ['PATTERN_REQUIRES_AT_LEAST_TWO_PRODUCTS', 'BUNDLE_EXCEEDS_MAX_SIZE', 'TRANSACTION_EVIDENCE_UNAVAILABLE', 'SUPPORT_POLICY_NOT_MET', 'CONFIDENCE_POLICY_NOT_MET', 'LIFT_NOT_ABOVE_ONE', 'BANNER_BELOW_TOP_N'])
    assert.doesNotMatch(skipReasonText(reason), /_/);
  assert.equal(skipReasonText('SOMETHING_NEW'), 'Something new.');
});
test('skips that were never recorded read Not available, never zero', () => {
  const old = runSummary();
  old.lastGeneration = null;
  old.types = old.types.map(row => ({ ...row, created: null, reused: null, skippedGroups: null, skippedChecks: null, skipReasons: null }));
  const html = render(old);
  assert.match(html, /Not available/);
  assert.doesNotMatch(html, /Nothing was skipped/);
});
test('a failed read says so and does not block the page', () => {
  assert.match(render(null, 'Results of the last generation are not available right now.'), /not available right now/);
  assert.equal(render(null), '');
});
test('a rule or policy change offers a new generation; the same rules do not', () => {
  const changed: RecRunSummary = { ...runSummary(), generationState: 'RULES_CHANGED' };
  assert.match(render(changed, '', () => {}), /rules changed[\s\S]*Generate Again<\/button>/);
  const readOnly = render(changed);
  assert.match(readOnly, /rules changed/); assert.doesNotMatch(readOnly, /<button/);
  assert.doesNotMatch(render(runSummary(), '', () => {}), /Generate Again|rules changed/);
});
test('the statistics table keeps created and reused apart and shows a dash before the first review', () => {
  const html = render(runSummary());
  assert.match(html, /9 groups mined · 4 used/);
  const row = (title: string) => html.match(new RegExp(`<tr[^>]*><th[^>]*>${title}</th>(.*?)</tr>`))![1].replace(/<[^>]+>/g, '|').replace(/\|+/g, '|');
  assert.equal(row('Bundle'), '|4|0|5|2|1|1|66.67%|');
  assert.equal(row('Cross-sell'), '|3|1|2|0|0|4 (1 hidden)|-|');
  assert.equal(row('Banner'), '|9|0|0|0|2|7|0%|');
});
test('the panel is closed by default behind one line with created, waiting for review and approved', () => {
  const html = render(runSummary());
  assert.match(html, /<details(?![^>]*\bopen\b)[^>]*data-run-summary[^>]*><summary/);
  const line = html.match(/<summary[^>]*>([\s\S]*?)<\/summary>/)![1].replace(/<[^>]+>/g, ' ');
  assert.match(line, /16 created · 12 waiting for review · 2 approved/);
  const old = runSummary(); old.types = old.types.map(row => ({ ...row, created: null }));
  assert.match(render(old), /Created: Not available · 12 waiting for review · 2 approved/);
  // The call to generate again must not be hidden inside a closed panel.
  const changed = render({ ...runSummary(), generationState: 'RULES_CHANGED' }, '', () => {});
  assert.ok(changed.indexOf('Generate Again') > changed.lastIndexOf('</details>'));
});
