import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { messages } from '../src/i18n/messages';
import { translators } from '../src/i18n/translate';
import { batchExpiryLabel } from '../src/features/store/f02.tables';

// Check screens and shared copy where mixed-language text has appeared.
const VIETNAMESE = /[àáâãăđèéêìíòóôõơùúưỳý\u1ea0-\u1ef9]/iu;
const visibleSource = (path: string) => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

const englishSurfaces = [
  ['Sign-in page', 'src/features/auth/components/LoginView.tsx'],
  ['Restricted access page', 'src/features/auth/components/AccessRestrictedView.tsx'],
  ['Screen titles', 'src/services/authService.ts'],
  ['Default error feedback', 'src/services/errorHandler.ts'],
  ['Inventory Batches', 'src/features/store/components/StoreBatchesView.tsx'],
  ['Assigned season products', 'src/features/f03/components/Seasons.tsx'],
  ['Recommendations', 'src/features/merchandiser/components/MerchandiserRecommendationsView.tsx'],
  ['Recommendation review', 'src/features/merchandiser/components/ReviewApproveGroupView.tsx'],
  ['Campaign draft', 'src/features/merchandiser/components/CampaignDraftPublishView.tsx'],
  ['Utility Profile', 'src/features/merchandiser/components/UtilityProfileView.tsx'],
  ['Store dashboard', 'src/features/f11/F11Dashboard.tsx'],
] as const;

for (const [screen, path] of englishSurfaces) {
  test(`${screen} contains no Vietnamese text (the screen is English)`, () => {
    const match = visibleSource(path).match(new RegExp('.{0,30}' + VIETNAMESE.source + '.{0,30}', 'iu'));
    assert.ok(!match, `Vietnamese text left in ${path}: ${match?.[0]}`);
  });
}

test('the inactive-Store notice is in the same language as the sign-in page', () => {
  for (const key of ['auth.storeInactive', 'login.store'] as const) {
    assert.match(translators.en(key), /^Your store is inactive\./);
    assert.match(translators.vi(key), /^Cửa hàng của bạn đang tạm ngừng\./);
  }
  assert.match(Object.values(messages).map(([en]) => en).join('\n'), /^Sign in to your account/m);
});

test('batch expiry labels use the screen\'s own words', () => {
  assert.equal(batchExpiryLabel({ effectiveStatus: 'EXPIRED', daysToExpiry: -1 }), 'Expired');
  assert.equal(batchExpiryLabel({ effectiveStatus: 'ACTIVE', daysToExpiry: 0 }), 'Expiring soon');
  assert.equal(batchExpiryLabel({ effectiveStatus: 'ACTIVE', daysToExpiry: 30 }), null);
});
