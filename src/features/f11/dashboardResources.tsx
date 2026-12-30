import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { isMerchandiser, merchandiserError } from '../../utils/merchandiserCopy';
import { dashboardError } from './f11.model';
import type { CampaignView, ActiveLayout } from '../f07f08/f07f08.api';

export const RefreshContext=createContext<{revision:number;register:()=>()=>void}|null>(null);
export function useResource<T>(load: (signal: AbortSignal) => Promise<T>, enabled = true, refreshWithDashboard = true) {
  const refresh=useContext(RefreshContext);
  const revision = refreshWithDashboard ? refresh?.revision : undefined;
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{ loader?: typeof load; data?: T; error?: unknown; loading: boolean }>({ loading: true });
  const completed = useRef<{ load: typeof load; revision?: number; attempt: number }>(undefined);
  useEffect(() => {
    if (!enabled) return;
    const previous = completed.current;
    if (previous?.load === load && previous.revision === revision && previous.attempt === attempt) return;
    completed.current = undefined;
    const controller = new AbortController();
    const finish=refresh?.register()||(()=>{});
    setState(previous=>previous.loader===load?{...previous,error:undefined,loading:true}:{loader:load,loading:true});
    load(controller.signal).then(data => {
      if (!controller.signal.aborted) {
        completed.current = { load, revision, attempt };
        setState({ loader: load, data, loading: false });
      }
    }).catch(error => {
      if (!controller.signal.aborted) setState({ loader: load, error, loading: false });
    }).finally(finish);
    return () => {controller.abort();finish();};
  }, [load, attempt, enabled, revision, refresh?.register]);
  // Hide previous selections immediately, before the effect starts the next request.
  const current = state.loader === load ? state : { loading: true, data: undefined, error: undefined };
  const retry = useCallback(() => setAttempt(value => value + 1), []);
  const settled = enabled && completed.current?.load === load && completed.current.revision === revision && completed.current.attempt === attempt;
  return { ...current, settled, retry };
}
export function Failure({ error, retry }: { error: unknown; retry: () => void }) {
  return <div className="f11-error" role="alert"><p>{isMerchandiser() ? merchandiserError(error, dashboardError(error)) : dashboardError(error)}</p><button className="f11-button" onClick={retry}>Retry loading</button></div>;
}
export function Panel({ title, children }: { title: string; children: ReactNode }) {
  return <section className="f11-panel" aria-label={title}><h2>{title}</h2>{children}</section>;
}
export type Resource<T> = ReturnType<typeof useResource<T>>;
export type CampaignResource = ReturnType<typeof useResource<{ items: CampaignView[] }>>;
export type ActiveLayoutResource = Resource<ActiveLayout>;
