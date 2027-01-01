import React, { useState } from 'react';
import { Check } from 'lucide-react';
import { useTranslate } from '../../../i18n/LanguageProvider';
import type { PlainKey } from '../../../i18n/translate';

// One native input preserves autofill, selection, arrow keys and form validation.
export function OtpInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  const [position, setPosition] = useState<number | null>(null);
  const value = String(props.value ?? '');
  return <div className="auth-otp">
    <input {...props} type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} pattern="[0-9]{6}"
      className="auth-otp-native" onFocus={e => setPosition(e.currentTarget.selectionStart ?? 0)} onBlur={() => setPosition(null)}
      onSelect={e => setPosition(e.currentTarget.selectionStart ?? 0)}
      onPaste={e => {
        const digits = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
        if (!digits) return;
        e.preventDefault();
        const input = e.currentTarget;
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, digits);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }} />
    <div className="auth-otp-cells" aria-hidden="true">{Array.from({length:6},(_,i)=><span key={i} data-active={position !== null && Math.min(position,5) === i || undefined}>{value[i] || ''}</span>)}</div>
  </div>;
}

export function PasswordRequirements({password}: {password:string}) {
  const t = useTranslate();
  const rules: [PlainKey, boolean][] = [['auth.min12',password.length>=12],['auth.ruleUpper',/[A-Z]/.test(password)],['auth.ruleLower',/[a-z]/.test(password)],['auth.ruleNumber',/[0-9]/.test(password)]];
  return <ul className="auth-password-rules" aria-label={t('auth.requirements')}>{rules.map(([label,met])=><li key={label} data-met={met}><Check aria-hidden="true"/><span>{t(label)}</span><span className="sr-only">{t(met?'auth.met':'auth.notMet')}</span></li>)}</ul>;
}
