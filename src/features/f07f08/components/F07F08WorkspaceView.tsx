import { isMerchandiser, merchandiserError } from '../../../utils/merchandiserCopy';
import { isNoTransactionDataMessage } from '../../guidance/noTransactionData';
import { NoTransactionDataOr, NoTransactionDataPanel } from '../../guidance/NoTransactionDataPanel';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, ArrowRight, CheckCircle2, LayoutGrid, Loader2, Plus, RefreshCw, Rocket, X } from 'lucide-react';
import { formatDateTime } from '../../../utils/dateTime';
import { authService } from '../../../services/authService';
import { f07f08Api, trimCampaignRejectionFeedback, type PriorityMode, type CampaignSource, type ActiveLayout, type AnalysisOption, type CampaignReport, type CampaignView, type LayoutPolicy, type LayoutSnapshot, type LayoutView, type RecommendationOption } from '../f07f08.api';
import { analysisErrorMessage, analysisOptionLabel, campaignSourceLabel, isAnalysisSelectable, preselectedAnalysisId, recommendationScope, requestedAnalysisWarning, shouldReloadAnalyses } from '../f07.analysis';
import { addPlacements, draftErrors, draftValidationPolicy, initialRecommendationIds, layoutEditorPolicy, matchingReport, placementRequest, samePlacements, type DraftPlacement } from '../f07.designer';
import { simulationUnavailableReason } from '../f08.simulation';
import { campaignValidationMessage } from '../f08.validation';
import { F07LayoutDesigner } from './F07LayoutDesigner';
import { F08CampaignRejectionHistory } from './F08CampaignRejectionHistory';
import { SessionDialog } from '../../../components/common/SessionDialog';
import { namePromotions, promotionApi, promotionTargets } from '../f08.promotions';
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
const campaignStatusLabels: Record<string, string> = {
  DRAFT: 'Draft',
  PUBLISHED: 'Awaiting review',
  ACTIVE: 'Live',
  ENDED: 'Ended',
};

const message = (error: unknown, creating = false) => isPromotionValidation(error) ? error.message
  : analysisErrorMessage(error, { creating }) ?? merchandiserError(error, 'Unable to complete this action. Refresh to check the current state.');

export function F07F08WorkspaceView({ offersOnly, onOpenLayouts }: { offersOnly: boolean; onOpenLayouts: () => void }) {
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
  const [placements, setPlacements] = useState<DraftPlacement[]>([]);
  const [tab, setTab] = useState<'layout' | 'campaign'>('layout');
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(''), 6000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  const [publishOpen, setPublishOpen] = useState(false);
  const [publishError, setPublishError] = useState('');
  const [publishChoice, setPublishChoice] = useState<'A' | 'B' | null>(null);
  const [promotionSearchRequested, setPromotionSearchRequested] = useState(false);
  const [offerRequest, setOfferRequest] = useState<{ campaignId: number; layoutId: number; targetKey: string } | null>(null);
  useEffect(() => { if (offersOnly) setOfferRequest(null); }, [offersOnly]);
  const publishDialog = useRef<HTMLDialogElement>(null);
  const [activationApproval, setActivationApproval] = useState<{ campaignId: number; version: number } | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [createError, setCreateError] = useState('');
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
  const chooseInDialog = bundle?.campaign.source === 'ANALYSIS';
  const dialogLayout = chooseInDialog ? publishChoice === 'A' ? bundle?.a : publishChoice === 'B' ? bundle?.b : null : selectedLayout;
  const canSend = merchant && bundle?.campaign.status === 'DRAFT' && !dirty && !working
    && dialogLayout?.status === 'READY' && dialogLayout.valid;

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
      const reviewSide = authService.getCurrentUser()?.role === 'Store Admin' && campaign.status !== 'DRAFT'
        && campaign.selectedLayoutId === a.layoutId ? 'A' : 'B';
      const nextSide = operational ? 'A' : campaign.source ? keepSide ?? reviewSide : 'B';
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
    if (createOpen) dialog.current?.showModal();
    else dialog.current?.close();
  }, [createOpen]);
  useEffect(() => {
    if (!showHistory || tab !== 'campaign' || !bundle) return;
    const heading = document.getElementById('f08-rejection-history-title');
    const disclosure = heading?.closest('details');
    if (disclosure) disclosure.open = true;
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

  // Validation messages carry offer ids; read the offers of this campaign to name their products and bundles.
  const promotionMessage = async (e: Error) => {
    if (!bundle) return e.message;
    const records = await promotionApi.list(bundle.campaign.campaignId).catch(() => null);
    return records ? namePromotions(e.message, records, [bundle.a, bundle.b]) : 'The saved offers need review. Check them on the Promotion Offers page.';
  };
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
        if (isPromotionValidation(e)) { const text = await promotionMessage(e); if (alive.current) setError(text); return; }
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
  const chooseCampaign = (id: number) => requestDiscard(() => { setError(''); setNotice(''); setSelectedId(id); });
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
  const saveAndContinue = () => {
    if (!bundle || !targetLayout || !policy || !merchant || bundle.campaign.status !== 'DRAFT') return;
    void run(async () => {
      let layout = targetLayout;
      if (dirty) {
        if (targetLayout.role === 'B') {
          const priority = Boolean(bundle.campaign.source);
          const editorPolicy = layoutEditorPolicy(policy, priority, 'B');
          const errors = draftErrors(placements, draftValidationPolicy(editorPolicy, priority), !priority);
          if (errors.length) { setError(errors.join(' ')); return; }
        }
        const saved = await f07f08Api.savePlacements(layout.layoutId, layout.version, placements.map(placementRequest));
        if (!alive.current) return;
        setPlacements(saved.placements);
        setBundle(current => current ? targetLayout.role === 'A' ? { ...current, a: saved } : { ...current, b: saved } : current);
        layout = saved;
      }
      if (!layout.valid) {
        await reloadCampaign(bundle.campaign.campaignId);
        setError('Review the layout issues before continuing.');
        return;
      }
      if (layout.status !== 'READY') await f07f08Api.ready(layout.layoutId, layout.version);
      await reloadCampaign(bundle.campaign.campaignId);
      if (bundle.campaign.source == null) { setTab('campaign'); window.scrollTo({ top: 0, behavior: 'smooth' }); }
      setNotice(`Layout ${targetLayout.role} saved. You can keep editing before choosing a layout to publish.`);
    });
  };
  const autoFill = () => {
    if (!bundle || !policy || !merchant || placements.length || bundle.campaign.status !== 'DRAFT') return;
    if (dirty && !window.confirm('Replace your unsaved Layout B changes with approved recommendations?')) return;
    const ids = initialRecommendationIds(bundle.recommendations, layoutEditorPolicy(policy, Boolean(bundle.campaign.source), 'B'));
    if (!ids.length) { setError('No approved recommendations fit this layout. Review the recommendations for this snapshot.'); return; }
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
    setCreateError('');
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
      setCreateError(message(e, true));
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
  const reviewOperationalCampaign = () => {
    if (!bundle || !merchant || working || dirty || bundle.campaign.status !== 'DRAFT'
      || bundle.a.status !== 'READY' || !bundle.a.valid) return;
    if (bundle.campaign.decision === 'KEEP_A') {
      setPublishError(''); setPublishOpen(true); return;
    }
    void run(async () => {
      const campaign = await f07f08Api.decision(bundle.campaign.campaignId, bundle.campaign.version, 'KEEP_A');
      if (!alive.current) return;
      setBundle(current => current?.campaign.campaignId === campaign.campaignId ? { ...current, campaign } : current);
      setCampaigns(current => current.map(item => item.campaignId === campaign.campaignId ? campaign : item));
      setPublishError(''); setPublishOpen(true);
    });
  };
  const findPromotionProduct = (role: 'A' | 'B') => {
    if (!bundle || !merchant || working || bundle.campaign.status !== 'DRAFT') return;
    if (dirty || (role === 'A' && !bundle.campaign.source)) return;
    setSide(role);
    setPlacements((role === 'A' ? bundle.a : bundle.b).placements);
    setTab('layout');
    setPromotionSearchRequested(true);
    onOpenLayouts();
  };
  const validateOffers = async (campaignId: number, layoutId: number) => {
    const result = await promotionApi.validate(campaignId, layoutId);
    if (!result.valid) throw Object.assign(new Error(result.errors.join(' ') || 'Review the saved promotion offers.'), { code: 'PROMOTION_VALIDATION_FAILED' });
  };
  const confirmPublish = () => {
    if (!bundle || !canSend || !publishOpen || !dialogLayout) return;
    setPublishError('');
    void run(async () => {
      let current = bundle.campaign;
      await validateOffers(current.campaignId, dialogLayout.layoutId);
      const decision = dialogLayout.role === 'A' ? 'KEEP_A' : 'CHOOSE_B';
      if (chooseInDialog && (current.decision !== decision || current.selectedLayoutId !== dialogLayout.layoutId)) {
        const report = bundle.reports.find(item => matchingReport(item, bundle.a, bundle.b));
        current = await f07f08Api.decision(current.campaignId, current.version, decision, report?.reportId);
        if (!alive.current) return;
        setBundle(value => value?.campaign.campaignId === current.campaignId ? { ...value, campaign: current } : value);
        setCampaigns(value => value.map(item => item.campaignId === current.campaignId ? current : item));
      }
      const campaign = await f07f08Api.publish(current.campaignId, current.version);
      if (!alive.current) return;
      setBundle(current => current?.campaign.campaignId === campaign.campaignId ? { ...current, campaign } : current);
      setCampaigns(current => current.map(item => item.campaignId === campaign.campaignId ? campaign : item));
      setPublishOpen(false);
      setNotice('Campaign published. A Store Admin must activate it before shoppers see this layout.');
    }, cause => {
      const validation = campaignValidationMessage(cause, dialogLayout?.placements);
      if (validation) { setPublishError(validation); return true; }
      if (!isPromotionValidation(cause) && (cause as { status?: number })?.status === 409) {
        setPublishOpen(false);
        return false;
      }
      if (isPromotionValidation(cause)) void promotionMessage(cause).then(text => { if (alive.current) setPublishError(text); });
      else setPublishError(message(cause));
      return true;
    });
  };
  const campaignAction = (kind: 'publish' | 'withdraw' | 'activate' | 'end' | 'rollback', confirmBelowCost?: true) => {
    if (!bundle || dirty) return;
    if (kind === 'publish') {
      if (canPublish) { setPublishError(''); setPublishOpen(true); }
      return;
    }
    void run(async () => {
      let restored: Awaited<ReturnType<typeof f07f08Api.rollback>> | null = null;
      if (kind === 'rollback') restored = await f07f08Api.rollback(bundle.campaign.campaignId, bundle.campaign.version);
      else if (kind === 'activate') {
        const layoutId = bundle.campaign.selectedLayoutId;
        if (!storeAdmin || bundle.campaign.status !== 'PUBLISHED' || layoutId === null) return;
        if (confirmBelowCost && (activationApproval?.campaignId !== bundle.campaign.campaignId
          || activationApproval.version !== bundle.campaign.version)) return;
        await validateOffers(bundle.campaign.campaignId, layoutId);
        await f07f08Api.activate(bundle.campaign.campaignId, bundle.campaign.version, confirmBelowCost);
        setActivationApproval(null);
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
    }, cause => {
      if (kind !== 'activate') return false;
      if (!confirmBelowCost && isPromotionValidation(cause) && cause.code === 'PROMOTION_BELOW_COST') {
        setActivationApproval({ campaignId: bundle.campaign.campaignId, version: bundle.campaign.version });
        return true;
      }
      setActivationApproval(null);
      return false;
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

  const openF06 = (selectedCampaign = false) => requestDiscard(() => {
    const href = selectedCampaign && sourceRun === null && bundle?.campaign.miningRunId
      ? `${getPathForScreen('f06-recommendations')}?miningRunId=${bundle.campaign.miningRunId}` : sourceHref;
    window.history.pushState({ screen: 'f06-recommendations' }, '', href);
    window.dispatchEvent(new PopStateEvent('popstate'));
    window.scrollTo(0, 0);
  });

  const groupsToAdd = createRecommendations?.miningRunId === Number(analysisId) && policy
    ? initialRecommendationIds(createRecommendations.items, layoutEditorPolicy(policy, Boolean(policy.phase3Capacity), 'B')).length
    : null;
  const reviewFirst = bundle?.campaign.source === 'ANALYSIS' && (!merchant || bundle.campaign.status !== 'DRAFT');
  const campaignReview = bundle?.campaign.source === 'ANALYSIS' && <div id="f07-campaign-review">
    <F08CampaignPanel key={bundle.campaign.campaignId} campaign={bundle.campaign} a={bundle.a} b={bundle.b}
      reports={bundle.reports} snapshot={snapshots.find(item => item.snapshotId === bundle.campaign.snapshotId)}
      dirty={dirty} busy={working} merchant={merchant} storeAdmin={storeAdmin} active={active} embedded
      onDecide={decide} onAction={campaignAction} onReject={openRejection} onSimulate={simulate} onDesign={() => {
        if (storeAdmin && selectedLayout && side !== selectedLayout.role) {
          setSide(selectedLayout.role); setPlacements(selectedLayout.placements);
        }
        document.querySelector('.f07-designer')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }} />
  </div>;
  const quickOffer = !offersOnly && offerRequest?.campaignId === bundle?.campaign.campaignId ? offerRequest : null;
  const offers = bundle && policy && !detailLoading && (offersOnly || quickOffer) && <F08LayoutPromotions key={quickOffer ? `${quickOffer.layoutId}:${quickOffer.targetKey}` : bundle.campaign.campaignId}
      campaignId={bundle.campaign.campaignId} layouts={bundle.campaign.layoutBId === null ? [bundle.a] : [bundle.a, bundle.b]}
      selectedLayoutId={quickOffer?.layoutId ?? (bundle.campaign.status === 'DRAFT' ? targetLayout : selectedLayout ?? targetLayout)?.layoutId ?? null}
      editable={merchant && bundle.campaign.status === 'DRAFT'} disabled={working || dirty}
      canFindProduct={role => Boolean(bundle.campaign.source) || role === 'B'} onFindProduct={findPromotionProduct}
      quickOffer={quickOffer ? { targetKey: quickOffer.targetKey, onClose: () => setOfferRequest(null), onSaved: () => setNotice('Offer saved.') } : undefined} />;
  if (!user || !['Merchandiser', 'Store Admin'].includes(user.role)) return <p role="alert">Sign in with a Store staff account to view layouts.</p>;
  return <div className="f07-workspace">
    <header className="f07-page-heading">
      <div>
        {offersOnly
          ? <button type="button" className="f07-source-link" onClick={onOpenLayouts}>← Layouts &amp; Campaigns</button>
          : <button type="button" className="f07-source-link" onClick={() => openF06()}>← Recommendations</button>}
        <h1 className="text-2xl font-semibold sm:text-3xl">{offersOnly ? 'Promotion offers' : 'Store campaigns'}</h1>
      </div>
      <div className="f07-actions">
        <details className="f07-workspace-menu">
          <summary>More actions</summary>
          <div className="f07-panel">
            <button type="button" className="f07-button" disabled={working} onClick={refresh}><RefreshCw size={15} />Refresh</button>
            {!offersOnly && (tab === 'campaign' || bundle?.campaign.source === 'ANALYSIS') && bundle && <button type="button" className="f07-button" disabled={working} onClick={openCampaignAnalytics}>Campaign analytics</button>}
          </div>
        </details>
        {!offersOnly && merchant && <button ref={createFocus} className="f07-button f07-primary" disabled={working} onClick={() => requestDiscard(() => setCreateOpen(true))}><Plus size={16} />New campaign</button>}
      </div>
    </header>
    {(error || notice) && <div className="f07-toast" data-kind={error ? 'error' : 'success'}>
      {error ? <AlertCircle size={20} aria-hidden="true" /> : <CheckCircle2 size={20} aria-hidden="true" />}
      <p role={error ? 'alert' : 'status'} aria-atomic="true">{error || notice}</p>
      <button type="button" aria-label="Dismiss notification" onClick={() => error ? setError('') : setNotice('')}><X size={16} aria-hidden="true" /></button>
    </div>}
    {dirty && <div role="status" className="f07-unsaved-banner"><AlertCircle size={18} /><div><strong>Unsaved changes</strong><span>Save Layout {side} before leaving.</span></div></div>}
    {loading ? <p role="status" className="f07-loading"><Loader2 size={20} className="animate-spin" />Loading your layouts…</p> : <>
      {campaigns.length > 0 && <section className="f07-context f07-campaign-selector" aria-label="Current campaign">
        <div>
          <label className="f07-context-label" htmlFor="f07-campaign">Campaign</label>
          <select id="f07-campaign" aria-label="Working campaign" value={selectedId ?? ''} disabled={working} onChange={event => chooseCampaign(Number(event.target.value))}>
            {campaigns.map(item => <option key={item.campaignId} value={item.campaignId}>
              {item.name} · {merchant && item.status === 'DRAFT' && item.unresolvedRejection ? 'Changes requested' : campaignStatusLabels[item.status] ?? item.status}
            </option>)}
          </select>
        </div>
        {bundle && <details className="f07-context-details">
          <summary>Campaign details</summary>
          <span>Campaign #{bundle.campaign.campaignId}</span>
          <span data-campaign-source>{campaignSourceLabel(bundle.campaign)}</span>
          <span>{active?.defaultLayout ? 'Store: default layout' : active?.campaign ? `Live in store: ${active.campaign.name}` : 'Store display unavailable'}</span>
          {merchant && bundle.campaign.source === 'ANALYSIS' && <button type="button" className="f07-source-link" onClick={() => openF06(true)}>View approved groups →</button>}
        </details>}
      </section>}
      {offersOnly ? detailLoading ? <p role="status" className="f07-loading"><Loader2 size={20} className="animate-spin" />Loading promotion offers…</p>
        : offers ?? <div className="f07-panel f07-empty">
          <strong>{policy && !campaigns.length ? 'No campaigns yet' : 'Promotion offers could not be loaded'}</strong>
          {policy && !campaigns.length
            ? <button type="button" className="f07-button" onClick={onOpenLayouts}>Open Layouts &amp; Campaigns</button>
            : <button type="button" className="f07-button" onClick={refresh}>Retry loading</button>}
        </div> : <>
      {merchant && bundle?.campaign.source != null && bundle.campaign.status === 'DRAFT' && !unresolvedRejection &&
        <p className="f07-draft-guide">Add products, save your layout, then send it to Store Admin for review.</p>}
      {sourceRun !== null && bundle && bundle.campaign.miningRunId !== sourceRun && <div className="f07-source-hint" role="status">The selected recommendations use Analysis #{sourceRun}. This campaign uses {bundle.campaign.miningRunId == null ? 'no Analysis (legacy)' : `Analysis #${bundle.campaign.miningRunId}`}. Select a matching campaign or create a new one.</div>}
      {sourceRun === null && requestedSnapshot && bundle && bundle.campaign.snapshotId !== requestedSnapshot && <div className="f07-source-hint" role="status">The selected recommendations use Snapshot #{requestedSnapshot}. This campaign uses Snapshot #{bundle.campaign.snapshotId}. Select a matching campaign or create a new one.</div>}
      {merchant && tab === 'layout' && bundle?.campaign.status === 'DRAFT' && bundle.campaign.source == null && bundle && <section className="f07-flow" aria-label="Approved product groups">
        <div className="f07-flow-source">
          <div><h2>{bundle.recommendations.length} approved groups</h2>
            <p>Choose groups for Layout B</p>
          </div>
          <button type="button" className="f07-button" onClick={() => openF06(true)}>View groups →</button>
        </div>
      </section>}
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
      {bundle?.campaign.source == null && <div className="f07-journey"><nav className="f07-tabs" aria-label="Layout and campaign views"><button role="tab" aria-selected={tab === 'layout'} onClick={() => setTab('layout')}><LayoutGrid size={17} />Layout design</button><button role="tab" aria-selected={tab === 'campaign'} onClick={() => setTab('campaign')}><Rocket size={17} />Campaign & launch</button></nav></div>}
      {detailLoading ? <p role="status" className="f07-loading"><Loader2 size={20} className="animate-spin" />Loading this campaign…</p> : bundle && policy ? (tab === 'layout' || bundle.campaign.source != null ? <div className="f07-unified-flow">
        {reviewFirst && campaignReview}
        <F07LayoutDesigner key={bundle.campaign.campaignId} a={bundle.a} b={bundle.b} policy={policy}
          recommendations={bundle.recommendations} placements={placements} dirty={dirty}
          canEdit={merchant && bundle.campaign.status === 'DRAFT'} campaignStatus={bundle.campaign.status} busy={working}
          priority={bundle.campaign.source ? {
            role: side, mode: bundle.campaign.priorityMode ?? 'COMBINED', reviewRole: storeAdmin && bundle.campaign.source === 'ANALYSIS' && bundle.campaign.status !== 'DRAFT' ? selectedLayout?.role : undefined,
            hasLayoutB: bundle.campaign.layoutBId !== null,
            onRole: next => requestDiscard(() => {
              setSide(next); setPlacements((next === 'A' ? bundle.a : bundle.b).placements);
            }),
          } : undefined}
          focusPromotionSearch={promotionSearchRequested} onPromotionSearchFocused={() => setPromotionSearchRequested(false)}
          onAddOffer={(layoutId, targetKey) => {
            const layout = layoutId === bundle.a.layoutId ? bundle.a : bundle.b;
            if (!merchant || bundle.campaign.status !== 'DRAFT' || working || dirty
              || !promotionTargets(layout).some(target => target.key === targetKey)) return;
            setOfferRequest({ campaignId: bundle.campaign.campaignId, layoutId, targetKey });
          }}
          onNext={() => { if (merchant && bundle.campaign.source === 'ANALYSIS' && bundle.campaign.status === 'DRAFT') { setPublishChoice(selectedLayout?.role ?? null); setPublishError(''); setPublishOpen(true); } else if (bundle.campaign.source != null) document.getElementById('f07-campaign-review')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); else { setTab('campaign'); window.scrollTo({ top: 0, behavior: 'smooth' }); } }}
          onChange={setPlacements} onSave={save} onPreview={preview} onReady={ready} onSaveAndContinue={saveAndContinue} onReviewPublish={bundle.campaign.source === 'OPERATIONAL' && bundle.campaign.status === 'DRAFT' ? reviewOperationalCampaign : undefined}
          operationalStage={bundle.campaign.source === 'OPERATIONAL' && (bundle.campaign.status !== 'DRAFT' || storeAdmin) ? bundle.campaign.status === 'ACTIVE' ? 'Live in your store' : bundle.campaign.status === 'PUBLISHED' ? 'Ready for Store Admin' : bundle.campaign.status === 'DRAFT' ? 'Being prepared' : 'Campaign ended' : undefined}
          operationalActions={bundle.campaign.source === 'OPERATIONAL' && (bundle.campaign.status !== 'DRAFT' || storeAdmin) ? <>
            {storeAdmin && bundle.campaign.status === 'DRAFT' && <span className="f07-muted">A Merchandiser is choosing the products.</span>}
            {merchant && bundle.campaign.status === 'PUBLISHED' && <button className="f07-button" disabled={working} onClick={() => campaignAction('withdraw')}>Withdraw to edit</button>}
            {storeAdmin && bundle.campaign.status === 'PUBLISHED' && <><button className="f07-button" disabled={working} onClick={openRejection}>Reject campaign</button><button className="f07-button f07-primary" disabled={working} onClick={() => campaignAction('activate')}>Show in store <ArrowRight size={16} /></button></>}
            {storeAdmin && bundle.campaign.status === 'ACTIVE' && <><button className="f07-button" disabled={working} onClick={() => campaignAction('end')}>End campaign</button><button className="f07-button" disabled={working} onClick={() => campaignAction('rollback')}>Restore previous</button></>}
          </> : undefined} onAutoFill={autoFill}
          onReset={() => requestDiscard(() => setPlacements((targetLayout ?? bundle.b).placements))} />
        {bundle.campaign.source === 'OPERATIONAL' && <F08CampaignRejectionHistory campaignId={bundle.campaign.campaignId} version={bundle.campaign.version} hideEmpty collapsed />}
        {!reviewFirst && campaignReview}
        </div> : <F08CampaignPanel campaign={bundle.campaign} a={bundle.a} b={bundle.b} reports={bundle.reports} snapshot={snapshots.find(item => item.snapshotId === bundle.campaign.snapshotId)} dirty={dirty} busy={working} merchant={merchant} storeAdmin={storeAdmin} active={active} onDecide={decide} onAction={campaignAction} onReject={openRejection} onSimulate={simulate} onDesign={() => setTab('layout')} />
      ) : !policy ? <div className="f07-panel f07-empty"><AlertCircle size={30} /><strong>Campaigns could not be loaded</strong><button className="f07-button" onClick={refresh}>Retry loading</button></div> : !campaigns.length ? <div className="f07-panel f07-empty"><LayoutGrid size={38} /><strong>Your first layout starts here</strong><p>{merchant ? 'Start Layout A with eligible expiry or seasonal products.' : 'A Merchandiser can create Layout A from eligible store products.'}</p>{merchant && <button className="f07-button f07-primary" onClick={() => setCreateOpen(true)}><Plus size={15} />Create first campaign</button>}</div> : <div className="f07-panel f07-empty"><AlertCircle size={30} /><strong>Layout could not be loaded</strong><button className="f07-button" onClick={refresh}>Retry loading</button></div>}
      </>}
    </>}
    {activationApproval && <SessionDialog title="Approve below-cost pricing"
      onCancel={() => { if (!busy) setActivationApproval(null); }}>
      <p>The selected layout has offers priced below cost. Activating the campaign approves those prices and makes its offers available during their scheduled periods.</p>
      <div className="f07-actions mt-4">
        <button type="button" className="f07-button" autoFocus disabled={busy} onClick={() => setActivationApproval(null)}>Cancel</button>
        <button type="button" className="f07-button f07-primary" disabled={busy} onClick={() => campaignAction('activate', true)}>Approve and activate</button>
      </div>
    </SessionDialog>}
    <dialog ref={dialog} className="f07-modal f07-panel" onCancel={event => { if (busy) event.preventDefault(); else setCreateOpen(false); }} onClose={() => { setCreateOpen(false); setCreateError(''); createFocus.current?.focus(); }}>
      <form onSubmit={create}><div className="f07-panel-heading"><div><h2>Create a campaign</h2></div><button type="button" className="f07-icon-button" aria-label="Close create campaign" disabled={busy} onClick={() => setCreateOpen(false)}><X size={18} /></button></div><p className="f07-muted">{campaignSource === 'OPERATIONAL' && policy?.phase3Capacity ? 'Create Layout A using eligible priority products.' : 'Choose a completed Analysis and optionally start Layout B with its approved recommendations.'}</p>
        {createError && !isNoTransactionDataMessage(createError) && <p role="alert" className="f07-alert">{createError}</p>}
        {createError && isNoTransactionDataMessage(createError) && <NoTransactionDataPanel />}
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
        {analyses.length > 0 && !analyses.some(isAnalysisSelectable) && <p role="status" className="f07-warning">No Analysis has approved recommendations yet. Approve them in Recommendations first.</p>}
        {recommendationsLoading && <p role="status" className="f07-muted">Checking approved recommendations…</p>}
        {recommendationsError && <p role="alert" className="f07-warning">Could not load recommendations: {recommendationsError}</p>}
        {groupsToAdd !== null && <p role="status" className="f07-create-source">{groupsToAdd > 0
          ? `${groupsToAdd} recommended product ${groupsToAdd === 1 ? 'group' : 'groups'} will be added to Layout B. You can review and adjust them before saving.`
          : 'No recommended product groups can be added automatically. You can arrange the layout after creating the campaign.'}</p>}
        {analysisError && <div role="alert" className="f07-warning">{analysisError}<button type="button" className="f07-button" disabled={busy} onClick={() => void loadAnalyses()}>Retry</button></div>}
        {analysesLoaded && !analysisError && analyses.length > 0 && requestedAnalysisWarning(analyses, sourceRun) && <p role="alert" className="f07-warning">{requestedAnalysisWarning(analyses, sourceRun)}</p>}
        {analysesLoaded && !analyses.length && !analysisError && <NoTransactionDataOr><p className="f07-warning">No completed Analysis is available. Run one in Product Combination Analysis and approve its recommendations first.</p></NoTransactionDataOr>}
        {snapshotError && <div role="alert" className="f07-warning">{snapshotError}<button type="button" className="f07-button" disabled={busy} onClick={() => void loadSnapshots()}>Retry</button></div>}
        {requestedSnapshot && snapshots.length > 0 && !snapshots.some(item => item.snapshotId === requestedSnapshot) && <p role="alert" className="f07-warning">Snapshot #{requestedSnapshot} is no longer ready. Check Recommendations or choose another snapshot before creating a campaign.</p>}
        {!(policy?.phase3Capacity && campaignSource === 'OPERATIONAL') && !snapshots.length && !snapshotError && <NoTransactionDataOr><p className="f07-warning">No ready snapshot is available. Create one in Utility Planner first.</p></NoTransactionDataOr>}
        </>}
        <div className="f07-actions"><button type="button" className="f07-button" disabled={busy} onClick={() => setCreateOpen(false)}>Cancel</button><button className="f07-button f07-primary" disabled={busy || !name.trim() || !policy || (!(policy.phase3Capacity && campaignSource === 'OPERATIONAL') && (!analysisId || createRecommendations?.miningRunId !== Number(analysisId)))}>{busy ? <Loader2 size={15} className="animate-spin" /> : <Plus size={15} />}Create campaign</button></div>
      </form>
    </dialog>
    <dialog ref={rejectDialog} className="f07-modal f07-panel" aria-labelledby="f08-reject-title" aria-describedby="f08-reject-description"
      onCancel={event => { event.preventDefault(); if (!actionLock.current) setRejection(null); }}>
      <form onSubmit={reject}>
        <h2 id="f08-reject-title">Reject Campaign</h2>
        <p id="f08-reject-description" className="f07-muted">Rejecting returns this campaign to draft. Tell the merchandiser what needs to change.</p>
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
        <div className="f07-panel-heading"><h2 id="f08-publish-title">{chooseInDialog ? 'Choose a layout to send' : 'Send campaign for review'}</h2><button type="button" className="f07-icon-button" aria-label="Close layout review" disabled={busy} onClick={() => setPublishOpen(false)}><X size={18} /></button></div>
        <p className="f07-publish-name">{bundle?.campaign.name}</p>
        {chooseInDialog && bundle ? <>
          <p className="f07-muted">Store Admin will review your choice before it goes live.</p>
          <div className="f07-layout-choices f08-dialog-choices" role="group" aria-label="Choose layout to send">
            {[bundle.a, bundle.b].map(layout => {
              const ready = layout.valid && layout.status === 'READY';
              return <button key={layout.layoutId} type="button" aria-pressed={publishChoice === layout.role} className={`f07-layout-choice ${publishChoice === layout.role ? 'is-selected' : ''}`} disabled={busy || !ready} onClick={() => setPublishChoice(layout.role)}>
                <span className="f07-layout-choice-top"><span className="f07-layout-letter">{layout.role}</span>{publishChoice === layout.role && <CheckCircle2 size={20} />}</span>
                <strong>Layout {layout.role}</strong>
                <small>{new Set(layout.placements.map(item => item.productId)).size} products</small>
                <small>{layout.role === 'A' ? 'Expiry and seasonal products' : 'Suggested product combinations'}</small>
                <span className="f07-layout-choice-selection">{!ready ? 'Save this layout before sending' : publishChoice === layout.role ? 'Selected' : 'Choose this layout'}</span>
              </button>;
            })}
          </div>
        </> : selectedLayout && <p className="f07-muted">Layout {selectedLayout.role} · saved version {selectedLayout.version}</p>}
        {!chooseInDialog && <p>The storefront will continue to show {active?.campaign?.name ?? 'the default catalog'} until a Store Admin activates this campaign.</p>}
        {publishError && <p role="alert" className="f07-alert">{publishError}</p>}
        <div className="f07-actions">
          <button type="button" className="f07-button" disabled={busy} onClick={() => setPublishOpen(false)}>Cancel</button>
          <button type="submit" className="f07-button f07-primary" disabled={!canSend}>
            {busy ? 'Sending…' : bundle?.campaign.source != null ? 'Send to Store Admin' : 'Confirm publish'}
          </button>
        </div>
      </form>
    </dialog>
    <dialog ref={discardDialog} className="f07-modal f07-panel" aria-labelledby="f07-discard-title" onCancel={event => { event.preventDefault(); cancelDiscard(); }} onClose={() => { if (discardOpen) cancelDiscard(); }}>
      <div className="f07-panel-heading"><div><h2 id="f07-discard-title">Discard unsaved changes?</h2></div><button type="button" className="f07-icon-button" aria-label="Close" onClick={cancelDiscard}><X size={18} /></button></div>
      <p className="f07-muted">Your recent layout edits are unsaved. Discarding them restores the last saved version.</p>
      <div className="f07-actions"><button type="button" className="f07-button" onClick={cancelDiscard}>Keep editing</button><button type="button" className="f07-button f07-primary" onClick={confirmDiscard}>Discard changes</button></div>
    </dialog>
    {quickOffer && offers}
  </div>;
}
