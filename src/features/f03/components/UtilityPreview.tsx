import { AppDatePicker } from '../../../components/common/AppDatePicker';
import { CalendarDays } from 'lucide-react';
import { formatDate } from '../../../utils/dateTime';
import { salesPeriod } from '../f03.calendar';
import type { F03MatrixPage } from '../f03.api';
import { utilityNumber } from '../f03.presentation';
import type { SalesPeriod } from '../f03.validation';
import { field, Metrics, Section } from './F03Shared';
import { FrozenConfiguration, Matrix } from './UtilityMatrix';

export interface PreviewFlow {
  dates: SalesPeriod;
  setDates: (dates: SalesPeriod) => void;
  refreshAnalysisDate?: () => SalesPeriod;
  preview: F03MatrixPage | null;
  stale: string;
  loading: boolean;
  error: string;
  calculate: (page?: number) => void;
  settingsBlocked?: boolean;
  settingsNotice?: string;
  settingsSection?: 'f03-seasons' | 'f03-configuration';
}
export function SnapshotDates({ flow, disabled }: { flow: PreviewFlow; disabled: boolean }) {
  return <div className="grid gap-5 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
    <fieldset disabled={disabled} className="min-w-0 rounded-xl border border-[#e7e2d8] p-4">
      <legend className="px-1 text-sm font-semibold text-[#1e3a2f]">Sales Period</legend>
      <div className="mb-4 flex flex-wrap gap-2">{([['last7', 'Last 7 days'], ['last30', 'Last 30 days'], ['lastMonth', 'Last month']] as const).map(([shortcut, label]) =>
        <button type="button" key={shortcut} className="rounded-md border border-[#d8e2da] bg-[#faf8f5] px-2.5 py-1.5 text-xs font-medium text-[#356b54] hover:bg-[#eef5f0] focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50" onClick={() => flow.setDates(salesPeriod(shortcut))}>{label}</button>)}</div>
      <div className="grid gap-4 sm:grid-cols-2">{([['rangeStart', 'Start Date'], ['rangeEnd', 'End Date']] as const).map(([key, label]) =>
      <label className="text-sm font-medium" key={key}>{label}<AppDatePicker aria-label={label} required className={field}
        value={flow.dates[key]} onDraftChange={() => flow.setDates({ ...flow.dates })}
        onChange={value => flow.setDates({ ...flow.dates, [key]: value })} /></label>)}</div>
    </fieldset>
    <div className="min-w-0 rounded-xl border border-[#d8e5dc] bg-[#eef5f0] p-4 sm:p-5" data-analysis-date={flow.dates.asOfDate}>
      <h3 className="flex items-center gap-2 text-sm font-semibold text-[#254f3a]"><CalendarDays size={16} aria-hidden="true" />Analysis Date</h3>
      <p className="mt-3 flex flex-wrap items-center gap-2 text-lg font-semibold text-[#1e3a2f]"><time dateTime={flow.dates.asOfDate}>{formatDate(flow.dates.asOfDate)}</time><span className="rounded-full bg-white/75 px-2 py-0.5 text-xs font-medium text-[#356b54]">Today</span></p>
      <p className="mt-3 text-sm leading-6 text-[#52685a]">Product priorities are based on today's expiry risks and active seasons.</p>
    </div>
  </div>;
}
export function PreviewSummary({ preview }: { preview: F03MatrixPage }) {
  return <Metrics values={[
    ['Preview Status', preview.ready ? 'Ready' : 'Needs attention'], ['Sales Rows', utilityNumber(preview.totalElements)],
    ['Total Weighted Utility', utilityNumber(preview.totalWeightedUtility)]
  ]} />;
}
export function UtilityPreview({ flow, names }: { flow: PreviewFlow; names: Record<number, string> }) {
  if (!flow.preview) return null;
  return <Section title="Preview Results" subtitle="A preview is optional. The snapshot uses the saved settings and sales available when you create it.">
    <PreviewSummary preview={flow.preview} />
    {!flow.preview.ready && <p className="mt-4 text-sm text-amber-900">Review the warnings and Weight Settings before continuing.</p>}
    <div className="mt-5"><Matrix result={flow.preview} busy={flow.loading} loadPage={flow.calculate} names={names} technical={false} /></div>
    <details className="mt-4 text-sm"><summary className="cursor-pointer font-semibold text-[#356b54]">Weight Settings used</summary>
      <div className="mt-4"><FrozenConfiguration configuration={flow.preview.configuration} technical={false} /></div></details>
  </Section>;
}
