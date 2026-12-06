import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  CAPACITY_SECTIONS, buildCapacityUpdate, capacityDraft, getLayoutCapacityPolicy,
  isCapacityVersionConflict, updateLayoutCapacityPolicy,
  type CapacityDraft, type LayoutCapacityPolicy,
} from '../f07.capacity';

const card = 'rounded-2xl border border-[var(--hupm-border,#e7e2d8)] bg-white p-5 sm:p-6';
const field = 'mt-1 block w-full rounded-lg border border-[var(--hupm-border,#e7e2d8)] p-2 text-base';
const button = 'rounded-lg border border-[var(--hupm-border,#e7e2d8)] px-4 py-2 text-sm font-medium disabled:opacity-50';
const primary = `${button} bg-[var(--hupm-primary,#1e3a2f)] text-white`;

export function LayoutCapacityPolicyView() {
  const [policy, setPolicy] = useState<LayoutCapacityPolicy | null>(null);
  const [draft, setDraft] = useState<CapacityDraft | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reload, setReload] = useState(0);
  const request = useRef<AbortController | null>(null);

  const usePolicy = (next: LayoutCapacityPolicy) => {
    setPolicy(next);
    setDraft(capacityDraft(next));
  };

  useEffect(() => {
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    void getLayoutCapacityPolicy(controller.signal)
      .then(next => { if (!controller.signal.aborted) usePolicy(next); })
      .catch(cause => { if (!controller.signal.aborted) setError(message(cause)); })
      .finally(() => {
        if (!controller.signal.aborted) {
          setBusy(false);
          request.current = null;
        }
      });
    return () => request.current?.abort();
  }, [reload]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!policy || !draft || busy || request.current) return;
    setError('');
    setNotice('');
    const controller = new AbortController();
    try {
      const update = buildCapacityUpdate(policy.version, draft);
      request.current = controller;
      setBusy(true);
      const next = await updateLayoutCapacityPolicy(update, controller.signal);
      if (controller.signal.aborted) return;
      usePolicy(next);
      setNotice(`Updated to policy version ${next.version}.`);
    } catch (cause) {
      if (controller.signal.aborted) return;
      if (isCapacityVersionConflict(cause)) {
        setPolicy(null);
        setDraft(null);
        setError('Another administrator updated the policy. Review the latest limits before saving again.');
        setReload(value => value + 1);
      } else {
        setError(message(cause));
      }
    } finally {
      if (!controller.signal.aborted) {
        setBusy(false);
        request.current = null;
      }
    }
  }

  return <div className="mx-auto max-w-4xl space-y-5 p-4 sm:p-6">
    <header>
      <h1 className="text-2xl font-semibold text-[#1E3A2F]">Layout Capacity Policy</h1>
      <p className="mt-2 text-sm text-[#6D7974]">Layout A and Layout B each use the same limits and have independent capacity.</p>
    </header>
    <section className={card} aria-labelledby="layout-capacity-heading" aria-busy={busy}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="layout-capacity-heading" className="text-lg font-semibold">Placement and block limits</h2>
        <button type="button" className={button} disabled={busy} onClick={() => {
          setError('');
          setNotice('');
          setReload(value => value + 1);
        }}>Refresh policy</button>
      </div>
      {error && <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      {notice && <p role="status" className="mt-4 rounded-xl bg-green-50 p-3 text-sm text-green-900">{notice}</p>}
      {policy && draft ? <form onSubmit={save} noValidate className="mt-5 space-y-4">
        <fieldset disabled={busy} className="space-y-4">
          <label className="block text-sm font-medium sm:max-w-xs">
            Total placements per layout
            <input className={field} inputMode="numeric" value={draft.totalPlacements}
              onChange={event => setDraft({ ...draft, totalPlacements: event.target.value })} />
          </label>
          <p className="text-sm text-[#6D7974]">Every placement counts toward the total, including repeated products placed in different sections or blocks.</p>
          {CAPACITY_SECTIONS.map(([zone, label]) => <fieldset key={zone} className="grid gap-3 rounded-xl border border-[#E7E2D8] px-3 pb-3 sm:grid-cols-2">
            <legend className="px-1 text-sm font-medium">{label}</legend>
            <label className="block text-sm">Maximum blocks
              <input className={field} inputMode="numeric" value={draft.sections[zone].maxBlocks}
                aria-label={`${label} maximum blocks`} onChange={event => setDraft({
                  ...draft,
                  sections: { ...draft.sections, [zone]: { ...draft.sections[zone], maxBlocks: event.target.value } },
                })} />
            </label>
            <label className="block text-sm">Maximum placements
              <input className={field} inputMode="numeric" value={draft.sections[zone].maxPlacements}
                aria-label={`${label} maximum placements`} onChange={event => setDraft({
                  ...draft,
                  sections: { ...draft.sections, [zone]: { ...draft.sections[zone], maxPlacements: event.target.value } },
                })} />
            </label>
          </fieldset>)}
        </fieldset>
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" className={primary} disabled={busy}>{busy ? 'Working…' : 'Save policy'}</button>
          <p className="text-sm text-[#6D7974]">Policy version {policy.version}</p>
        </div>
      </form> : busy && <p role="status" className="mt-4 text-sm">Loading policy…</p>}
    </section>
  </div>;
}

function message(cause: unknown) {
  return cause instanceof Error ? cause.message : 'The layout capacity policy could not be changed.';
}
