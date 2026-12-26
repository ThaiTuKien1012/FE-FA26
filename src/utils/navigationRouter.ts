import { ActiveNavScreen } from '../types/mining';
import { BANK_TRANSFER_ENABLED } from '../config/features';

export const SCREEN_TO_PATH: Partial<Record<ActiveNavScreen, string>> = {
  'login': '/login',
  'forgot-password': '/forgot-password',
  'register': '/register',
  'activate': '/activate',
  'admin-stores': '/admin/stores',
  'my-store': '/store/profile',
  'profile': '/profile',
  'f05-mining': '/mining',
  'f06-recommendations': '/recommendations',
  'f11-dashboard': '/store/dashboard',
  'store-orders': '/store/orders',
  ...(BANK_TRANSFER_ENABLED ? { 'payment-operations': '/payments/operations' } : {}),
  'f07-f08-workspace': '/layouts-campaigns',
  'customer-storefront': '/storefront',
  'customer-home': '/customer-home',
  'customer-cart': '/cart',
  'customer-orders': '/orders',
  'customer-product': '/product',

  // Merchandiser Screens
  'merchandiser-recommendations': '/merchandiser/recommendations',
  'merchandiser-approve': '/merchandiser/approve',
  'merchandiser-campaign-draft': '/merchandiser/campaign-draft',
  'merchandiser-campaign-status': '/merchandiser/campaign-status',
  'merchandiser-utility-profile': '/merchandiser/utility-profile',
  'merchandiser-refine-criteria': '/merchandiser/refine-criteria',
  'merchandiser-ab-simulation': '/merchandiser/ab-simulation',
  'merchandiser-compare-simulation': '/merchandiser/compare-simulation',
  'merchandiser-keep-layout-a': '/merchandiser/keep-layout-a',
  'f03-utility': '/f03/utility',
  'f03-configuration': '/f03/configuration',
  'f03-seasons': '/f03/seasons',
  'f03-product-scores': '/f03/product-weights',
  'f03-preview': '/f03/preview',
  'f03-snapshots': '/f03/snapshots',
  'f03-snapshot-detail': '/f03/snapshot/detail',
  'f03-snapshot-matrix': '/f03/snapshot/matrix',

  // Store Admin Screens
  'store-inventory': '/store/inventory',
  'store-edit-product': '/store/edit-product',
  'store-categories': '/store/categories',
  'store-batches': '/store/batches',
  'f04-import-transactions': '/store/transactions/import',
  'f04-import-history': '/store/transactions/history',
  'f04-transactions': '/store/transactions',

  // System Admin Screens
  'overview': '/admin/overview',
  'admin-run-mining': '/admin/mining/run',
  'admin-mining-history': '/admin/mining/history',
  'lambda-policy': '/admin/lambda-policy',
  'layout-capacity-policy': '/admin/layout-capacity-policy',
  'setup': '/admin/setup',
  'results': '/admin/results',
  'failure': '/admin/failure',
  'benchmark': '/admin/benchmark',
  'users': '/admin/users',
  'api-connections': '/admin/api-connections'
};

// Reverse map for quick lookup
const PATH_TO_SCREEN: Record<string, ActiveNavScreen> = Object.entries(SCREEN_TO_PATH).reduce(
  (acc, [screen, path]) => {
    acc[path.toLowerCase()] = screen as ActiveNavScreen;
    // Also support trailing slashes or hyphenated direct paths
    acc[path.toLowerCase() + '/'] = screen as ActiveNavScreen;
    acc['/' + screen.toLowerCase()] = screen as ActiveNavScreen;
    acc['/' + screen.toLowerCase() + '/'] = screen as ActiveNavScreen;
    return acc;
  },
  {} as Record<string, ActiveNavScreen>
);

// Legacy F03 links remain valid; the singular action now opens the snapshot tab.
// Existing bookmarks open the API-backed F07 workspace.
for (const path of ['/store/layout', '/store/layout/', '/store-layout', '/store-layout/', '/promotion-offers', '/promotion-offers/']) PATH_TO_SCREEN[path] = 'f07-f08-workspace';
PATH_TO_SCREEN['/f03/snapshot'] = 'f03-snapshots';
PATH_TO_SCREEN['/f03/snapshot/'] = 'f03-snapshots';
PATH_TO_SCREEN['/f03-snapshot'] = 'f03-snapshots';
export function isRetiredF03Path(pathname: string): boolean {
  return /^\/f03[/-](?:expiry-window|product-scores)\/?$/i.test(pathname.trim());
}

/**
 * Returns the URL path for a given screen ID
 */
export function getPathForScreen(screen: ActiveNavScreen): string {
  return SCREEN_TO_PATH[screen] || `/${screen}`;
}

/**
 * Parses current window pathname and returns the matching screen ID
 */
export function getScreenFromPathname(pathname: string): ActiveNavScreen | null {
  const normalized = pathname.trim().toLowerCase();
  if (/^\/product\/[^/]+\/?$/.test(normalized)) return 'customer-product';
  if (normalized === '' || normalized === '/' || isRetiredF03Path(normalized)) {
    return null;
  }
  return PATH_TO_SCREEN[normalized] || null;
}

/**
 * Synchronize browser URL bar using HTML5 History API without page reload
 */
export function syncBrowserUrl(screen: ActiveNavScreen, replace = false) {
  if (typeof window === 'undefined') return;
  if (screen === 'customer-product' && getCustomerProductId(window.location.pathname)) return;
  const targetPath = getPathForScreen(screen);
  const currentPath = window.location.pathname;

  if (currentPath !== targetPath) {
    if (replace) {
      window.history.replaceState({ screen }, '', targetPath);
    } else {
      window.history.pushState({ screen }, '', targetPath);
    }
  }
}

export function getCustomerProductId(pathname: string): string | null {
  const match = /^\/product\/([^/]+)\/?$/.exec(pathname);
  if (!match) return null;
  try { return decodeURIComponent(match[1]); } catch { return null; }
}

/**
 * Old Merchandiser screens that no longer exist as a separate page. Their URL and screen id still resolve (bookmarks,
 * links inside older views), but for the staff roles that can use F06 they lead to the working Recommendations screen
 * instead of the "Permission Required" page the legacy screen used to show.
 */
const LEGACY_SCREEN_REDIRECTS: Partial<Record<ActiveNavScreen, ActiveNavScreen>> = {
  'merchandiser-recommendations': 'f06-recommendations',
};
const LEGACY_REDIRECT_ROLES: readonly string[] = ['Merchandiser', 'Store Admin'];

export function resolveLegacyScreen(screen: ActiveNavScreen, role: string | null | undefined): ActiveNavScreen {
  const target = LEGACY_SCREEN_REDIRECTS[screen];
  return target && role && LEGACY_REDIRECT_ROLES.includes(role) ? target : screen;
}

// Legacy bookmarks open the shared Snapshots screen; Preview is now optional there.
PATH_TO_SCREEN['/f03/preview'] = 'f03-snapshots';
PATH_TO_SCREEN['/f03/preview/'] = 'f03-snapshots';
