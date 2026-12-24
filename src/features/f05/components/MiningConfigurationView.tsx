import { AlertTriangle, ArrowDown, ArrowUp, ChevronDown, CircleCheck, Info, Lock, RefreshCw, Settings, X } from 'lucide-react';
import { PolicyInformationPanel } from '../../../components/common/PolicyInformationPanel';
import { authService } from '../../../services/authService';
import { accountRequest, mapAccount } from '../../users/account-management';
import { compareMining, type MiningNumber } from '../f05.precision';
import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { algorithmName, formatMiningNumber, formatThreshold, miningButton, miningDate, miningInput, miningPrimaryButton } from '../f05.display';
import { parseMinUtilInput } from '../f05.numbers';
import type { MiningConfiguration, MiningConfigurationUpdate, MinUtilMode } from '../f05.types';

export interface MiningSettingsSaveIssue {
  message: string; requiresRefresh: boolean; conflict?: boolean;
}

interface Props {
  config: MiningConfiguration | null; loading: boolean; saving: boolean; saveIssue?: MiningSettingsSaveIssue | null;
  error: string; savedVersion?: number | null; onRefresh: ()=>void; onSave:(payload:MiningConfigurationUpdate)=>Promise<void>;
}

function UpdatedBy({config}: {config: MiningConfiguration}) {
  const {changedBy: userId, version} = config;
  const session = authService.getSessionId() || authService.getToken();
  const key = JSON.stringify([session, userId, version]);
  const [lookup, setLookup] = useState<{ key: string; label: string } | null>(null);

  useEffect(() => {
    if (userId === null) return;
    const controller = new AbortController();
    const publish = (label: string) => {
      if (!controller.signal.aborted && (authService.getSessionId() || authService.getToken()) === session) {
        setLookup({ key, label });
      }
    };
    void accountRequest('/api/users/' + userId, { method: 'GET', signal: controller.signal })
      .then(data => {
        const account = mapAccount(data);
        if (account.id !== String(userId)) throw new Error('Account ID mismatch.');
        publish(account.name.trim() || account.email.trim() || 'User unavailable');
      })
      .catch(() => publish('User unavailable'));
    return () => controller.abort();
  }, [config, key, session, userId]);

  return <dd className="min-w-0 break-words [overflow-wrap:anywhere]">
    {userId === null ? 'Not recorded' : lookup?.key === key ? lookup.label : 'Loading account...'}
  </dd>;
}

export function MiningConfigurationView({config,loading,saving,saveIssue,error,savedVersion=null,onRefresh,onSave}:Props) {
  const [mode,setMode]=useState<MinUtilMode>('PERCENTAGE');
  const [value,setValue]=useState('');
  const [toastVersion,setToastVersion]=useState<number | null>(null);
  useEffect(()=>{
    setToastVersion(savedVersion);
    if(savedVersion===null)return;
    const timer=setTimeout(()=>setToastVersion(null),6000);
    return()=>clearTimeout(timer);
  },[savedVersion]);
  const reset=()=>{
    if(!config)return;
    setMode(config.minUtilMode??'PERCENTAGE');
    setValue(config.minUtilValue===null?'':String(config.minUtilValue));
  };
  useEffect(()=>{reset();},[config]);
  let parsed: MiningNumber | null = null;
  let validation = '';
  try { parsed = parseMinUtilInput(value, mode); }
  catch (cause) { validation = cause instanceof Error ? cause.message : 'Invalid minimum utility.'; }
  const changed = Boolean(config && (config.minUtilValue === null ? value.trim() !== '' || mode !== 'PERCENTAGE'
    : mode !== config.minUtilMode || parsed === null || compareMining(parsed, config.minUtilValue) !== 0));
  const disabled = !config || loading || saving;
  const saveDisabled = disabled || Boolean(error) || Boolean(saveIssue?.requiresRefresh) || !changed || parsed === null;
  const percentage = mode === 'PERCENTAGE';
  const save = (event: FormEvent) => {
    event.preventDefault();
    if (saveDisabled || parsed === null || !config) return;
    void onSave({ minUtilMode: mode, minUtilValue: parsed, expectedVersion: config.version });
  };
  const refresh = () => {
    if (loading || saving || (changed && !window.confirm('Discard unsaved changes and refresh the settings?'))) return;
    onRefresh();
  };

  const action = miningButton + ' min-h-11';
  const thresholdField = miningInput + ' h-11 min-w-0 pr-11';
  const fieldAdornment = 'pointer-events-none absolute top-2 bottom-0 right-4 flex items-center text-[#6D7974]';
  return <div className="min-w-0 space-y-5">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div><h1 className="text-2xl font-semibold tracking-tight text-[#191C1B] sm:text-3xl">Mining Settings</h1>
        <p className="mt-2 text-base text-[#6D7974]">Manage the minimum utility threshold for future product analyses.</p></div>
      <button type="button" className={action + ' inline-flex items-center gap-2'} disabled={loading || saving} onClick={refresh}><RefreshCw size={16} aria-hidden="true" />Refresh</button>
    </header>
    <PolicyInformationPanel title="About Minimum Utility" description="Determines which product combinations qualify as high-utility patterns." items={[
      { icon: ArrowUp, title: 'Higher threshold', description: 'Generally fewer combinations.' },
      { icon: ArrowDown, title: 'Lower threshold', description: 'May return more combinations.' },
    ]} />
    {toastVersion !== null && toastVersion === savedVersion && !saveIssue && <div className="fixed bottom-4 right-4 z-50 flex w-[calc(100vw-2rem)] max-w-md items-start gap-3 rounded-xl border border-[#CADACF] bg-[#EDF5F0] p-4 text-sm text-[#1E3A2F] shadow-sm">
      <CircleCheck size={20} aria-hidden="true" className="mt-0.5 shrink-0 text-[#356B54]" />
      <div role="status" className="min-w-0 flex-1">
        <p className="font-semibold">Settings saved successfully</p>
        <p className="mt-1">New analyses will use configuration version {toastVersion}.</p>
      </div>
      <button type="button" aria-label="Dismiss mining notification" className="inline-flex size-8 shrink-0 items-center justify-center rounded-md hover:bg-[#DCEBE1] focus-visible:outline-2 focus-visible:outline-[#356B54]" onClick={() => setToastVersion(null)}>
        <X size={16} aria-hidden="true" />
      </button>
    </div>}
    <section aria-labelledby="mining-current-config" className="min-w-0 overflow-hidden rounded-2xl border border-[#E7E2D8] bg-white">
      <div className="p-4 sm:p-5">
        <header className="flex items-start gap-3">
          <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#EDF5F0] text-[#356B54]"><Settings size={18} aria-hidden="true" /></span>
          <div><h2 id="mining-current-config" className="text-lg font-semibold">Current Mining Settings</h2><p className="mt-1 text-sm text-[#6D7974]">Applies to future analyses across all stores.</p></div>
        </header>
        {loading && <p role="status" className="mt-4 text-sm text-[#6D7974]">Loading configuration...</p>}
        {config && <>
          <dl className="mt-4 grid gap-4 rounded-xl border border-[#E2E7DE] bg-[#F5F7F4] p-4 sm:grid-cols-3">
            <div><dt className="text-sm text-[#6D7974]">Algorithm</dt><dd className="mt-1 flex items-center gap-2 font-semibold text-[#1E3A2F]">{algorithmName(config.algorithm)}<Lock size={14} className="shrink-0 text-[#6D7974]" aria-hidden="true" /><span className="sr-only">Fixed algorithm</span></dd></div>
            <div><dt className="text-sm text-[#6D7974]">Threshold Method</dt><dd className="mt-1 font-semibold text-[#1E3A2F]">{config.minUtilMode === null ? 'Not configured' : config.minUtilMode === 'PERCENTAGE' ? 'Percentage' : 'Fixed Utility Value'}</dd></div>
            <div className="min-w-0"><dt className="text-sm text-[#6D7974]">Minimum Utility</dt><dd className="mt-1 break-words font-semibold tabular-nums text-[#1E3A2F] [overflow-wrap:anywhere]">{config.minUtilValue === null ? 'Not configured' : formatThreshold(config.minUtilValue, config.minUtilMode!)}</dd></div>
          </dl>
          {config.version === 0 && <p className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">Minimum utility hasn't been configured. Merchandisers cannot start new analyses until these settings are saved.</p>}
          <dl className="mt-4 flex flex-wrap items-center gap-y-2 text-[13px] text-[#6D7974]">
            <div className="inline-flex gap-1 pr-3"><dt>Version</dt><dd>{formatMiningNumber(config.version)}</dd></div>
            <div className="inline-flex gap-1 border-l border-[#E2E7DE] px-3"><dt>Last updated:</dt><dd>{miningDate(config.changedAt, false)}</dd></div>
            <div className="inline-flex min-w-0 gap-1 border-l border-[#E2E7DE] pl-3"><dt className="shrink-0">Updated by:</dt><UpdatedBy config={config} /></div>
          </dl>
        </>}
        {error && <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      </div>
      <form onSubmit={save} noValidate>
        <div className="space-y-4 border-t border-[#E7E2D8] p-4 sm:p-5">
          <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:gap-6">
            <div><h3 className="text-base font-semibold">Edit Mining Settings</h3><p className="mt-1 max-w-sm text-sm text-[#6D7974]">Configure the minimum utility threshold used to identify high-utility product combinations.</p></div>
            <fieldset disabled={disabled} className="min-w-0 space-y-4">
              <div className="min-w-0">
                <label htmlFor="mining-threshold-method" className="text-sm font-medium">Threshold Method</label>
                <div className="relative max-w-[360px]">
                  <select id="mining-threshold-method" aria-describedby="mining-threshold-method-help" value={mode} onChange={event => setMode(event.target.value as MinUtilMode)} className={thresholdField + ' appearance-none'}>
                    <option value="PERCENTAGE">Percentage of Total Utility</option><option value="ABSOLUTE">Fixed Utility Value</option>
                  </select>
                  <span className={fieldAdornment} aria-hidden="true"><ChevronDown size={16} /></span>
                </div>
                <p id="mining-threshold-method-help" className="mt-2 text-[13px] text-[#6D7974]">{percentage ? "Based on total weighted utility." : 'A fixed weighted utility threshold.'}</p>
              </div>
              <div className="min-w-0">
                <label htmlFor="mining-threshold-value" className="text-sm font-medium">Minimum Utility</label>
                <div className="relative max-w-[360px]">
                  <input id="mining-threshold-value" aria-describedby={changed && validation ? 'mining-threshold-help mining-threshold-error' : 'mining-threshold-help'} aria-invalid={Boolean(changed && validation) || undefined}
                    inputMode="decimal" value={value} onChange={event => setValue(event.target.value)} className={thresholdField} autoComplete="off" />
                  {percentage && <span data-threshold-unit aria-hidden="true" className={fieldAdornment + ' text-sm'}>%</span>}
                </div>
                <p id="mining-threshold-help" className="mt-2 text-[13px] text-[#6D7974]">{percentage ? 'Greater than 0, up to 100. 0.5 means 0.5%.' : 'Enter a value greater than 0.'} Up to 6 decimal places.</p>
                {changed && validation && <p id="mining-threshold-error" role="alert" className="mt-1 text-sm text-red-800">{validation}</p>}
              </div>
            </fieldset>
          </div>
          <div className="flex items-start gap-2 rounded-xl bg-[#F7F8F5] p-3 text-sm text-[#6D7974]">
            <Info size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
            <div><h4 className="font-semibold">Configuration impact</h4><p className="mt-1">Changes apply to new analyses only. Existing analyses and results remain unchanged.</p></div>
          </div>
          {saveIssue && (saveIssue.conflict
            ? <div role="alert" className="flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
                <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
                <div><p className="font-semibold">Settings changed</p><p className="mt-1">{saveIssue.message}</p></div>
              </div>
            : <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{saveIssue.message}</p>)}
        </div>
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E7E2D8] bg-[#FCFDFB] p-4 sm:px-5">
          {config && <p role="status" className={'text-xs ' + (changed ? 'text-amber-800' : 'text-[#6D7974]')}>{changed ? 'Unsaved changes' : 'No changes to save.'}</p>}
          <div className="ml-auto flex flex-wrap justify-end gap-2">
            <button type="button" disabled={disabled || !changed} className={action} onClick={reset}>Discard Changes</button>
            <button type="submit" disabled={saveDisabled} className={miningPrimaryButton + ' min-h-11'}>{saving ? 'Saving...' : 'Save Settings'}</button>
          </div>
        </footer>
      </form>
    </section>
  </div>;
}
