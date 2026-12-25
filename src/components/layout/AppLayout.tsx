import { BANK_TRANSFER_ENABLED } from '../../config/features';
import React, { useEffect, useState } from 'react';
import {
  Package, BarChart3, SlidersHorizontal, LogOut, ShoppingBag, Users, Zap,
  Layers, Store, LayoutGrid, LayoutDashboard, LayoutTemplate, Settings, Upload, History, ReceiptText, Tag, Menu, X,
  type LucideIcon
} from 'lucide-react';
import { ActiveNavScreen } from '../../types/mining';
import { SYSTEM_MINING_NAV } from '../../features/f05/f05.navigation';
import { AuthUser } from '../../services/authService';
import { AppWordmark } from '../common/AppLogo';
import { AvatarDropdown } from '../common/AvatarDropdown';
import { AccountAvatar } from '../common/AccountAvatar';

interface AppLayoutProps {
  currentScreen: ActiveNavScreen;
  onNavigate: (screen: ActiveNavScreen, runId?: string) => void;
  activeRunId?: string;
  currentUser?: AuthUser | null;
  onLogout?: () => void;
  onSwitchRole?: (roleKey: 'store-admin' | 'system-admin' | 'merchandiser' | 'customer') => void;
  children: React.ReactNode;
}

function SidebarSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section aria-label={title}>
      <div className="mb-2 rounded-md border-0 bg-[#EDF5F0] px-3 py-2">
        <h3 className="text-[10px] font-bold uppercase tracking-[0.12em] leading-4 text-[#1E3A2F]">{title}</h3>
      </div>
      <ul className="space-y-1" role="list">{children}</ul>
    </section>
  );
}

interface SidebarItemProps {
  screen: ActiveNavScreen;
  label: string;
  icon: LucideIcon;
  active: boolean;
  onNavigate: (screen: ActiveNavScreen) => void;
}

function SidebarItem({ screen, label, icon: Icon, active, onNavigate }: SidebarItemProps) {
  return (
    <li>
      <button
        type="button"
        onClick={() => onNavigate(screen)}
        aria-current={active ? 'page' : undefined}
        className={`w-full min-w-0 h-11 flex items-center px-3.5 text-sm rounded-xl border-0 transition-all text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E3A2F] ${active
          ? 'bg-[#356B54] text-white font-medium shadow-[0_1px_3px_rgba(41,37,36,0.08)] hover:bg-[#2D604A]'
          : 'bg-transparent text-[#57534E] hover:bg-[#F3F7F4] hover:text-[#1E3A2F]'}`}
      >
        <Icon aria-hidden="true" className={`w-4 h-4 mr-3 shrink-0 ${active ? 'text-white' : 'text-[#7A827D]'}`} />
        <span className="min-w-0">{label}</span>
      </button>
    </li>
  );
}

export const AppLayout: React.FC<AppLayoutProps> = ({
  currentScreen,
  onNavigate,
  currentUser,
  onLogout,
  onSwitchRole,
  children
}) => {
  const role = currentUser?.role || 'Store Admin';
  const isSystemAdmin = role === 'System Admin';
  const isStoreAdmin = role === 'Store Admin';
  const isMerchandiser = role === 'Merchandiser';
  const isCustomer = role === 'End-Customer';
  const compactPlanner = currentScreen === 'profile' || !isSystemAdmin && (currentScreen.startsWith('f03-') || currentScreen === 'f07-f08-workspace' || currentScreen === 'promotion-offers' || currentScreen === 'f11-dashboard' || currentScreen === 'store-orders' || currentScreen === 'payment-operations' || currentScreen === 'f05-mining' && (isStoreAdmin || isMerchandiser));
  const [plannerNavOpen, setPlannerNavOpen] = useState(false);
  useEffect(() => { setPlannerNavOpen(false); }, [currentScreen]);

  // Dynamic time-based greeting (Chào đúng giờ)
  const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour >= 5 && hour < 12) return 'Good Morning';
    if (hour >= 12 && hour < 18) return 'Good Afternoon';
    return 'Good Evening';
  };

  // Full name & First name (Đúng tên người dùng)
  const fullName = currentUser?.name || (isStoreAdmin ? 'Lan Nguyen' : isSystemAdmin ? 'Kenji Takahashi' : isMerchandiser ? 'Minh Tran' : 'Quynh Le');

  // Specific role title (Đúng role)
  const displayRole = currentUser?.department || (
    isStoreAdmin 
      ? 'Store Operations Manager' 
      : isSystemAdmin 
        ? 'System Administrator' 
        : isMerchandiser 
          ? 'Senior Merchandiser' 
          : 'Customer'
  );

  return (
    <div className="min-h-screen w-full bg-[#FAF8F5] text-[#191C1B] flex flex-col md:flex-row font-sans selection:bg-[#1E3A2F] selection:text-white antialiased">
      {/* Structural Sidebar - Sticky top-0 and full viewport height */}
      <aside className={isSystemAdmin || compactPlanner?"w-full md:w-[260px] h-auto max-h-[38dvh] md:max-h-none md:h-screen bg-[#FAF8F5] border-r border-[#E7E2D8] flex flex-col justify-between shrink-0 relative md:sticky top-0 z-30 shadow-[1px_0_4px_rgba(41,37,36,0.02)]":"w-full md:w-[260px] h-screen bg-[#FAF8F5] border-r border-[#E7E2D8] flex flex-col justify-between shrink-0 sticky top-0 z-30 shadow-[1px_0_4px_rgba(41,37,36,0.02)]"} data-purpose="sidebar">
        <div className="grid min-h-0 flex-1 grid-rows-[auto_minmax(0,1fr)]">
          <div className="p-5 md:h-20 md:py-0 border-b border-[#E7E2D8] flex items-center space-x-3.5" data-purpose="brand-logo">
            <AppWordmark />
            {compactPlanner && <button type="button" aria-label="Toggle planner navigation" aria-expanded={plannerNavOpen} aria-controls="planner-main-navigation" onClick={() => setPlannerNavOpen(open => !open)} className="ml-auto rounded-lg p-2 text-[#1e3a2f] focus-visible:outline-2 md:hidden">{plannerNavOpen ? <X size={20} /> : <Menu size={20} />}</button>}
          </div>

          {/* Navigation groups organize the existing screens without changing role permissions. */}
          <nav id={compactPlanner ? 'planner-main-navigation' : undefined} className={`min-h-0 overflow-y-auto overflow-x-hidden px-3 py-4 space-y-5 ${compactPlanner && !plannerNavOpen ? 'hidden md:block' : ''}`} aria-label="Main Navigation">
            {(isStoreAdmin || isMerchandiser) && (
              <SidebarSection title="STORE">
                <SidebarItem screen="my-store" label="My Store" icon={Store} active={currentScreen === 'my-store'} onNavigate={onNavigate} />
                <SidebarItem screen="store-orders" label="Store Orders" icon={ReceiptText} active={currentScreen === 'store-orders'} onNavigate={onNavigate} />
                {BANK_TRANSFER_ENABLED && isStoreAdmin && <SidebarItem screen="payment-operations" label="Payment Operations" icon={ReceiptText} active={currentScreen === 'payment-operations'} onNavigate={onNavigate} />}
                <SidebarItem screen="f11-dashboard" label="Store Dashboard" icon={LayoutDashboard} active={currentScreen === 'f11-dashboard'} onNavigate={onNavigate} />
              </SidebarSection>
            )}
            {isMerchandiser && (
              <>
                <SidebarSection title="PRODUCT ANALYTICS">
                  <SidebarItem screen="f03-utility" label="Utility Planner" icon={SlidersHorizontal} active={currentScreen.startsWith('f03-')} onNavigate={onNavigate} />
                  <SidebarItem screen="f05-mining" label="Product Analysis" icon={BarChart3} active={currentScreen === 'f05-mining'} onNavigate={onNavigate} />
                  <SidebarItem screen="f06-recommendations" label="Recommendations" icon={Zap} active={currentScreen === 'f06-recommendations'} onNavigate={onNavigate} />
                  <SidebarItem screen="f07-f08-workspace" label="Layouts & Campaigns" icon={LayoutGrid} active={currentScreen === 'f07-f08-workspace'} onNavigate={onNavigate} />
                  <SidebarItem screen="promotion-offers" label="Promotion Offers" icon={Tag} active={currentScreen === 'promotion-offers'} onNavigate={onNavigate} />
                </SidebarSection>
                <SidebarSection title="TRANSACTION REVIEW">
                  <SidebarItem screen="f04-import-history" label="Import History" icon={History} active={currentScreen === 'f04-import-history'} onNavigate={onNavigate} />
                  <SidebarItem screen="f04-transactions" label="Sales Transactions" icon={ReceiptText} active={currentScreen === 'f04-transactions'} onNavigate={onNavigate} />
                </SidebarSection>
              </>
            )}

            {isStoreAdmin && (
              <>
                <SidebarSection title="CATALOG & INVENTORY">
                  <SidebarItem screen="store-categories" label="Categories" icon={Layers} active={currentScreen === 'store-categories'} onNavigate={onNavigate} />
                  <SidebarItem screen="store-inventory" label="Products" icon={Package} active={currentScreen === 'store-inventory' || currentScreen === 'store-edit-product'} onNavigate={onNavigate} />
                  <SidebarItem screen="store-batches" label="Inventory Batches" icon={ShoppingBag} active={currentScreen === 'store-batches'} onNavigate={onNavigate} />
                </SidebarSection>
                <SidebarSection title="TRANSACTION MANAGEMENT">
                  <SidebarItem screen="f04-import-transactions" label="Import Transactions" icon={Upload} active={currentScreen === 'f04-import-transactions'} onNavigate={onNavigate} />
                  <SidebarItem screen="f04-import-history" label="Import History" icon={History} active={currentScreen === 'f04-import-history'} onNavigate={onNavigate} />
                  {currentUser && <SidebarItem screen="f04-transactions" label="Sales Transactions" icon={ReceiptText} active={currentScreen === 'f04-transactions'} onNavigate={onNavigate} />}
                </SidebarSection>
                <SidebarSection title="PRODUCT ANALYTICS">
                  <SidebarItem screen="f03-product-scores" label="Product Priorities" icon={SlidersHorizontal} active={currentScreen.startsWith('f03-')} onNavigate={onNavigate} />
                  <SidebarItem screen="f05-mining" label="Product Analysis" icon={BarChart3} active={currentScreen === 'f05-mining'} onNavigate={onNavigate} />
                  <SidebarItem screen="f06-recommendations" label="Recommendations" icon={Zap} active={currentScreen === 'f06-recommendations'} onNavigate={onNavigate} />
                  <SidebarItem screen="f07-f08-workspace" label="Layouts & Campaigns" icon={LayoutGrid} active={currentScreen === 'f07-f08-workspace'} onNavigate={onNavigate} />
                  <SidebarItem screen="promotion-offers" label="Promotion Offers" icon={Tag} active={currentScreen === 'promotion-offers'} onNavigate={onNavigate} />
                </SidebarSection>
              </>
            )}

            {isSystemAdmin && (
              <>
                <SidebarSection title="OVERVIEW">
                  <SidebarItem screen="overview" label="Mining Overview" icon={LayoutGrid} active={currentScreen === 'overview'} onNavigate={onNavigate} />
                </SidebarSection>
                <SidebarSection title="SYSTEM MANAGEMENT">
                  <SidebarItem screen="admin-stores" label="Store Management" icon={Store} active={currentScreen === 'admin-stores'} onNavigate={onNavigate} />
                  <SidebarItem screen="users" label="Users & Roles" icon={Users} active={currentScreen === 'users'} onNavigate={onNavigate} />
                  {BANK_TRANSFER_ENABLED && <SidebarItem screen="payment-operations" label="Payment Reconciliation" icon={ReceiptText} active={currentScreen === 'payment-operations'} onNavigate={onNavigate} />}
                </SidebarSection>
                <SidebarSection title="ANALYTICS MANAGEMENT">
                  <SidebarItem screen="lambda-policy" label="Priority Strength Policy" icon={SlidersHorizontal} active={currentScreen === 'lambda-policy'} onNavigate={onNavigate} />
                  {SYSTEM_MINING_NAV.filter(item => item.screen !== 'overview').map(item => (
                    <SidebarItem key={item.screen} screen={item.screen} label={item.label} icon={item.screen === 'setup' ? Settings : History} active={currentScreen === item.screen} onNavigate={onNavigate} />
                  ))}
                </SidebarSection>
                <SidebarSection title="LAYOUT MANAGEMENT">
                  <SidebarItem screen="layout-capacity-policy" label="Layout Capacity" icon={LayoutTemplate} active={currentScreen === 'layout-capacity-policy'} onNavigate={onNavigate} />
                </SidebarSection>
              </>
            )}

            {/* Role 4: Customer Navigation */}
            {isCustomer && (
              <div>
                <div className="px-3.5 mb-2">
                  <span className="text-[11px] font-bold tracking-wider text-[#707973] uppercase">
                    SHOPPING
                  </span>
                </div>
                <ul className="space-y-1">
                  <li>
                    <button
                      onClick={() => onNavigate('customer-home')}
                      className="w-full flex items-center px-3.5 py-2.5 text-sm font-medium rounded-xl bg-[#1E3A2F] text-white cursor-pointer shadow-[0_1px_3px_rgba(41,37,36,0.08)]"
                    >
                      <ShoppingBag className="w-4 h-4 mr-3 shrink-0 text-white" />
                      <span>Continue shopping</span>
                    </button>
                  </li>
                </ul>
              </div>
            )}
          </nav>
        </div>

        {/* User Account Footer with Logout / Switch Role */}
        <div className={`p-4 border-t border-[#E7E2D8] bg-[#FAF8F5] items-center justify-between shrink-0 ${compactPlanner && !plannerNavOpen ? 'hidden md:flex' : 'flex'}`} data-purpose="user-profile-badge">
          <button type="button" onClick={() => onNavigate('profile')} aria-label="Open Profile & Security"
            className="flex flex-1 items-center space-x-3 min-w-0 rounded-lg text-left cursor-pointer hover:bg-[#EDF5F0] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E3A2F]">
            <div className="w-9 h-9 rounded-lg bg-[#1E3A2F] text-white flex items-center justify-center font-bold text-xs tracking-wider shrink-0 shadow-[0_1px_3px_rgba(41,37,36,0.08)]">
              <AccountAvatar initials={currentUser?.avatarText || (isStoreAdmin ? 'SA' : isSystemAdmin ? 'KT' : isMerchandiser ? 'ME' : 'CU')} className="h-full w-full rounded-lg object-cover" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[#191C1B] truncate leading-tight">
                {currentUser?.name || (isStoreAdmin ? 'Lan Nguyen' : isSystemAdmin ? 'Kenji T.' : isMerchandiser ? 'Minh Tran' : 'Quynh Le')}
              </p>
              <p className="text-[11px] text-[#707973] truncate leading-tight mt-0.5">
                {currentUser?.department || (isMerchandiser ? 'Retail Planner' : (currentUser?.role || role))}
              </p>
            </div>
          </button>

          {onLogout && (
            <button
              type="button"
              aria-label="Sign out"
              onClick={onLogout}
              className="p-1.5 rounded-lg text-[#8C857B] hover:text-[#BA1A1A] hover:bg-[#FDF3F2] transition-colors cursor-pointer"
              title="Sign Out / Switch Role"
            >
              <LogOut className="w-4 h-4" />
            </button>
          )}
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-h-screen min-w-0">
        {/* Top Header - Sticky at top */}
        <header className="h-16 md:h-20 px-6 md:px-8 border-b border-[#E7E2D8] bg-[#FAF8F5]/98 backdrop-blur-md flex items-center justify-between gap-4 shrink-0 sticky top-0 z-20 shadow-[0_1px_4px_rgba(41,37,36,0.04)] transition-all" data-purpose="top-navigation-bar">
          {/* Left: Dynamic Time Greeting + User Name + Role Title */}
          <div className="flex flex-1 flex-col justify-center min-w-0">
            <h2 className="text-sm sm:text-base font-bold text-[#191C1B] tracking-tight leading-tight flex items-center gap-1.5 truncate">
              <span className="min-w-0 truncate" title={fullName}>{getGreeting()}, {fullName}!</span>
            </h2>
            <span className="text-[11px] font-medium text-[#707973] truncate leading-tight mt-0.5">
              {displayRole}
            </span>
          </div>

          <div className="flex shrink-0 items-center">
            <AvatarDropdown user={currentUser} onProfile={() => onNavigate('profile')} onLogout={onLogout} />
          </div>
        </header>

        {/* Viewport Content Container */}
        <main className="flex-1 p-5 md:p-8 max-w-7xl w-full mx-auto pb-16">
          {children}
        </main>
      </div>
    </div>
  );
};
