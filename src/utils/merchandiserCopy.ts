import { authService } from '../services/authService';

export const isMerchandiser = () => authService.getCurrentUser()?.role === 'Merchandiser';
export const merchandiserCopy = (original: string, retail: string) => isMerchandiser() ? retail : original;
/** Presentation only. Never display service diagnostics to a retail user. */
export function merchandiserMessage(message: string | null | undefined): string {
  if (!message) return '';
  if (!isMerchandiser()) return message;
  if (/number.*preserve safely|numeric precision|unsafe.*number/i.test(message)) return 'Some values could not be read accurately. Refresh or contact your administrator.';
  if (/^\s*[\[{]|exception|\bSQL\b|\bJDBC\b|stack trace|\bat [\w.$]+\(|[A-Z][A-Z0-9]+(?:_[A-Z0-9]+){2,}/.test(message)) return 'This information could not be loaded. Refresh or contact your administrator.';
  return message.replace(/\s*\(HTTP \d{3}\)/g, '').replace(/\bbackend\b/gi, 'system');
}
export function merchandiserError(error: unknown, fallback: string): string {
  if (!isMerchandiser()) return error instanceof Error ? error.message : fallback;
  if (error instanceof Error && /a campaign requires a nonempty ready utility snapshot/i.test(error.message)) return 'A campaign requires a nonempty ready utility snapshot';
  if (error instanceof Error && /no eligible transaction items in the selected range/i.test(error.message)) return 'No eligible transaction items in the selected range';
  const status = error && typeof error === 'object' && 'status' in error ? Number(error.status) : null;
  const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : '';
  if (error instanceof TypeError) return 'Unable to reach the service. Check your connection and try again.';
  if (/SCORING_VERSION|NUMERIC|PRECISION/.test(code)) return 'This saved data could not be read accurately. Contact your administrator.';
  if (status === 401) return 'Your session changed or expired. Sign in again to continue.';
  if (status === 403) return 'Access denied. Your account cannot perform this action.';
  if (status === 404) return 'This item is no longer available in your store. Refresh the list.';
  if (status === 409) return 'The saved information changed. Refresh and review it before trying again.';
  if (status === 429) return 'Please wait a moment before trying again.';
  if (status !== null && status >= 500) return 'The service is temporarily unavailable. Try again later.';
  return merchandiserMessage(fallback);
}
