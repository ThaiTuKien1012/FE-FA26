import { isMerchandiser, merchandiserError } from '../../../utils/merchandiserCopy';
import { isNoTransactionDataMessage } from '../../guidance/noTransactionData';
import { NoTransactionDataOr, NoTransactionDataPanel } from '../../guidance/NoTransactionDataPanel';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, LayoutGrid, Loader2, Plus, RefreshCw, Rocket, X } from 'lucide-react';
import { formatDateTime } from '../../../utils/dateTime';
import { authService } from '../../../services/authService';
import { f07f08Api, trimCampaignRejectionFeedback, type PriorityMode, type CampaignSource, type ActiveLayout, type AnalysisOption, type CampaignReport, type CampaignView, type LayoutPolicy, type LayoutSnapshot, type LayoutView, type RecommendationOption } from '../f07f08.api';
import { analysisErrorMessage, analysisOptionLabel, campaignSourceLabel, isAnalysisSelectable, preselectedAnalysisId, recommendationScope, requestedAnalysisWarning, shouldReloadAnalyses } from '../f07.analysis';
import { addPlacements, draftErrors, initialRecommendationIds, layoutEditorPolicy, matchingReport, placementRequest, samePlacements, type DraftPlacement } from '../f07.designer';
import { simulationUnavailableReason } from '../f08.simulation';
import { campaignValidationMessage } from '../f08.validation';
import { F07LayoutDesigner, LayoutStatus } from './F07LayoutDesigner';
import { F08CampaignRejectionHistory } from './F08CampaignRejectionHistory';
import { F08LayoutPromotions } from './F08LayoutPromotions';
import { F08CampaignPanel } from './F08CampaignPanel';
import { getPathForScreen } from '../../../utils/navigationRouter';
import './F07Workspace.css';

interface Bundle {
  campaign: CampaignView; a: LayoutView; b: LayoutView;
  recommendations: RecommendationOption[]; reports: CampaignReport[];
}
function isPromotionValidation(error: unknown): error is Error & { code: string } {
  return error instanceof Error && ['PROMOTION_VALIDATION_FAILED', 'PROMOTION_BELOW_COST']
    .includes((error as Error & { code?: string }).code ?? '');
}
const message = (error: unknown, creating = false) => isPromotionValidation(error) ? error.message
  : analysisErrorMessage(error, { creating }) ?? merchandiserError(error, 'Unable to complete this action. Refresh to check the current state.');

export function F07F08WorkspaceView() {
  const sourceQuery = new URLSearchParams(window.location.search);
  const requestedSnapshot = /^\d+$/.test(sourceQuery.get('snapshotId') || '') ? Number(sourceQuery.get('snapshotId')) : null;
  const sourceRun = /^\d+$/.test(sourceQuery.get('miningRunId') || '') ? Number(sourceQuery.get('miningRunId')) : null;
  const sourceHref = `${getPathForScreen('f06-recommendations')}${sourceRun ? `?miningRunId=${sourceRun}` : ''}`;
  const user = authService.getCurrentUser();
  const merchant = user?.role === 'Merchandiser';
  const storeAdmin = user?.role === 'Store Admin';
  const [policy, setPolicy] = useState<LayoutPolicy | null>(null);
  const [campaigns, setCampaigns] = useState<CampaignView[]>([]);
  const [snapshots, setSnapshots] = useState<LayoutSnapshot[]>([]);
  const [analyses, setAnalyses] = useState<AnalysisOption[]>([]);
  const [analysesLoaded, setAnalysesLoaded] = useState(false);
  const [analysisError, setAnalysisError] = useState('');
  const [snapshotError, setSnapshotError] = useState('');
  const [active, setActive] = useState<ActiveLayout | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [bundle, setBundle] = useState<Bundle | null>(null);
  const [side, setSide] = useState<'A' | 'B'>('B');
  const [campaignSource, setCampaignSource] = useState<CampaignSource>('ANALYSIS');
  const [priorityMode, setPriorityMode] = useState<PriorityMode>('COMBINED');
  const [belowCost, setBelowCost] = useState(false);
  const [placements, setPlacements] = useState<DraftPlacement[]>([]);
  const [tab, setTab] = useState<'layout' | 'campaign'>('layout');
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [publishOpen, setPublishOpen] = useState(false);
  const [publishError, setPublishError] = useState('');
  const [promotionSearchRequested, setPromotionSearchRequested] = useState(false);
  const publishDialog = useRef<HTMLDialogElement>(null);
  const promotionSearchRef = useRef<HTMLInputElement>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [rejection, setRejection] = useState<{ campaignId: number; version: number } | null>(null);
  const [rejectionFeedback, setRejectionFeedback] = useState('');
  const [rejectionError, setRejectionError] = useState('');
  const [discardOpen, setDiscardOpen] = useState(false);
  const [name, setName] = useState('');
  const [analysisId, setAnalysisId] = useState('');
  const [createRecommendations, setCreateRecommendations] = useState<{ miningRunId: number; items: RecommendationOption[] } | null>(null);
  const [recommendationsLoading, setRecommendationsLoading] = useState(false);
  const [recommendationRefresh, setRecommendationRefresh] = useState(0);
  const [recommendationsError, setRecommendationsError] = useState('');
  const detailRequest = useRef<AbortController | null>(null);
  const actionLock = useRef(false);
  const alive = useRef(true);
  const createFocus = useRef<HTMLButtonElement | null>(null);
  const dialog = useRef<HTMLDialogElement | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const rejectDialog = useRef<HTMLDialogElement | null>(null);
  const discardDialog = useRef<HTMLDialogElement | null>(null);
  const pendingDiscard = useRef<(() => void) | null>(null);
  const feedback = trimCampaignRejectionFeedback(rejectionFeedback);
  const feedbackLength = Array.from(feedback).length;
  const feedbackValid = feedbackLength >= 5 && feedbackLength <= 1000;
  const unresolvedRejection = bundle?.campaign.status === 'DRAFT' ? bundle.campaign.unresolvedRejection : null;
  const targetLayout = bundle && (bundle.campaign.source && side === 'A' ? bundle.a : bundle.b);
  const dirty = !!targetLayout && !samePlacements(placements, targetLayout.placements);
  const working = loading || detailLoading || busy;
  const selectedLayout = bundle?.campaign.decision === 'KEEP_A' ? bundle.a
    : bundle?.campaign.decision === 'CHOOSE_B' && bundle.campaign.layoutBId !== null ? bundle.b : null;
  const canPublish = merchant && bundle?.campaign.status === 'DRAFT' && !dirty && !working
    && selectedLayout?.status === 'READY' && selectedLayout.valid;

  const overview = useCallback(async (signal?: AbortSignal) => {
    const [nextPolicy, nextCampaigns, nextActive] = await Promise.all([f07f08Api.policy(signal), f07f08Api.campaigns(signal), f07f08Api.activeLayout(signal)]);
    if (!alive.current || signal?.aborted) return;
    setPolicy(nextPolicy); setCampaigns(nextCampaigns.items); setActive(nextActive);
    setSelectedId(current => current && nextCampaigns.items.some(item => item.campaignId === current) ? current
      : (sourceRun !== null ? nextCampaigns.items.find(item => item.miningRunId === sourceRun) : undefined)?.campaignId
      ?? nextCampaigns.items.find(item => item.snapshotId === requestedSnapshot)?.campaignId ?? nextCampaigns.items[0]?.campaignId ?? null);
  }, [requestedSnapshot, sourceRun]);

  // Snapshot training ranges for the F08 simulation dates (a legacy campaign has no Analysis summary).
  const loadSnapshots = useCallback(async (signal?: AbortSignal) => {
    try {
      const result = await f07f08Api.snapshots(signal);
      if (!alive.current || signal?.aborted) return;
      const ready = result.items.filter(item => item.status === 'READY');
      setSnapshots(ready); setSnapshotError('');
    } catch (e) { if (alive.current && !signal?.aborted) setSnapshotError(message(e)); }
  }, []);

  const loadAnalyses = useCallback(async (signal?: AbortSignal) => {
    try {
      const result = await f07f08Api.analyses(signal);
      if (!alive.current || signal?.aborted) return;
      setAnalyses(result.items);
      setAnalysisError(''); setAnalysesLoaded(true);
      setAnalysisId(current => {
        const kept = result.items.find(item => String(item.miningRunId) === current);
        if (kept && isAnalysisSelectable(kept)) return current;
        const matchingSnapshot = sourceRun === null && requestedSnapshot !== null
          ? result.items.find(item => item.snapshotId === requestedSnapshot && isAnalysisSelectable(item))
          : undefined;
        const next = matchingSnapshot?.miningRunId ?? preselectedAnalysisId(result.items, sourceRun);
        return next === null ? '' : String(next);
      });
    } catch (e) { if (alive.current && !signal?.aborted) { setAnalysisError(message(e)); setAnalysesLoaded(true); } }
  }, [requestedSnapshot, sourceRun]);

  const loadDetails = useCallback(async (id: number, keepSide?: 'A' | 'B') => {
    detailRequest.current?.abort();
    const controller = new AbortController(); detailRequest.current = controller;
    const signal = controller.signal;
    setDetailLoading(true); setBundle(null); setPlacements([]);
    try {
      const campaign = await f07f08Api.campaign(id, signal);
      const aRequest = f07f08Api.layout(campaign.layoutAId, signal);
      const operational = campaign.layoutBId === null;
      const [a, b, recommendations, reports] = await Promise.all([
        aRequest, campaign.layoutBId === null ? aRequest : f07f08Api.layout(campaign.layoutBId, signal),
        operational ? { items: [] } : f07f08Api.recommendations(recommendationScope(campaign), signal),
        operational ? { items: [] } : f07f08Api.reports(id, signal)
      ]);
      signal.throwIfAborted();
      if (!alive.current) return;
      setBundle({ campaign, a, b, recommendations: recommendations.items, reports: reports.items });
      const nextSide = operational ? 'A' : campaign.source ? keepSide ?? 'B' : 'B';
      setSide(nextSide);
      setPlacements((nextSide === 'A' ? a : b).placements);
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
    if (merchant) void loadAnalyses(controller.signal);
    return () => { alive.current = false; controller.abort(); detailRequest.current?.abort(); };
  }, [overview, loadSnapshots, loadAnalyses, merchant]);
  useEffect(() => { if (selectedId !== null) void loadDetails(selectedId); }, [selectedId, loadDetails]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  useEffect(() => {
    if (publishOpen) publishDialog.current?.showModal();
    else publishDialog.current?.close();
  }, [publishOpen]);
  useEffect(() => {
    const input = promotionSearchRef.current;
    if (promotionSearchRequested && tab === 'layout' && input) {
      input.scrollIntoView({ block: 'center' });
      input.focus({ preventScroll: true });
      setPromotionSearchRequested(false);
    }
  }, [promotionSearchRequested, tab, side]);
  useEffect(() => {
    if (createOpen) dialog.current?.showModal();
    else dialog.current?.close();
  }, [createOpen]);
  useEffect(() => {
    if (!showHistory || tab !== 'campaign' || !bundle) return;
    const heading = document.getElementById('f08-rejection-history-title');
    heading?.focus();
    heading?.scrollIntoView({ block: 'start' });
    setShowHistory(false);
  }, [showHistory, tab, bundle]);
  useEffect(() => {
    if (rejection) rejectDialog.current?.showModal();
    else rejectDialog.current?.close();
  }, [rejection]);
  useEffect(() => {
    if (discardOpen) discardDialog.current?.showModal();
    else discardDialog.current?.close();
  }, [discardOpen]);
  useEffect(() => {
    if (!createOpen || !analysisId || (policy?.phase3Capacity && campaignSource === 'OPERATIONAL')) return;
    const controller = new AbortController();
    const miningRunId = Number(analysisId);
    setCreateRecommendations(null); setRecommendationsError(''); setRecommendationsLoading(true);
    void f07f08Api.recommendations({ miningRunId }, controller.signal)
      .then(result => { if (!controller.signal.aborted) setCreateRecommendations({ miningRunId, items: result.items }); })
      .catch(error => {
        if (controller.signal.aborted) return;
        setRecommendationsError(message(error, true));
        if (shouldReloadAnalyses(error)) void loadAnalyses();
      })
      .finally(() => { if (!controller.signal.aborted) setRecommendationsLoading(false); });
    return () => controller.abort();
  }, [createOpen, analysisId, loadAnalyses, recommendationRefresh, campaignSource, policy?.phase3Capacity]);

  const run = async (action: () => Promise<void>, onError?: (error: unknown) => boolean) => {
    if (actionLock.current) return;
    actionLock.current = true; setBusy(true); setError(''); setNotice('');
    try { await action(); }
    catch (e) {
      if (!alive.current) return;
      if (onError?.(e)) return;
      const validation = campaignValidationMessage(e);
      if (validation) { setError(validation); return; }
      if ((e as { code?: string })?.code === 'RECOMMENDATION_NOT_FROM_ANALYSIS' && selectedId !== null) {
        await loadDetails(selectedId);
        if (alive.current) setError(message(e));
      } else if ((e as { status?: number })?.status === 409 && selectedId !== null) {
        if (isPromotionValidation(e)) { setError(message(e)); return; }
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
  const refresh = () => requestDiscard(() => { void run(async () => { await overview(); await loadSnapshots(); if (merchant) await loadAnalyses(); if (selectedId !== null) await loadDetails(selectedId); }); });
  const chooseCampaign = (id: number) => requestDiscard(() => { setBelowCost(false); setError(''); setNotice(''); setSelectedId(id); });
  const reloadCampaign = async (id: number) => {
    const [loaded] = await Promise.all([loadDetails(id, side), overview()]);
    if (!loaded) throw new Error('The change may have been saved, but its current state could not be loaded. Refresh before submitting another change.');
  };
  const save = () => {
    if (!bundle || !policy || !dirty || !merchant || bundle.campaign.status !== 'DRAFT') return;
    if (!targetLayout) return;
    const errors = bundle.campaign.source ? [] : draftErrors(placements, policy);
    if (errors.length) { setError(errors.join(' ')); return; }
    void run(async () => {
      const saved = await f07f08Api.savePlacements(targetLayout.layoutId, targetLayout.version, placements.map(placementRequest));
      if (!alive.current) return;
      setPlacements(saved.placements);
      setBundle(current => current && (bundle.campaign.source && side === 'A'
        ? { ...current, a: saved } : { ...current, b: saved }));
      const campaign = await f07f08Api.campaign(bundle.campaign.campaignId);
      if (!alive.current) return;
      setBundle(current => current && { ...current, campaign });
      setCampaigns(current => current.map(item => item.campaignId === campaign.campaignId ? campaign : item));
      setNotice(`Layout ${targetLayout.role} saved. Scores and validation are up to date.`);
    });
  };
  const ready = () => { if (!bundle || !targetLayout) return; void run(async () => {
    await f07f08Api.ready(targetLayout.layoutId, targetLayout.version);
    await reloadCampaign(bundle.campaign.campaignId);
    setNotice(`Layout ${targetLayout.role} is ready for the campaign decision.`);
  }); };
  const autoFill = () => {
    if (!bundle || !policy || !merchant || placements.length || bundle.campaign.status !== 'DRAFT') return;
    if (dirty && !window.confirm('Replace your unsaved Layout B changes with approved F06 recommendations?')) return;
    const ids = initialRecommendationIds(bundle.recommendations, layoutEditorPolicy(policy, Boolean(bundle.campaign.source), 'B'));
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
    if (!targetLayout) return;
    if (bundle.campaign.source) {
      const checked = await f07f08Api.preview(targetLayout.layoutId);
      setBundle(previous => previous && (side === 'A' ? { ...previous, a: checked } : { ...previous, b: checked }));
      setPlacements(checked.placements);
      setNotice(checked.valid ? 'Saved layout passed validation.' : 'Validation found issues. Review the highlighted blocks.');
      return;
    }
    const b = await f07f08Api.preview(bundle.b.layoutId);
    const options = await f07f08Api.recommendations(recommendationScope(bundle.campaign));
    setBundle({ ...bundle, b, recommendations: options.items }); setPlacements(b.placements);
    setNotice(b.valid ? 'Saved layout is valid. Recommendations were rechecked.' : 'Validation found issues. Review the highlighted blocks.');
  }); };
  const create = (event: React.FormEvent) => {
    event.preventDefault();
    const analysis = analyses.find(item => String(item.miningRunId) === analysisId);
    if (!name.trim() || !policy) return;
    const modern = Boolean(policy.phase3Capacity);
    const operational = modern && campaignSource === 'OPERATIONAL';
    if (!operational && (!analysis || (!modern && !isAnalysisSelectable(analysis))
      || createRecommendations?.miningRunId !== analysis.miningRunId)) return;
    const recommendationIds = operational ? [] : initialRecommendationIds(createRecommendations?.items ?? [], layoutEditorPolicy(policy, modern, 'B'));
    void run(async () => {
      const created = modern ? await f07f08Api.createPriorityCampaign({
        name: name.trim(), source: campaignSource, priorityMode,
        ...(operational ? {} : { miningRunId: analysis!.miningRunId, recommendationIds }),
      }) : await f07f08Api.createCampaign(name.trim(), analysis!.miningRunId, recommendationIds);
      setCreateOpen(false); setName(''); await overview(); setSelectedId(created.campaignId); setTab('layout');
      setNotice(operational ? 'Operational campaign created. Add eligible products to Layout A.' : recommendationIds.length
        ? `Campaign created with ${recommendationIds.length} approved recommendation ${recommendationIds.length === 1 ? 'group' : 'groups'} in Layout B. Review the arrangement before marking it ready.`
        : 'Campaign created. No approved recommendations of this Analysis fit Layout B yet.');
    }, e => {
      // Creation errors stay in the dialog; they never reload the selected campaign.
      setError(message(e, true));
      if (shouldReloadAnalyses(e)) void loadAnalyses();
      // Availability can change after opening the dialog even if the Analysis stays valid.
      const failure = e as { status?: number; code?: string };
      if (failure.status === 409 && !failure.code) {
        setCreateRecommendations(null);
        setRecommendationRefresh(value => value + 1);
      }
      return true;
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
  const findPromotionProduct = (role: 'A' | 'B') => {
    if (!bundle || !merchant || working || bundle.campaign.status !== 'DRAFT') return;
    if (tab === 'layout' && side === role && promotionSearchRef.current) {
      promotionSearchRef.current.scrollIntoView({ block: 'center' });
      promotionSearchRef.current.focus({ preventScroll: true });
      return;
    }
    if (dirty) return;
    setSide(role);
    setPlacements((role === 'A' ? bundle.a : bundle.b).placements);
    setTab('layout');
    setPromotionSearchRequested(true);
  };
  const confirmPublish = () => {
    if (!bundle || !canPublish || !publishOpen) return;
    setPublishError('');
    void run(async () => {
      const campaign = await f07f08Api.publish(bundle.campaign.campaignId, bundle.campaign.version);
      if (!alive.current) return;
      setBundle(current => current?.campaign.campaignId === campaign.campaignId ? { ...current, campaign } : current);
      setCampaigns(current => current.map(item => item.campaignId === campaign.campaignId ? campaign : item));
      setPublishOpen(false);
      setNotice('Campaign published. A Store Admin must activate it before shoppers see this layout.');
    }, cause => {
      const validation = campaignValidationMessage(cause, selectedLayout?.placements);
      if (validation) { setPublishError(validation); return true; }
      if (!isPromotionValidation(cause) && (cause as { status?: number })?.status === 409) {
        setPublishOpen(false);
        return false;
      }
      setPublishError(message(cause));
      return true;
    });
  };
  const campaignAction = (kind: 'publish' | 'withdraw' | 'activate' | 'end' | 'rollback') => {
    if (!bundle || dirty) return;
    if (kind === 'publish') {
      if (canPublish) { setPublishError(''); setPublishOpen(true); }
      return;
    }
    void run(async () => {
      let restored: Awaited<ReturnType<typeof f07f08Api.rollback>> | null = null;
      if (kind === 'rollback') restored = await f07f08Api.rollback(bundle.campaign.campaignId, bundle.campaign.version);
      else if (kind === 'activate') {
        await f07f08Api.activate(bundle.campaign.campaignId, bundle.campaign.version, belowCost ? true : undefined);
        setBelowCost(false);
      } else await f07f08Api[kind](bundle.campaign.campaignId, bundle.campaign.version);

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
  const openRejection = () => {
    if (!storeAdmin || !bundle || bundle.campaign.status !== 'PUBLISHED' || working || dirty) return;
    setRejectionFeedback('');
    setRejectionError('');
    setRejection({ campaignId: bundle.campaign.campaignId, version: bundle.campaign.version });
  };
  const reject = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!storeAdmin || !rejection || actionLock.current || !bundle || bundle.campaign.status !== 'PUBLISHED') return;
    if (!feedbackValid) {
      setRejectionError('Enter 5–1000 characters of rejection feedback.');
      return;
    }
    setRejectionError('');
    void run(async () => {
      const campaign = await f07f08Api.reject(rejection.campaignId, rejection.version, feedback);
      if (!alive.current) return;
      setBundle(current => current && current.campaign.campaignId === campaign.campaignId ? { ...current, campaign } : current);
      setCampaigns(current => current.map(item => item.campaignId === campaign.campaignId ? campaign : item));
      setRejection(null);
      setNotice('Campaign returned to draft.');
    }, cause => {
      if ((cause as { status?: number })?.status === 409) {
        setRejection(null);
        return false;
      }
      setRejectionError(message(cause));
      return true;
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

  const openCampaignAnalytics = () => {
    if (!bundle) return;
    const href = `${getPathForScreen('f11-dashboard')}?campaignId=${bundle.campaign.campaignId}`;
    requestDiscard(() => {
      window.history.pushState({ screen: 'f11-dashboard' }, '', href);
      window.dispatchEvent(new PopStateEvent('popstate'));
      window.scrollTo(0, 0);
    });
  };

  if (!user || !['Merchandiser', 'Store Admin'].includes(user.role)) return <p role="alert">Sign in with a Store staff account to view layouts.</p>;
  return <div className="f07-workspace">
    <header className="f07-page-heading">
      <div><button type="button" className="f07-source-link" onClick={()=>requestDiscard(()=>{window.history.pushState({screen:'f06-recommendations'},'',sourceHref);window.dispatchEvent(new PopStateEvent('popstate'));window.scrollTo(0,0);})}>← Recommendations</button><h1>{tab === 'layout' ? 'Design layout' : 'Campaign review'}</h1><p className="f07-page-subtitle">{tab === 'layout' ? 'Arrange products for this store.' : 'Choose a layout, publish, then activate it for shoppers.'}</p></div>
      <div className="f07-actions">
        {tab === 'campaign' && bundle && <button className="f07-button" disabled={working} onClick={openCampaignAnalytics}>Campaign analytics</button>}
        <button className="f07-button" disabled={working} onClick={refresh}><RefreshCw size={15} />Refresh</button>
        {merchant && <button ref={createFocus} className="f07-button" disabled={working} onClick={() => requestDiscard(() => setCreateOpen(true))}><Plus size={16} />New campaign</button>}
      </div>
    </header>
    {error && <div role="alert" className="f07-alert"><AlertCircle size={17} /><span>{error}</span></div>}
    {notice && <div role="status" className="f07-success"><CheckCircle2 size={16} /><span>{notice}</span></div>}
    {dirty && <div role="status" className="f07-unsaved-banner"><AlertCircle size={18} /><div><strong>Layout B has unsaved changes</strong><span>Product, position and block edits are saved only when you select <b>Save Layout B</b>. Switching campaigns, refreshing or leaving before saving will discard your edits.</span></div></div>}
    {loading ? <p role="status" className="f07-loading"><Loader2 size={20} className="animate-spin" />Loading your layouts…</p> : <>
      <div className="f07-context"><div><label className="f07-context-label" htmlFor="f07-campaign">CAMPAIGN</label><select id="f07-campaign" aria-label="Working campaign" value={selectedId ?? ''} disabled={working || !campaigns.length} onChange={e => chooseCampaign(Number(e.target.value))}>{!campaigns.length && <option value="">No campaigns yet</option>}{campaigns.map(item => <option key={item.campaignId} value={item.campaignId}>{item.name} · #{item.campaignId} · {item.status}{merchant && item.status === 'DRAFT' && item.unresolvedRejection ? ' · Changes requested' : ''}</option>)}</select></div><div className="f07-context-meta">{bundle && <><LayoutStatus value={bundle.campaign.status} /><span data-campaign-source>{campaignSourceLabel(bundle.campaign)}</span>{bundle.campaign.source !== 'OPERATIONAL' && <span>Snapshot #{bundle.campaign.snapshotId}</span>}</>}<span>{active?.defaultLayout ? 'Store: default layout' : 'Live on store: ' + (active?.campaign?.name || '—')}</span></div></div>
      {sourceRun !== null && bundle && bundle.campaign.miningRunId !== sourceRun && <div className="f07-source-hint" role="status">The F06 source uses Analysis #{sourceRun}. This campaign uses {bundle.campaign.miningRunId == null ? 'no Analysis (legacy)' : `Analysis #${bundle.campaign.miningRunId}`}. Select a matching campaign or create a new one.</div>}
      {sourceRun === null && requestedSnapshot && bundle && bundle.campaign.snapshotId !== requestedSnapshot && <div className="f07-source-hint" role="status">The F06 source uses Snapshot #{requestedSnapshot}. This campaign uses Snapshot #{bundle.campaign.snapshotId}. Select a matching campaign or create a new one.</div>}
      {unresolvedRejection && <section className="f07-unsaved-banner f08-rejection-banner" aria-labelledby="f08-active-feedback-title">
        <AlertCircle size={18} aria-hidden="true" />
        <div>
          <h2 id="f08-active-feedback-title"><strong>Changes requested by Store Admin</strong></h2>
          <p className="f08-rejection-text">{unresolvedRejection.feedback}</p>
          <p className="f08-rejection-meta">
            <time dateTime={unresolvedRejection.occurredAt}>{formatDateTime(unresolvedRejection.occurredAt, 'Asia/Ho_Chi_Minh', true)} ICT</time>
            {' · '}Store Admin #{unresolvedRejection.actorId}
            {' · '}Campaign version {unresolvedRejection.campaignVersion}
            {' · '}Layout #{unresolvedRejection.layoutId}, revision {unresolvedRejection.layoutVersion}
          </p>
          <button type="button" className="f07-button" onClick={() => { setTab('campaign'); setShowHistory(true); }}>View rejection history</button>
        </div>
      </section>}
      <div className="f07-journey"><nav className="f07-tabs" aria-label="Layout and campaign views"><button role="tab" aria-selected={tab === 'layout'} onClick={() => setTab('layout')}><LayoutGrid size={17} />Layout design</button><button role="tab" aria-selected={tab === 'campaign'} onClick={() => setTab('campaign')}><Rocket size={17} />Campaign & launch</button></nav></div>
      {detailLoading ? <p role="status" className="f07-loading"><Loader2 size={20} className="animate-spin" />Loading this campaign…</p> : bundle && policy ? (tab === 'layout' ?
        <F07LayoutDesigner key={bundle.campaign.campaignId} a={bundle.a} b={bundle.b} policy={policy}
          recommendations={bundle.recommendations} placements={placements} dirty={dirty}
          canEdit={merchant && bundle.campaign.status === 'DRAFT'} campaignStatus={bundle.campaign.status} busy={working}
          priority={bundle.campaign.source ? {
            role: side, promotionSearchRef, onFindPromotionProduct: () => findPromotionProduct(side), hasLayoutB: bundle.campaign.layoutBId !== null,
            onRole: next => requestDiscard(() => {
              setSide(next); setPlacements((next === 'A' ? bundle.a : bundle.b).placements);
            }),
            promotions: <F08LayoutPromotions key={`${bundle.campaign.campaignId}:${side}`}
              campaignId={bundle.campaign.campaignId} layouts={[side === 'A' ? bundle.a : bundle.b]}
              selectedLayoutId={targetLayout?.layoutId ?? null}
              editable={merchant && bundle.campaign.status === 'DRAFT'} disabled={working || dirty}
              onFindProduct={findPromotionProduct} />,
          } : undefined}
          onNext={() => { setTab('campaign'); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
          onChange={setPlacements} onSave={save} onPreview={preview} onReady={ready} onAutoFill={autoFill}
          onReset={() => requestDiscard(() => setPlacements((targetLayout ?? bundle.b).placements))} /> :
        <><div>{bundle.campaign.source === 'OPERATIONAL' ? <section className="f07-panel f07-campaign-card">
          <h2>Operational Campaign · Layout A</h2>
          <p className="f07-muted">Operational campaigns use Layout A without offline simulation.</p>
          <p className="f07-muted">Layout A: <LayoutStatus value={bundle.a.status} />
            {bundle.campaign.decision === 'KEEP_A' ? ' · Selected for publication' : ' · No layout selected'}</p>
          {bundle.campaign.status === 'DRAFT' && merchant && !canPublish && !working && <p className="f07-muted">
            {dirty ? 'Save your layout changes first.' : !bundle.a.valid || bundle.a.status !== 'READY'
              ? 'Resolve layout validation and mark Layout A ready to publish.'
              : 'Choose Layout A before publishing.'}
          </p>}
          {!bundle.a.valid && bundle.a.validationErrors.length > 0 && <ul className="f07-validation">
            {bundle.a.validationErrors.map(issue => <li key={issue}>{issue}</li>)}
          </ul>}
          {bundle.campaign.status === 'PUBLISHED' && <p role="status">Published — waiting for Store Admin activation.
            The storefront still shows: {active?.campaign?.name ?? 'default catalog'}.</p>}
          {merchant && bundle.campaign.status === 'DRAFT' && <>
            <button type="button" className="f07-button" disabled={working || dirty || !bundle.a.valid || bundle.a.status !== 'READY' || bundle.campaign.decision === 'KEEP_A'} onClick={() => decide('KEEP_A', null)}>Choose Layout A</button>
            <button type="button" className="f07-button f07-primary" disabled={!canPublish} onClick={() => campaignAction('publish')}>Publish campaign</button>
          </>}
          {merchant && bundle.campaign.status === 'PUBLISHED' && <button className="f07-button" disabled={working} onClick={() => campaignAction('withdraw')}>Withdraw to draft</button>}
          {storeAdmin && bundle.campaign.status === 'PUBLISHED' && <>
            <button className="f07-button" disabled={working} onClick={openRejection}>Reject campaign</button>
            <button className="f07-button f07-primary" disabled={working} onClick={() => campaignAction('activate')}>Activate campaign</button>
          </>}
          {storeAdmin && bundle.campaign.status === 'ACTIVE' && <>
            <button className="f07-button" disabled={working} onClick={() => campaignAction('end')}>End campaign</button>
            <button className="f07-button" disabled={working} onClick={() => campaignAction('rollback')}>Restore previous campaign</button>
          </>}
          <F08CampaignRejectionHistory campaignId={bundle.campaign.campaignId} version={bundle.campaign.version} />
        </section> : <F08CampaignPanel campaign={bundle.campaign} a={bundle.a} b={bundle.b} reports={bundle.reports} snapshot={snapshots.find(item => item.snapshotId === bundle.campaign.snapshotId)} dirty={dirty} busy={working} merchant={merchant} storeAdmin={storeAdmin} active={active} feedbackError={error} feedbackNotice={notice} onDecide={decide} onAction={campaignAction} onReject={openRejection} onSimulate={simulate} onDesign={() => setTab('layout')} />}</div>
        {bundle.campaign.source && <>
          {storeAdmin && bundle.campaign.status === 'PUBLISHED' && <label className="f07-field">
            <input type="checkbox" checked={belowCost} disabled={working} onChange={e => setBelowCost(e.target.checked)} />
            Approve below-cost offers for this activation
          </label>}
          <F08LayoutPromotions key={bundle.campaign.campaignId} campaignId={bundle.campaign.campaignId}
            layouts={bundle.campaign.layoutBId === null ? [bundle.a] : [bundle.a, bundle.b]}
            selectedLayoutId={bundle.campaign.selectedLayoutId} editable={merchant && bundle.campaign.status === 'DRAFT'}
            disabled={working || dirty} onFindProduct={findPromotionProduct} />
        </>}</>
      ) : !campaigns.length ? <div className="f07-panel f07-empty"><LayoutGrid size={38} /><strong>Your first layout starts here</strong><p>{merchant ? 'Create a campaign from a completed Analysis. Baseline A is generated automatically, then you can build Layout B with approved F06 recommendations.' : 'A Merchandiser can create a campaign. Its A/B layouts will appear here for review.'}</p>{merchant && <button className="f07-button f07-primary" onClick={() => setCreateOpen(true)}><Plus size={15} />Create first campaign</button>}</div> : <div className="f07-panel f07-empty"><AlertCircle size={30} /><strong>Layout could not be loaded</strong><button className="f07-button" onClick={refresh}>Retry loading</button></div>}
    </>}
    <dialog ref={dialog} className="f07-modal f07-panel" onCancel={event => { if (busy) event.preventDefault(); else setCreateOpen(false); }} onClose={() => { setCreateOpen(false); createFocus.current?.focus(); }}>
      <form onSubmit={create}><div className="f07-panel-heading"><div><h2>Create a campaign</h2></div><button type="button" className="f07-icon-button" aria-label="Close create campaign" disabled={busy} onClick={() => setCreateOpen(false)}><X size={18} /></button></div><p className="f07-muted">{campaignSource === 'OPERATIONAL' && policy?.phase3Capacity ? 'Create Layout A using eligible priority products and product promotions.' : 'Choose a completed Analysis and optionally start Layout B with its approved recommendations.'}</p>
        {error && !isNoTransactionDataMessage(error) && <p role="alert" className="f07-alert">{error}</p>}
        {error && isNoTransactionDataMessage(error) && <NoTransactionDataPanel />}
        <label className="f07-field">Campaign name<input autoFocus required maxLength={150} value={name} disabled={busy} onChange={e => setName(e.target.value)} placeholder="e.g. Weekend essentials" /></label>
        {policy?.phase3Capacity && <>
          <label className="f07-field">Campaign source<select value={campaignSource} onChange={e => setCampaignSource(e.target.value as CampaignSource)}>
            <option value="ANALYSIS">Analysis-based campaign</option><option value="OPERATIONAL">Operational campaign</option>
          </select></label>
          <label className="f07-field">Priority suggestions<select value={priorityMode} onChange={e => setPriorityMode(e.target.value as PriorityMode)}>
            <option value="COMBINED">Expiry and Seasonal</option><option value="EXPIRY_ONLY">Expiry only</option><option value="SEASONAL_ONLY">Seasonal only</option>
          </select></label>
        </>}
        {(!policy?.phase3Capacity || campaignSource !== 'OPERATIONAL') && <>
        <label className="f07-field">Analysis<select required aria-label="Analysis" value={analysisId} disabled={busy || !analyses.length} onChange={e => setAnalysisId(e.target.value)}><option value="" disabled>Select a completed Analysis</option>{analyses.map(item => <option key={item.miningRunId} value={item.miningRunId} disabled={!policy?.phase3Capacity && !isAnalysisSelectable(item)}>{analysisOptionLabel(item)}</option>)}</select></label>
        {analyses.length > 0 && !analyses.some(isAnalysisSelectable) && <p role="status" className="f07-warning">No Analysis has approved recommendations yet. Approve recommendations in F06 first.</p>}
        {recommendationsLoading && <p role="status" className="f07-muted">Checking approved recommendations…</p>}
        {recommendationsError && <p role="alert" className="f07-warning">Could not load recommendations: {recommendationsError}</p>}
        {createRecommendations?.miningRunId === Number(analysisId) && policy && <p role="status" className="f07-muted">{initialRecommendationIds(createRecommendations.items, layoutEditorPolicy(policy, Boolean(policy.phase3Capacity), 'B')).length} approved recommendation groups will be added to Layout B automatically. You can adjust them after creating the campaign.</p>}
        {analysisError && <div role="alert" className="f07-warning">{analysisError}<button type="button" className="f07-button" disabled={busy} onClick={() => void loadAnalyses()}>Retry</button></div>}
        {analysesLoaded && !analysisError && analyses.length > 0 && requestedAnalysisWarning(analyses, sourceRun) && <p role="alert" className="f07-warning">{requestedAnalysisWarning(analyses, sourceRun)}</p>}
        {analysesLoaded && !analyses.length && !analysisError && <NoTransactionDataOr><p className="f07-warning">No completed Analysis is available. Run one in Product Combination Analysis and approve its recommendations first.</p></NoTransactionDataOr>}
        {snapshotError && <div role="alert" className="f07-warning">{snapshotError}<button type="button" className="f07-button" disabled={busy} onClick={() => void loadSnapshots()}>Retry</button></div>}
        {requestedSnapshot && snapshots.length > 0 && !snapshots.some(item => item.snapshotId === requestedSnapshot) && <p role="alert" className="f07-warning">Snapshot #{requestedSnapshot} from F06 is no longer ready. Check the F06 source or choose another snapshot before creating a campaign.</p>}
        {!(policy?.phase3Capacity && campaignSource === 'OPERATIONAL') && !snapshots.length && !snapshotError && <NoTransactionDataOr><p className="f07-warning">No ready snapshot is available. Create one in Utility Planner first.</p></NoTransactionDataOr>}
        </>}
        <div className="f07-actions"><button type="button" className="f07-button" disabled={busy} onClick={() => setCreateOpen(false)}>Cancel</button><button className="f07-button f07-primary" disabled={busy || !name.trim() || !policy || (!(policy.phase3Capacity && campaignSource === 'OPERATIONAL') && (!analysisId || createRecommendations?.miningRunId !== Number(analysisId)))}>{busy ? <Loader2 size={15} className="animate-spin" /> : <Plus size={15} />}Create campaign</button></div>
      </form>
    </dialog>
    <dialog ref={rejectDialog} className="f07-modal f07-panel" aria-labelledby="f08-reject-title" aria-describedby="f08-reject-description"
      onCancel={event => { event.preventDefault(); if (!actionLock.current) setRejection(null); }}>
      <form onSubmit={reject}>
        <h2 id="f08-reject-title">Reject Campaign</h2>
        <p id="f08-reject-description" className="f07-muted">Return this campaign to draft and provide feedback for the merchandiser.</p>
        <div className="f07-field f08-reject-field">
          <label htmlFor="f08-reject-feedback">Rejection Feedback</label>
          <textarea id="f08-reject-feedback" rows={4} aria-required="true" aria-describedby="f08-reject-feedback-help f08-reject-feedback-count"
            placeholder="Explain what the merchandiser should change." autoFocus
            value={rejectionFeedback} disabled={busy}
            onChange={event => { setRejectionFeedback(event.target.value); setRejectionError(''); }} />
          <div className="f08-reject-help f07-muted">
            <span id="f08-reject-feedback-help">Enter 5–1,000 characters after trimming.</span>
            <span id="f08-reject-feedback-count">{feedbackLength.toLocaleString('en-US')} / 1,000</span>
          </div>
        </div>
        {rejectionError && <p role="alert" className="f07-alert">{rejectionError}</p>}
        <div className="f07-actions f08-reject-actions">
          <button type="button" className="f07-button" disabled={busy} onClick={() => setRejection(null)}>Cancel</button>
          <button type="submit" className="f07-button f07-reject" disabled={busy || !feedbackValid}>{busy ? 'Rejecting…' : 'Reject Campaign'}</button>
        </div>
      </form>
    </dialog>
    <dialog ref={publishDialog} className="f07-modal f07-panel f08-publish-dialog" aria-labelledby="f08-publish-title"
      onCancel={event => { event.preventDefault(); if (!busy) setPublishOpen(false); }}>
      <form onSubmit={event => { event.preventDefault(); confirmPublish(); }}>
        <div className="f07-panel-heading"><h2 id="f08-publish-title">Publish campaign</h2></div>
        <p className="f07-publish-name">{bundle?.campaign.name}</p>
        {selectedLayout && <p className="f07-muted">Layout {selectedLayout.role} · saved version {selectedLayout.version}</p>}
        <p>The storefront will continue to show {active?.campaign?.name ?? 'the default catalog'} until a Store Admin activates this campaign.</p>
        {publishError && <p role="alert" className="f07-alert">{publishError}</p>}
        <div className="f07-actions">
          <button type="button" className="f07-button" disabled={busy} onClick={() => setPublishOpen(false)}>Cancel</button>
          <button type="submit" className="f07-button f07-primary" disabled={!canPublish}>
            {busy ? 'Publishing…' : 'Confirm publish'}
          </button>
        </div>
      </form>
    </dialog>
    <dialog ref={discardDialog} className="f07-modal f07-panel" aria-labelledby="f07-discard-title" onCancel={event => { event.preventDefault(); cancelDiscard(); }} onClose={() => { if (discardOpen) cancelDiscard(); }}>
      <div className="f07-panel-heading"><div><h2 id="f07-discard-title">Discard unsaved changes?</h2></div><button type="button" className="f07-icon-button" aria-label="Close" onClick={cancelDiscard}><X size={18} /></button></div>
      <p className="f07-muted">Your recent Layout B edits are unsaved. Discarding them restores the last saved version.</p>
      <div className="f07-actions"><button type="button" className="f07-button" onClick={cancelDiscard}>Keep editing</button><button type="button" className="f07-button f07-primary" onClick={confirmDiscard}>Discard changes</button></div>
    </dialog>
  </div>;
}
