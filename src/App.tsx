import { views } from './features/customer/viewHistory';
import { isStoreSlug } from './features/customer/customer.api';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { lazy, Suspense, useState, useEffect, useLayoutEffect, useRef } from 'react';
import { Layers } from 'lucide-react';
import { ActiveNavScreen } from './types/mining';
import { getCustomerProductId, getPathForScreen, getScreenFromPathname, isRetiredF03Path, resolveLegacyScreen, syncBrowserUrl } from './utils/navigationRouter';
import { AppLayout } from './components/layout/AppLayout';
import { UsersRolesView } from './features/users/components/UsersRolesView';
import { ApiConnectionsView } from './features/integrations/components/ApiConnectionsView';
import { ProductInventoryView } from './features/store/components/ProductInventoryView';
import { EditProductView } from './features/store/components/EditProductView';
import { StoreCategoriesView } from './features/store/components/StoreCategoriesView';
import { StoreBatchesView } from './features/store/components/StoreBatchesView';
import type { InteractionSource } from './features/customer/customerInteractions';
import { CustomerProductDetailView } from './features/customer/components/CustomerProductDetailView';
import { CustomerOrdersView } from './features/customer/components/CustomerOrdersView';
import { CustomerCartView } from './features/customer/components/CustomerCartView';
import { LoginView } from './features/auth/components/LoginView';
import { ForgotPasswordView } from './features/auth/components/ForgotPasswordView';
import { RegisterView } from './features/auth/components/RegisterView';
import { ActivateView } from './features/auth/components/ActivateView';
import { ProfileView } from './features/auth/components/ProfileView';
import { CustomerHomeView } from './features/customer/components/CustomerHomeView';
import { CustomerStoreDirectoryView } from './features/customer/components/CustomerStoreDirectoryView';
import { CustomerProfileView } from './features/customer/components/CustomerProfileView';
import { CustomerComboDetailView } from './features/customer/components/CustomerComboDetailView';
import { customerCartPath, customerComboPath, customerHomePath, customerLoginPath, customerLoginTarget, customerOrderId, customerOrdersLoginPath, customerOrdersPath, customerPath, isStoreDirectory } from './features/customer/customerRoutes';
import { MerchandiserRecommendationsView } from './features/merchandiser/components/MerchandiserRecommendationsView';
import { ReviewApproveGroupView } from './features/merchandiser/components/ReviewApproveGroupView';
import { PublishedCampaignStatusView } from './features/merchandiser/components/PublishedCampaignStatusView';
import { CampaignDraftPublishView } from './features/merchandiser/components/CampaignDraftPublishView';
import { UtilityProfileView } from './features/merchandiser/components/UtilityProfileView';
import { RefineCriteriaView } from './features/merchandiser/components/RefineCriteriaView';
import { ABSimulationSetupView } from './features/merchandiser/components/ABSimulationSetupView';
import { CompareABSimulationView } from './features/merchandiser/components/CompareABSimulationView';
import { KeepLayoutAReviewView } from './features/merchandiser/components/KeepLayoutAReviewView';
import { AccessRestrictedView } from './features/auth/components/AccessRestrictedView';
import { F03WorkspaceView } from './features/f03/components/F03WorkspaceView';
import { ImportTransactionsView } from './features/f04/components/ImportTransactionsView';
import { ImportHistoryView } from './features/f04/components/ImportHistoryView';
import { SalesTransactionsView } from './features/f04/components/SalesTransactionsView';
import { isSystemMiningScreen, resolveSystemScreen, systemMiningView, systemScreenUrl } from './features/f05/f05.navigation';
import { F05WorkspaceView } from './features/f05/components/F05WorkspaceView';
import { F06WorkspaceView } from './features/f06/components/F06WorkspaceView';
import { recommendationReturnPath } from './features/f06/f06.navigation';
import { StoreOrdersView } from './features/f12/StoreOrdersView';
import { PaymentOperationsView } from './features/f12/PaymentOperationsView';
import { F11Dashboard } from './features/f11/F11Dashboard';
import { F07F08WorkspaceView } from './features/f07f08/components/F07F08WorkspaceView';
import { LayoutCapacityPolicyView } from './features/f07f08/components/LayoutCapacityPolicyView';
import { authService, AuthUser, ROLE_PERMISSIONS } from './services/authService';
import { logoutToStorefront } from './features/auth/logoutToStorefront';
import { ProductItem } from './types/storeInventory';
import { PageLanguage } from './i18n/LanguageProvider';

const hasStorefrontBundle = (search: string) => {
  const value = new URLSearchParams(search).get('bundle');
  return value !== null && /^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value));
};

const publicScreens: ActiveNavScreen[] = ['login', 'register', 'activate', 'forgot-password', 'customer-home', 'customer-storefront', 'customer-product', 'customer-cart', 'customer-orders'];

const StoreManagementView = lazy(() => import('./features/storeManagement/StoreManagementView')
  .then(module => ({ default: module.StoreManagementView })));

export default function App() {
  // Reopen staff targets of a notification even when only their query (or the same order's status) changed.
  // The customer orders page reads this mark itself, so that its list stays.
  const [inboxEntry, setInboxEntry] = useState(() => window.history.state?.fromNotification ?? '');
  const [registeredEmail, setRegisteredEmail] = useState('');
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(() => authService.getCurrentUser());
  const recommendationReturn=useRef(recommendationReturnPath(window.location.search));
  const [customerResume] = useState(() => currentUser?.role === 'End-Customer'
    ? customerLoginTarget(window.location.pathname, window.location.search) : null);
  const [currentScreen, setCurrentScreen] = useState<ActiveNavScreen>(() => {
    if (customerResume) return customerResume.bundleNo ? 'customer-storefront' : customerResume.orders ? 'customer-orders' : customerResume.cart ? 'customer-cart' : customerResume.productId ? 'customer-product' : 'customer-home';
    const screenFromUrl = typeof window !== 'undefined' ? getScreenFromPathname(window.location.pathname) : null;
    if (screenFromUrl === 'login' && authService.getCurrentUser()) {
      const user=authService.getCurrentUser()!;
      if(recommendationReturnPath(window.location.search)&&(user.role==='Merchandiser'||user.role==='Store Admin'))return 'f06-recommendations';
      return user.defaultScreen;
    }
    if (screenFromUrl) {
      if (screenFromUrl === 'customer-storefront' && (!isStoreSlug(new URLSearchParams(window.location.search).get('store')) || !hasStorefrontBundle(window.location.search))) return 'customer-home';
      return screenFromUrl;
    }
    const user = authService.getCurrentUser();
    // Guests can browse the customer home before signing in.
    return user ? user.defaultScreen : 'customer-home';
  });

  const [storeProducts, setStoreProducts] = useState<ProductItem[]>([]);
  const [customerStoreSlug, setCustomerStoreSlug] = useState<string | null>(() =>
    currentScreen === 'profile' && currentUser?.role === 'End-Customer'
      ? window.history.state?.customerStoreSlug ?? null
      : customerResume?.slug ?? new URLSearchParams(window.location.search).get('store'));
  const [customerProductId, setCustomerProductId] = useState<string | null>(() => customerResume?.productId ?? getCustomerProductId(window.location.pathname));
  const [customerInteractionSource, setCustomerInteractionSource] = useState<InteractionSource>();
  const [customerBundleNo, setCustomerBundleNo] = useState<number | null>(() => customerResume?.bundleNo ?? (Number(new URLSearchParams(window.location.search).get('bundle')) || null));
  const [editingProductId, setEditingProductId] = useState(() => new URLSearchParams(window.location.search).get('productId') ?? '');
  const isMiningScreen = isSystemMiningScreen(currentScreen);
  const needsAdminSession=isMiningScreen||currentScreen.startsWith('f03-')||['users','lambda-policy','layout-capacity-policy','api-connections'].includes(currentScreen);
  const scrollPositions = useRef<Partial<Record<ActiveNavScreen, number>>>({});
  const previousScreen = useRef(currentScreen);

  useLayoutEffect(() => {
    const from = previousScreen.current;
    if (from !== currentScreen && currentScreen !== 'customer-home' && (currentScreen !== 'login' || from === 'customer-home')) {
      authService.dismissSuccessNotice();
    }
    previousScreen.current = currentScreen;
  }, [currentScreen]);

  const authScreen = ['login', 'register', 'forgot-password', 'activate'].includes(currentScreen)
    ? currentScreen : !currentUser && !publicScreens.includes(currentScreen) ? 'login' : null;
  useEffect(() => {
    if (currentScreen !== 'customer-product' && !authScreen) views.leaveProduct();
  }, [currentScreen, authScreen]);
  useEffect(() => authService.subscribe(() => setCurrentUser(authService.getCurrentUser())), []);

  // Synchronize browser URL bar on load and handle back/forward browser buttons
  useEffect(() => {
    const returnTo=currentScreen==='f06-recommendations'&&window.location.pathname===getPathForScreen('login')?recommendationReturnPath(window.location.search):null;
    if (customerResume) window.history.replaceState({ screen: currentScreen }, '', customerResume.bundleNo ? customerComboPath(customerResume.slug!, customerResume.bundleNo) : customerResume.orders ? customerOrdersPath(customerResume.slug, customerResume.orderId) : customerResume.cart ? customerCartPath(customerResume.slug) : customerResume.productId ? customerPath(customerResume.slug, customerResume.productId) : customerHomePath(customerResume.slug));
    else if (currentScreen === 'customer-home' && window.location.pathname === '/storefront') window.history.replaceState({ screen: currentScreen }, '', customerHomePath(new URLSearchParams(window.location.search).get('store')));
    else if (currentScreen === 'customer-home' && window.location.pathname === '/customer-home' && window.location.search) window.history.replaceState({ screen: currentScreen }, '', customerHomePath(new URLSearchParams(window.location.search).get('store')));
    else if(returnTo){window.history.replaceState({screen:'f06-recommendations'},'',returnTo);window.dispatchEvent(new Event('popstate'));}
    else syncBrowserUrl(currentScreen, true);

    const handlePopState = () => {
      setInboxEntry(window.history.state?.fromNotification ?? '');
      setCustomerInteractionSource(undefined);
      const path = window.location.pathname;
      if (isRetiredF03Path(path)) {
        const fallback = authService.getCurrentUser()?.defaultScreen ?? 'customer-home';
        syncBrowserUrl(fallback, true);
        setCurrentScreen(fallback);
        return;
      }
      const routeScreen = getScreenFromPathname(path);
      const screenFromUrl = routeScreen === 'customer-storefront' && (!isStoreSlug(new URLSearchParams(window.location.search).get('store')) || !hasStorefrontBundle(window.location.search)) ? 'customer-home' : routeScreen;
      if (screenFromUrl) {
        if (routeScreen === 'customer-storefront' && screenFromUrl === 'customer-home') window.history.replaceState({ screen: screenFromUrl }, '', customerHomePath(new URLSearchParams(window.location.search).get('store')));
        setCustomerProductId(getCustomerProductId(window.location.pathname));
        setCustomerStoreSlug(screenFromUrl === 'profile' ? window.history.state?.customerStoreSlug ?? null : new URLSearchParams(window.location.search).get('store'));
        setCustomerBundleNo(Number(new URLSearchParams(window.location.search).get('bundle')) || null);
        if (screenFromUrl === 'store-edit-product') setEditingProductId(new URLSearchParams(window.location.search).get('productId') ?? '');
        setCurrentScreen(screenFromUrl);
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);


  // Cover direct URLs, navigation and history after logout without rendering F05 for guests.
  useEffect(() => {
    if (!currentUser && !publicScreens.includes(currentScreen)) {
      const returnTo=currentScreen==='f06-recommendations'&&window.location.pathname===getPathForScreen('f06-recommendations')?window.location.pathname+window.location.search:null;
      if(returnTo)recommendationReturn.current=returnTo;
      syncBrowserUrl('login', true);
      if(returnTo)window.history.replaceState({screen:'login'},'',getPathForScreen('login')+'?'+new URLSearchParams({returnTo}));
      setCurrentScreen('login');
    }
  }, [currentScreen, currentUser, needsAdminSession]);

  useEffect(() => {
    if (currentUser?.role!=='System Admin') return;
    const target=resolveSystemScreen(currentScreen,window.location.search);
    const managed=isSystemMiningScreen(currentScreen)||['api-connections','f03-configuration','lambda-policy','users'].includes(currentScreen);
    if (!managed) return;
    const url=systemScreenUrl(target,window.location.search);
    if (window.location.pathname+window.location.search!==url) {
      window.history.replaceState({screen:target},'',url);
      setCurrentScreen(target);
      window.dispatchEvent(new Event('popstate'));
    }
  },[currentUser?.role,currentScreen]);

  // A legacy screen (old bookmark, or a link inside an older view) leads Merchandisers and Store Admins to the working
  // screen. A layout effect runs before paint, so the "Permission Required" page never shows.
  useLayoutEffect(() => {
    if (!currentUser) return;
    const target = resolveLegacyScreen(currentScreen, currentUser.role);
    if (target === currentScreen) return;
    window.history.replaceState({ screen: target }, '', getPathForScreen(target));
    setCurrentScreen(target);
  }, [currentScreen, currentUser]);

  const handleNavigate = (screen: ActiveNavScreen) => {
    setCustomerInteractionSource(undefined);
    if (screen === 'profile' && currentScreen === 'profile') return;
    if (screen === 'customer-storefront') {
      openCustomerStore(customerStoreSlug);
      return;
    }
    scrollPositions.current[currentScreen] = window.scrollY;
    if (screen === 'profile' && currentUser) {
      window.history.pushState({ screen, ...(currentUser.role === 'End-Customer' ? { customerStoreSlug } : {}) }, '', getPathForScreen(screen));
      setCurrentScreen(screen);
    } else if (screen === 'admin-stores') {
      window.history.pushState({ screen }, '', getPathForScreen(screen));
      setCurrentScreen(screen);
      window.dispatchEvent(new Event('popstate'));
    } else if (currentUser?.role==='System Admin') {
      const target=resolveSystemScreen(screen);
      const search = currentScreen === 'admin-stores' ? '' : window.location.search;
      window.history.pushState({screen:target},'',systemScreenUrl(target,search));
      setCurrentScreen(target);
      window.dispatchEvent(new Event('popstate'));
    } else {
      syncBrowserUrl(screen);
      setCurrentScreen(screen);
    }
    requestAnimationFrame(() => {
      window.scrollTo({ top: scrollPositions.current[screen] ?? 0, behavior: 'auto' });
    });
  };

  const handleEditProduct = (id: number) => {
    setEditingProductId(String(id));
    const params = new URLSearchParams({ productId: String(id) });
    window.history.pushState({ screen: 'store-edit-product' }, '', getPathForScreen('store-edit-product') + '?' + params);
    setCurrentScreen('store-edit-product');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openCustomerStore = (slug: string | null, id: string | null = null, source?: InteractionSource) => {
    setCustomerInteractionSource(source);
    const screen = id ? 'customer-product' : 'customer-home';
    const url = id ? customerPath(slug, id) : customerHomePath(slug);
    if (window.location.pathname + window.location.search !== url) window.history.pushState({ screen }, '', url);
    setCustomerStoreSlug(slug);
    setCustomerProductId(id);
    setCustomerBundleNo(null);
    setCurrentScreen(screen);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const selectCustomerHomeStore = (slug: string) => {
    const url = customerHomePath(slug);
    if (window.location.pathname + window.location.search !== url) window.history.pushState({ screen: 'customer-home' }, '', url);
    setCustomerStoreSlug(slug);
  };

  const openCustomerBundle = (slug: string, blockNo: number, source?: InteractionSource) => {
    setCustomerInteractionSource(source);
    const url = '/storefront?' + new URLSearchParams({ store: slug, bundle: String(blockNo) });
    window.history.pushState({ screen: 'customer-storefront' }, '', url);
    setCustomerStoreSlug(slug);
    setCustomerProductId(null);
    setCustomerBundleNo(blockNo);
    setCurrentScreen('customer-storefront');
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handleCustomerLogin = () => {
    const slug = customerStoreSlug;
    const id = currentScreen === 'customer-product' ? customerProductId : null;
    const url = currentScreen === 'customer-orders'
      ? customerOrdersLoginPath(slug, customerOrderId(new URLSearchParams(window.location.search).get('order')))
      : customerLoginPath(slug, id, currentScreen === 'customer-cart', currentScreen === 'customer-home', currentScreen === 'customer-storefront' ? customerBundleNo : null);
    window.history.pushState({ screen: 'login' }, '', url);
    setCurrentScreen('login');
  };

  const openCustomerCart = (slug: string | null) => {
    setCustomerInteractionSource(undefined);
    window.history.pushState({ screen: 'customer-cart' }, '', customerCartPath(slug));
    setCustomerStoreSlug(slug);
    setCustomerProductId(null);
    setCurrentScreen('customer-cart');
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handleLoginSuccess = (user: AuthUser, destinationScreen: ActiveNavScreen) => {
    // A delayed Login callback must not navigate after the user has signed out.
    if (authService.getCurrentUser()?.id !== user.id) return;
    // The session boundary remounts App when login changes the session. Its new
    // instance consumes the URL destination before an old login callback fires.
    if (currentScreen === 'login' && window.location.pathname !== '/login') return;
    setCurrentUser(user);
    const destination = customerLoginTarget(window.location.pathname, window.location.search);
    if (destination && user.role === 'End-Customer') {
      if (destination.orders) {
        window.history.replaceState({ screen: 'customer-orders' }, '', customerOrdersPath(destination.slug, destination.orderId));
        setCustomerStoreSlug(destination.slug);
        setCurrentScreen('customer-orders');
      }
      else if (destination.bundleNo) openCustomerBundle(destination.slug!, destination.bundleNo);
      else if (destination.cart) openCustomerCart(destination.slug);
      else if (destination.home || destination.productId) openCustomerStore(destination.slug, destination.productId);
      else openCustomerStore(destination.slug);
      return;
    }
    const returnTo=recommendationReturnPath(window.location.search)??recommendationReturn.current;
    if(returnTo&&(user.role==='Merchandiser'||user.role==='Store Admin')){
      // SessionBoundary may already have restored this route in the new App instance.
      if(window.location.pathname===getPathForScreen('login'))window.history.replaceState({screen:'f06-recommendations'},'',returnTo);
      setCurrentScreen('f06-recommendations');return;
    }
    syncBrowserUrl(destinationScreen);
    setCurrentScreen(destinationScreen);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const logoutToDestination = (all: boolean) => {
    setCustomerInteractionSource(undefined);
    setCustomerStoreSlug(null);
    setCustomerProductId(null);
    setCustomerBundleNo(null);
    setCurrentScreen('customer-home');
    void logoutToStorefront(all);
    setCurrentUser(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const handleLogout = () => logoutToDestination(false);
  const handleLogoutAll = () => logoutToDestination(true);

  const handleSwitchRole = (roleKey: 'store-admin' | 'system-admin' | 'merchandiser' | 'customer') => {
    const roles: Record<typeof roleKey, AuthUser['role']> = {
      'store-admin': 'Store Admin',
      'system-admin': 'System Admin',
      'merchandiser': 'Merchandiser',
      'customer': 'End-Customer'
    };
    const dest = ROLE_PERMISSIONS[roles[roleKey]].defaultScreen;
    syncBrowserUrl(dest);
    setCurrentScreen(dest);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const loginSearch = authScreen && currentScreen === 'login'
    ? window.location.search : authScreen ? window.history.state?.customerLoginSearch ?? '' : '';
  const authReturn = customerLoginTarget('/login', loginSearch);

  const customerNavigation = {
    user: currentUser, onHome: () => openCustomerStore(null), onLogin: handleCustomerLogin,
    // `null` means "all Stores", which is the customer home.
    onStore: (slug: string | null) => openCustomerStore(slug),
    onRegister: () => { syncBrowserUrl('register'); setCurrentScreen('register'); },
    onCart: () => openCustomerCart(currentScreen === 'customer-home' ? null : customerStoreSlug),
    onCartForStore: openCustomerCart,
    onProfile: () => handleNavigate('profile'), onLogout: handleLogout,
  };

  const renderProduct = (slug: string | null, id: string | null) => <CustomerProductDetailView
    key={`${slug}/${id}`} {...customerNavigation} storeSlug={slug} productId={id} interactionSource={customerInteractionSource}
    onProduct={(nextId, source) => openCustomerStore(slug, String(nextId), source)}
    onBundle={(blockNo, source) => slug && openCustomerBundle(slug, blockNo, source)}
    onBack={() => openCustomerStore(slug)} />;

  // Staff pages are always English. This wraps every page the same way, so a change of language never remounts one.
  const customerPage = (content: React.ReactNode) => <PageLanguage customer>{content}</PageLanguage>;

  if (authScreen || (currentScreen === 'customer-home' || currentScreen === 'customer-product') && (!currentUser || currentUser.role === 'End-Customer')) {
    const slug = authReturn?.slug ?? customerStoreSlug;
    const productId = authScreen ? authReturn?.productId : currentScreen === 'customer-product' ? customerProductId : null;
    const closeAuth = () => {
      const bundleNo = authReturn?.bundleNo;
      const screen = bundleNo ? 'customer-storefront' : productId ? 'customer-product' : 'customer-home';
      window.history.replaceState({ screen }, '', bundleNo ? customerComboPath(slug!, bundleNo) : customerPath(slug, productId));
      if (bundleNo) setCustomerBundleNo(bundleNo);
      setCustomerStoreSlug(slug);
      setCustomerProductId(productId ?? null);
      setCurrentScreen(screen);
    };
    const navigateAuth = (screen: 'login' | 'register' | 'forgot-password' | 'activate') => {
      const path = getPathForScreen(screen);
      window.history.pushState({ screen, customerLoginSearch: loginSearch }, '', screen === 'login' ? path + loginSearch : path);
      setCurrentScreen(screen);
    };
    const signIn = () => navigateAuth('login');
    return <PageLanguage customer={!currentUser || currentUser.role === 'End-Customer'} title={productId ? 'title.app' : 'title.customer'}>
      {productId ? renderProduct(slug, productId) : isStoreDirectory(slug) ? <CustomerStoreDirectoryView {...customerNavigation} /> : <CustomerHomeView {...customerNavigation} initialStoreSlug={slug} onSelectStore={selectCustomerHomeStore}
        onProduct={(store, id, source) => openCustomerStore(store, String(id), source)} onBundle={openCustomerBundle} onCartForStore={openCustomerCart} />}
      {authScreen === 'login' && <LoginView registeredEmail={registeredEmail} onLoginSuccess={handleLoginSuccess} onNavigateHome={closeAuth}
        onNavigateRegister={() => navigateAuth('register')} onNavigateForgotPassword={() => navigateAuth('forgot-password')}
        onNavigateActivate={() => navigateAuth('activate')} />}
      {authScreen === 'register' && <RegisterView onNavigateHome={closeAuth} onNavigateLogin={signIn}
        onRegistrationComplete={email => { setRegisteredEmail(email); signIn(); }} />}
      {authScreen === 'forgot-password' && <ForgotPasswordView onNavigateHome={closeAuth} onNavigateLogin={signIn} />}
      {authScreen === 'activate' && <ActivateView onNavigateHome={closeAuth} onNavigateLogin={signIn} />}
    </PageLanguage>;
  }

  if (publicScreens.includes(currentScreen) && (!currentUser || currentUser.role === 'End-Customer')) {
    if (currentScreen === 'customer-orders') {
      return customerPage(<CustomerOrdersView key={customerStoreSlug} {...customerNavigation} storeSlug={customerStoreSlug}
        resumedOrderId={window.location.pathname === '/login' ? customerResume?.orderId : null} />);
    }
    if (currentScreen === 'customer-cart') {
      return customerPage(<CustomerCartView key={customerStoreSlug} {...customerNavigation} storeSlug={customerStoreSlug}
        onProduct={(id, source) => openCustomerStore(customerStoreSlug, String(id), source)} />);
    }
    // A Store address without a valid combo number is sent to the customer home before it gets here.
    if (currentScreen === 'customer-storefront' && customerStoreSlug && customerBundleNo) {
      return customerPage(<CustomerComboDetailView key={`${customerStoreSlug}/${customerBundleNo}`} {...customerNavigation} storeSlug={customerStoreSlug} blockNo={customerBundleNo} interactionSource={customerInteractionSource}
        onBundle={(blockNo, source) => openCustomerBundle(customerStoreSlug, blockNo, source)}
        onProduct={(id, source) => openCustomerStore(customerStoreSlug, String(id), source)} />);
    }
  }

  if (currentScreen === 'profile' && currentUser?.role === 'End-Customer') {
    return customerPage(<CustomerProfileView key={currentUser.id} {...customerNavigation} user={currentUser} storeSlug={customerStoreSlug} onLogoutAll={handleLogoutAll} />);
  }

  // 3. For administrative roles (Store Admin, System Admin, Merchandiser), render within AppLayout
  return (
    <PageLanguage customer={false}><AppLayout
      currentScreen={currentScreen}
      onNavigate={handleNavigate}
      currentUser={currentUser}
      onLogout={handleLogout}
      onSwitchRole={handleSwitchRole}
    >
      {/* RBAC Access Guard: If current screen is not allowed for user role */}
      {currentUser && !authService.isScreenAllowed(currentUser, currentScreen) ? (
        <AccessRestrictedView
          attemptedScreen={currentScreen}
          currentUser={currentUser}
          onNavigate={handleNavigate}
          onSwitchRole={handleSwitchRole}
        />
      ) : (
        <>
          {/* Merchandiser: Single Recommendations Dashboard Screen */}
          {currentScreen === 'merchandiser-recommendations' && (
            <MerchandiserRecommendationsView
              currentScreen={currentScreen}
              onNavigate={handleNavigate}
            />
          )}

          {/* Merchandiser: Review & Approve Product Group */}
          {currentScreen === 'merchandiser-approve' && (
            <ReviewApproveGroupView onNavigate={handleNavigate} />
          )}

          {/* Merchandiser: Campaign Draft & Publish */}
          {currentScreen === 'merchandiser-campaign-draft' && (
            <CampaignDraftPublishView onNavigate={handleNavigate} />
          )}

          {/* Merchandiser: Published / Waiting Campaign Status */}
          {currentScreen === 'merchandiser-campaign-status' && (
            <PublishedCampaignStatusView onNavigate={handleNavigate} />
          )}

          {/* Merchandiser: Utility Profile & Priority Weights */}
          {currentScreen === 'merchandiser-utility-profile' && (
            <UtilityProfileView onNavigate={handleNavigate} />
          )}

          {/* Merchandiser: Rework / Refine Criteria */}
          {currentScreen === 'merchandiser-refine-criteria' && (
            <RefineCriteriaView onNavigate={handleNavigate} />
          )}

          {/* Merchandiser: A/B Simulation Setup */}
          {currentScreen === 'merchandiser-ab-simulation' && (
            <ABSimulationSetupView onNavigate={handleNavigate} />
          )}

          {/* Merchandiser: Compare A/B Simulation */}
          {currentScreen === 'merchandiser-compare-simulation' && (
            <CompareABSimulationView onNavigate={handleNavigate} />
          )}

          {/* Merchandiser: Keep Layout A Review */}
          {currentScreen === 'merchandiser-keep-layout-a' && (
            <KeepLayoutAReviewView onNavigate={handleNavigate} />
          )}

          {currentScreen.startsWith('f03-') && <F03WorkspaceView currentUser={currentUser} section={currentScreen} />}

          {isMiningScreen && currentUser && <F05WorkspaceView key={currentUser.id} currentUser={currentUser} initialView={systemMiningView(currentScreen)} />}
          {currentScreen === 'f06-recommendations' && <F06WorkspaceView />}
          {currentScreen === 'store-orders' && currentUser && <StoreOrdersView key={currentUser.id + inboxEntry} role={currentUser.role} />}
          {currentScreen === 'payment-operations' && (currentUser?.role === 'Store Admin' || currentUser?.role === 'System Admin')
            && <PaymentOperationsView key={`${currentUser.id}:${currentUser.role}:${inboxEntry}`} scope={currentUser.role === 'Store Admin' ? 'store' : 'system'} />}
          {currentScreen === 'f11-dashboard' && <F11Dashboard key={`${currentUser?.id}:${currentUser?.storeId}:${inboxEntry}`} />}
          {currentScreen === 'f07-f08-workspace' &&
            <F07F08WorkspaceView key={`${currentUser?.id}:${currentUser?.storeId}`} />}
          {currentScreen==='lambda-policy' && currentUser?.role==='System Admin' && <F03WorkspaceView currentUser={currentUser} section="f03-configuration" />}
          {currentScreen === 'layout-capacity-policy' && currentUser?.role === 'System Admin' && <LayoutCapacityPolicyView key={currentUser.id} />}

          {/* F02: Store Admin - Product & Inventory */}
          {currentScreen === 'store-inventory' && (
            <ProductInventoryView onOpenProduct={handleEditProduct} />
          )}

          {/* F02: Store Admin - Edit Product Page */}
          {currentScreen === 'store-edit-product' && (
            <EditProductView
              productId={editingProductId}
              onNavigate={handleNavigate}
              products={storeProducts}
              onProductUpdated={(updatedProd) => {
                setStoreProducts((prev) => prev.map((p) => p.id === updatedProd.id ? updatedProd : p));
              }}
              onProductDeleted={(prodId) => {
                setStoreProducts((prev) => prev.filter((p) => p.id !== prodId));
              }}
            />
          )}

          {/* F02: Store Admin - Categories */}
          {currentScreen === 'store-categories' && <StoreCategoriesView onNavigate={handleNavigate} />}

          {/* F02: Store Admin - Inventory Batches */}
          {currentScreen === 'store-batches' && <StoreBatchesView onNavigate={handleNavigate} />}

          {currentScreen === 'f04-import-transactions' && currentUser?.role === 'Store Admin' && (
            <ImportTransactionsView />
          )}
          {currentScreen === 'f04-import-history' && (currentUser?.role === 'Store Admin' || currentUser?.role === 'Merchandiser') && (
            <ImportHistoryView />
          )}
          {currentScreen === 'f04-transactions' && (currentUser?.role === 'Store Admin' || currentUser?.role === 'Merchandiser') && (
            <SalesTransactionsView />
          )}

          {currentScreen === 'admin-stores' && currentUser?.role === 'System Admin' && (
            <Suspense fallback={<p role="status">Loading Stores…</p>}><StoreManagementView mode="system" /></Suspense>
          )}
          {currentScreen === 'my-store' && (currentUser?.role === 'Store Admin' || currentUser?.role === 'Merchandiser') && (
            <Suspense fallback={<p role="status">Loading My Store…</p>}>
              <StoreManagementView key={currentUser.id} mode={currentUser.role === 'Store Admin' ? 'manage' : 'read'} />
            </Suspense>
          )}

          {/* System Admin: Users & Roles */}
          {currentScreen === 'users' && (
            <UsersRolesView />
          )}

          {/* System Admin: API Connections */}
          {currentScreen === 'api-connections' && currentUser?.role!=='System Admin' && (
            <ApiConnectionsView />
          )}

          {/* Account Profile & Security Settings */}
          {currentScreen === 'profile' && currentUser && (
            <ProfileView
              key={currentUser.id}
              currentUser={currentUser}
              onLogout={handleLogout}
              onLogoutAll={handleLogoutAll}
            />
          )}
        </>
      )}
    </AppLayout></PageLanguage>
  );
}
