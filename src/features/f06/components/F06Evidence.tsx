import type { ReactNode } from 'react';
import type { RecView } from '../f06.types';
import { detailPercentage } from '../f06.details.presentation';
import { productNames, recommendationLabels, skipReasonText, timesText } from '../f06.presentation';
import { miningDate } from '../../f05/f05.display';
import { recommendationNumber } from './F06ReadShared';

/** Server analysis of the recommendation's own frozen baskets. Nothing here is calculated in the browser. */
export function F06Evidence({ item, names }: { item: RecView; names: Record<number, string> }) {
  const analysis = item.analysis, check = item.ruleCheck;
  const metrics = analysis?.metrics, pair = metrics?.lowestPairLift;
  const fields: [string, ReactNode, string][] = !metrics ? [] : [
    item.type === 'CROSS_SELL'
      ? ['Lift', metrics.lift === null ? 'Not available' : timesText(metrics.lift), 'As often as expected by chance. Above 1 means more often.']
      : ['Lowest pair lift', pair ? timesText(pair.lift) : 'Not applicable', pair ? `${productNames([pair.productA, pair.productB], names)}, compared with chance` : 'One product has no pair'],
    ['Bond', detailPercentage(metrics.bond).display, `Of ${recommendationNumber(metrics.anySupportCount)} baskets with at least one of the products. For information only`]
  ];
  return <>
    {analysis ? <div className="mt-3 space-y-3">
      <div className="rounded-xl border border-[#DDE5DE] p-3"><p className="text-sm font-semibold text-[#1E3A2F]">{recommendationLabels[analysis.label].title}</p>
        <p className="mt-1 text-xs leading-5 text-[#6D7974]">{recommendationLabels[analysis.label].description}</p>
        {analysis.summary.map(sentence => <p key={sentence} className="mt-2 break-words text-sm leading-6 text-[#243B30]">{sentence}</p>)}</div>
      <dl className="grid auto-rows-fr grid-cols-2 gap-2">{fields.map(([title, value, caption]) => <div key={title} className="flex min-w-0 flex-col rounded-xl bg-[#EFF5F1] p-3"><dt className="text-xs text-[#586C60]">{title}</dt><dd className="mt-1 break-words text-lg font-semibold text-[#243B30]">{value}</dd><dd className="mt-auto break-words pt-2 text-xs leading-5 text-[#586C60]">{caption}</dd></div>)}</dl>
    </div> : <p className="mt-3 rounded-xl bg-[#FAF8F5] p-3 text-xs text-[#6D7974]">Label and lift: Not available.</p>}
    {check && (check.createdUnderOlderRules || check.unmetReason || check.decidedBy) && <ul className="mt-3 space-y-1 rounded-xl bg-[#FAF4E7] p-3 text-xs leading-5 text-[#805614]">
      {check.createdUnderOlderRules && <li>Created under older rules.</li>}
      {check.unmetReason && <li>Does not meet the present rules: {skipReasonText(check.unmetReason)}</li>}
      {check.decidedBy && <li>The same group was already {check.decidedBy.reviewStatus === 'APPROVED' ? 'approved' : 'rejected'} on {miningDate(check.decidedBy.reviewedAt)}.</li>}
    </ul>}
  </>;
}
