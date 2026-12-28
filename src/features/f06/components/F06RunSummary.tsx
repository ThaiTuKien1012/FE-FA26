import { miningDate, miningPrimaryButton } from '../../f05/f05.display';
import type { RecRunSummary } from '../f06.types';
import { recommendationNumber } from '../f06.format';
import { recommendationTypeCopy, skipReasonText } from '../f06.presentation';

const head = 'p-2.5 font-semibold', cell = 'p-2.5', numeric = ' text-right tabular-nums';

/** Read from the server after every load. A value that was never recorded reads "Not available", never 0. */
export function F06RunSummary({ summary, error = '', onGenerate }: { summary: RecRunSummary | null; error?: string; onGenerate?: () => void }) {
  if (!summary) return error ? <p role="status" className="rounded-xl bg-[#FAF8F5] p-3 text-xs text-[#6D7974]">{error}</p> : null;
  const recorded = summary.types.filter(row => row.skipReasons !== null);
  const skipped = recorded.flatMap(row => row.skipReasons!.map(reason => ({ ...reason, type: row.type })));
  return <section aria-label="Results of the last generation" className="rounded-xl border border-[#DDE5DE] p-3 sm:p-4">
    <div className="flex flex-wrap items-baseline justify-between gap-2"><h3 className="text-sm font-semibold text-[#243B30]">Results of the last generation</h3>
      <p className="text-xs text-[#6D7974]">{summary.lastGeneration ? miningDate(summary.lastGeneration.generatedAt) : 'Date: Not available'}</p></div>
    {summary.generationState === 'RULES_CHANGED' && <div role="status" className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-[#FAF4E7] p-3 text-xs leading-5 text-[#805614]">
      <p className="min-w-0 flex-1 basis-60">The store's rules changed after this analysis was last used. Generate again to apply the present rules. Review decisions stay, and a group that already has a recommendation is not created twice.</p>
      {onGenerate && <button type="button" className={miningPrimaryButton} onClick={onGenerate}>Generate Again</button>}</div>}
    <details className="mt-3 text-sm"><summary className="cursor-pointer text-xs font-semibold text-[#356B54]">Why some groups were skipped</summary>
      {!recorded.length ? <p className="mt-2 text-xs text-[#6D7974]">Not available. The reasons were not recorded for this analysis.</p>
        : !skipped.length ? <p className="mt-2 text-xs text-[#6D7974]">Nothing was skipped.</p>
        : <><div className="mt-2 max-h-80 overflow-auto"><table className="w-full text-left text-xs"><caption className="sr-only">Reasons for skipped groups</caption>
          <thead className="sticky top-0 bg-[#FAF8F5] text-[#6D7974]"><tr><th scope="col" className={head}>Type</th><th scope="col" className={head}>Why it was not used</th><th scope="col" className={head + numeric}>Groups</th><th scope="col" className={head + numeric}>Checks</th></tr></thead>
          <tbody>{skipped.map(row => <tr key={row.type + row.reason} className="border-t border-[#E7E2D8] align-top"><td className={cell}>{recommendationTypeCopy[row.type].title}</td><td className={cell + ' min-w-52'}>{skipReasonText(row.reason)}</td><td className={cell + numeric}>{recommendationNumber(row.groups)}</td><td className={cell + numeric}>{recommendationNumber(row.checks)}</td></tr>)}</tbody>
        </table></div><p className="mt-2 text-xs leading-5 text-[#6D7974]">A cross-sell checks a group once for each main product, so one group can have several checks.</p></>}
    </details>
  </section>;
}
