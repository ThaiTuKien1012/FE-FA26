import { AppDatePicker } from '../../../components/common/AppDatePicker';
import { CalendarDays } from 'lucide-react';
import { formatDate } from '../../../utils/dateTime';
import { salesPeriod } from '../f03.calendar';
import type { SalesPeriod } from '../f03.validation';
import { field } from './F03Shared';

export interface SnapshotFlow {
  dates: SalesPeriod;
  setDates: (dates: SalesPeriod) => void;
  refreshAnalysisDate?: () => SalesPeriod;
  inputRevision?: number;
  settingsBlocked?: boolean;
  settingsNotice?: string;
  settingsSection?: 'f03-seasons' | 'f03-configuration';
}

export function SnapshotDates({ flow, disabled }: { flow: SnapshotFlow; disabled: boolean }) {
  return <div className="space-y-3">
    <fieldset disabled={disabled} aria-labelledby="f03-sales-period" className="min-w-0 rounded-xl border border-[#e7e2d8] p-4">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h3 id="f03-sales-period" className="text-sm font-semibold text-[#1e3a2f]">Sales Period</h3>
        <div className="flex flex-wrap gap-2">{([['last7', 'Last 7 days'], ['last30', 'Last 30 days'], ['lastMonth', 'Last month']] as const).map(([shortcut, label]) =>
          <button type="button" key={shortcut} className="rounded-md border border-[#d8e2da] bg-[#faf8f5] px-2.5 py-1.5 text-xs font-medium text-[#356b54] hover:bg-[#eef5f0] focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50" onClick={() => flow.setDates(salesPeriod(shortcut))}>{label}</button>)}</div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">{([['rangeStart', 'Start Date'], ['rangeEnd', 'End Date']] as const).map(([key, label]) =>
        <label className="text-sm font-medium" key={key}>{label}<AppDatePicker aria-label={label} required className={field}
          value={flow.dates[key]} onDraftChange={() => flow.setDates({ ...flow.dates })}
          onChange={value => flow.setDates({ ...flow.dates, [key]: value })} /></label>)}</div>
    </fieldset>
    <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-[#d8e5dc] bg-[#eef5f0] px-4 py-3" data-analysis-date={flow.dates.asOfDate}>
      <h3 className="flex items-center gap-2 text-sm font-semibold text-[#254f3a]"><CalendarDays size={16} aria-hidden="true" />Analysis Date</h3>
      <p className="flex flex-wrap items-center gap-2 text-base font-semibold text-[#1e3a2f]"><time dateTime={flow.dates.asOfDate}>{formatDate(flow.dates.asOfDate)}</time><span className="rounded-full bg-white/75 px-2 py-0.5 text-xs font-medium text-[#356b54]">Today</span></p>
      <p className="basis-full text-xs leading-5 text-[#52685a]">Product priorities are based on today's expiry risks, stock priorities and active seasons.</p>
    </div>
  </div>;
}
