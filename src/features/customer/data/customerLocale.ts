import { isPlainKey, type Translate } from '../../../i18n/translate';

/** The unit of sale as the customer reads it. A unit the dictionary does not know stays as the Store typed it. */
export function unitLabel(unit: string, t: Translate): string {
  // English keeps what the Store typed unless the exact code is known ("Piece" stays "Piece").
  const key = 'unit.' + (t.language === 'en' ? unit : unit.trim().toLowerCase());
  return isPlainKey(key) ? t(key) : unit;
}
