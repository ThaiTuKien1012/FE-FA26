import type { AuthUser } from '../../services/authService';

/** What every customer page needs to move to another one. */
export interface CustomerNavigation {
  user?: AuthUser | null;
  onLogout: () => void;
  onProfile: () => void;
  onHome: () => void;
  onLogin: () => void;
  onStore: (slug: string | null) => void;
  onRegister?: () => void;
  onCart?: () => void;
  onCartForStore?: (storeSlug: string | null) => void;
}
