import { ArrowLeftRight, Boxes, CalendarClock, Info, LayoutTemplate, Megaphone, Package, RefreshCw, ShoppingBasket, Sun, Tag } from 'lucide-react';
import { PolicyInformationPanel } from '../../../components/common/PolicyInformationPanel';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import {
  CAPACITY_SECTIONS, buildCapacityUpdate, capacityDraft, getLayoutCapacityPolicy,
  isCapacityVersionConflict, updateLayoutCapacityPolicy,
  type CapacityDraft, type LayoutCapacityPolicy,
} from '../f07.capacity';


const card = 'min-w-0 rounded-2xl border border-[#E7E2D8]';
const field = 'w-full min-w-0 rounded-lg border border-[#E7E2D8] bg-white px-1 text-center text-sm font-medium tabular-nums outline-none focus:border-[#356B54] focus:ring-2 focus:ring-[#356B54]/20';
const button = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-[#E7E2D8] px-4 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356B54] disabled:opacity-50';
const secondary = button + ' bg-white text-[#1E3A2F] hover:bg-[#EDF5F0]';
const primary = button + ' bg-[#1E3A2F] text-white hover:bg-[#2D604A]';
const iconBox = 'inline-flex shrink-0 items-center justify-center rounded-lg bg-[#EDF5F0] text-[#356B54]';
const icons = {
  EXPIRY: CalendarClock, SEASONAL: Sun, STOCK: Boxes, BANNER: Megaphone, BUNDLE: Package,
  CROSS_SELL: ArrowLeftRight, FBT: ShoppingBasket, PROMOTION: Tag,
};

function CapacityColumnHelp({ label, description }: { label: string; description: string }) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const popup = panel.current;
    const anchor = button.current;
    if (!popup || !anchor) return;
    const position = () => {
      if (!popup.matches(':popover-open')) return;
      const { left, right, top, bottom } = anchor.getBoundingClientRect();
      const { offsetWidth: width, offsetHeight: height } = popup;
      popup.style.left = `${Math.max(12, Math.min((left + right - width) / 2, document.documentElement.clientWidth - width - 12))}px`;
      const preferredTop = bottom + height + 18 <= window.innerHeight ? bottom + 6 : top - height - 6;
      popup.style.top = `${Math.max(12, preferredTop)}px`;
    };
    popup.addEventListener('toggle', position);
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position, true);
    return () => {
      popup.removeEventListener('toggle', position);
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', position, true);
    };
  }, []);
  return <div className="inline-flex items-center gap-1.5 text-left">
    <span>{label}</span>
    <button ref={button} type="button" popoverTarget={id} aria-label={`About ${label}`}
      className="inline-flex size-4 shrink-0 items-center justify-center rounded-full hover:text-[#263C2E] focus-visible:outline-2 focus-visible:outline-offset-2">
      <Info size={15} aria-hidden="true" />
    </button>
    <div ref={panel} id={id} popover="auto" role="note" aria-labelledby={`${id}-title`}
      className="fixed inset-auto m-0 max-h-[calc(100dvh-24px)] w-[min(280px,calc(100vw-24px))] overflow-y-auto rounded-xl border border-[#E2E7DE] bg-white p-3.5 text-left text-sm font-normal leading-5 text-[#53665B] shadow-md">
      <p id={`${id}-title`} className="font-semibold text-[#263C2E]">{label}</p>
      <p className="mt-1">{description}</p>
    </div>
  </div>;
}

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

  const baseline = policy ? capacityDraft(policy) : null;
  const dirty = draft !== null && JSON.stringify(draft) !== JSON.stringify(baseline);
  let validationError = '';
  if (policy && draft && dirty) {
    try { buildCapacityUpdate(policy.version, draft); }
    catch (cause) { validationError = message(cause); }
  }
  function refresh() {
    if (busy || request.current || (dirty && !window.confirm('Discard unsaved changes and refresh the policy...'))) return;
    setError('');
    setNotice('');
    setReload(value => value + 1);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!policy || !draft || !dirty || validationError || busy || request.current) return;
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

  return <div className="min-w-0 space-y-5" aria-busy={busy}>
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-[#191C1B] sm:text-3xl">Layout Capacity</h1>
        <p className="mt-2 text-base text-[#6D7974]">Configure placement and block limits for store layouts.</p>
      </div>
      <button type="button" className={secondary} disabled={busy} onClick={refresh}><RefreshCw size={16} aria-hidden="true" />Refresh</button>
    </header>
    <PolicyInformationPanel title="About Layout Capacity" description="Limits apply independently to Layout A and Layout B." />
    {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}</p>}
    {notice && <p role="status" className="rounded-xl bg-green-50 p-3 text-sm text-green-900">{notice}</p>}
    {busy && <p role="status" className="text-sm text-[#6D7974]">{policy ? 'Updating policy...' : 'Loading policy...'}</p>}
    {policy && draft && <form onSubmit={save} noValidate className="space-y-5">
      <fieldset disabled={busy} className="min-w-0 space-y-5">
        <section className={card + ' bg-white p-5 sm:p-6'} aria-labelledby="capacity-total">
          <div className="flex items-start gap-3">
            <span className={iconBox + ' size-10'}><LayoutTemplate size={17} aria-hidden="true" /></span>
            <div>
              <h2 id="capacity-total" className="text-lg font-semibold">Total Layout Capacity</h2>
              <p className="mt-1 text-sm text-[#6D7974]">Maximum placements allowed in each layout.</p>
            </div>
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E2E7DE] bg-[#F5F7F4] p-3 sm:p-4">
            <div className="min-w-0 flex-1 basis-36">
              <label htmlFor="total-placements" className="block text-sm font-medium">Total placements per layout</label>
            </div>
            <input id="total-placements" className={field + ' h-10 max-w-28'} inputMode="numeric"
              value={draft.totalPlacements} onChange={event => { setDraft({ ...draft, totalPlacements: event.target.value }); setNotice(''); }} />
          </div>
        </section>
        <section className={card + ' bg-white'} aria-labelledby="capacity-sections">
          <header className="p-5 sm:p-6">
            <h2 id="capacity-sections" className="text-lg font-semibold">Section Limits</h2>
          </header>
          <table className="w-full table-fixed border-collapse text-sm" aria-labelledby="capacity-sections">
            <colgroup><col className="w-[40%] sm:w-1/2" /><col /><col /></colgroup>
            <thead className="border-b border-[#E2E7DE] bg-[#F5F7F2] text-xs font-semibold text-[#64745F]">
              <tr><th scope="col" className="px-5 py-3 text-left sm:px-6"><CapacityColumnHelp label="Section" description="An area of the store layout where products are organized and displayed." /></th>
                <th scope="col" className="px-1 py-3 text-center"><CapacityColumnHelp label="Max. Blocks" description="The maximum number of product groups allowed in this section." /></th>
                <th scope="col" className="px-1 py-3 text-center"><CapacityColumnHelp label="Max. Placements" description="The maximum number of product placements in this section. Repeated products count separately." /></th></tr>
            </thead>
            <tbody>
              {CAPACITY_SECTIONS.map(([zone, label]) => {
                const Icon = icons[zone];
                return <tr key={zone} className="border-b border-[#EBEEE7] hover:bg-[#F5F9F4]">
                  <th scope="row" className="px-5 py-2.5 text-left align-middle font-medium text-[#263C2E] sm:px-6">
                    <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap sm:gap-3">
                      <span className={iconBox + ' size-8'}><Icon size={16} aria-hidden="true" /></span><span className="min-w-0 break-words">{label}</span>
                    </div>
                  </th>
                  {(['maxBlocks', 'maxPlacements'] as const).map(key => <td key={key} className="px-1 py-2.5 text-center align-middle sm:px-3">
                    <input className={field + ' h-9 max-w-24'} inputMode="numeric"
                      aria-label={label + (key === 'maxBlocks' ? ' maximum blocks' : ' maximum placements')}
                      value={draft.sections[zone][key]}
                      onChange={event => {
                        setDraft({ ...draft, sections: { ...draft.sections, [zone]: { ...draft.sections[zone], [key]: event.target.value } } });
                        setNotice('');
                      }} />
                  </td>)}
                </tr>;
              })}
            </tbody>
          </table>
          {validationError && <p role="alert" className="px-5 py-3 text-sm text-red-800 sm:px-6">{validationError}</p>}
          <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-[#EBEEE7] px-5 py-4 sm:px-6">
            <div className="text-xs">
              <p className="font-medium">Policy version {policy.version}</p>
              <p role="status" className={dirty ? 'text-amber-800' : 'text-[#6D7974]'}>{dirty ? 'Unsaved changes' : 'No changes to save.'}</p>
            </div>
            <div className="ml-auto flex flex-wrap justify-end gap-2">
              <button type="button" className={secondary} disabled={busy || !dirty} onClick={() => { setDraft(baseline); setError(''); setNotice(''); }}>Discard Changes</button>
              <button type="submit" className={primary} disabled={busy || !dirty || Boolean(validationError)}>Save Policy</button>
            </div>
          </footer>
        </section>
      </fieldset>
    </form>}
  </div>;
}

function message(cause: unknown) {
  return cause instanceof Error ? cause.message : 'The layout capacity policy could not be changed.';
}
