import type { Placement } from './customer.types';

/** Automatic reads for an ended offer are at least this far apart. */
export const OFFER_READ_GAP = 30_000;
/** The read at the end of an offer, and one more in case that answer still had the offer. */
const READS_PER_END = 2;

let difference = 0;

/** Every answer of the server tells its time, so a wrong clock on the device does not move the end of an offer. */
export function noteServerTime(date: string | null | undefined, now = Date.now()) {
  const time = Date.parse(date ?? '');
  if (Number.isFinite(time)) difference = time - now;
}

export const serverNow = () => Date.now() + difference;

/** When the offers in the prices of these combos end, each time once. */
export function offerEnds(combos: Placement[]): number[] {
  const offers = combos.flatMap(combo => [combo.promotion, ...combo.products.map(product => product.promotion)]);
  return [...new Set(offers.map(offer => Date.parse(offer?.endsAt ?? '')).filter(Number.isFinite))];
}

/** How long to wait before the prices are read again; undefined when no offer end asks for it. */
export function offerReadDelay(ends: number[], now: number, sinceLastRead: number, reads: ReadonlyMap<number, number>): number | undefined {
  const waits = ends.filter(end => (reads.get(end) ?? 0) < READS_PER_END)
    .map(end => end > now ? Math.max(end - now, OFFER_READ_GAP - sinceLastRead) : OFFER_READ_GAP);
  return waits.length ? Math.min(...waits) : undefined;
}
