import type { CategoryShelf } from './customer.types';

export function shelfTitle({ type, name }: Pick<CategoryShelf, 'type' | 'name'>) {
  switch (type) {
    case 'CATEGORY': return name ?? '';
    case 'MORE_IN': return 'More in ' + name;
    case 'MORE_FROM_STORE': return 'More from this store';
    case 'CART': return "More like what's in your cart";
  }
}

export function shelfMode(loaded: boolean, active: boolean, placed: number) {
  if (!loaded) return 'standalone';
  if (placed) return 'placed';
  return active ? 'fallback' : 'standalone';
}
