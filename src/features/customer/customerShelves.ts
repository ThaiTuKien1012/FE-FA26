import { english, type Translate } from '../../i18n/translate';
import type { CategoryShelf, Suggestion } from './customer.types';

export function shelfTitle({ type, name }: Pick<CategoryShelf, 'type' | 'name'>, t: Translate = english) {
  switch (type) {
    case 'CATEGORY': return name ?? '';
    case 'MORE_IN': return t('row.moreIn', { name: name ?? '' });
    case 'MORE_FROM_STORE': return t('row.moreFromStore');
    case 'CART': return t('row.likeCart');
  }
}

/** Why a product is suggested. An answer without a type (an older server) keeps its own English sentence. */
export function suggestionReason(row: Omit<Suggestion, 'product' | 'level'>, t: Translate = english): string {
  const { reasonType, reasonName: name, reasonCategory: category, reasonCount: count } = row;
  if (reasonType === 'BOUGHT_BEFORE' && count) return t('reason.boughtBefore', { count });
  if (!name) return row.reason;
  switch (reasonType) {
    case 'BOUGHT_TOGETHER': return category ? t('reason.boughtTogetherCategory', { name, category }) : t('reason.boughtTogether', { name });
    case 'STORE_PICK': return category ? t('reason.storePickCategory', { name, category }) : t('reason.storePick', { name });
    case 'SAME_CATEGORY': return t('reason.sameCategory', { name });
    default: return row.reason;
  }
}

export function shelfMode(loaded: boolean, active: boolean, placed: number) {
  if (!loaded) return 'standalone';
  if (placed) return 'placed';
  return active ? 'fallback' : 'standalone';
}
