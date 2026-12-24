import { PolicyInformationPanel } from '../../../components/common/PolicyInformationPanel';
import { AlertTriangle, Info, RefreshCw, ShieldCheck, SlidersHorizontal, Store } from 'lucide-react';
import { compareDecimal, formatDecimal } from '../f03.decimal';
import { NativePriorityInput } from './NativePriorityInput';
import { useEffect, useRef, useState } from 'react';
import { f03Api, type F03Policy } from '../f03.api';
import { decimalNumber, validLambda } from '../f03.validation';
import { Button, errorMessage, field, Notice, primary, secondary } from './F03Shared';

export function GlobalLambdaPolicy() {
  const [policy, setPolicy] = useState<F03Policy | null>(null), [maximum, setMaximum] = useState('');
  const [loading, setLoading] = useState(true), [saving, setSaving] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const busy = useRef(false), version = useRef(0);
  const load = async () => { const current = ++version.current; setLoading(true); setError(''); try { const result = await f03Api.getPolicy(); if (current === version.current) { setPolicy(result); setMaximum(decimalNumber(result.lambdaMax)); } } catch (e) { if (current === version.current) setError(errorMessage(e, 'Unable to load policy.')); } finally { if (current === version.current) setLoading(false); } };
  useEffect(() => { void load(); return () => { ++version.current; }; }, []);
  const valid = validLambda(maximum);
  const difference = policy && valid ? compareDecimal(maximum, policy.lambdaMax) : null;
  const dirty = policy !== null && (difference === null || difference !== 0);
  const lowering = difference !== null && difference < 0;
  const WarningIcon = lowering ? AlertTriangle : Info;
  const savedMaximum = policy ? formatDecimal(policy.lambdaMax) : '';
  const refresh = () => {
    if (loading || busy.current || (dirty && !window.confirm('Discard unsaved changes and refresh the policy?'))) return;
    setNotice('');
    void load();
  };
  const save = async () => {
    if (loading || busy.current || !policy || !dirty) return;
    if (!validLambda(maximum)) { setError('Enter a non-negative Maximum Priority Strength with at most 24 integer digits and 6 decimal places, without loss of numeric precision.'); return; }
    const ticket = version.current; busy.current = true; setSaving(true); setError(''); setNotice('');
    try { const result = await f03Api.updatePolicy({ lambdaMax: maximum }); if (ticket !== version.current) return; setPolicy(result); setMaximum(decimalNumber(result.lambdaMax)); setNotice('Priority Strength Policy updated.'); }
    catch (e) { if (ticket === version.current) setError(errorMessage(e, 'Unable to update policy.')); }
    finally { busy.current = false; if (ticket === version.current) setSaving(false); }
  };
  return <div className="f03-planner min-w-0 space-y-5 text-[#191C1B]" aria-busy={loading || saving}>
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Priority Strength Policy</h1>
        <p className="mt-2 text-base text-[#6D7974]">Manage the maximum priority strength allowed across all stores.</p>
      </div>
      <Button aria-label="Refresh Priority Strength Policy" disabled={loading || saving || error.includes('Contact your administrator')} className={secondary + ' min-h-11'} onClick={refresh}>
        <RefreshCw size={16} aria-hidden="true" />Refresh
      </Button>
    </header>
    <PolicyInformationPanel title="About Priority Strength" description="Controls how strongly product priorities influence weighted utility." items={[
      { icon: ShieldCheck, title: 'System Admin', description: 'Sets the maximum limit.' },
      { icon: Store, title: 'Stores', description: 'Configure values within the limit.' },
    ]} />
    <Notice error={error} notice={notice} />
    {loading ? <p role="status" className="text-sm text-[#6D7974]">Loading Priority Strength Policy…</p> : policy && <>
      <section aria-labelledby="global-priority-strength" className="min-w-0 overflow-hidden rounded-2xl border border-[#E7E2D8] bg-white">
        <div className="p-4 sm:p-5">
          <header className="flex items-start gap-3">
            <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#EDF5F0] text-[#356B54]"><SlidersHorizontal size={18} aria-hidden="true" /></span>
            <div><h2 id="global-priority-strength" className="text-lg font-semibold">Global Priority Strength</h2><p className="mt-1 text-sm text-[#6D7974]">Applies to all stores.</p></div>
          </header>
          <dl className="mt-4 grid gap-4 rounded-xl border border-[#E2E7DE] bg-[#F5F7F4] p-4 sm:grid-cols-2">
            {[['Current maximum (λ)', savedMaximum], ['Allowed range', '0 – ' + savedMaximum]].map(([label, value]) => <div className="min-w-0" key={label}>
              <dt className="text-sm font-medium text-[#6D7974]">{label}</dt>
              <dd className="mt-1 break-all text-lg font-semibold tabular-nums text-[#1E3A2F]">{value}</dd>
            </div>)}
          </dl>
        </div>
        <form noValidate onSubmit={event => { event.preventDefault(); void save(); }}>
          <div className="space-y-4 border-t border-[#E7E2D8] p-4 sm:p-5">
            <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:gap-6">
              <div>
                <h3 className="text-base font-semibold">Update Policy</h3>
                <p className="mt-1 max-w-sm text-sm text-[#6D7974]">Set the maximum priority strength that stores can use in their utility configuration.</p>
              </div>
              <div className="min-w-0 lg:max-w-[300px]">
                <label htmlFor="lambda-policy-maximum" className="block text-sm font-medium">Maximum Priority Strength (λ)</label>
                <NativePriorityInput id="lambda-policy-maximum" aria-label="Maximum Priority Strength (λ)" aria-describedby={dirty && !valid ? 'lambda-policy-help lambda-policy-validation' : 'lambda-policy-help'} aria-invalid={dirty && !valid || undefined}
                  disabled={saving} required className={field + ' h-11 text-sm'} value={maximum} onValueChange={value => { setMaximum(value); setNotice(''); }} />
                <p id="lambda-policy-help" className="mt-1 text-[13px] text-[#6D7974]">Enter a non-negative value.</p>
                {dirty && !valid && <p id="lambda-policy-validation" className="mt-1 text-sm text-red-800">Use up to 24 integer digits and 6 decimal places.</p>}
              </div>
            </div>
            <div data-priority-warning={lowering ? 'lowering' : 'neutral'} className={'flex items-start gap-2 rounded-xl p-3 text-sm ' + (lowering ? 'bg-amber-50 text-amber-900' : 'bg-[#F7F8F5] text-[#6D7974]')}>
              <WarningIcon size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
              <div><h4 className="font-semibold">Policy impact</h4><p className="mt-1">Lowering the limit may affect existing store settings. Saved snapshots remain unchanged.</p></div>
            </div>
          </div>
          <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E7E2D8] bg-[#FCFDFB] p-4 text-xs text-[#6D7974] sm:px-5">
            <div><p>Policy version {policy.version}</p><p className="mt-1" role="status">{dirty ? 'Unsaved changes' : 'No changes to save.'}</p></div>
            <div className="ml-auto flex flex-wrap justify-end gap-2">
              <Button disabled={saving || !dirty} className={secondary + ' min-h-11'} onClick={() => { setMaximum(decimalNumber(policy.lambdaMax)); setError(''); setNotice(''); }}>Discard Changes</Button>
              <Button type="submit" disabled={saving || !dirty || !valid} className={primary + ' min-h-11'}>{saving ? 'Saving…' : 'Save Policy'}</Button>
            </div>
          </footer>
        </form>
      </section>
    </>}
  </div>;
}
