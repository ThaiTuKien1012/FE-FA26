import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { LiveRecommendationExpiry, confirmedProductBatches, type LiveExpiryState } from '../f06.expiry';
import type { RecExpiryBatch } from '../f06.types';

interface ExpiryContextValue {
  workflow:LiveRecommendationExpiry;state:LiveExpiryState;alertsOpen:boolean;
  openAlerts:()=>void;closeAlerts:()=>void;
}
const Context=createContext<ExpiryContextValue|null>(null);
export const useF06Expiry=()=>useContext(Context);
export function F06ExpiryProvider({children}:{children:ReactNode}){
  const [workflow]=useState(()=>new LiveRecommendationExpiry());
  const state=useSyncExternalStore(workflow.subscribe,workflow.getSnapshot,workflow.getSnapshot);
  const [alertsOpen,setOpen]=useState(false);
  const openAlerts=useCallback(()=>setOpen(true),[]),closeAlerts=useCallback(()=>setOpen(false),[]);
  useEffect(()=>{workflow.start();const focus=()=>workflow.refreshIfStale();window.addEventListener('focus',focus);return()=>{window.removeEventListener('focus',focus);workflow.stop();};},[workflow]);
  const value=useMemo(()=>({workflow,state,alertsOpen,openAlerts,closeAlerts}),[workflow,state,alertsOpen,openAlerts,closeAlerts]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
export function useProductExpiry(ids:readonly number[]){
  const context = useF06Expiry();
  // The list is derived during render, so depend on the ID sequence rather than the array identity.
  const key = [...new Set(ids)].join(',');
  const workflow = context?.workflow;
  const scopeRevision = context?.state.scopeRevision;
  useEffect(() => workflow?.watchProducts(key ? key.split(',').map(Number) : []), [workflow, key, scopeRevision]);

  const products = context?.state.products ?? {};
  const confirmed: Partial<Record<number, RecExpiryBatch[]>> = {};
  for (const id of ids) {
    const batches = confirmedProductBatches(products[id]);
    if (batches.length) confirmed[id] = batches;
  }
  return { context, products, confirmed };
}
