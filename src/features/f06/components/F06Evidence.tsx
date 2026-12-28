import type { RecAnalysis, RecView } from '../f06.types';
import { recommendationLabels, skipReasonText } from '../f06.presentation';
import { miningDate } from '../../f05/f05.display';

/** The server's own words, in its order: a warning about few baskets first. */
export function F06PlainReasons({ analysis, className }: { analysis: RecAnalysis; className: string }) {
  return <>
    {analysis.warning && <p data-few-baskets className="mt-2 rounded-lg bg-[#FAF4E7] px-2.5 py-1.5 text-xs font-semibold leading-5 text-[#805614]">{analysis.warning}</p>}
    {analysis.summary.map(sentence => <p key={sentence} className={'mt-2 break-words ' + className}>{sentence}</p>)}
  </>;
}
/** Server analysis of the recommendation's own frozen baskets. Lift, bond and the weakest pair are in Analysis information. */
export function F06Evidence({ item }: { item: RecView }) {
  const analysis = item.analysis, check = item.ruleCheck;
  return <>
    {analysis ? <div className="mt-3 rounded-xl border border-[#DDE5DE] p-3"><p className="text-sm font-semibold text-[#1E3A2F]">{recommendationLabels[analysis.label].title}</p>
      <p className="mt-1 text-xs leading-5 text-[#6D7974]">{recommendationLabels[analysis.label].description}</p>
      <F06PlainReasons analysis={analysis} className="text-sm leading-6 text-[#243B30]" /></div>
      : <p className="mt-3 rounded-xl bg-[#FAF8F5] p-3 text-xs text-[#6D7974]">Label and reasons: Not available.</p>}
    {check && (check.createdUnderOlderRules || check.unmetReason || check.decidedBy) && <ul className="mt-3 space-y-1 rounded-xl bg-[#FAF4E7] p-3 text-xs leading-5 text-[#805614]">
      {check.createdUnderOlderRules && <li>Created under older rules.</li>}
      {check.unmetReason && <li>Does not meet the present rules: {skipReasonText(check.unmetReason)}</li>}
      {check.decidedBy && <li>The same group was already {check.decidedBy.reviewStatus === 'APPROVED' ? 'approved' : 'rejected'} on {miningDate(check.decidedBy.reviewedAt)}.</li>}
    </ul>}
  </>;
}
