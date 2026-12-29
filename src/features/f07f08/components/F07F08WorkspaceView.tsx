import { CustomerPreferences } from './CustomerPreferences';
import { isMerchandiser, merchandiserError } from '../../../utils/merchandiserCopy';
import { isNoTransactionDataMessage } from '../../guidance/noTransactionData';
import { NoTransactionDataOr, NoTransactionDataPanel } from '../../guidance/NoTransactionDataPanel';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, ArrowRight, BadgePercent, BarChart3, CheckCircle2, History, Info, LayoutGrid, Loader2, MoreHorizontal, Plus, RefreshCw, Rocket, X } from 'lucide-react';
import { authService } from '../../../services/authService';
import { f07f08Api, trimCampaignRejectionFeedback, type PriorityMode, type CampaignSource, type ActiveLayout, type AnalysisOption, type CampaignReport, type CampaignView, type LayoutPolicy, type LayoutSnapshot, type LayoutView, type RecommendationOption } from '../f07f08.api';
import { analysisErrorMessage, analysisOptionLabel, campaignSourceLabel, isAnalysisSelectable, preselectedAnalysisId, recommendationScope, requestedAnalysisWarning, shouldReloadAnalyses } from '../f07.analysis';
import { addPlacements, draftErrors, initialRecommendationIds, layoutEditorPolicy, matchingReport, placementRequest, samePlacements, type DraftPlacement } from '../f07.designer';
import { simulationUnavailableReason } from '../f08.simulation';
import { campaignValidationMessage } from '../f08.validation';
import { F07LayoutDesigner } from './F07LayoutDesigner';
import { F08CampaignRejectionHistory } from './F08CampaignRejectionHistory';
import { SessionDialog } from '../../../components/common/SessionDialog';
import { namePromotions, promotionApi, promotionTargets, type PromotionRecord } from '../f08.promotions';
import { F08LayoutPromotions } from './F08LayoutPromotions';
import { F08CampaignPanel } from './F08CampaignPanel';
import { getPathForScreen } from '../../../utils/navigationRouter';
import './F07Workspace.css';

interface Bundle {
  campaign: CampaignView; a: LayoutView; b: LayoutView;
  recommendations: RecommendationOption[]; reports: CampaignReport[];
}
interface OfferList {
  campaignId: number;
  records: PromotionRecord[];
  error?: string;
}
function isPromotionValidation(error: unknown): error is Error & { code: string } {
  return error instanceof Error && ['PROMOTION_VALIDATION_FAILED', 'PROMOTION_BELOW_COST']
    .includes((error as Error & { code?: string }).code ?? '');
}
const campaignStatusLabels: Record<string, string> = {
  DRAFT: 'Draft',
  PUBLISHED: 'Awaiting Store Admin approval',
  ACTIVE: 'Live',
  ENDED: 'Ended',
};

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
  const [placements, setPlacements] = useState<DraftPlacement[]>([]);
  const [tab, setTab] = useState<'layout' | 'offers' | 'campaign'>('layout');
  const [actionsOpen, setActionsOpen] = useState(false);
  const actionsMenu = useRef<HTMLDivElement>(null);
  const actionsTrigger = useRef<HTMLButtonElement>(null);
  const campaignDetails = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!actionsOpen) return;
    const closeOutside = (event: PointerEvent) => {
      if (!actionsMenu.current?.contains(event.target as Node)) setActionsOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setActionsOpen(false);
      actionsTrigger.current?.focus();
    };
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [actionsOpen]);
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
  const [offerListRevision, setOfferListRevision] = useState(0);
  const [offerRequest, setOfferRequest] = useState<{ campaignId: number; layoutId: number; targetKey: string; promotionId?: number } | null>(null);
  const [offerList, setOfferList] = useState<OfferList>();
  const offersTab = useRef<HTMLButtonElement>(null);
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
  const [historyCampaignId, setHistoryCampaignId] = useState<number | null>(null);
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
  const selectedIdForLayout = bundle?.campaign.selectedLayoutId;
  const selectedLayout = bundle && (selectedIdForLayout === bundle.a.layoutId
    || (selectedIdForLayout == null && bundle.campaign.decision === 'KEEP_A')) ? bundle.a
    : bundle && bundle.campaign.layoutBId !== null && (selectedIdForLayout === bundle.b.layoutId
      || (selectedIdForLayout == null && bundle.campaign.decision === 'CHOOSE_B')) ? bundle.b : null;
  const canPublish = merchant && bundle?.campaign.status === 'DRAFT' && !dirty && !working
    && selectedLayout?.status === 'READY' && selectedLayout.valid;
  const chooseInDialog = bundle?.campaign.source === 'ANALYSIS';
  const dialogLayout = chooseInDialog ? publishChoice === 'A' ? bundle?.a : publishChoice === 'B' ? bundle?.b : null : selectedLayout;
  const canSend = merchant && bundle?.campaign.status === 'DRAFT' && !dirty && !working
    && dialogLayout?.status === 'READY' && dialogLayout.valid;

  const offerCampaignId = bundle?.campaign.campaignId;
  useEffect(() => {
    if (offerCampaignId === undefined) {
      setOfferList(undefined);
      return;
    }
    const controller = new AbortController();
    void promotionApi.list(offerCampaignId, controller.signal).then(records => {
      if (!controller.signal.aborted) setOfferList({ campaignId: offerCampaignId, records });
    }).catch(cause => {
      if (!controller.signal.aborted) {
        setOfferList({ campaignId: offerCampaignId, records: [], error: cause instanceof Error ? cause.message : 'Unable to load saved offers.' });
      }
    });
    return () => controller.abort();
  }, [offerCampaignId, offerListRevision]);

  function reloadOffers() {
    setOfferList(undefined);
    setOfferListRevision(revision => revision + 1);
  }

  function updateOffers(campaignId: number, change: PromotionRecord | number) {
    const removed = typeof change === 'number';
    const id = removed ? change : change.promotionId;
    setOfferList(previous => {
      if (previous?.campaignId !== campaignId) return previous;
      const records = previous.records.filter(record => record.promotionId !== id);
      return { ...previous, records: removed ? records : [...records, change] };
    });
  }

  function showOfferManagement() {
    setTab('offers');
    offersTab.current?.focus({ preventScroll: true });
    offersTab.current?.scrollIntoView({ block: 'nearest' });
  }

  const overview = useCallback(async (signal?: AbortSignal) => {
    const [nextPolicy, nextCampaigns, nextActive] = await Promise.all([f07f08Api.policy(signal), f07f08Api.campaigns(signal), f07f08Api.activeLayout(signal)]);
    if (!alive.current || signal?.aborted) return;
    setPolicy(nextPolicy); setCampaigns(nextCampaigns.items); setActive(nextActive);
    setSelectedId(current => current && nextCampaigns.items.some(item => item.campaignId === current) ? current
      : (sourceRun !== null ? nextCampaigns.items.find(item => item.miningRunId === sourceRun) : undefined)?.campaignId
      ?? (requestedSnapshot !== null ? nextCampaigns.items.find(item => item.snapshotId === requestedSnapshot) : undefined)?.campaignId
      ?? nextCampaigns.items[0]?.campaignId ?? null);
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
      const reviewSide = campaign.status !== 'DRAFT' && campaign.selectedLayoutId === a.layoutId ? 'A' : 'B';
      const nextSide = operational ? 'A' : keepSide ?? reviewSide;
      setSide(nextSide);
      setPlacements((campaign.source && nextSide === 'A' ? a : b).placements);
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
    return records ? namePromotions(e.message, records, [bundle.a, bundle.b]) : 'The saved offers need review. Open Manage offers in the layout editor to check them.';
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
      } else if (e instanceof Error && (e as Error & { status?: number }).status === 409) {
        if (isPromotionValidation(e)) { const text = await promotionMessage(e); if (alive.current) setError(text); return; }
        // The Backend uses 409 for stale versions and business rules such as sellable stock.
        if (selectedId !== null && /^(?:Campaign(?: promotion)?|Layout(?: [AB])?) version is stale\.?$/i.test(e.message)) {
          const loaded = await loadDetails(selectedId, side);
          if (alive.current) setError(loaded
            ? 'Latest saved state loaded. Review it and reapply your changes if needed.'
            : 'The saved state changed. Refresh the campaign before retrying.');
          return;
        }
        setError(e.message === 'Product is not currently sellable'
          ? 'A product on this layout cannot currently be sold. Check available stock and expiry before saving.'
          : e.message);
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
  const refresh = () => requestDiscard(() => { void run(async () => { await overview(); await loadSnapshots(); if (merchant) await loadAnalyses(); if (selectedId !== null) await loadDetails(selectedId, side); }); });
  const chooseCampaign = (id: number) => requestDiscard(() => {
    setError(''); setNotice(''); setPromotionSearchRequested(false); setHistoryCampaignId(null); setSelectedId(id);
  });
  const chooseLayout = (next: 'A' | 'B') => {
    if (!bundle || next === side) return;
    if (!bundle.campaign.source) { setSide(next); return; }
    requestDiscard(() => {
      setSide(next);
      setPlacements((next === 'A' ? bundle.a : bundle.b).placements);
    });
  };
  const reloadCampaign = async (id: number) => {
    const [loaded] = await Promise.all([loadDetails(id, side), overview()]);
    if (!loaded) throw new Error('The change may have been saved, but its current state could not be loaded. Refresh before submitting another change.');
  };
  const save = (rows = placements, promotionProductId?: number) => {
    if (!bundle || !policy || !merchant || bundle.campaign.status !== 'DRAFT') return;
    if (!targetLayout || samePlacements(rows, targetLayout.placements)) return;
    const errors = bundle.campaign.source ? [] : draftErrors(rows, policy);
    if (errors.length) { setError(errors.join(' ')); return; }
    void run(async () => {
      const saved = await f07f08Api.savePlacements(targetLayout.layoutId, targetLayout.version, rows.map(placementRequest));
      if (!alive.current) return;
      setPlacements(saved.placements);
      setBundle(current => current && (saved.role === 'A'
        ? { ...current, a: saved } : { ...current, b: saved }));
      const campaign = await f07f08Api.campaign(bundle.campaign.campaignId);
      if (!alive.current) return;
      setBundle(current => current && { ...current, campaign });
      setCampaigns(current => current.map(item => item.campaignId === campaign.campaignId ? campaign : item));
      if (promotionProductId !== undefined) {
        const target = promotionTargets(saved).find(item => item.type === 'PRODUCT' && item.productId === promotionProductId);
        if (!target) {
          const placement = saved.placements.find(row => row.zone === 'PROMOTION' && row.productId === promotionProductId);
          setError(placement?.validationErrors.join(' ') || 'The saved product is not eligible for an offer. Check its availability.');
          return;
        }
        setOfferRequest({ campaignId: campaign.campaignId, layoutId: saved.layoutId, targetKey: target.key });
        return;
      }
      setNotice(`Layout ${targetLayout.role} saved.`);
    });
  };
  const ready = () => { if (!bundle || !targetLayout || dirty || !merchant || bundle.campaign.status !== 'DRAFT') return; void run(async () => {
    await f07f08Api.ready(targetLayout.layoutId, targetLayout.version);
    await reloadCampaign(bundle.campaign.campaignId);
    setNotice(`Layout ${targetLayout.role} is ready for the campaign decision.`);
  }); };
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
    const checked = await f07f08Api.preview(targetLayout.layoutId);
    if (bundle.campaign.source) {
      setBundle(previous => previous && (checked.role === 'A' ? { ...previous, a: checked } : { ...previous, b: checked }));
    } else {
      const recommendations = (await f07f08Api.recommendations(recommendationScope(bundle.campaign))).items;
      setBundle({ ...bundle, b: checked, recommendations });
    }
    setPlacements(checked.placements);
    if (checked.valid) {
      setNotice(checked.status === 'READY' ? 'No issues found.' : 'No issues found. You can mark this layout ready.');
    } else {
      setError('Layout check found issues. Review the highlighted groups.');
    }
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
  const savePreferences = (enabled: boolean, repeat?: boolean) => {
    if (!bundle || dirty || working || !merchant || bundle.campaign.status !== 'DRAFT') return;
    void run(async () => {
      const campaign = await f07f08Api.personalisation(bundle.campaign.campaignId, bundle.campaign.version, enabled, repeat);
      if (!alive.current) return;
      setBundle(current => current && current.campaign.campaignId === campaign.campaignId ? { ...current, campaign } : current);
      setCampaigns(current => current.map(item => item.campaignId === campaign.campaignId ? campaign : item));
      setNotice('Customer suggestions saved.');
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
    const layout = role === 'A' ? bundle.a : bundle.b;
    setSide(role);
    setPlacements(layout.placements);
    setPromotionSearchRequested(true);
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
  const campaignReview = bundle?.campaign.source === 'ANALYSIS' && !(storeAdmin && bundle.campaign.status === 'DRAFT') && <div id="f07-campaign-review">
    <F08CampaignPanel key={bundle.campaign.campaignId} campaign={bundle.campaign} a={bundle.a} b={bundle.b}
      reports={bundle.reports} snapshot={snapshots.find(item => item.snapshotId === bundle.campaign.snapshotId)}
      dirty={dirty} busy={working} merchant={merchant} storeAdmin={storeAdmin} active={active} embedded
      onDecide={decide} onAction={campaignAction} onReject={openRejection} onSimulate={simulate} onDesign={() => {
        if (selectedLayout) chooseLayout(selectedLayout.role);
        document.querySelector('.f07-designer')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }} />
  </div>;
  const quickOffer = offerRequest && offerRequest.campaignId === bundle?.campaign.campaignId ? offerRequest : null;
  const viewedLayout = bundle && (side === 'A' ? bundle.a : bundle.b);
  const savedOffers = offerList && offerList.campaignId === offerCampaignId ? offerList : undefined;
  const offerCount = savedOffers && !savedOffers.error
    ? savedOffers.records.filter(record => record.layoutId === viewedLayout?.layoutId).length : undefined;
  const legacyCampaign = bundle?.campaign.source == null;
  const selectedTab = !legacyCampaign && tab === 'campaign' ? 'layout' : tab;
  const campaignTabs = [
    { id: 'layout', label: legacyCampaign ? 'Layout design' : 'Layout', icon: LayoutGrid },
    { id: 'offers', label: 'Offers', icon: BadgePercent },
    ...(legacyCampaign ? [{ id: 'campaign' as const, label: 'Campaign & launch', icon: Rocket }] : []),
  ] as const;
  const renderOffers = (offer?: NonNullable<typeof quickOffer>) => bundle && policy && !detailLoading && <F08LayoutPromotions
      key={offer ? `quick:${offer.layoutId}:${offer.targetKey}:${offer.promotionId ?? 'new'}` : `list:${viewedLayout?.layoutId}`}
      campaignId={bundle.campaign.campaignId} layouts={offer ? [bundle.a, ...(bundle.campaign.layoutBId === null ? [] : [bundle.b])] : viewedLayout ? [viewedLayout] : []}
      selectedLayoutId={offer?.layoutId ?? viewedLayout?.layoutId ?? null}
      editable={merchant && bundle.campaign.status === 'DRAFT'} disabled={working || dirty}
      canFindProduct={role => Boolean(bundle.campaign.source) || (role === 'B' && policy.zones.some(zone => zone.zone === 'PROMOTION'))}
      onFindProduct={findPromotionProduct}
      records={savedOffers?.records ?? []} listing={!savedOffers} listError={savedOffers?.error ?? ''} onReload={reloadOffers}
      onOfferChange={change => {
        updateOffers(bundle.campaign.campaignId, change);
        if (offer) setNotice('Offer saved.');
      }}
      quickOffer={offer ? { targetKey: offer.targetKey, promotionId: offer.promotionId, onClose: () => setOfferRequest(null) } : undefined} />;
  const renderLayoutDesigner = (pickerOnly = false) => bundle && policy && <F07LayoutDesigner key={bundle.campaign.campaignId} a={bundle.a} b={bundle.b} policy={policy}
          recommendations={bundle.recommendations} placements={placements} dirty={dirty && targetLayout?.role === side}
          role={side} onRole={chooseLayout}
          canEdit={merchant && bundle.campaign.status === 'DRAFT'} campaignStatus={bundle.campaign.status} busy={working}
          priority={bundle.campaign.source ? {
            mode: bundle.campaign.priorityMode ?? 'COMBINED', reviewRole: bundle.campaign.source === 'ANALYSIS' && bundle.campaign.status !== 'DRAFT' ? selectedLayout?.role : undefined,
            hasLayoutB: bundle.campaign.layoutBId !== null,
          } : undefined}
          promotionPickerOnly={pickerOnly}
          savedOffers={savedOffers?.records} offerListFailed={Boolean(savedOffers?.error)} onManageOffers={showOfferManagement}
          onCancelPromotionSetup={() => setPromotionSearchRequested(false)}
          onSavePromotionProduct={(rows, productId) => { setPromotionSearchRequested(false); save(rows, productId); }}
          onOpenOffer={(layoutId, targetKey, promotionId) => {
            const layout = layoutId === bundle.a.layoutId ? bundle.a : bundle.b;
            if (!merchant || bundle.campaign.status !== 'DRAFT' || working || dirty
              || !promotionTargets(layout).some(target => target.key === targetKey)) return;
            setOfferRequest({ campaignId: bundle.campaign.campaignId, layoutId, targetKey, promotionId });
          }}
          onNext={() => { if (merchant && bundle.campaign.source === 'ANALYSIS' && bundle.campaign.status === 'DRAFT') { setPublishChoice(selectedLayout?.role ?? null); setPublishError(''); setPublishOpen(true); } else if (bundle.campaign.source != null) document.getElementById('f07-campaign-review')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); else { setTab('campaign'); window.scrollTo({ top: 0, behavior: 'smooth' }); } }}
          onChange={setPlacements} onSave={() => save()} onPreview={preview} onReady={ready} onReviewPublish={bundle.campaign.source === 'OPERATIONAL' && bundle.campaign.status === 'DRAFT' ? reviewOperationalCampaign : undefined}
          operationalStage={bundle.campaign.source === 'OPERATIONAL' && bundle.campaign.status !== 'DRAFT' ? bundle.campaign.status === 'ACTIVE' ? 'Live in your store' : bundle.campaign.status === 'PUBLISHED' ? campaignStatusLabels.PUBLISHED : 'Campaign ended' : undefined}
          operationalActions={bundle.campaign.source === 'OPERATIONAL' && bundle.campaign.status !== 'DRAFT' ? <>
            {merchant && bundle.campaign.status === 'PUBLISHED' && <button className="f07-button" disabled={working} onClick={() => campaignAction('withdraw')}>Withdraw to edit</button>}
            {storeAdmin && bundle.campaign.status === 'PUBLISHED' && <><button className="f07-button" disabled={working} onClick={openRejection}>Reject campaign</button><button className="f07-button f07-primary" disabled={working} onClick={() => campaignAction('activate')}>Show in store <ArrowRight size={16} /></button></>}
            {storeAdmin && bundle.campaign.status === 'ACTIVE' && <><button className="f07-button" disabled={working} onClick={() => campaignAction('end')}>End campaign</button><button className="f07-button" disabled={working} onClick={() => campaignAction('rollback')}>Restore previous</button></>}
          </> : undefined} onAutoFill={autoFill}
          onReset={() => requestDiscard(() => setPlacements((targetLayout ?? bundle.b).placements))} />;
  const campaignActions = <div ref={actionsMenu} className="f07-workspace-menu">
    <button ref={actionsTrigger} type="button" className="f07-button f07-campaign-more" aria-label="More actions"
      aria-expanded={actionsOpen} aria-controls={actionsOpen ? 'f07-campaign-actions' : undefined}
      disabled={working} onClick={() => setActionsOpen(open => !open)}>
      <MoreHorizontal size={20} aria-hidden="true" />
    </button>
    {actionsOpen && <div id="f07-campaign-actions" className="f07-panel" role="group" aria-label="Campaign actions">
      <button type="button" onClick={() => { setActionsOpen(false); actionsTrigger.current?.focus(); refresh(); }}>
        <RefreshCw size={16} aria-hidden="true" />Refresh campaign
      </button>
      {bundle && !unresolvedRejection && <button type="button" aria-haspopup="dialog" onClick={() => {
        setActionsOpen(false);
        actionsTrigger.current?.focus();
        setHistoryCampaignId(bundle.campaign.campaignId);
      }}>
        <History size={16} aria-hidden="true" />View rejection history
      </button>}
      {bundle && (tab === 'campaign' || bundle.campaign.source === 'ANALYSIS') &&
        <button type="button" onClick={() => { setActionsOpen(false); actionsTrigger.current?.focus(); openCampaignAnalytics(); }}>
          <BarChart3 size={16} aria-hidden="true" />View analytics
        </button>}
    </div>}
  </div>;
  if (!user || !['Merchandiser', 'Store Admin'].includes(user.role)) return <p role="alert">Sign in with a Store staff account to view layouts.</p>;
  return <div className="f07-workspace">
    <header className="f07-page-heading">
      <div>
        <button type="button" className="f07-source-link" onClick={() => openF06()}>← Recommendations</button>
        <h1 className="text-2xl font-semibold sm:text-3xl">Store campaigns</h1>
      </div>
      <div className="f07-actions">
        {!loading && !campaigns.length && campaignActions}
        {merchant && <button ref={createFocus} className="f07-button f07-primary" disabled={working} onClick={() => requestDiscard(() => setCreateOpen(true))}><Plus size={16} />New campaign</button>}
      </div>
    </header>
    {(error || notice) && <div className="f07-toast" data-kind={error ? 'error' : 'success'}>
      {error ? <AlertCircle size={20} aria-hidden="true" /> : <CheckCircle2 size={20} aria-hidden="true" />}
      <p role={error ? 'alert' : 'status'} aria-atomic="true">{error || notice}</p>
      <button type="button" aria-label="Dismiss notification" onClick={() => error ? setError('') : setNotice('')}><X size={16} aria-hidden="true" /></button>
    </div>}
    {dirty && (tab !== 'layout' || targetLayout?.role !== side) &&
      <div role="status" className="f07-unsaved-banner"><AlertCircle size={18} /><div><strong>Unsaved changes</strong>
        <span>{tab === 'offers' ? `Save Layout ${targetLayout?.role} before changing its offers.` : `Save Layout ${targetLayout?.role} before leaving.`}</span></div></div>}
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
        <div className="f07-campaign-controls">
          {bundle && <button type="button" className="f07-button" aria-haspopup="dialog"
            onClick={() => { setActionsOpen(false); campaignDetails.current?.showModal(); }}>
            <Info size={16} aria-hidden="true" />Details
          </button>}
          {campaignActions}
        </div>
      </section>}
      {sourceRun !== null && bundle && bundle.campaign.miningRunId !== sourceRun && <div className="f07-source-hint" role="status">The selected recommendations use Analysis #{sourceRun}. This campaign uses {bundle.campaign.miningRunId == null ? 'no Analysis (legacy)' : `Analysis #${bundle.campaign.miningRunId}`}. Select a matching campaign or create a new one.</div>}
      {sourceRun === null && requestedSnapshot && bundle && bundle.campaign.snapshotId !== requestedSnapshot && <div className="f07-source-hint" role="status">The selected recommendations use Snapshot #{requestedSnapshot}. This campaign uses Snapshot #{bundle.campaign.snapshotId}. Select a matching campaign or create a new one.</div>}
      {bundle && unresolvedRejection && <section className="f08-rejection-banner" aria-labelledby="f08-active-feedback-title">
        <h2 id="f08-active-feedback-title"><AlertCircle size={17} aria-hidden="true" />Changes requested</h2>
        <p className="f08-rejection-text">{unresolvedRejection.feedback}</p>
        <button type="button" className="f07-button" aria-haspopup="dialog" onClick={() => setHistoryCampaignId(bundle.campaign.campaignId)}>
          {unresolvedRejection.feedback.length > 120 || unresolvedRejection.feedback.includes('\n') ? 'View feedback' : 'View history'}
        </button>
      </section>}
      {bundle && policy && <div className="f07-journey"><div className="f07-tabs" role="tablist" aria-label="Campaign views" onKeyDown={event => {
        const index = campaignTabs.findIndex(view => view.id === selectedTab);
        const last = campaignTabs.length - 1;
        const nextIndex = event.key === 'Home' ? 0 : event.key === 'End' ? last
          : event.key === 'ArrowRight' ? (index + 1) % campaignTabs.length
          : event.key === 'ArrowLeft' ? (index + last) % campaignTabs.length : -1;
        if (nextIndex < 0) return;
        event.preventDefault();
        const next = campaignTabs[nextIndex].id;
        setTab(next);
        event.currentTarget.querySelector<HTMLButtonElement>(`#f07-tab-${next}`)?.focus();
      }}>
        {campaignTabs.map(({ id, label, icon: Icon }) => <button key={id} ref={id === 'offers' ? offersTab : undefined}
          type="button" role="tab" id={`f07-tab-${id}`} aria-controls={`f07-panel-${id}`}
          aria-selected={selectedTab === id} tabIndex={selectedTab === id ? 0 : -1} onClick={() => setTab(id)}>
          <Icon size={17} aria-hidden="true" />{label}
          {id === 'offers' && offerCount !== undefined && <span className="f07-tab-count">{offerCount}</span>}
        </button>)}
      </div></div>}
      {detailLoading ? <p role="status" className="f07-loading"><Loader2 size={20} className="animate-spin" />Loading this campaign…</p> : bundle && policy ? (<>
        {(merchant || (storeAdmin && bundle.campaign.status !== 'DRAFT')) && <div style={{ marginBottom: 16 }}><CustomerPreferences
          readOnly={bundle.campaign.status !== 'DRAFT'} enabled={!!bundle.campaign.personalisation}
          repeat={!!bundle.campaign.buyAgain} disabled={working || dirty} save={savePreferences} /></div>}
        <div id="f07-panel-layout" role="tabpanel" aria-labelledby="f07-tab-layout" hidden={selectedTab !== 'layout'}>
          {merchant && bundle.campaign.status === 'DRAFT' && (legacyCampaign
            ? <section className="f07-flow" aria-label="Approved product groups">
              <div className="f07-flow-source">
                <div><h2>{bundle.recommendations.length} approved groups</h2><p>Choose groups for Layout B</p></div>
                <button type="button" className="f07-button" onClick={() => openF06(true)}>View groups →</button>
              </div>
            </section>
            : !unresolvedRejection && <p className="f07-draft-guide">Add products, save your layout, then send it to Store Admin for review.</p>)}
          {selectedTab !== 'campaign' && <div className="f07-unified-flow">
            {reviewFirst && campaignReview}
            {renderLayoutDesigner()}
            {!reviewFirst && campaignReview}
          </div>}
        </div>
        <div id="f07-panel-offers" role="tabpanel" aria-labelledby="f07-tab-offers" hidden={selectedTab !== 'offers'}>
          {selectedTab === 'offers' && <>
            <div className="f07-offers-toolbar">
              {bundle.campaign.layoutBId !== null ? <div className="f07-segment" role="group" aria-label="Choose layout for offers">
                {(['A', 'B'] as const).map(role => <button key={role} type="button" aria-pressed={side === role}
                  disabled={working} onClick={() => chooseLayout(role)}>Layout {role}</button>)}
              </div> : <span className="f07-status">Layout A</span>}
            </div>
            {renderOffers()}
          </>}
        </div>
        {legacyCampaign && <div id="f07-panel-campaign" role="tabpanel" aria-labelledby="f07-tab-campaign" hidden={selectedTab !== 'campaign'}>
          {selectedTab === 'campaign' && <F08CampaignPanel campaign={bundle.campaign} a={bundle.a} b={bundle.b} reports={bundle.reports} snapshot={snapshots.find(item => item.snapshotId === bundle.campaign.snapshotId)} dirty={dirty} busy={working} merchant={merchant} storeAdmin={storeAdmin} active={active} onDecide={decide} onAction={campaignAction} onReject={openRejection} onSimulate={simulate} onDesign={() => {
            if (selectedLayout) chooseLayout(selectedLayout.role);
            setTab('layout');
          }} />}
        </div>}
      </>
      ) : !policy ? <div className="f07-panel f07-empty"><AlertCircle size={30} /><strong>Campaigns could not be loaded</strong><button className="f07-button" onClick={refresh}>Retry loading</button></div> : !campaigns.length ? <div className="f07-panel f07-empty"><LayoutGrid size={38} /><strong>Your first layout starts here</strong><p>{merchant ? 'Start Layout A with eligible expiry, seasonal or stock products.' : 'A Merchandiser can create Layout A from eligible store products.'}</p>{merchant && <button className="f07-button f07-primary" onClick={() => setCreateOpen(true)}><Plus size={15} />Create first campaign</button>}</div> : <div className="f07-panel f07-empty"><AlertCircle size={30} /><strong>Layout could not be loaded</strong><button className="f07-button" onClick={refresh}>Retry loading</button></div>}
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
            <option value="COMBINED">Expiry, Seasonal and Stock</option><option value="EXPIRY_ONLY">Expiry only</option><option value="SEASONAL_ONLY">Seasonal only</option><option value="STOCK_ONLY">Stock only</option>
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
                <small>{layout.role === 'A' ? 'Expiry, seasonal and stock products' : 'Suggested product combinations'}</small>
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
    {bundle && <dialog ref={campaignDetails} className="f07-modal f07-panel f07-campaign-details-dialog" aria-labelledby="f07-campaign-details-title"
      onClick={event => {
        if (event.target !== event.currentTarget) return;
        const bounds = event.currentTarget.getBoundingClientRect();
        if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) {
          event.currentTarget.close();
        }
      }}>
      <div className="f07-panel-heading">
        <div>
          <h2 id="f07-campaign-details-title">Campaign details</h2>
          <p className="f07-muted">{bundle.campaign.name}</p>
        </div>
        <button type="button" className="f07-icon-button" aria-label="Close campaign details" onClick={() => campaignDetails.current?.close()}>
          <X size={18} aria-hidden="true" />
        </button>
      </div>
      <dl className="f07-campaign-detail-list">
        <div><dt>Campaign ID</dt><dd>#{bundle.campaign.campaignId}</dd></div>
        <div><dt>Source</dt><dd data-campaign-source>{campaignSourceLabel(bundle.campaign)}</dd></div>
        <div><dt>Store display</dt><dd>{active?.defaultLayout ? 'Default layout' : active?.campaign
          ? `${active.campaign.name}${active.layout ? ` · Layout ${active.layout.role}` : ''}`
          : 'Unavailable'}</dd></div>
      </dl>
      {merchant && bundle.campaign.source === 'ANALYSIS' &&
        <button type="button" className="f07-source-link" onClick={() => { campaignDetails.current?.close(); openF06(true); }}>
          View approved groups →
        </button>}
    </dialog>}
    {bundle && historyCampaignId === bundle.campaign.campaignId &&
      <F08CampaignRejectionHistory key={historyCampaignId} campaignId={historyCampaignId} campaignName={bundle.campaign.name}
        latest={unresolvedRejection} onClose={() => setHistoryCampaignId(null)} />}
    {promotionSearchRequested && renderLayoutDesigner(true)}
    {quickOffer && renderOffers(quickOffer)}
  </div>;
}
