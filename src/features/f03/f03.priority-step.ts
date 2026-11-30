import { decimalText, type F03Decimal } from './f03.decimal';
import { millionths, validLambda } from './f03.validation';

/** Input interaction only: retain the fractional offset and clamp to the exact policy. */
export function stepPriorityStrength(value: string, direction: 1 | -1, maximum?: F03Decimal): string | null {
  const current = value === '' ? 0n : millionths(value);
  const limit = maximum === undefined ? null : millionths(decimalText(maximum));
  if (current === null || maximum !== undefined && limit === null) return null;
  if (direction === 1 && limit !== null && current >= limit && value !== '') return value;
  const requested = current + BigInt(direction) * 100000n;
  const next = requested < 0n ? 0n : limit !== null && requested > limit ? limit : requested;
  if (next === current && value !== '') return value;
  const fraction = String(next % 1000000n).padStart(6, '0').replace(/0+$/, '') || '0';
  const result = `${next / 1000000n}.${fraction}`;
  return validLambda(result) ? result : value;
}

/** Fine native step keeps all valid six-decimal manual values saveable. */
export function nativePriorityStep(value: string, maximum?: F03Decimal): '0.1' | '0.000001' {
  const current = value === '' ? 0n : millionths(value);
  const limit = maximum === undefined ? 0n : millionths(decimalText(maximum));
  return current !== null && limit !== null && current % 100000n === 0n && limit % 100000n === 0n ? '0.1' : '0.000001';
}
