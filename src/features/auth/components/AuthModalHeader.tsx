import { X } from 'lucide-react';
import { LanguageSwitch } from '../../../i18n/LanguageSwitch';
import { AppWordmark } from '../../../components/common/AppLogo';

/** An opened dialog starts at Close, as before, not at the language. React does not write this attribute itself. */
const takesFirstFocus = (button: HTMLButtonElement | null) => button?.setAttribute('autofocus', '');

export function AuthModalHeader({ closeLabel, disabled, onClose }: {
  closeLabel: string;
  disabled: boolean;
  onClose?: () => void;
}) {
  return <div className="login-modal-header">
    <LanguageSwitch />
    <button type="button" ref={takesFirstFocus} className="login-modal-close" aria-label={closeLabel} disabled={disabled} onClick={onClose}>
      <X size={21} aria-hidden="true" />
    </button>
    <div className="login-modal-brand"><AppWordmark /></div>
  </div>;
}
