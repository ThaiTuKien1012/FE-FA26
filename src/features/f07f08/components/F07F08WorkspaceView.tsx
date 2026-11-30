import { isMerchandiser, merchandiserError } from '../../../utils/merchandiserCopy';
import { isNoTransactionDataMessage } from '../../guidance/noTransactionData';
import { NoTransactionDataOr, NoTransactionDataPanel } from '../../guidance/NoTransactionDataPanel';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, LayoutGrid, Loader2, Plus, RefreshCw, Rocket, X } from 'lucide-react';
import { authService } from '../../../services/authService';
import { f07f08Api, type ActiveLayout, type CampaignReport, type CampaignView, type LayoutPolicy, type LayoutSnapshot, type LayoutView, type RecommendationOption } from '../f07f08.api';
import { addPlacements, draftErrors, initialRecommendationIds, matchingReport, placementRequest, samePlacements, type DraftPlacement } from '../f07.designer';
import { simulationUnavailableReason } from '../f08.simulation';
import { F07LayoutDesigner, LayoutStatus } from './F07LayoutDesigner';
import { F08CampaignPanel } from './F08CampaignPanel';
import { getPathForScreen } from '../../../utils/navigationRouter';
import './F07Workspace.css';

interface Bundle {
  campaign: CampaignView; a: LayoutView; b: LayoutView;
  recommendations: RecommendationOption[]; reports: CampaignReport[];
}
const message = (error: unknown) => merchandiserError(error, 'Unable to complete this action. Refresh to check the current state.');

export function F07F08WorkspaceView() {
  const sourceQuery = new URLSearchParams(window.location.search);
  const requestedSnapshot = /^\d+$/.test(sourceQuery.get('snapshotId') || '') ? Number(sourceQuery.get('snapshotId')) : null;
  const sourceRun = /^\d+$/.test(sourceQuery.get('miningRunId') || '') ? Number(sourceQuery.get('miningRunId')) : null;
  const sourceHref = `${getPathForScreen('f06-recommendations')}${sourceRun ? `?miningRunId=${sourceRun}` : ''}`;
  const user = authService.getCurrentUser();
  const merchant = user?.role === 'Merchandiser';
  const [policy, setPolicy] = useState<LayoutPolicy | null>(null);
  const [campaigns, setCampaigns] = useState<CampaignView[]>([]);
  const [snapshots, setSnapshots] = useState<LayoutSnapshot[]>([]);
  const [snapshotError, setSnapshotError] = useState('');
  const [active, setActive] = useState<ActiveLayout | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [bundle, setBundle] = useState<Bundle | null>(null);
  const [placements, setPlacements] = useState<DraftPlacement[]>([]);
  const [tab, setTab] = useState<'layout' | 'campaign'>('layout');
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [snapshotId, setSnapshotId] = useState('');
  const [createRecommendations, setCreateRecommendations] = useState<{ snapshotId: number; items: RecommendationOption[] } | null>(null);
  const [recommendationsLoading, setRecommendationsLoading] = useState(false);
  const [recommendationsError, setRecommendationsError] = useState('');
  const detailRequest = useRef<AbortController | null>(null);
  const actionLock = useRef(false);
  const alive = useRef(true);
  const createFocus = useRef<HTMLButtonElement | null>(null);
  const dialog = useRef<HTMLDialogElement | null>(null);
  const dirty = !!bundle && !samePlacements(placements, bundle.b.placements);
  const working = loading || detailLoading || busy;

  const overview = useCallback(async (signal?: AbortSignal) => {
    const [nextPolicy, nextCampaigns, nextActive] = await Promise.all([f07f08Api.policy(signal), f07f08Api.campaigns(signal), f07f08Api.activeLayout(signal)]);
    if (!alive.current || signal?.aborted) return;
    setPolicy(nextPolicy); setCampaigns(nextCampaigns.items); setActive(nextActive);
    setSelectedId(current => current && nextCampaigns.items.some(item => item.campaignId === current) ? current : nextCampaigns.items.find(item => item.snapshotId === requestedSnapshot)?.campaignId ?? nextCampaigns.items[0]?.campaignId ?? null);
  }, [requestedSnapshot]);

  const loadSnapshots = useCallback(async (signal?: AbortSignal) => {
    try {
      const result = await f07f08Api.snapshots(signal);
      if (!alive.current || signal?.aborted) return;
      const ready = result.items.filter(item => item.status === 'READY');
      setSnapshots(ready); setSnapshotId(current => current || (requestedSnapshot ? (ready.some(item => item.snapshotId === requestedSnapshot) ? String(requestedSnapshot) : '') : String(ready[0]?.snapshotId || ''))); setSnapshotError('');
    } catch (e) { if (alive.current && !signal?.aborted) setSnapshotError(message(e)); }
  }, [requestedSnapshot]);

  const loadDetails = useCallback(async (id: number) => {
    detailRequest.current?.abort();
    const controller = new AbortController(); detailRequest.current = controller;
    const signal = controller.signal;
    setDetailLoading(true); setBundle(null); setPlacements([]);
    try {
      const campaign = await f07f08Api.campaign(id, signal);
      const [a, b, recommendations, reports] = await Promise.all([
        f07f08Api.layout(campaign.layoutAId, signal), f07f08Api.layout(campaign.layoutBId, signal),
        f07f08Api.recommendations(campaign.snapshotId, signal), f07f08Api.reports(id, signal)
      ]);
      signal.throwIfAborted();
      if (!alive.current) return;
      setBundle({ campaign, a, b, recommendations: recommendations.items, reports: reports.items });
      setPlacements(b.placements);
      setCampaigns(current => current.map(item => item.campaignId === id ? campaign : item));
      return true;
    } catch (e) {
      if (alive.current && !signal.aborted) setError(message(e));
      return false;
    } finally { if (alive.current && detailRequest.current === controller) setDetailLoading(false); }
  }, []);

  useEffect(() => {
    alive.current = true;
    const controller = new AbortController();
    void overview(controller.signal).catch(e => { if (!controller.signal.aborted) setError(message(e)); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    void loadSnapshots(controller.signal);
    return () => { alive.current = false; controller.abort(); detailRequest.current?.abort(); };
  }, [overview, loadSnapshots]);
  useEffect(() => { if (selectedId !== null) void loadDetails(selectedId); }, [selectedId, loadDetails]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  useEffect(() => {
    if (createOpen) dialog.current?.showModal();
    else dialog.current?.close();
  }, [createOpen]);
  useEffect(() => {
    if (!createOpen || !snapshotId) return;
    const controller = new AbortController();
    setCreateRecommendations(null); setRecommendationsError(''); setRecommendationsLoading(true);
    void f07f08Api.recommendations(Number(snapshotId), controller.signal)
      .then(result => { if (!controller.signal.aborted) setCreateRecommendations({ snapshotId: Number(snapshotId), items: result.items }); })
      .catch(error => { if (!controller.signal.aborted) setRecommendationsError(message(error)); })
      .finally(() => { if (!controller.signal.aborted) setRecommendationsLoading(false); });
    return () => controller.abort();
  }, [createOpen, snapshotId]);

  const run = async (action: () => Promise<void>) => {
    if (actionLock.current) return;
    actionLock.current = true; setBusy(true); setError(''); setNotice('');
    try { await action(); }
    catch (e) {
      if (!alive.current) return;
      if ((e as { status?: number })?.status === 409 && selectedId !== null) {
        const loaded = await loadDetails(selectedId);
        if (alive.current) setError(message(e) + (loaded
          ? ' Latest saved state loaded. Review it and reapply your changes if needed.'
          : ' Refresh the campaign before retrying.'));
      } else setError(message(e));
    }
    finally { actionLock.current = false; if (alive.current) setBusy(false); }
  };
  const discardAllowed = () => !dirty || window.confirm('Discard unsaved Layout B changes?');
  const refresh = () => { if (!discardAllowed()) return; void run(async () => { await overview(); await loadSnapshots(); if (selectedId !== null) await loadDetails(selectedId); }); };
  const chooseCampaign = (id: number) => { if (!discardAllowed()) return; setError(''); setNotice(''); setSelectedId(id); };
  const reloadCampaign = async (id: number) => {
    const [loaded] = await Promise.all([loadDetails(id), overview()]);
    if (!loaded) throw new Error('The change may have been saved, but its current state could not be loaded. Refresh before submitting another change.');
  };
  const save = () => {
    if (!bundle || !policy || !dirty || !merchant || bundle.campaign.status !== 'DRAFT') return;
    const errors = draftErrors(placements, policy);
    if (errors.length) { setError(errors.join(' ')); return; }
    void run(async () => {
      const b = await f07f08Api.savePlacements(bundle.b.layoutId, bundle.b.version, placements.map(placementRequest));
      if (!alive.current) return;
      setPlacements(b.placements);
      setBundle(current => current && { ...current, b });
      const campaign = await f07f08Api.campaign(bundle.campaign.campaignId);
      if (!alive.current) return;
      setBundle(current => current && { ...current, campaign });
      setCampaigns(current => current.map(item => item.campaignId === campaign.campaignId ? campaign : item));
      setNotice('Layout B saved. Scores and validation are up to date.');
    });
  };
  const ready = () => { if (!bundle) return; void run(async () => {
    await f07f08Api.ready(bundle.b.layoutId, bundle.b.version); await reloadCampaign(bundle.campaign.campaignId); setNotice('Layout B is ready for the campaign decision.');
  }); };
  const autoFill = () => {
    if (!bundle || !policy || !merchant || placements.length || bundle.campaign.status !== 'DRAFT') return;
    if (dirty && !window.confirm('Replace your unsaved Layout B changes with approved F06 recommendations?')) return;
    const ids = initialRecommendationIds(bundle.recommendations, policy);
    if (!ids.length) { setError('No approved recommendations fit this layout. Review F06 recommendations for this snapshot.'); return; }
    let rows: DraftPlacement[] = [];
    for (const id of ids) {
      const source = bundle.recommendations.find(item => item.recommendationId === id)!;
      rows = addPlacements(rows, source.type, source.productIds, new Map(), source);
    }
    const errors = draftErrors(rows, policy, false);
    if (errors.length) { setError(errors.join(' ')); return; }
    void run(async () => {
      await f07f08Api.savePlacements(bundle.b.layoutId, bundle.b.version, rows.map(placementRequest));
      await reloadCampaign(bundle.campaign.campaignId);
      setNotice(`${ids.length} approved recommendation ${ids.length === 1 ? 'group was' : 'groups were'} added to Layout B. Review the arrangement before marking it ready.`);
    });
  };
  const preview = () => { if (!bundle || dirty) return; void run(async () => {
    const b = await f07f08Api.preview(bundle.b.layoutId);
    const options = await f07f08Api.recommendations(bundle.campaign.snapshotId);
    setBundle({ ...bundle, b, recommendations: options.items }); setPlacements(b.placements);
    setNotice(b.valid ? 'Saved layout is valid. Recommendations were rechecked.' : 'Validation found issues. Review the highlighted blocks.');
  }); };
  const create = (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim() || !policy || !snapshots.some(item => item.snapshotId === Number(snapshotId))
      || createRecommendations?.snapshotId !== Number(snapshotId)) return;
    const recommendationIds = initialRecommendationIds(createRecommendations.items, policy);
    void run(async () => {
      const created = await f07f08Api.createCampaign(name.trim(), Number(snapshotId), recommendationIds);
      setCreateOpen(false); setName(''); await overview(); setSelectedId(created.campaignId); setTab('layout');
      setNotice(recommendationIds.length
        ? `Campaign created with ${recommendationIds.length} approved recommendation ${recommendationIds.length === 1 ? 'group' : 'groups'} in Layout B. Review the arrangement before marking it ready.`
        : 'Campaign created. No approved recommendations are available for this snapshot yet.');
    });
  };
  const decide = (decision: 'KEEP_A' | 'CHOOSE_B', report: CampaignReport | null) => {
    if (!bundle || dirty) return;
    void run(async () => {
      await f07f08Api.decision(bundle.campaign.campaignId, bundle.campaign.version, decision, matchingReport(report, bundle.a, bundle.b) ? report!.reportId : undefined);
      await reloadCampaign(bundle.campaign.campaignId); setNotice('Campaign decision saved.');
    });
  };
  const campaignAction = (kind: 'publish' | 'withdraw' | 'activate' | 'end' | 'rollback') => {
    if (!bundle || dirty) return;
    void run(async () => {
      await f07f08Api[kind](bundle.campaign.campaignId, bundle.campaign.version);
      await reloadCampaign(bundle.campaign.campaignId); setNotice('Campaign ' + kind + ' completed.');
    });
  };
  const simulate = (rangeStart: string, rangeEnd: string) => {
    if (!bundle) return;
    const reason = simulationUnavailableReason({ campaign: bundle.campaign, a: bundle.a, b: bundle.b, merchant, busy: working, dirty });
    if (reason) { setError(reason); return; }
    void run(async () => {
      const report = await f07f08Api.simulate(bundle.campaign.campaignId, { expectedCampaignVersion: bundle.campaign.version, expectedLayoutAVersion: bundle.a.version, expectedLayoutBVersion: bundle.b.version, rangeStart, rangeEnd });
      setBundle(current => current ? { ...current, reports: [report, ...current.reports] } : current);
      setNotice('Offline simulation report saved.');
    });
  };

  if (!user || !['Merchandiser', 'Store Admin'].includes(user.role)) return <p role="alert">Sign in with a Store staff account to view layouts.</p>;
  return <div className="f07-workspace">
    <header className="f07-page-heading"><div><span className="f07-eyebrow">MERCHANDISING WORKSPACE</span><h1>Layout Simulator</h1><p className="f07-muted">Arrange approved product recommendations into a clear, balanced storefront.</p><button type="button" className="f07-source-link" onClick={()=>{if(!discardAllowed())return;window.history.pushState({screen:'f06-recommendations'},'',sourceHref);window.dispatchEvent(new PopStateEvent('popstate'));window.scrollTo(0,0);}}>← Back to F06 recommendations</button></div><div className="f07-actions"><button className="f07-button" disabled={working} onClick={refresh}><RefreshCw size={15} />Refresh</button>{merchant && <button ref={createFocus} className="f07-button f07-primary" disabled={working} onClick={() => { if (discardAllowed()) setCreateOpen(true); }}><Plus size={16} />New campaign</button>}</div></header>
    {error && <div role="alert" className="f07-alert"><AlertCircle size={17} /><span>{error}</span></div>}
    {notice && <div role="status" className="f07-success"><CheckCircle2 size={16} /><span>{notice}</span></div>}
    {loading ? <p role="status" className="f07-loading"><Loader2 size={20} className="animate-spin" />Loading your layouts…</p> : <>
      <div className="f07-context"><div><label className="f07-context-label" htmlFor="f07-campaign">WORKING CAMPAIGN</label><select id="f07-campaign" aria-label="Working campaign" value={selectedId ?? ''} disabled={working || !campaigns.length} onChange={e => chooseCampaign(Number(e.target.value))}>{!campaigns.length && <option value="">No campaigns yet</option>}{campaigns.map(item => <option key={item.campaignId} value={item.campaignId}>{item.name} · #{item.campaignId}</option>)}</select></div><div className="f07-context-meta">{bundle && <><span>Snapshot #{bundle.campaign.snapshotId}</span>{!isMerchandiser() && <span>Campaign v{bundle.campaign.version}</span>}<LayoutStatus value={bundle.campaign.status} /></>}<span>{active?.defaultLayout ? 'Storefront: default layout' : 'Active: ' + (active?.campaign?.name || '—')}</span></div></div>
      {requestedSnapshot && bundle && bundle.campaign.snapshotId !== requestedSnapshot && <div className="f07-source-hint" role="status">The F06 source uses Snapshot #{requestedSnapshot}. This campaign uses Snapshot #{bundle.campaign.snapshotId}. Select a matching campaign or create a new one.</div>}
      <nav className="f07-tabs" aria-label="Layout and campaign views"><button role="tab" aria-selected={tab === 'layout'} onClick={() => setTab('layout')}><LayoutGrid size={15} />F07 · Layout design</button><button role="tab" aria-selected={tab === 'campaign'} onClick={() => setTab('campaign')}><Rocket size={15} />F08 · Campaign & simulation</button></nav>
      {detailLoading ? <p role="status" className="f07-loading"><Loader2 size={20} className="animate-spin" />Loading this campaign…</p> : bundle && policy ? (tab === 'layout' ?
        <F07LayoutDesigner key={bundle.campaign.campaignId} a={bundle.a} b={bundle.b} policy={policy} recommendations={bundle.recommendations} placements={placements} dirty={dirty} canEdit={merchant && bundle.campaign.status === 'DRAFT'} busy={working} onChange={setPlacements} onSave={save} onPreview={preview} onReady={ready} onAutoFill={autoFill} onReset={() => { if (discardAllowed()) setPlacements(bundle.b.placements); }} /> :
        <F08CampaignPanel campaign={bundle.campaign} a={bundle.a} b={bundle.b} reports={bundle.reports} snapshot={snapshots.find(item => item.snapshotId === bundle.campaign.snapshotId)} dirty={dirty} busy={working} merchant={merchant} active={active} onDecide={decide} onAction={campaignAction} onSimulate={simulate} onDesign={() => setTab('layout')} />
      ) : !campaigns.length ? <div className="f07-panel f07-empty"><LayoutGrid size={38} /><strong>Your first layout starts here</strong><p>{merchant ? 'Create a campaign from a ready snapshot. Baseline A is generated automatically, then you can build Layout B with approved F06 recommendations.' : 'A Merchandiser can create a campaign. Its A/B layouts will appear here for review.'}</p>{merchant && <button className="f07-button f07-primary" onClick={() => setCreateOpen(true)}><Plus size={15} />Create first campaign</button>}</div> : <div className="f07-panel f07-empty"><AlertCircle size={30} /><strong>Layout could not be loaded</strong><button className="f07-button" onClick={refresh}>Retry loading</button></div>}
    </>}
    <dialog ref={dialog} className="f07-modal f07-panel" onCancel={event => { if (busy) event.preventDefault(); else setCreateOpen(false); }} onClose={() => { setCreateOpen(false); createFocus.current?.focus(); }}>
      <form onSubmit={create}><div className="f07-panel-heading"><div><span className="f07-eyebrow">START A NEW ARRANGEMENT</span><h2>Create a campaign</h2></div><button type="button" className="f07-icon-button" aria-label="Close create campaign" disabled={busy} onClick={() => setCreateOpen(false)}><X size={18} /></button></div><p className="f07-muted">Choose the snapshot used by your approved recommendations. A and B always share the same source.</p>
        {error && !isNoTransactionDataMessage(error) && <p role="alert" className="f07-alert">{error}</p>}
        {error && isNoTransactionDataMessage(error) && <NoTransactionDataPanel />}
        <label className="f07-field">Campaign name<input autoFocus required maxLength={150} value={name} disabled={busy} onChange={e => setName(e.target.value)} placeholder="e.g. Weekend essentials" /></label>
        <label className="f07-field">Ready snapshot<select required aria-label="Ready snapshot" value={snapshotId} disabled={busy || !snapshots.length} onChange={e => setSnapshotId(e.target.value)}><option value="" disabled>Select a snapshot</option>{snapshots.map(item => <option key={item.snapshotId} value={item.snapshotId}>Snapshot #{item.snapshotId} · {item.rangeStart} – {item.rangeEnd}</option>)}</select></label>
        {recommendationsLoading && <p role="status" className="f07-muted">Checking approved recommendations…</p>}
        {recommendationsError && <p role="alert" className="f07-warning">Could not load recommendations: {recommendationsError}</p>}
        {createRecommendations?.snapshotId === Number(snapshotId) && policy && <p role="status" className="f07-muted">{initialRecommendationIds(createRecommendations.items, policy).length} approved recommendation groups will be added to Layout B automatically. You can adjust them after creating the campaign.</p>}
        {snapshotError && <div role="alert" className="f07-warning">{snapshotError}<button type="button" className="f07-button" disabled={busy} onClick={() => void loadSnapshots()}>Retry</button></div>}
        {requestedSnapshot && snapshots.length > 0 && !snapshots.some(item => item.snapshotId === requestedSnapshot) && <p role="alert" className="f07-warning">Snapshot #{requestedSnapshot} from F06 is no longer ready. Check the F06 source or choose another snapshot before creating a campaign.</p>}
        {!snapshots.length && !snapshotError && <NoTransactionDataOr><p className="f07-warning">No ready snapshot is available. Create one in Utility Planner first.</p></NoTransactionDataOr>}
        <div className="f07-actions"><button type="button" className="f07-button" disabled={busy} onClick={() => setCreateOpen(false)}>Cancel</button><button className="f07-button f07-primary" disabled={busy || !name.trim() || !snapshotId || !snapshots.length || !policy || createRecommendations?.snapshotId !== Number(snapshotId)}>{busy ? <Loader2 size={15} className="animate-spin" /> : <Plus size={15} />}Create campaign</button></div>
      </form>
    </dialog>
  </div>;
}
