import { useState, type FormEvent } from 'react';
import { useTranslate } from '../../../i18n/LanguageProvider';
import type { PlainKey } from '../../../i18n/translate';

type FieldMessages = Record<string, { required?: PlainKey; email?: PlainKey }>;

export function useAuthFields(messages: FieldMessages = {}) {
  const t = useTranslate();
  const [errors, setErrors] = useState<Record<string, PlainKey | undefined>>({});
  const setError = (id: string, message: PlainKey | undefined) => setErrors(current => ({ ...current, [id]: message }));
  return {
    setError,
    form: {
      onInvalidCapture(event: FormEvent<HTMLFormElement>) {
        const input = event.target;
        if (!(input instanceof HTMLInputElement) || !input.id) return;
        event.preventDefault();
        const { validity, id } = input;
        const message = validity.valueMissing ? messages[id]?.required ?? 'auth.required'
          : validity.typeMismatch ? messages[id]?.email ?? 'auth.email'
          : validity.tooShort ? 'auth.passwordLength'
          : validity.patternMismatch ? 'auth.otpFormat' : 'auth.checkField';
        setError(id, message);
        if (event.currentTarget.querySelector(':invalid') === input) input.focus();
      },
      onInputCapture(event: FormEvent<HTMLFormElement>) {
        if (event.target instanceof HTMLInputElement && errors[event.target.id]) setError(event.target.id, undefined);
      },
    },
    input: (id: string) => ({
      'aria-invalid': errors[id] ? true : undefined,
      'aria-describedby': errors[id] ? `${id}-error` : undefined,
    }),
    message: (id: string) => errors[id] && <p className="mt-1.5 text-xs font-medium text-[#98211A]" id={`${id}-error`} aria-live="polite">{t(errors[id])}</p>,
  };
}
