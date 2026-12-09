import assert from 'node:assert/strict';
import test from 'node:test';
import { campaignValidationMessage } from '../src/features/f07f08/f08.validation';

const conflict = (message: string, code?: string) => Object.assign(new Error(message), { status: 409, code });
const placements = [
  {zone: 'BUNDLE', blockNo: 1}, {zone: 'BUNDLE', blockNo: 1},
  {zone: 'BUNDLE', blockNo: 2}, {zone: 'PROMOTION', blockNo: 1},
];

test('keeps the empty cohort error and provides evaluation guidance', () => {
  const detail = 'No eligible sales baskets exist in the requested evaluation range.';
  assert.match(campaignValidationMessage(conflict(detail, 'SIMULATION_UNAVAILABLE_NO_EVALUATION_DATA'))!, /No eligible sales baskets.*evaluation period/);
});

test('keeps capacity errors and reports counts for the saved layout', () => {
  const detail = 'Layout A validation failed: Layout exceeds configured total placement capacity 3; BUNDLE exceeds configured blocks capacity 1; BUNDLE exceeds configured placements capacity 2';
  const result = campaignValidationMessage(conflict(detail), placements)!;
  assert.ok(result.startsWith(detail));
  assert.match(result, /Total placements: 4 used \/ 3 allowed/);
  assert.match(result, /Bundle blocks: 2 used \/ 1 allowed/);
  assert.match(result, /Bundle placements: 3 used \/ 2 allowed/);
  assert.match(result, /remove or rearrange/i);
});

test('shows verified limits without usage when the validated rows are unavailable', () => {
  const detail = 'PROMOTION exceeds configured placements capacity 3';
  const result = campaignValidationMessage(conflict(detail))!;
  assert.ok(result.startsWith(detail));
  assert.doesNotMatch(result, /used/);
});

test('leaves genuine stale version and unrelated conflicts to existing handling', () => {
  assert.equal(campaignValidationMessage(conflict('Stale campaign version.')), null);
  assert.equal(campaignValidationMessage(conflict('Something else', 'PROMOTION_VALIDATION_FAILED')), null);
  assert.equal(campaignValidationMessage(new Error('Layout exceeds configured total placement capacity 3')), null);
});
