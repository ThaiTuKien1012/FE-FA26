import { isMerchandiser, merchandiserError } from '../../../utils/merchandiserCopy';
import { isNoTransactionDataMessage } from '../../guidance/noTransactionData';
import { NoTransactionDataOr, NoTransactionDataPanel } from '../../guidance/NoTransactionDataPanel';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, LayoutGrid, Loader2, Plus, RefreshCw, Rocket, X } from 'lucide-react';
import { authService } from '../../../services/authService';
import { f07f08Api, type ActiveLayout, type CampaignReport, type CampaignView, type LayoutAnalysis, type LayoutPolicy, type LayoutSnapshot, type LayoutView, type RecommendationOption } from '../f07f08.api';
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
  const [analyses, setAnalyses] = useState<LayoutAnalysis[]>([]);
  const [analysesError, setAnalysesError] = useState('');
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
  const [discardOpen, setDiscardOpen] = useState(false);
  const [name, setName] = useState('');
  const [miningRunId, setMiningRunId] = useState('');
  const selectedAnalysis = analyses.find(item => item.miningRunId === Number(miningRunId));
  const [createRecommendations, setCreateRecommendations] = useState<{ miningRunId: number; items: RecommendationOption[] } | null>(null);
  const [recommendationsLoading, setRecommendationsLoading] = useState(false);
  const [recommendationsError, setRecommendationsError] = useState('');
  const detailRequest = useRef<AbortController | null>(null);
  const actionLock = useRef(false);
  const alive = useRef(true);
  const createFocus = useRef<HTMLButtonElement | null>(null);
  const dialog = useRef<HTMLDialogElement | null>(null);
  const discardDialog = useRef<HTMLDialogElement | null>(null);
  const pendingDiscard = useRef<(() => void) | null>(null);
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
      setSnapshots(ready); setSnapshotError('');
    } catch (e) { if (alive.current && !signal?.aborted) setSnapshotError(message(e)); }
  }, [requestedSnapshot]);

  const loadAnalyses = useCallback(async (signal?: AbortSignal) => {
    try {
      const result = await f07f08Api.analyses(signal);
      if (!alive.current || signal?.aborted) return;
      setAnalyses(result.items);
      setMiningRunId(current => result.items.some(item => item.miningRunId === Number(current)) ? current
        : String(result.items.find(item => item.miningRunId === sourceRun)?.miningRunId
          ?? result.items.find(item => item.snapshotId === requestedSnapshot)?.miningRunId
          ?? result.items[0]?.miningRunId ?? ''));
      setAnalysesError('');
    } catch (e) { if (alive.current && !signal?.aborted) setAnalysesError(message(e)); }
  }, [requestedSnapshot, sourceRun]);

  const loadDetails = useCallback(async (id: number) => {
    detailRequest.current?.abort();
    const controller = new AbortController(); detailRequest.current = controller;
    const signal = controller.signal;
    setDetailLoading(true); setBundle(null); setPlacements([]);
    try {
      const campaign = await f07f08Api.campaign(id, signal);
      const [a, b, recommendations, reports] = await Promise.all([
        f07f08Api.layout(campaign.layoutAId, signal), f07f08Api.layout(campaign.layoutBId, signal),
        f07f08Api.recommendations(campaign.snapshotId, signal, campaign.sourceMiningRunId), f07f08Api.reports(id, signal)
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
    void loadAnalyses(controller.signal);
    return () => { alive.current = false; controller.abort(); detailRequest.current?.abort(); };
  }, [overview, loadSnapshots, loadAnalyses]);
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
    if (discardOpen) discardDialog.current?.showModal();
    else discardDialog.current?.close();
  }, [discardOpen]);
  useEffect(() => {
    if (!createOpen || !selectedAnalysis) return;
    const controller = new AbortController();
    setCreateRecommendations(null); setRecommendationsError(''); setRecommendationsLoading(true);
    void f07f08Api.recommendations(selectedAnalysis.snapshotId, controller.signal, selectedAnalysis.miningRunId)
      .then(result => { if (!controller.signal.aborted) setCreateRecommendations({ miningRunId: selectedAnalysis.miningRunId, items: result.items }); })
      .catch(error => { if (!controller.signal.aborted) setRecommendationsError(message(error)); })
      .finally(() => { if (!controller.signal.aborted) setRecommendationsLoading(false); });
    return () => controller.abort();
  }, [createOpen, selectedAnalysis?.miningRunId, selectedAnalysis?.snapshotId]);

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
  const requestDiscard = (action: () => void) => {
    if (!dirty) { action(); return; }
    pendingDiscard.current = action; setDiscardOpen(true);
  };
  const cancelDiscard = () => { pendingDiscard.current = null; setDiscardOpen(false); };
  const confirmDiscard = () => {
    const action = pendingDiscard.current; pendingDiscard.current = null; setDiscardOpen(false); action?.();
  };
  const refresh = () => requestDiscard(() => { void run(async () => { await overview(); await Promise.all([loadSnapshots(), loadAnalyses()]); if (selectedId !== null) await loadDetails(selectedId); }); });
  const chooseCampaign = (id: number) => requestDiscard(() => { setError(''); setNotice(''); setSelectedId(id); });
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
    const options = await f07f08Api.recommendations(bundle.campaign.snapshotId, undefined, bundle.campaign.sourceMiningRunId);
    setBundle({ ...bundle, b, recommendations: options.items }); setPlacements(b.placements);
    setNotice(b.valid ? 'Saved layout is valid. Recommendations were rechecked.' : 'Validation found issues. Review the highlighted blocks.');
  }); };
  const create = (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim() || !policy || !selectedAnalysis
      || createRecommendations?.miningRunId !== selectedAnalysis.miningRunId) return;
    const recommendationIds = initialRecommendationIds(createRecommendations.items, policy);
    void run(async () => {
      const created = await f07f08Api.createCampaign(name.trim(), selectedAnalysis.miningRunId, selectedAnalysis.snapshotId, recommendationIds);
      setCreateOpen(false); setName(''); await overview(); setSelectedId(created.campaignId); setTab('layout');
      setNotice(recommendationIds.length
        ? `Campaign created with ${recommendationIds.length} approved recommendation ${recommendationIds.length === 1 ? 'group' : 'groups'} in Layout B. Review the arrangement before marking it ready.`
        : 'Campaign created. No approved recommendations are available for this snapshot yet.');
    });
  };
  const decide = (decision: 'KEEP_A' | 'CHOOSE_B', report: CampaignReport | null) => {
    if (!bundle || dirty || bundle.campaign.decision === decision) return;
    void run(async () => {
      const campaign = await f07f08Api.decision(bundle.campaign.campaignId, bundle.campaign.version, decision, matchingReport(report, bundle.a, bundle.b) ? report!.reportId : undefined);
      if (!alive.current) return;
      setBundle(current => current && current.campaign.campaignId === campaign.campaignId ? { ...current, campaign } : current);
      setCampaigns(current => current.map(item => item.campaignId === campaign.campaignId ? campaign : item));
      setNotice('Campaign decision saved.');
    });
  };
  const campaignAction = (kind: 'publish' | 'withdraw' | 'activate' | 'end' | 'rollback') => {
    if (!bundle || dirty) return;
    void run(async () => {
      const restored = kind === 'rollback'
        ? await f07f08Api.rollback(bundle.campaign.campaignId, bundle.campaign.version)
        : (await f07f08Api[kind](bundle.campaign.campaignId, bundle.campaign.version), null);
      await reloadCampaign(bundle.campaign.campaignId);
      const notices = {
        publish: 'Campaign published. A Store Admin can now make it live in the store.',
        withdraw: 'Campaign returned to draft. Choose a layout again before publishing.',
        activate: 'Campaign is now live in your store.',
        end: 'Campaign ended. Your store is showing its usual product catalogue.',
        rollback: restored?.defaultLayout
          ? 'Campaign stopped. Your store is showing its usual product catalogue.'
          : `Previous campaign restored. Customers are now seeing ${restored?.campaign?.name ?? 'the previous campaign'}.`,
      };
      setNotice(notices[kind]);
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
    <header className="f07-page-heading"><div><button type="button" className="f07-source-link" onClick={()=>requestDiscard(()=>{window.history.pushState({screen:'f06-recommendations'},'',sourceHref);window.dispatchEvent(new PopStateEvent('popstate'));window.scrollTo(0,0);})}>← Recommendations</button><h1>{tab === 'layout' ? 'Design layout' : 'Campaign review'}</h1><p className="f07-page-subtitle">{tab === 'layout' ? 'Arrange products for this store.' : 'Choose a layout, publish, then activate it for shoppers.'}</p></div><div className="f07-actions"><button className="f07-button" disabled={working} onClick={refresh}><RefreshCw size={15} />Refresh</button>{merchant && <button ref={createFocus} className="f07-button" disabled={working} onClick={() => requestDiscard(() => setCreateOpen(true))}><Plus size={16} />New campaign</button>}</div></header>
    {error && <div role="alert" className="f07-alert"><AlertCircle size={17} /><span>{error}</span></div>}
    {notice && <div role="status" className="f07-success"><CheckCircle2 size={16} /><span>{notice}</span></div>}
    {dirty && <div role="status" className="f07-unsaved-banner"><AlertCircle size={18} /><div><strong>Layout B có thay đổi chưa lưu</strong><span>Thay đổi sản phẩm, vị trí hoặc block hiện chỉ đang ở màn hình này. Hãy bấm <b>Save Layout B</b> để lưu; nếu chuyển campaign, refresh hoặc rời trang mà không lưu, các thay đổi sẽ bị mất.</span></div></div>}
    {loading ? <p role="status" className="f07-loading"><Loader2 size={20} className="animate-spin" />Loading your layouts…</p> : <>
      <div className="f07-context"><div><label className="f07-context-label" htmlFor="f07-campaign">CAMPAIGN</label><select id="f07-campaign" aria-label="Working campaign" value={selectedId ?? ''} disabled={working || !campaigns.length} onChange={e => chooseCampaign(Number(e.target.value))}>{!campaigns.length && <option value="">No campaigns yet</option>}{campaigns.map(item => <option key={item.campaignId} value={item.campaignId}>{item.name} · #{item.campaignId} · {item.status}</option>)}</select></div><div className="f07-context-meta">{bundle && <><LayoutStatus value={bundle.campaign.status} /><span>Snapshot #{bundle.campaign.snapshotId}</span></>}<span>{active?.defaultLayout ? 'Store: default layout' : 'Live on store: ' + (active?.campaign?.name || '—')}</span></div></div>
      {requestedSnapshot && bundle && bundle.campaign.snapshotId !== requestedSnapshot && <div className="f07-source-hint" role="status">The F06 source uses Snapshot #{requestedSnapshot}. This campaign uses Snapshot #{bundle.campaign.snapshotId}. Select a matching campaign or create a new one.</div>}
      <div className="f07-journey"><nav className="f07-tabs" aria-label="Layout and campaign views"><button role="tab" aria-selected={tab === 'layout'} onClick={() => setTab('layout')}><LayoutGrid size={17} />Layout design</button><button role="tab" aria-selected={tab === 'campaign'} onClick={() => setTab('campaign')}><Rocket size={17} />Campaign & launch</button></nav></div>
      {detailLoading ? <p role="status" className="f07-loading"><Loader2 size={20} className="animate-spin" />Loading this campaign…</p> : bundle && policy ? (tab === 'layout' ?
        <F07LayoutDesigner key={bundle.campaign.campaignId} a={bundle.a} b={bundle.b} policy={policy} recommendations={bundle.recommendations} placements={placements} dirty={dirty} canEdit={merchant && bundle.campaign.status === 'DRAFT'} campaignStatus={bundle.campaign.status} busy={working} onNext={() => { setTab('campaign'); window.scrollTo({ top: 0, behavior: 'smooth' }); }} onChange={setPlacements} onSave={save} onPreview={preview} onReady={ready} onAutoFill={autoFill} onReset={() => requestDiscard(() => setPlacements(bundle.b.placements))} /> :
        <F08CampaignPanel campaign={bundle.campaign} a={bundle.a} b={bundle.b} reports={bundle.reports} snapshot={snapshots.find(item => item.snapshotId === bundle.campaign.snapshotId)} dirty={dirty} busy={working} merchant={merchant} active={active} feedbackError={error} feedbackNotice={notice} onDecide={decide} onAction={campaignAction} onSimulate={simulate} onDesign={() => setTab('layout')} />
      ) : !campaigns.length ? <div className="f07-panel f07-empty"><LayoutGrid size={38} /><strong>Your first layout starts here</strong><p>{merchant ? 'Create a campaign from a ready snapshot. Baseline A is generated automatically, then you can build Layout B with approved F06 recommendations.' : 'A Merchandiser can create a campaign. Its A/B layouts will appear here for review.'}</p>{merchant && <button className="f07-button f07-primary" onClick={() => setCreateOpen(true)}><Plus size={15} />Create first campaign</button>}</div> : <div className="f07-panel f07-empty"><AlertCircle size={30} /><strong>Layout could not be loaded</strong><button className="f07-button" onClick={refresh}>Retry loading</button></div>}
    </>}
    <dialog ref={dialog} className="f07-modal f07-panel" onCancel={event => { if (busy) event.preventDefault(); else setCreateOpen(false); }} onClose={() => { setCreateOpen(false); createFocus.current?.focus(); }}>
      <form onSubmit={create}><div className="f07-panel-heading"><div><h2>Create a campaign</h2></div><button type="button" className="f07-icon-button" aria-label="Close create campaign" disabled={busy} onClick={() => setCreateOpen(false)}><X size={18} /></button></div>
        {error && !isNoTransactionDataMessage(error) && <p role="alert" className="f07-alert">{error}</p>}
        {error && isNoTransactionDataMessage(error) && <NoTransactionDataPanel />}
        <label className="f07-field">Campaign name<input autoFocus required maxLength={150} value={name} disabled={busy} onChange={e => setName(e.target.value)} placeholder="e.g. Weekend essentials" /></label>
        <label className="f07-field">Completed analysis<select required aria-label="Completed analysis" value={miningRunId} disabled={busy || !analyses.length} onChange={e => setMiningRunId(e.target.value)}><option value="" disabled>Select an analysis</option>{analyses.map(item => <option key={item.miningRunId} value={item.miningRunId}>Analysis #{item.miningRunId} · Snapshot #{item.snapshotId} · {item.snapshotRangeStart} – {item.snapshotRangeEnd}</option>)}</select></label>
        {recommendationsLoading && <p role="status" className="f07-muted">Checking approved recommendations…</p>}
        {recommendationsError && <p role="alert" className="f07-warning">Could not load recommendations: {recommendationsError}</p>}
        {createRecommendations && createRecommendations.miningRunId === selectedAnalysis?.miningRunId && policy && <p role="status" className="f07-muted">{initialRecommendationIds(createRecommendations.items, policy).length} approved groups ready for Layout B</p>}
        {analysesError && <div role="alert" className="f07-warning">{analysesError}<button type="button" className="f07-button" disabled={busy} onClick={() => void loadAnalyses()}>Retry</button></div>}
        {!analyses.length && !analysesError && <p className="f07-warning">No completed analysis is available. Run an analysis before creating a campaign.</p>}
        {snapshotError && <div role="alert" className="f07-warning">{snapshotError}<button type="button" className="f07-button" disabled={busy} onClick={() => void loadSnapshots()}>Retry</button></div>}
        {requestedSnapshot && snapshots.length > 0 && !snapshots.some(item => item.snapshotId === requestedSnapshot) && <p role="alert" className="f07-warning">Snapshot #{requestedSnapshot} from F06 is no longer ready. Check the F06 source or choose another snapshot before creating a campaign.</p>}
        {!snapshots.length && !snapshotError && <NoTransactionDataOr><p className="f07-warning">No ready snapshot is available. Create one in Utility Planner first.</p></NoTransactionDataOr>}
        <div className="f07-actions"><button type="button" className="f07-button" disabled={busy} onClick={() => setCreateOpen(false)}>Cancel</button><button className="f07-button f07-primary" disabled={busy || !name.trim() || !selectedAnalysis || !policy || recommendationsLoading || !!recommendationsError || createRecommendations?.miningRunId !== selectedAnalysis.miningRunId}>{busy ? <Loader2 size={15} className="animate-spin" /> : <Plus size={15} />}Create campaign</button></div>
      </form>
    </dialog>
    <dialog ref={discardDialog} className="f07-modal f07-panel" aria-labelledby="f07-discard-title" onCancel={event => { event.preventDefault(); cancelDiscard(); }} onClose={() => { if (discardOpen) cancelDiscard(); }}>
      <div className="f07-panel-heading"><div><h2 id="f07-discard-title">Bỏ các thay đổi chưa lưu?</h2></div><button type="button" className="f07-icon-button" aria-label="Đóng" onClick={cancelDiscard}><X size={18} /></button></div>
      <p className="f07-muted">Những thay đổi bạn vừa thực hiện trên Layout B chưa được lưu. Nếu bỏ thay đổi, bố cục sẽ quay lại phiên bản đã lưu gần nhất.</p>
      <div className="f07-actions"><button type="button" className="f07-button" onClick={cancelDiscard}>Tiếp tục chỉnh sửa</button><button type="button" className="f07-button f07-primary" onClick={confirmDiscard}>Bỏ thay đổi</button></div>
    </dialog>
  </div>;
}
