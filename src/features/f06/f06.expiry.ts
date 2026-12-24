import { authService, type AuthUser } from '../../services/authService';
import { ScopedF06 } from './f06.settings';
import { f06Api } from './f06.api';
import { recommendationError } from './f06.errors';
import type { RecExpiryPage } from './f06.types';
import { confirmedDueBatch } from './f06.expiry.presentation';
import { INT32_MAX } from './f06.validation';

export interface ExpiryProductOption { id:number;name:string;sku?:string;imageUrl?:string; }
export type ProductExpiry =
  | { status: 'ready'; data: RecExpiryPage; readAt: number }
  | { status: 'loading' | 'error'; data: null; readAt: number };
export type ProductExpiryById = Partial<Record<number, ProductExpiry>>;
export interface LiveExpiryState {
  role:AuthUser['role']|null;summary:RecExpiryPage|null;loading:boolean;error:string;
  products:ProductExpiryById;scopeRevision:number;
}
const initial=():LiveExpiryState=>({role:authService.getCurrentUser()?.role??null,summary:null,loading:false,error:'',products:{},scopeRevision:0});
export const EXPIRY_CACHE_MS=60000;
const PRODUCT_CONCURRENCY = 3;
const PRODUCT_CACHE_LIMIT = 512;

/** One own-Store/session cache, independent of Mining. Unique visible products use at most
 * three concurrent reads, three batch rows each. Absence from the global first page is never negative evidence.
 * Reads stop when their products leave the mounted views. No writes, polling or ranking changes. */
export class LiveRecommendationExpiry extends ScopedF06<LiveExpiryState> {
  private watchers=new Map<symbol,number[]>();
  private queue=new Set<number>();
  private running=new Map<number,AbortSignal>();
  private scopeEpoch=0;
  private summaryReadAt=0;
  constructor(){super(initial);}
  protected resetExtra(){this.scopeEpoch++;this.watchers.clear();this.queue.clear();this.summaryReadAt=0;}
  protected load=()=>this.refresh();
  refresh=async()=>{
    if(!this.allowed())return;
    for(const id of this.running.keys())this.abort('product:'+id);
    this.queue.clear();
    this.update({summary:null,loading:true,error:'',products:{},scopeRevision:this.scopeEpoch});
    this.syncProducts();const job=this.job('summary');
    try{
      const summary=await f06Api.listExpiryPush({page:0,pageSize:1},job.signal);
      if(job.current()){this.summaryReadAt=Date.now();this.update({summary,loading:false});}
    }catch(error){if(job.current())this.update({summary:null,loading:false,error:recommendationError(error)});}
    finally{this.finishJob('summary',job.signal);}
  };
  refreshIfStale=()=>{if(!this.state.loading&&Date.now()-this.summaryReadAt>=EXPIRY_CACHE_MS)void this.refresh();};
  watchProducts=(ids:readonly number[])=>{
    const key = Symbol();
    const products = [...new Set(ids)].filter(id => Number.isSafeInteger(id) && id > 0 && id <= INT32_MAX);
    this.watchers.set(key,products);this.syncProducts();
    return()=>{this.watchers.delete(key);this.syncProducts();};
  };
  private desired(){return new Set([...this.watchers.values()].flat());}
  private syncProducts(){
    if(!this.allowed())return;
    const wanted=this.desired(),products={...this.state.products};let changed=false;
    for(const id of this.running.keys())if(!wanted.has(id))this.abort('product:'+id);
    for(const id of this.queue)if(!wanted.has(id))this.queue.delete(id);
    for(const id of Object.keys(products).map(Number))if(!wanted.has(id)&&products[id]?.status==='loading'){delete products[id];changed=true;}
    for(const id of wanted){
      const entry=products[id];
      const active=this.running.get(id);
      const cached = entry && entry.status !== 'loading' && Date.now() - entry.readAt < EXPIRY_CACHE_MS;
      if ((active && !active.aborted) || this.queue.has(id) || cached) continue;
      products[id]={status:'loading',data:null,readAt:Date.now()};this.queue.add(id);changed=true;
    }
    // Bound cached products without evicting current readers.
    const cachedIds=Object.keys(products).map(Number);
    let excess=cachedIds.length-PRODUCT_CACHE_LIMIT;
    for(const id of cachedIds){
      if(excess<=0)break;
      if(!wanted.has(id)&&!this.running.has(id)){delete products[id];changed=true;excess--;}
    }
    if(changed)this.update({products});this.drain();
  }
  private drain(){
    for(const id of this.queue){
      if(!this.allowed()||this.running.size>=PRODUCT_CONCURRENCY)break;
      // Even canceled reads retain their slot until the transport settles.
      if(this.running.has(id))continue;
      this.queue.delete(id);
      const job=this.job('product:'+id);
      this.running.set(id,job.signal);
      void this.readProduct(id,job);
    }
  }
  private async readProduct(id:number,job:ReturnType<LiveRecommendationExpiry['job']>){
    try{
      const data=await f06Api.listExpiryPush({productId:id,page:0,pageSize:3},job.signal);
      if(!job.current())return;
      this.update({products:{...this.state.products,[id]:{status:'ready',data,readAt:Date.now()}}});
    }catch{if(job.current())this.update({products:{...this.state.products,[id]:{status:'error',data:null,readAt:Date.now()}}});}
    finally{this.finishJob('product:'+id,job.signal);this.running.delete(id);this.drain();}
  }
}
export function confirmedProductBatches(entry:ProductExpiry|undefined){
  if (entry?.status !== 'ready') return [];
  const { items, asOfDate } = entry.data;
  return items.filter(batch => confirmedDueBatch(batch, asOfDate));
}
