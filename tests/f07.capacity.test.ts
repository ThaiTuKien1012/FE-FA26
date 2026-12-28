import assert from 'node:assert/strict';
import test from 'node:test';
import { buildCapacityUpdate, CAPACITY_SECTIONS, capacityUsage, type CapacityDraft } from '../src/features/f07f08/f07.capacity';
import { ROLE_PERMISSIONS } from '../src/services/authService';
import { getScreenFromPathname } from '../src/utils/navigationRouter';

const limits = Object.fromEntries(CAPACITY_SECTIONS.map(([zone]) => [zone, { maxBlocks: '1', maxPlacements: '8' }])) as CapacityDraft['sections'];

test('capacity edit screen and link resolve for System Admin only', () => {
  const screen = getScreenFromPathname('/admin/layout-capacity-policy');
  assert.equal(screen, 'layout-capacity-policy');
  for (const [role, permission] of Object.entries(ROLE_PERMISSIONS)) {
    assert.equal(permission.allowedScreens.includes(screen!), role === 'System Admin');
  }
});

test('capacity policy saves all section limits with the loaded optimistic version', () => {
  const update = buildCapacityUpdate(7, { totalPlacements: '77', sections: limits });
  assert.equal(update.expectedVersion, 7);
  assert.equal(update.totalPlacements, 77);
  assert.equal(Object.keys(update.sections).length, 8);
  assert.deepEqual(update.sections.STOCK, { maxBlocks: 1, maxPlacements: 8 });
  assert.deepEqual(update.sections.EXPIRY, { maxBlocks: 1, maxPlacements: 8 });
  for (const value of ['0', '-1', '1.5', '1e3', '2147483648', '']) {
    assert.throws(() => buildCapacityUpdate(7, { totalPlacements: value, sections: limits }), /positive whole number/);
  }
  assert.equal(buildCapacityUpdate(7, { totalPlacements: '2147483647', sections: limits }).totalPlacements, 2147483647);
});

test('capacity usage counts each placement, and section block IDs independently', () => {
  const placements = [
    { zone: 'EXPIRY', blockNo: 1, productId: 9 },
    { zone: 'SEASONAL', blockNo: 1, productId: 9 },
    { zone: 'BUNDLE', blockNo: 1, productId: 9 },
    { zone: 'BUNDLE', blockNo: 1, productId: 10 },
    { zone: 'BUNDLE', blockNo: 2, productId: 9 },
  ];
  const usage = capacityUsage(placements);
  assert.equal(usage.totalPlacements, 5);
  assert.deepEqual(usage.sections.BUNDLE, { blocks: 2, placements: 3 });
  assert.deepEqual(usage.sections.SEASONAL, { blocks: 1, placements: 1 });
});
