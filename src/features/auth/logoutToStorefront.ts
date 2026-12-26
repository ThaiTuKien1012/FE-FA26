import { getPathForScreen } from '../../utils/navigationRouter';
import { authService } from '../../services/authService';

export async function logoutToStorefront(all = false) {
  const screen = 'customer-home';
  const destination = getPathForScreen(screen);
  // Replace the current entry before the session boundary remounts App.
  window.history.replaceState({ screen }, '', destination);
  await authService.logout(all);
  if (window.location.pathname !== destination) authService.dismissSuccessNotice();
}
