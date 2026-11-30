import { AppDatePicker } from '../../../components/common/AppDatePicker';
import type { F03MatrixPage } from '../f03.api';
import { utilityNumber } from '../f03.presentation';
import type { SalesPeriod } from '../f03.validation';
import { field, Metrics, Section } from './F03Shared';
import { FrozenConfiguration, Matrix } from './UtilityMatrix';

export interface PreviewFlow {
  dates: SalesPeriod;
  setDates: (dates: SalesPeriod) => void;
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
  return <fieldset disabled={disabled} className="grid gap-4 sm:grid-cols-3">
    {([['rangeStart', 'Start Date'], ['rangeEnd', 'End Date'], ['asOfDate', 'Analysis Date']] as const).map(([key, label]) =>
      <label className="text-sm font-medium" key={key}>{label}<AppDatePicker aria-label={label} required className={field}
        value={flow.dates[key]} onDraftChange={() => flow.setDates({ ...flow.dates })}
        onChange={value => flow.setDates({ ...flow.dates, [key]: value })} /></label>)}
  </fieldset>;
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
