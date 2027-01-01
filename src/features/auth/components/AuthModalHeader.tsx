import { X } from 'lucide-react';
import { LanguageSwitch } from '../../../i18n/LanguageSwitch';
import { AppWordmark } from '../../../components/common/AppLogo';

export function AuthModalHeader({ closeLabel, disabled, onClose }: {
  closeLabel: string;
  disabled: boolean;
  onClose?: () => void;
}) {
  return <div className="login-modal-header">
    <button type="button" className="login-modal-close" aria-label={closeLabel} disabled={disabled} onClick={onClose}>
      <X size={21} aria-hidden="true" />
    </button>
    <div className="login-modal-brand"><AppWordmark /></div>
    <LanguageSwitch />
  </div>;
}
