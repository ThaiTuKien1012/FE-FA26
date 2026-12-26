/**
 * Bank transfer (SePay) is not offered in this version: customers pay at pickup. While this is off, the
 * payment operations screen has no menu entry, permission or route. Its code stays for a later release.
 */
export const BANK_TRANSFER_ENABLED: boolean = import.meta.env?.VITE_PASPM_BANK_TRANSFER === 'true';

/**
 * Reserved for the manual refund rollout. The staff order detail currently does not expose the form.
 */
export const MANUAL_REFUND_ENABLED: boolean = import.meta.env?.VITE_PASPM_MANUAL_REFUND === 'true';
