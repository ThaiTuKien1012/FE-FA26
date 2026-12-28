import { useEffect, useRef, useState } from 'react';
import { NativePriorityInput } from './NativePriorityInput';
import { f03Api, type F03ConfigView } from '../f03.api';
import { configDraftDirty, importanceControls, tenthImportance, utilityNumber } from '../f03.presentation';
import { complement, configErrors, draftFromConfig, enabledTotal, type ConfigDraft } from '../f03.validation';
import { Button, errorMessage, field, Notice, primary, secondary, Section } from './F03Shared';

export function ProductWeightExplanation() {
  return <section aria-labelledby="f03-weight-formula" className="rounded-2xl border border-[#DCE5DC] bg-[#F4F7F2] p-4 sm:p-5">
    <h2 id="f03-weight-formula" className="text-base font-semibold text-[#254f3a]">How Product Weights Work</h2>
    <p className="mt-4 flex flex-wrap items-center justify-center gap-x-1.5 gap-y-2 border-b border-[#DCE5DC] pb-4 text-center font-serif text-xl text-[#1e3a2f] sm:text-2xl" aria-label="W(i) = 1 + λ × [α × U(i) + β × M(i)]">
      <span><i>W</i>(i) = 1 + λ ×</span><span>[α × <i>U</i>(i) + β × <i>M</i>(i)]</span>
    </p>
    <div data-weight-variables className="mt-4 grid gap-5 lg:grid-cols-3 lg:gap-6">{[
      { title: 'Overall Weight', variables: [['W(i)', 'Product Weight'], ['λ', 'Priority Strength']] },
      { title: 'Expiry or stock', variables: [['α', 'Expiry or Stock Importance'], ['U(i)', 'Expiry Risk or Stock Priority']] },
      { title: 'Seasonal Priority', variables: [['β', 'Season Importance'], ['M(i)', 'Season Priority']] }
    ].map(group => <div key={group.title} className="min-w-0">
      <h3 className="text-sm font-semibold text-[#254f3a]">{group.title}</h3>
      <dl className="mt-3 space-y-2">{group.variables.map(([symbol, label]) => <div key={symbol} className="grid grid-cols-[5rem_minmax(0,1fr)] items-baseline gap-2"><dt className="font-serif text-lg font-semibold text-[#254f3a]">{symbol}</dt><dd className="text-sm text-[#52685a]">{label}</dd></div>)}</dl>
    </div>)}</div>
    <p className="mt-4 border-t border-[#DCE5DC] pt-4 text-sm leading-6 text-[#52685a]">U means expiry risk or stock priority, depending on the product. Alpha (α) applies to both. A higher product weight gives the product greater priority during sales analysis.</p>
  </section>;
}

export function UtilityConfiguration({ readOnly, invalidate, onDraftState, onReadyState }: { readOnly: boolean; invalidate: (reason: string) => void; onDraftState?: (dirty: boolean) => void; onReadyState?: (ready: boolean) => void }) {
  const [view, setView] = useState<F03ConfigView | null>(null), [draft, setDraft] = useState<ConfigDraft | null>(null);
  const [importanceInput, setImportanceInput] = useState<{ key: 'alpha' | 'beta'; value: string } | null>(null);
  const [loading, setLoading] = useState(true), [saving, setSaving] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [loadFailed, setLoadFailed] = useState(false);
  const busy = useRef(false), version = useRef(0);
  const load = async () => {
    // Load an empty form only. Never rehydrate an existing draft on navigation
    // or background renders; failed saves must retain the user's input.
    if (view && draft) return;
    const ticket = ++version.current; setLoading(true); setLoadFailed(false); setError('');
    try { const result = await f03Api.getConfig(); if (ticket !== version.current) return; setView(result); setDraft(draftFromConfig(result.config)); setImportanceInput(null); }
    catch (e) { if (ticket === version.current) { setLoadFailed(true); setError(errorMessage(e, 'Unable to load configuration.')); } }
    finally { if (ticket === version.current) setLoading(false); }
  };
  useEffect(() => { void load(); return () => { ++version.current; }; }, []);
  useEffect(() => { if (draft && view) onDraftState?.(importanceInput?.value === '' || configDraftDirty(draft, view.config)); }, [draft, view, importanceInput, onDraftState]);
  useEffect(() => { onReadyState?.(!loading && !saving && Boolean(view?.lambdaValid) && !error && Boolean(view && draft && configErrors(draft, view.lambdaPolicy).length === 0)); }, [loading, saving, view, draft, error, onReadyState]);
  const change = (key: keyof ConfigDraft, value: string) => {
    if (!draft || readOnly) return;
    if ((key === 'alpha' || key === 'beta') && value === '') { setImportanceInput({ key, value }); return; }
    if ((key === 'alpha' || key === 'beta') && tenthImportance(value) === null) { setError('Choose importance from 0.0 to 1.0 in steps of 0.1.'); return; }
    if (key === 'alpha' || key === 'beta') setImportanceInput({ key, value });
    const next = { ...draft, [key]: value };
    if (key === 'alpha' || key === 'beta') { const other = complement(value); next[key] = tenthImportance(value)!; if (other !== null) next[key === 'alpha' ? 'beta' : 'alpha'] = Number(other).toFixed(1); }
    setDraft(next); setError(''); setNotice(''); invalidate('Weight Settings changed.');
  };
  const errors = view && draft ? configErrors(draft, view.lambdaPolicy) : [];
  const controls = draft && !readOnly ? importanceControls(draft) : draft;
  const preciseImportance = draft && !readOnly && (tenthImportance(draft.alpha) === null || tenthImportance(draft.beta) === null);
  const save = async () => {
    if (busy.current || readOnly || !draft || errors.length) return;
    const ticket = version.current; busy.current = true; setSaving(true); setError(''); setNotice('');
    invalidate('Weight Settings changed.');
    try { const result = await f03Api.updateConfig({ alpha: draft.alpha, beta: draft.beta, lambda: draft.lambda, salesWindowDays: Number(draft.salesWindowDays) }); if (ticket !== version.current) return; setView(result); setDraft(draftFromConfig(result.config)); setNotice('Weight Settings saved.'); }
    catch (e) { if (ticket === version.current) setError(errorMessage(e, 'Unable to save configuration.')); }
    finally { invalidate('Weight Settings changed.'); busy.current = false; if (ticket === version.current) setSaving(false); }
  };
  return <div className="space-y-5"><ProductWeightExplanation /><Notice error={error} notice={notice} />
    {loadFailed && !loading && !view && !error.includes('Contact your administrator') && <Button className={secondary} onClick={() => void load()}>Retry Settings</Button>}
    {loading ? <p role="status">Loading Weight Settings…</p> : view && draft && <>
      <form onSubmit={event => { event.preventDefault(); void save(); }} className="space-y-5">
        <Section title="Relative Importance" subtitle="Split 100% between Expiry or stock and Seasons.">
          <p className="mb-3 text-xs text-[#6d7974]">{readOnly ? "Read-only saved importance. Changes are managed by a Merchandiser." : preciseImportance ? "Saved importance uses finer precision. Controls show tenths; saved values are kept unless you adjust an importance control and save." : "Editing one importance updates the other. Changes are applied only when you save."}</p>{preciseImportance && <p className="mb-3 text-xs text-[#6d7974]">Saved allocation: Expiry or stock {utilityNumber(view.config.alpha)}; Seasons {utilityNumber(view.config.beta)}.</p>}<fieldset disabled={readOnly || saving} className="grid gap-5 sm:grid-cols-2">{([['alpha', 'Expiry or Stock Importance', 'Apply the same importance to expiry risk and stock priority.'], ['beta', 'Season Importance', 'Prioritize products assigned to active seasons.']] as const).map(([key, label, help]) => <label key={key} className="text-sm font-medium">{label}<input aria-label={label} required type="number" min="0" max="1" step={readOnly ? "0.000001" : "0.1"} className={field} value={importanceInput?.key === key ? importanceInput.value : controls![key]} onFocus={() => !readOnly && setImportanceInput({ key, value: controls![key] })} onBlur={() => setImportanceInput(null)} onChange={event => change(key, event.target.value)} /><span className="mt-2 block text-xs font-normal text-[#6d7974]">{help}</span></label>)}</fieldset>
          <p className="mt-4 text-sm font-medium">Total allocation: {Number(enabledTotal(draft)) / 10000}%</p>
        </Section>
        <Section title="Priority Strength & Sales Window"><fieldset disabled={readOnly || saving} className="grid gap-5 sm:grid-cols-2">
          <label className="text-sm font-medium">Priority Strength<NativePriorityInput aria-label="Priority Strength" required className={field} value={draft.lambda} maximum={view.lambdaPolicy.lambdaMax} disabled={readOnly || saving} onValueChange={value => change('lambda', value)} /><span className="mt-2 block text-xs font-normal text-[#6d7974]">Controls how strongly priorities influence sales analysis.</span><span className="mt-1 block text-xs font-normal text-[#52685a]">Allowed Priority Strength: 0 – {utilityNumber(view.lambdaPolicy.lambdaMax)}.</span>{!view.lambdaValid && <span role="alert" className="mt-2 block rounded-lg bg-amber-50 p-3 text-xs font-normal text-amber-900">The saved Priority Strength exceeds the allowed range. {readOnly ? 'Ask a Merchandiser to update Weight Settings before running an analysis.' : 'Choose an allowed value and save Weight Settings before continuing.'}</span>}</label>
          <label className="text-sm font-medium">Sales Window (days)<input aria-label="Sales Window" required type="number" min="1" max="365" step="1" className={field} value={draft.salesWindowDays} onChange={event => change('salesWindowDays', event.target.value)} /><span className="mt-2 block text-xs font-normal text-[#6d7974]">Uses recent sales to estimate average daily sales, days to sell out and stock at risk of remaining unsold by its Push Day.</span><span className="mt-1 block text-xs font-normal text-[#52685a]">Allowed Sales Window: 1 – 365 days.</span></label>
        </fieldset></Section>
        {errors.length > 0 && !readOnly && <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{errors.map(message => <p key={message}>{message}</p>)}</div>}
        {!readOnly && <div className="flex justify-end"><Button type="submit" disabled={saving || errors.length > 0 || importanceInput?.value === ''} className={primary}>{saving ? 'Saving…' : 'Save Settings'}</Button></div>}
      </form>
    </>}
  </div>;
}
