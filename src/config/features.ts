/**
 * Bank transfer (SePay) is not offered in this version: customers pay at pickup. While this is off, the
 * payment operations screen has no menu entry, permission or route. Its code stays for a later release.
 */
export const BANK_TRANSFER_ENABLED: boolean = import.meta.env?.VITE_PASPM_BANK_TRANSFER === 'true';

/**
 * Recording a manual refund is not finished and is out of scope for this release. While this is off, the
 * staff order detail does not show the form. It has its own flag: turning on bank transfer does not show it.
 */
export const MANUAL_REFUND_ENABLED: boolean = import.meta.env?.VITE_PASPM_MANUAL_REFUND === 'true';
