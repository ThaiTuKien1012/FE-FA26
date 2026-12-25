/**
 * Bank transfer (SePay) is not offered in this version: customers pay at pickup. While this is off, the
 * payment operations screen has no menu entry, permission or route. Its code stays for a later release.
 * Manual refunds in the staff order detail do not depend on it.
 */
export const BANK_TRANSFER_ENABLED: boolean = import.meta.env?.VITE_PASPM_BANK_TRANSFER === 'true';
