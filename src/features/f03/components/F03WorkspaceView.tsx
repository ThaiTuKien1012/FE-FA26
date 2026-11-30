import { useCallback, useEffect, useRef, useState } from 'react';
import type { AuthUser } from '../../../services/authService';
import { authService } from '../../../services/authService';
import type { ActiveNavScreen } from '../../../types/mining';
import type { F02Product } from '../../store/store.api';
import { type SalesPeriod } from '../f03.validation';
import { currentAnalysisDate, nextStoreMidnight, salesPeriod } from '../f03.calendar';
import { navigate } from './F03Shared';
import { GlobalLambdaPolicy } from './GlobalLambdaPolicy';
import { UtilityConfiguration } from './UtilityConfiguration';
import { ProductScores } from './ProductScores';
import { type SnapshotFlow } from './SnapshotDates';
import { SnapshotDetails, UtilitySnapshots } from './UtilitySnapshots';
import { Seasons } from './Seasons';
import './UtilityPlanner.css';

type Props = { currentUser: AuthUser | null; section?: string };
const tabs: [ActiveNavScreen, string][] = [
  ['f03-configuration', 'Configuration'], ['f03-seasons', 'Seasons'], ['f03-product-scores', 'Product Weights'],
  ['f03-snapshots', 'Snapshots']
];
const headings: Record<string, [string, string]> = {
  'f03-configuration': ['Utility Configuration', 'Choose which product priorities matter most to your store.'],
  'f03-product-scores': ['Product Weight Details', 'See how expiry risk and seasonal priorities affect product utility.'],
  'f03-seasons': ['Season Management', 'Manage seasonal priorities and the products assigned to them.'],
  'f03-snapshots': ['Utility Snapshots', 'Prepare sales data for product analysis and recommendations.']
};
function Planner({ user, section }: { user: AuthUser; section: string }) {
  const [search, setSearch] = useState(window.location.search);
  useEffect(() => {
    const changed = () => {
      if (window.location.pathname.replace(/\/$/, '') === '/f03/preview') window.history.replaceState({ screen: 'f03-snapshots' }, '', '/f03/snapshots');
      setSearch(window.location.search);
    };
    changed();
    window.addEventListener('popstate', changed);
    return () => window.removeEventListener('popstate', changed);
  }, []);
  const readOnly = user.role === 'Store Admin';
  const details = section === 'f03-snapshot-detail' || section === 'f03-snapshot-matrix';
  const active = details || section === 'f03-snapshot' || section === 'f03-preview' ? 'f03-snapshots' : section === 'f03-utility' ? 'f03-configuration' : section;
  const allowed = tabs;
  useEffect(() => {
    if (section === 'f03-preview' || window.location.pathname.replace(/\/$/, '') === '/f03/preview') {
      window.history.replaceState({ screen: 'f03-snapshots' }, '', '/f03/snapshots');
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
  }, [section]);
  const [visited, setVisited] = useState<string[]>(details ? [] : [active]);
  useEffect(() => { if (!details) setVisited(previous => previous.includes(active) ? previous : [...previous, active]); }, [active, details]);
  const [dates, updateDates] = useState<SalesPeriod>(() => salesPeriod());
  const datesRef = useRef(dates);
  const [settingsDirty, setSettingsDirty] = useState(false);
  const [settingsReady, setSettingsReady] = useState(false);
  const [seasonDirty, setSeasonDirty] = useState(false);
  const settingsDraftChanged = useCallback((dirty: boolean) => setSettingsDirty(dirty), []);
  const settingsAvailabilityChanged = useCallback((ready: boolean) => setSettingsReady(ready), []);
  const seasonDraftChanged = useCallback((dirty: boolean) => setSeasonDirty(dirty), []);
  const [names, setNames] = useState<Record<number, string>>({});
  const remember = useCallback((products: F02Product[]) => setNames(previous => ({ ...previous, ...Object.fromEntries(products.map(product => [product.id, product.name])) })), []);
  const [inputRevision, setInputRevision] = useState(0);
  const invalidate = useCallback(() => setInputRevision(value => value + 1), []);
  const refreshAnalysisDate = useCallback(() => {
    const fresh = currentAnalysisDate(datesRef.current);
    if (fresh.asOfDate !== datesRef.current.asOfDate) {
      datesRef.current = fresh;
      updateDates(fresh);
    }
    return fresh;
  }, [invalidate]);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const check = () => {
      refreshAnalysisDate();
      clearTimeout(timer);
      timer = setTimeout(check, nextStoreMidnight() + 20);
    };
    check();
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    return () => { clearTimeout(timer); window.removeEventListener('focus', check); document.removeEventListener('visibilitychange', check); };
  }, [refreshAnalysisDate]);
  useEffect(() => {
    const storageChanged = (event: StorageEvent) => {
      // Identity changes are fenced by the parent key; refresh cooldown metadata
      // does not change saved settings or the current confirmation.
      if (event.key !== 'paspm_session_coordination') invalidate();
    };
    window.addEventListener('storage', storageChanged);
    return () => window.removeEventListener('storage', storageChanged);
  }, [invalidate]);
  const flow: SnapshotFlow = {
    dates, inputRevision, refreshAnalysisDate,
    setDates: next => { const fresh = currentAnalysisDate(next); datesRef.current = fresh; updateDates(fresh); },
    settingsBlocked: settingsDirty || seasonDirty || !settingsReady,
    settingsSection: seasonDirty ? 'f03-seasons' : 'f03-configuration',
    settingsNotice: seasonDirty ? 'Save or discard your changes in Seasons before continuing.' : settingsDirty ? 'Save your changes in Weight Settings before continuing.' : !settingsReady ? 'Review Weight Settings before continuing. Settings must be saved and valid.' : ''
  };
  const snapshotId = Number(new URLSearchParams(search).get('id'));
  const [baseTitle, baseSubtitle] = details ? [`Snapshot #${Number.isSafeInteger(snapshotId) && snapshotId > 0 ? snapshotId : '—'}`, 'Review the saved utility dataset and its frozen settings.'] : headings[active] ?? headings['f03-configuration'];
  const title = active === 'f03-product-scores' ? 'Product Weights' : active === 'f03-configuration' ? 'Weight Settings' : baseTitle;
  const subtitle = readOnly ? ({'f03-configuration':'View how expiry and seasons influence product priorities.','f03-product-scores':'View product priorities based on stock, sales and seasons.','f03-snapshots':'Prepare sales data for product analysis and recommendations.'}[active] ?? baseSubtitle) : active === 'f03-product-scores' ? 'Browse your store catalog and view each product’s calculated priorities.' : baseSubtitle;
  const navigation = <nav aria-label="Utility Planner tabs" className={`grid grid-cols-2 gap-1 rounded-xl border border-[#e7e2d8] bg-white p-1.5 shadow-sm sm:grid-cols-4`}>{allowed.map(([id, label], index) => <button type="button" key={id} aria-current={active === id ? 'page' : undefined} className={`rounded-lg px-3 py-2.5 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356b54] ${active === id ? 'bg-[#1e3a2f] text-white' : 'text-[#6d7974] hover:bg-[#faf8f5]'}`} onClick={() => navigate(id)} onKeyDown={event => {
      let next = index;
      if (event.key === 'ArrowRight') next = (index + 1) % allowed.length;
      else if (event.key === 'ArrowLeft') next = (index - 1 + allowed.length) % allowed.length;
      else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = allowed.length - 1;
      else return;
      event.preventDefault(); (event.currentTarget.parentElement?.children[next] as HTMLButtonElement)?.focus();
    }}>{id === 'f03-configuration' ? 'Weight Settings' : label}</button>)}</nav>;
  return <div className="f03-planner f03-merchant mx-auto max-w-6xl space-y-5 text-[#191c1b]">
    {!details && active !== 'f03-seasons' && <header><h1 className="text-2xl font-semibold sm:text-3xl">{title}</h1><p className="mt-2 text-sm text-[#6d7974] sm:text-base">{subtitle}</p></header>}
    {active !== 'f03-seasons' && navigation}
    <div hidden={details || active !== 'f03-configuration'}><UtilityConfiguration readOnly={readOnly} invalidate={invalidate} onDraftState={readOnly ? undefined : settingsDraftChanged} onReadyState={readOnly ? undefined : settingsAvailabilityChanged} /></div>
    {visited.includes('f03-product-scores') && <div hidden={details || active !== 'f03-product-scores'}><ProductScores readOnly={readOnly} remember={remember} active={!details && active === 'f03-product-scores'} /></div>}
    {visited.includes('f03-seasons') && <div hidden={details || active !== 'f03-seasons'}><Seasons readOnly={readOnly} invalidate={invalidate} onDraftState={seasonDraftChanged} active={!details && active === 'f03-seasons'} navigation={active === 'f03-seasons' ? navigation : null} /></div>}
    {visited.includes('f03-snapshots') && <div hidden={details || active !== 'f03-snapshots'}><UtilitySnapshots flow={flow} readOnly={readOnly} active={!details && active === 'f03-snapshots'} /></div>}
    {details && !readOnly && <SnapshotDetails key={`${snapshotId}:${section}`} id={snapshotId} names={names} />}
  </div>;
}
export function F03WorkspaceView({ currentUser, section = 'f03-configuration' }: Props) {
  if (!currentUser) return null;
  if (currentUser.role === 'System Admin') return section === 'f03-configuration' ? <GlobalLambdaPolicy /> : null;
  if (currentUser.role !== 'Merchandiser' && currentUser.role !== 'Store Admin') return null;
  if (currentUser.role === 'Store Admin' && !['f03-utility', 'f03-configuration', 'f03-seasons', 'f03-product-scores', 'f03-snapshots'].includes(section)) return null;
  // Rotation preserves drafts; another login, role or Store starts a fresh flow.
  return <Planner key={`${currentUser.id}:${currentUser.role}:${currentUser.storeId ?? ''}:${authService.getSessionId()}`} user={currentUser} section={section} />;
}
