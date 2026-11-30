/**
 * The single setting that chooses where checkout data comes from.
 * - 'mock': fixtures shaped exactly like the F12 contract; nothing is sent to a payment service. Default in this PR.
 * - 'api':  the real F12 endpoints of the backend.
 * Switch to 'api' only after the contract gaps listed in the PR are closed (see the PR body).
 */
export type CheckoutDataSource = 'mock' | 'api';
export const CHECKOUT_DATA_SOURCE: CheckoutDataSource = 'mock';
