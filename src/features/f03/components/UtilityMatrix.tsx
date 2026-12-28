import { STOCK_VERSION } from '../f03.api';
import { formatDateRange } from '../../../utils/dateTime';
import { isFrozenV2, type F03FrozenConfiguration, type F03MatrixPage, type F03ExactSnapshot as F03Snapshot } from '../f03.api';
import { utilityNumber } from '../f03.presentation';
import { Metrics } from './F03Shared';

export function FrozenConfiguration({ configuration }: { configuration?: F03FrozenConfiguration | null; technical?: boolean }) {
  if (!configuration) return <p className="text-sm text-[#6d7974]">Saved settings are not available for this snapshot.</p>;
  const { config } = configuration;
  return <>
    {!isFrozenV2(configuration) && <p className="mb-4 text-sm text-[#6d7974]">Historical scoring model. These saved values remain unchanged.</p>}
    <Metrics values={isFrozenV2(configuration) ? [
      [configuration.config.scoringVersion === STOCK_VERSION ? 'Expiry or Stock Importance' : 'Expiry Importance', configuration.config.alpha], ['Season Importance', configuration.config.beta],
      ['Priority Strength', configuration.config.lambda], ['Sales Window', configuration.config.salesWindowDays + ' days']
    ] : 'enableStock' in config ? [
      ['Enabled Priorities', [config.enableStock && 'Stock', config.enableExpiry && 'Expiry', config.enableSeason && 'Seasonal'].filter(Boolean).join(', ') || 'None'],
      ['Stock Importance', config.alpha], ['Expiry Importance', config.beta], ['Season Importance', config.gamma],
      ['Priority Strength', config.lambda], ['Expiry Window (days)', config.expiryWindowDays]
    ] : []} />
    {'seasons' in configuration && configuration.seasons.length > 0 && <div className="mt-4 text-sm"><h3 className="font-semibold">Saved Seasons</h3><ul className="mt-2 space-y-2">{configuration.seasons.map(season => <li key={season.seasonId}>{season.name} &middot; {formatDateRange(season.startDate, season.endDate)} &middot; Priority {utilityNumber(season.weight)}</li>)}</ul></div>}
  </>;
}
export { UtilityMatrixTable as Matrix } from './UtilityMatrixTable';
/** Historical metadata remains in the response model, outside the retail interface. */
export function MatrixMetadata({ result: _result }: { result: F03MatrixPage | F03Snapshot }) { return null; }
