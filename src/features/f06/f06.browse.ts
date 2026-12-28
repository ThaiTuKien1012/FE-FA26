import { authService, type AuthUser } from '../../services/authService';
import { f05Api, F05ApiError } from '../f05/f05.api';
import { readRecommendationProductNames } from './f06.products';
import { sameMiningInput } from '../f05/f05.conversion';
import { readRecommendationSource } from './f06.source';
import { recommendationError } from './f06.errors';
import type { Page, RequestView, RunView } from '../f05/f05.types';
import { f06Api, F06ApiError } from './f06.api';
import type { RecListParams, RecPage, RecRunSummary, RecView, RecType, RecVisibility } from './f06.types';
import { INT32_MAX, REC_TYPES, REVIEW_STATUSES, recommendationInteger, validateReview } from './f06.validation';
import { f07f08Api } from '../f07f08/f07f08.api';

// F07 Layout Designer also uses these Store-scoped product labels.
export { readRecommendationProductNames } from './f06.products';

export type ReviewAction = 'approve' | 'reject';
export type LayoutReadiness = 'no-recommendations' | 'approval-needed' | 'availability-needed' | 'ready' | 'all-rejected' | 'error';

export type BrowseFilters = Pick<RecListParams, 'snapshotId' | 'type' | 'reviewStatus' | 'pageSize'>;
export interface RecommendationBrowseState {
  role: AuthUser['role'] | null;
  mode: 'history' | 'ranked';
  filters: BrowseFilters;
  page: number;
  miningRunId: number | null;
  sourceRun: RunView | null;
  sourceLoading: boolean;
  runTotal: number | null;
  availabilityLoading: boolean;
  availabilityError: string;
  layoutReadiness?: LayoutReadiness;
  approvedTotal?: number;
  typeCountRevision?: number;
  typeCounts?: Partial<Record<'all' | 'approved', Partial<Record<RecType, number>>>>;
  readyTotal?: number;
  /** Undefined is the default review list. */
  visibility?: RecVisibility;
  /** Hidden pending recommendations of the whole analysis. */
  hiddenTotal?: number;
  summary?: RecRunSummary | null;
  summaryError?: string;
  /** Raised after every generation or review; the mounted dashboard then reads the summary again. */
  summaryRevision?: number;
  libraryView?: 'all' | 'approved';
  allReviewStatus?: RecListParams['reviewStatus'];
  list: RecPage | null;
  loading: boolean;
  refreshing: boolean;
  error: string;
  detailId: number | null;
  detail: RecView | null;
  detailLoading: boolean;
  detailError: string;
  names: Record<number, string>;
  listNames: Record<number, string>;
  images?: Record<number, string>;
  namesLoading: boolean;
  namesUnavailable: boolean;
  requests: Page<RequestView> | null;
  requestPage: number;
  requestsLoading: boolean;
  requestsError: string;
  request: RequestView | null;
  runs: RunView[];
  runsLoading: boolean;
  runsError: string;
  reviewAction: {id:number;action:ReviewAction}|null;
  reviewToast:string;
  reviewRecheckId?:number|null;
  reviewPending: boolean;
  reviewNeedsRefresh: boolean;
  reviewError: string;
  reviewNotice: string;
  reviewedId: number | null;
  nextLoading: boolean;
  nextError: string;
  nextMessage: string;
}
const scopeKey = () => {
  const user = authService.getCurrentUser();
  return JSON.stringify([authService.getSessionId() || authService.getToken(), user?.id, user?.storeId, user?.role]);
};
const initial = (): RecommendationBrowseState => ({
  role: authService.getCurrentUser()?.role ?? null, mode: 'ranked', filters: { pageSize: 20,type:'BUNDLE' }, page: 0,
  sourceRun: null, sourceLoading: false,runTotal:null,availabilityLoading:false,availabilityError:'',
  miningRunId: null, list: null, loading: false, refreshing: false, error: '', detailId: null, detail: null, detailLoading: false, detailError: '',
  names: {}, listNames: {}, images: {}, namesLoading: false, namesUnavailable: false, requests: null, requestPage: 0, requestsLoading: false,
  requestsError: '', request: null, runs: [], runsLoading: false, runsError: '',
   reviewAction:null,reviewToast:'',reviewRecheckId:null,reviewPending: false,reviewNeedsRefresh:false, reviewError: '', reviewNotice: '',
  reviewedId:null,nextLoading:false,nextError:'',nextMessage:''
});
type ReadKind = 'summary' | 'counts' | 'availability' | 'layout' | 'next' | 'source' | 'list' | 'detail' | 'names' | 'listNames' | 'requests' | 'runs' | 'review';
/** State for one mounted dashboard. Reviews share one direct, guarded workflow.
 * No polling or client ranking. Every late result is context-fenced.
 */
export class RecommendationBrowser {
  private state = initial();
  private scope = scopeKey();
  private active = false;
  private unsubscribeAuth: (() => void) | null = null;
  private reads = new Map<ReadKind, AbortController>();
  private listeners = new Set<() => void>();
  private productNames = new Map<number, string | null>();
  private productImages = new Map<number,string>();
  getSnapshot = () => this.state;
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  private update(patch: Partial<RecommendationBrowseState>) {
    this.state = { ...this.state, ...patch };
    [...this.listeners].forEach(listener => listener());
  }
  private allowed() {
    return this.active && this.scope === scopeKey() && !!authService.getToken() &&
      (this.state.role === 'Merchandiser' || this.state.role === 'Store Admin');
  }
  private abort(...kinds: ReadKind[]) { kinds.forEach(kind => this.reads.get(kind)?.abort()); }
  private begin(kind: ReadKind) {
    this.abort(kind);
    const controller = new AbortController();
    this.reads.set(kind, controller);
    const scope = this.scope;
    return { signal: controller.signal, current: () => this.allowed() && this.scope === scope && !controller.signal.aborted };
  }
  private checkStore(storeId: number) {
    const ownStore = authService.getCurrentUser()?.storeId;
    if (ownStore != null && storeId !== ownStore) throw new F06ApiError(200, 'Mismatched Store data was rejected.');
  }
  private checkDetail(detail:RecView,type=this.state.filters.type) {
    this.checkStore(detail.storeId);
    const run=this.state.sourceRun;
    if(run&&(detail.type!==type||detail.snapshotId!==run.snapshotId||!detail.sources.some(source=>source.runId===run.runId&&source.snapshotId===run.snapshotId)))throw new F06ApiError(404,'Recommendation unavailable for the selected analysis.');
  }
  private decisionMessage(detail:RecView) {
    return detail.reviewStatus==='APPROVED'
      ? detail.readyForConsumption?'Approved and ready for layout.':'Recommendation approved. It is not currently ready for Layout. Check the latest product availability.'
      : 'Recommendation rejected. Your decision has been saved.';
  }
  private async loadDetailNames(detail:RecView) {
    const job=this.begin('names');this.update({namesLoading:true});
    try {
      const names=await readRecommendationProductNames(detail.productIds,job.signal,this.productNames,this.productImages);
      if(job.current()&&this.state.detailId===detail.recommendationId)this.update({names,listNames:{...this.state.listNames,...names},images:Object.fromEntries(this.productImages),namesLoading:false,namesUnavailable:detail.productIds.some(id=>!names[id])});
    } catch { if(job.current())this.update({namesLoading:false,namesUnavailable:true}); }
  }
  private syncContext = () => {
    if (scopeKey() === this.scope) return;
    this.abort('summary','counts','availability','layout','next','source', 'list', 'detail', 'names', 'listNames', 'requests', 'runs', 'review');
    this.productNames.clear(); this.productImages.clear();
    this.scope = scopeKey();
    this.state = initial(); this.update({});
    if (this.allowed()) void this.loadRequests(0);
  };
  start = (loadChoices = true) => {
    if (this.active) return;
    this.active = true; this.scope = scopeKey();
    this.productNames.clear(); this.productImages.clear();
    this.state = initial(); this.update({});
    this.unsubscribeAuth = authService.subscribe(this.syncContext);
    if (loadChoices && this.allowed()) void this.loadRequests(0);
  };
  stop = () => {
    this.active = false; this.abort('summary','counts','availability','layout','next','source', 'list', 'detail', 'names', 'listNames', 'requests', 'runs', 'review');
    this.productNames.clear(); this.productImages.clear();
    this.unsubscribeAuth?.(); this.unsubscribeAuth = null;
  };
  setMode = (mode: RecommendationBrowseState['mode']) => {
    // Legacy callers can choose an analysis, but cannot restore an unscoped Library.
    if (mode !== 'ranked' || !this.state.requests) void this.loadRequests(0);
  };
  setLibraryView = async (view: 'all' | 'approved') => {
    if (!this.allowed() || this.state.reviewPending || (this.state.libraryView ?? 'all') === view) return;
    const allReviewStatus = view === 'approved' ? this.state.filters.reviewStatus : this.state.allReviewStatus;
    this.update({ libraryView: view, allReviewStatus });
    await this.applyFilters({ ...this.state.filters, reviewStatus: allReviewStatus });
  };
  applyFilters = async (filters: BrowseFilters, checkAvailability = false) => {
    if (!this.allowed() || this.state.reviewPending) return;
    try {
      if (filters.snapshotId !== undefined) recommendationInteger(filters.snapshotId, 'snapshotId', 1, INT32_MAX);
      recommendationInteger(filters.pageSize ?? 20, 'pageSize', 1, 100);
      if (filters.type !== undefined && !REC_TYPES.includes(filters.type) ||
          filters.reviewStatus !== undefined && !REVIEW_STATUSES.includes(filters.reviewStatus)) throw new F06ApiError(400, 'Unsupported recommendation filter.');
    } catch (error) { this.update({ error: recommendationError(error) }); return; }
    if (this.state.libraryView === 'approved') filters = { ...filters, reviewStatus: 'APPROVED' };
    this.closeDetail();
    this.update({ list: null, filters: { ...filters,type:filters.type??this.state.filters.type??'BUNDLE',pageSize:filters.pageSize??20 }, page: 0 });
    await this.refresh(false,false,checkAvailability);
  };
  setVisibility = async (visibility: 'DEFAULT' | 'HIDDEN') => {
    if (!this.allowed() || this.state.reviewPending) return;
    this.update({ visibility });
    await this.applyFilters(this.state.filters);
  };
  setPage = async (page: number) => {
    if (!this.allowed() || this.state.reviewPending || !Number.isInteger(page) || page < 0 || page > INT32_MAX) return;
    this.closeDetail(); this.update({ page }); await this.refresh();
  };
  private readRunAvailability = async () => {
    const run=this.state.sourceRun;if(!run)return false;
    const job=this.begin('availability');
    this.abort('counts','layout');
    this.update({runTotal:null,availabilityLoading:true,availabilityError:'',layoutReadiness:undefined,approvedTotal:undefined,readyTotal:undefined,typeCounts:undefined});
    try {
      // One row proves run-wide availability. Never apply type/status filters here.
      const page=await f06Api.list({miningRunId:run.runId,page:0,pageSize:1},job.signal);
      if(!job.current())return false;
      if(page.ordering!=='RANKED_WITHIN_SOURCE_RUN')throw new F06ApiError(200,'Recommendation availability could not be verified.');
      page.items.forEach(item=>{this.checkStore(item.storeId);if(item.snapshotId!==run.snapshotId||!item.sources.some(source=>source.runId===run.runId&&source.snapshotId===run.snapshotId))throw new F06ApiError(200,'Recommendation availability does not match the selected analysis.');});
      this.update({runTotal:page.totalElements,hiddenTotal:page.hiddenCount??0,availabilityLoading:false});
      void this.readLayoutReadiness();
      return true;
    } catch(error) {
      const message=recommendationError(error);
      if(job.current())this.update({runTotal:null,availabilityLoading:false,availabilityError:/too many suggestions to load at once/i.test(message)?'This analysis exceeds the recommendation loading limit. Choose another analysis or contact your administrator.':message});
      return false;
    }
  };
  loadTypeCounts = async (view: 'all' | 'approved') => {
    const { sourceRun: run, runTotal, approvedTotal, typeCounts } = this.state;
    const total = view === 'approved' ? approvedTotal : runTotal;
    if (!run || total == null || typeCounts?.[view] || !this.allowed()) return;
    const job = this.begin('counts');
    const entries = await Promise.all(REC_TYPES.map(async type => {
      if (total === 0) return [type, 0] as const;
      try {
        const reviewStatus = view === 'approved' ? 'APPROVED' : undefined;
        const page = await f06Api.list({ miningRunId: run.runId, type, reviewStatus, visibility: 'DEFAULT', page: 0, pageSize: 1 }, job.signal);
        if (!job.current() || page.ordering !== 'RANKED_WITHIN_SOURCE_RUN' || page.page !== 0 || page.pageSize !== 1
          || page.items.length !== Math.min(1, page.totalElements)) return;
        for (const item of page.items) {
          this.checkStore(item.storeId);
          if (item.type !== type || (reviewStatus && item.reviewStatus !== reviewStatus) || item.snapshotId !== run.snapshotId
            || !item.sources.some(source => source.runId === run.runId && source.snapshotId === run.snapshotId)) return;
        }
        return [type, page.totalElements] as const;
      } catch { return undefined; }
    }));
    if (job.current() && this.state.sourceRun === run) {
      this.update({ typeCounts: { ...this.state.typeCounts, [view]: Object.fromEntries(entries.filter(entry => entry !== undefined)) } });
    }
  };
  loadSummary = async () => {
    const run = this.state.sourceRun;
    if (!run || !this.allowed()) return;
    const job = this.begin('summary');
    try {
      const summary = await f06Api.summary(run.runId, job.signal);
      if (job.current() && this.state.sourceRun === run) this.update({ summary, summaryError: '' });
    } catch {
      // Statistics never block the library.
      if (job.current()) this.update({ summary: null, summaryError: 'Results of the last generation are not available right now.' });
    }
  };
  private async readLayoutReadiness() {
    const {sourceRun:run,runTotal}=this.state;
    if(!run||runTotal===null)return;
    this.update({ summaryRevision: (this.state.summaryRevision ?? 0) + 1 });
    const job=this.begin('layout');
    if (runTotal === 0) {
      this.update({ layoutReadiness: 'no-recommendations', approvedTotal: 0, readyTotal: 0 });
      return;
    }
    this.abort('counts');
    this.update({ layoutReadiness: undefined, approvedTotal: undefined, readyTotal: undefined, typeCounts: undefined, typeCountRevision: (this.state.typeCountRevision ?? 0) + 1 });
    const countByStatus = async (reviewStatus: 'APPROVED' | 'PENDING_REVIEW') => {
      const page = await f06Api.list({ miningRunId: run.runId, reviewStatus, page: 0, pageSize: 1 }, job.signal);
      if (!job.current()) return undefined;
      if (page.ordering !== 'RANKED_WITHIN_SOURCE_RUN' || page.page !== 0 || page.pageSize !== 1
        || page.items.length !== Math.min(1, page.totalElements)) throw new Error('Invalid recommendation count');
      for (const item of page.items) {
        this.checkStore(item.storeId);
        if (item.reviewStatus !== reviewStatus || item.snapshotId !== run.snapshotId
          || !item.sources.some(source => source.runId === run.runId && source.snapshotId === run.snapshotId)) {
          throw new Error('Invalid recommendation scope');
        }
      }
      return page.totalElements;
    };
    try {
      const approvedTotal = await countByStatus('APPROVED');
      if (!job.current() || approvedTotal === undefined) return;
      this.update({ approvedTotal });
      const ready = await f07f08Api.recommendationProbe(run.runId, run.snapshotId, job.signal);
      if (!job.current()) return;
      if (!ready || ready.page !== 0 || ready.pageSize !== 1 || !Number.isSafeInteger(ready.totalElements)
        || ready.totalElements < 0 || ready.totalElements > approvedTotal || !Array.isArray(ready.items)
        || ready.items.length !== Math.min(1, ready.totalElements)
        || ready.items.some(item => item?.snapshotId !== run.snapshotId || !Number.isSafeInteger(item.recommendationId) || item.recommendationId < 1)) {
        throw new Error('Invalid layout count');
      }
      if (ready.totalElements > 0 || approvedTotal > 0) {
        this.update({ layoutReadiness: ready.totalElements > 0 ? 'ready' : 'availability-needed', readyTotal: ready.totalElements });
        return;
      }
      const pendingTotal = await countByStatus('PENDING_REVIEW');
      if (job.current() && pendingTotal !== undefined) {
        this.update({ layoutReadiness: pendingTotal > 0 ? 'approval-needed' : 'all-rejected', readyTotal: 0 });
      }
    } catch {
      if (job.current()) this.update({ layoutReadiness: 'error', readyTotal: undefined });
    }
  }
  refresh = async (refreshNames = false, preserveDetail = false, checkAvailability = false, afterReview = false, keepList = afterReview) => {
    if (!this.allowed() || this.state.reviewPending&&!afterReview) return;
    // Explicit refresh can pick up catalog renames; paging/filtering
    // reuses labels and does not repeat one F02 request for each row.
    if (refreshNames) {
      this.productNames.clear(); this.productImages.clear(); this.update({ listNames: {}, images:{} });
    }
    this.abort('listNames');
    if (!preserveDetail) this.closeDetail();
    const job = this.begin('list');
    // An uncertain Card mutation must be checked with GET before another write.
    if (this.state.reviewNeedsRefresh && this.state.reviewRecheckId && !afterReview) {
      try {
        const fresh = await f06Api.get(this.state.reviewRecheckId, job.signal);
        if (!job.current()) return;
        this.checkDetail(fresh);
        this.update({ reviewNeedsRefresh: false, reviewRecheckId: null });
      } catch (error) {
        if (job.current()) this.update({ reviewError: recommendationError(error) });
        return;
      }
    }
    if (!this.state.sourceRun || this.state.sourceRun.runId !== this.state.miningRunId) { this.update({ list: null, loading: false }); return; }
    if(checkAvailability||refreshNames||this.state.runTotal===null){
      this.update({list:null,loading:false});
      if(!await this.readRunAvailability()||!job.current())return;
    }
    if(this.state.runTotal===0){this.update({list:null,loading:false,error:''});return;}
    const params: RecListParams = { ...this.state.filters,type:this.state.filters.type??'BUNDLE', page: this.state.page,
      miningRunId: this.state.sourceRun.runId, visibility: this.listVisibility() };
    this.update(keepList && this.state.list
      ? { refreshing: true, error: '' }
      : { list: null, loading: true, refreshing: false, error: '' });
    try {
      const list = await f06Api.list(params, job.signal);
      if (!job.current()) return;
      list.items.forEach(item => this.checkStore(item.storeId));
      if (list.ordering !== 'RANKED_WITHIN_SOURCE_RUN' || list.items.some(item => item.type!==params.type||(this.state.libraryView==='approved'&&item.reviewStatus!=='APPROVED')||!item.sources.some(source => source.runId === params.miningRunId && source.snapshotId === this.state.sourceRun!.snapshotId))) throw new F06ApiError(200, 'Recommendations do not match the selected analysis.');
      const lastPage = Math.max(0, Math.ceil(list.totalElements / list.pageSize) - 1);
      if (list.page > lastPage) { this.update({ page: lastPage }); await this.refresh(false, preserveDetail,false,afterReview,keepList); return; }
      this.update({ list, loading: false, refreshing: false });
      void this.loadListNames(list);
    } catch (error) { if (job.current()) this.update({ loading: false, refreshing: false, error: recommendationError(error) }); }
  };
  private listVisibility(): RecVisibility { return this.state.libraryView === 'approved' ? 'DEFAULT' : this.state.visibility ?? 'DEFAULT'; }
  private loadListNames = async (list: RecPage) => {
    const job = this.begin('listNames');
    try {
      const names = await readRecommendationProductNames(list.items.flatMap(item => item.productIds), job.signal, this.productNames, this.productImages);
      if (job.current() && this.state.list === list) this.update({ listNames: names, images:Object.fromEntries(this.productImages) });
    } catch { /* Optional labels never block results or replace IDs with invented names. */ }
  };
  showGeneratedResults = async (runId:number) => {
    await this.selectSource(runId);
  };
  selectSource = async (runId:number) => {
    if(!this.allowed())return;
    this.abort('review');this.update({reviewPending:false});
    this.closeDetail();this.abort('summary','counts','availability','layout','next','list','listNames','requests','runs','names');
    const job=this.begin('source');
    this.update({reviewNeedsRefresh:false,reviewRecheckId:null,mode:'ranked',miningRunId:null,sourceRun:null,sourceLoading:true,refreshing:false,runTotal:null,availabilityLoading:false,availabilityError:'',layoutReadiness:undefined,approvedTotal:undefined,readyTotal:undefined,typeCounts:undefined,summary:undefined,summaryError:'',visibility:undefined,hiddenTotal:undefined,libraryView:'all',allReviewStatus:undefined,page:0,filters:{pageSize:20,type:'BUNDLE'},request:null,runs:[],list:null,error:'',loading:false,requestsLoading:false,runsLoading:false,listNames:{},images:{}});
    try {
      const {request,run}=await readRecommendationSource(runId,job.signal);
      if(!job.current())return;
      this.update({request,runs:[run],sourceRun:run,miningRunId:run.runId,sourceLoading:false});
      await this.refresh(false,false,true);
    } catch(error) { if(job.current())this.update({sourceLoading:false,error:recommendationError(error)}); }
  };
  loadRequests = async (page = this.state.requestPage) => {
    if (!this.allowed() || this.state.mode !== 'ranked') return;
    this.abort('review');this.update({reviewPending:false});
    this.closeDetail(); this.abort('summary','counts','availability','layout','next','source', 'list', 'listNames', 'names', 'runs');
    const job = this.begin('requests');
    this.update({ requestPage: page, requests: null, requestsLoading: true, refreshing: false, requestsError: '',
      request: null, runs: [], runsLoading: false, runsError: '', miningRunId: null, sourceRun:null,sourceLoading:false,runTotal:null,availabilityLoading:false,availabilityError:'',page: 0, list: null, loading: false, error: '',listNames:{},images:{} });
    try {
      const requests = await f05Api.listRequests(page, 20, job.signal);
      if (!job.current()) return;
      requests.items.forEach(item => this.checkStore(item.storeId));
      const lastPage = Math.max(0, Math.ceil(requests.totalElements / requests.pageSize) - 1);
      if (page > lastPage) { await this.loadRequests(lastPage); return; }
      this.update({ requests, requestsLoading: false });
    } catch (error) { if (job.current()) this.update({ requestsLoading: false, requestsError: recommendationError(error) }); }
  };
  selectRequest = async (id: number) => {
    if (!this.allowed() || this.state.reviewPending || this.state.mode !== 'ranked') return;
    const request = this.state.requests?.items.find(item => item.requestId === id);
    if (!request) return;
    this.closeDetail(); this.abort('summary','counts','availability','layout','next','source','list','listNames','names');
    const job = this.begin('runs');
    this.update({ request, runs: [], runsLoading: true, runsError: '', miningRunId: null, sourceRun:null,sourceLoading:false,runTotal:null,availabilityLoading:false,availabilityError:'',page: 0, list: null, loading: false, error: '' });
    try {
      const runs = await f05Api.listRuns(id, job.signal);
      if (!job.current()) return;
      if (runs.some(run => run.requestId !== request.requestId || run.storeId !== request.storeId || run.snapshotId !== request.snapshotId || !request.algorithms.includes(run.algorithm) || !sameMiningInput(request, run))) throw new F06ApiError(200, 'Mismatched mining source was rejected.');
      this.update({ runs, runsLoading: false });
    } catch (error) { if (job.current()) this.update({ runsLoading: false, runsError: recommendationError(error) }); }
  };
  selectRun = async (id: number) => {
    if (!this.allowed() || this.state.reviewPending || !this.state.runs.some(run => run.runId === id && run.status === 'COMPLETED')) return;
    await this.selectSource(id);
  };
  openDetail = async (id: number, retainReviewMessage = false, refreshNames = false) => {
    if (!this.allowed() || this.state.reviewPending) return;
    const previousDetail=this.state.detail?.recommendationId===id?this.state.detail:undefined;
    this.abort('next','listNames');
    if (refreshNames) { this.productNames.clear(); this.productImages.clear(); }
    this.abort('names'); const job = this.begin('detail');
    this.update({ detailId: id, detail: null, detailLoading: true, detailError: '', names: {}, namesLoading: false, namesUnavailable: false,
      nextLoading:false,nextError:'',nextMessage:'',reviewedId:this.state.reviewedId===id?id:null, ...(retainReviewMessage ? {} : { reviewError: '', reviewNotice: '' }) });
    try {
      const detail = await f06Api.get(id, job.signal);
      if (!job.current()) return;
      this.checkDetail(detail);
      this.update({ detail, detailLoading: false, ...(this.state.reviewRecheckId===id?{reviewNeedsRefresh:false,reviewRecheckId:null}:{}) });
      if(retainReviewMessage&&detail.reviewStatus!=='PENDING_REVIEW')this.update({reviewedId:id,reviewError:'',reviewNotice:this.decisionMessage(detail)});
      this.syncDetailItem(detail,previousDetail,refreshNames);
      await this.loadDetailNames(detail);
    } catch (error) { if (job.current()) this.update({ detailLoading: false, detailError: recommendationError(error) }); }
  };
  closeDetail = () => {
    if (this.state.reviewPending) return;
    this.abort('next','detail', 'names', 'review');
    this.update({ detailId: null, detail: null, detailLoading: false, detailError: '', names: {}, namesLoading: false, namesUnavailable: false,
       reviewError: '', reviewNotice: '',reviewedId:null,nextLoading:false,nextError:'',nextMessage:'' });
  };
  dismissReviewToast = () => this.update({reviewToast:''});
  private syncDetailItem(detail: RecView, previousDetail?: RecView, refreshLayout = false) {
    const listed=this.state.list?.items.find(item=>item.recommendationId===detail.recommendationId);
    const previous=listed??previousDetail;
    const eligibilityChanged=previous!==undefined&&previous.currentEligibility.status!==detail.currentEligibility.status;
    const reviewChanged=previous!==undefined&&previous.reviewStatus!==detail.reviewStatus;
    this.applyCurrentItem(detail);
    if(refreshLayout||eligibilityChanged||reviewChanged||previous!==undefined&&previous.readyForConsumption!==detail.readyForConsumption)
      void this.readLayoutReadiness();
    if(listed&&(eligibilityChanged||reviewChanged&&this.state.filters.reviewStatus))
      void this.refresh(false,true,false,false,true);
  }
  private applyCurrentItem(item: RecView) {
    const list = this.state.list;
    if (!list || !list.items.some(row => row.recommendationId === item.recommendationId)) return;
    const matches = !this.state.filters.reviewStatus || item.reviewStatus === this.state.filters.reviewStatus;
    this.update({ list: { ...list,
      // Detail and review responses do not carry the rank for the active list filters.
      items: matches ? list.items.map(row => row.recommendationId === item.recommendationId ? { ...item, rank: row.rank } : row)
        : list.items.filter(row => row.recommendationId !== item.recommendationId),
      totalElements: list.totalElements - (matches ? 0 : 1) } });
  }
  review = async (id: number, action: ReviewAction) => {
    if (!this.allowed() || this.state.role !== 'Merchandiser' || this.state.reviewPending || this.state.detailLoading || this.state.reviewNeedsRefresh) return;
    const opened = this.state.detailId === id;
    const known = opened ? this.state.detail : this.state.list?.items.find(item => item.recommendationId === id);
    if (!known || known.reviewStatus !== 'PENDING_REVIEW' || action === 'approve' && known.currentEligibility.status !== 'ELIGIBLE') return;
    const finalStatus = action === 'approve' ? 'APPROVED' : 'REJECTED';
    const toast = action === 'approve' ? 'Recommendation approved.' : 'Recommendation rejected.';
    const job = this.begin('review');
    this.update({ reviewPending: true, reviewAction: { id, action }, reviewError: '', reviewNotice: '', reviewToast: '' });
    try {
      // Card review reads current availability/version without opening Details.
      const detail = opened ? known : await f06Api.get(id, job.signal);
      if (!job.current()) return;
      this.checkDetail(detail);
      if (detail.reviewStatus !== 'PENDING_REVIEW') throw new F06ApiError(409, 'The decision has changed.');
      if (action === 'approve' && detail.currentEligibility.status !== 'ELIGIBLE') throw new F06ApiError(409, 'Current availability changed.');
      validateReview({ expectedVersion: detail.version });
      const result = await f06Api[action](id, { expectedVersion: detail.version }, job.signal);
      if (!job.current()) return;
      try { this.checkDetail(result); }
      catch { throw new F06ApiError(200, 'The returned decision could not be verified.'); }
      if (result.reviewStatus !== finalStatus) throw new F06ApiError(200, 'The decision could not be confirmed.');
      this.applyCurrentItem(result);
      void this.readLayoutReadiness();
      this.update({ ...(opened ? { detail: result, reviewedId: id } : {}), reviewNotice: this.decisionMessage(result), reviewToast: toast });
      // Keep writes locked until the server-backed count/page refresh completes.
      await this.refresh(false, true, false, true);
    } catch (error) {
      if (!job.current()) return;
      const reconcile = !(error instanceof F06ApiError) || error.status === null || error.status === 409 || error.status === 200 || error.status >= 500;
      this.update({ reviewRecheckId: reconcile ? id : null, reviewNeedsRefresh: reconcile,
        reviewError: recommendationError(error, 'review') + (reconcile ? ' Checking the saved state; no automatic retry was made.' : '') });
      if (reconcile) {
        try {
          const detail = await f06Api.get(id, job.signal);
          if (!job.current()) return;
          this.checkDetail(detail);
          const saved = detail.reviewStatus !== 'PENDING_REVIEW';
          this.applyCurrentItem(detail);
          void this.readLayoutReadiness();
          this.update({ ...(opened ? { detail, reviewedId: saved ? id : null } : {}),
            reviewNotice: saved ? this.decisionMessage(detail) : '', reviewError: saved ? '' : this.state.reviewError,
            reviewToast: detail.reviewStatus === finalStatus ? toast : '', reviewNeedsRefresh: false, reviewRecheckId: null });
          await this.refresh(false, true, false, true);
        } catch { if (job.current()) this.update({ reviewNeedsRefresh: true }); }
      }
    } finally { if (job.current()) this.update({ reviewPending: false, reviewAction: null }); }
  };
  reviewNext = async () => {
    const run=this.state.sourceRun,current=this.state.detail,type=this.state.filters.type;
    if(!this.allowed()||this.state.role!=='Merchandiser'||!run||!type||!current||current.reviewStatus==='PENDING_REVIEW'||this.state.reviewedId!==current.recommendationId||this.state.reviewPending||this.state.nextLoading)return;
    const job=this.begin('next'),seen=new Set<number>([current.recommendationId]);let checked=0;
    this.update({nextLoading:true,nextError:'',nextMessage:''});
    try {
      for(let page=0;page<2;page++) {
        const list=await f06Api.list({miningRunId:run.runId,type,reviewStatus:'PENDING_REVIEW',visibility:this.listVisibility(),page,pageSize:20},job.signal);
        if(!job.current())return;
        if(list.ordering!=='RANKED_WITHIN_SOURCE_RUN')throw new F06ApiError(200,'Pending recommendation ordering could not be verified.');
        for(const item of list.items){this.checkDetail(item,type);if(item.reviewStatus!=='PENDING_REVIEW')throw new F06ApiError(200,'Pending list could not be verified.');}
        for(const item of list.items) {
          if(seen.has(item.recommendationId))continue;seen.add(item.recommendationId);
          if(checked++>=3)break;
          let candidate:RecView;
          try{candidate=await f06Api.get(item.recommendationId,job.signal);}
          catch(error){if(!job.current())return;if(error instanceof F06ApiError&&error.status===404)continue;throw error;}
          if(!job.current())return;this.checkDetail(candidate,type);
          if(candidate.reviewStatus!=='PENDING_REVIEW')continue;
          this.abort('detail','names');
          this.update({detailId:candidate.recommendationId,detail:candidate,detailLoading:false,detailError:'',names:{},namesUnavailable:false,reviewNeedsRefresh:false,reviewError:'',reviewNotice:'',reviewedId:null,nextLoading:false,nextError:'',nextMessage:''});
          this.syncDetailItem(candidate);
          await this.loadDetailNames(candidate);return;
        }
        if((page+1)*list.pageSize>=list.totalElements) {
          this.update({nextLoading:false,nextMessage:list.totalElements===0?'No pending recommendations remain for this analysis and type.':'The pending suggestions changed while checking. Refresh Needs review and try again.'});return;
        }
        if(checked>=3)break;
      }
      this.update({nextLoading:false,nextMessage:'The pending suggestions changed while checking. Refresh Needs review and try again.'});
    } catch(error) { if(job.current())this.update({nextLoading:false,nextError:recommendationError(error)}); }
  };
}
