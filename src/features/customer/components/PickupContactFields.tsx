import { useTranslate } from '../../../i18n/LanguageProvider';
import { serverText, type PlainKey, type Text } from '../../../i18n/translate';
import type { PickupContact } from '../customer.types';

const fields = [
  { name: 'fullName', label: 'contact.fullName', type: 'text', autoComplete: 'name' },
  { name: 'phone', label: 'contact.phone', type: 'tel', autoComplete: 'tel' },
  { name: 'email', label: 'contact.email', type: 'email', autoComplete: 'email' },
  { name: 'note', label: 'contact.noteOptional', type: 'textarea', autoComplete: 'off' },
] as const;

export type ContactErrors = Partial<Record<keyof PickupContact, Text>>;

const contactFieldErrors: Record<keyof PickupContact, PlainKey> = {
  fullName: 'contact.nameError', phone: 'contact.phoneError', email: 'contact.emailError', note: 'contact.noteError',
};

export const serverContactErrors = (errors: Partial<Record<keyof PickupContact, string>>): ContactErrors =>
  Object.fromEntries(Object.entries(errors).map(([name, text]) => [name, serverText(text, contactFieldErrors[name as keyof PickupContact])]));

/** The same rules as the server. */
export function contactErrors(contact: PickupContact) {
  const errors: ContactErrors = {};
  const length = Array.from(contact.fullName.trim()).length;
  if (length < 2 || length > 150) errors.fullName = contactFieldErrors.fullName;
  if (!/^(?:0|\+84)[1-9][0-9]{8}$/.test(contact.phone.replace(/[ .-]/g, '')))
    errors.phone = contactFieldErrors.phone;
  if (contact.email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.email.trim()))
    errors.email = contactFieldErrors.email;
  if (Array.from(contact.note ?? '').length > 500) errors.note = contactFieldErrors.note;
  return errors;
}

export function PickupContactFields({ delivery, value, errors, locked, change }: {
  delivery?: boolean; value: PickupContact; errors: ContactErrors; locked: boolean;
  change: (name: keyof PickupContact, text: string) => void;
}) {
  const t = useTranslate();
  return <fieldset className="checkout-contact" disabled={locked}>
    <legend>{t('common.contactInformation')}</legend>
    {!delivery && <p>{t('contact.intro')}</p>}
    {fields.map(({ name, label, type, autoComplete }) => {
      const error = errors[name];
      const props = {
        name, autoComplete, value: value[name] ?? '', required: name !== 'note',
        'aria-invalid': !!error, 'aria-describedby': error ? 'contact-error-' + name : undefined,
        onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => change(name, event.target.value),
      };
      return <label key={name}>{t(label)}
        {type === 'textarea' ? <textarea {...props} rows={3} /> : <input {...props} type={type} />}
        {error && <span id={'contact-error-' + name} className="customer-checkout-error">{t.of(error)}</span>}
      </label>;
    })}
  </fieldset>;
}

export function PickupDetails({ contact, delivery }: { delivery?:boolean; contact?: PickupContact | null }) {
  const t = useTranslate();
  return <dl className="grid grid-cols-3 gap-x-2 gap-y-3 sm:gap-x-5">
    {([
      ['contact.recipient', contact?.fullName], ['contact.phone', contact?.phone], ['contact.email', contact?.email],
      ['contact.note', contact?.note], ['contact.pickup', contact ? t('contact.inStore') : null],
    ] as const).filter(([label])=>!delivery || label !== 'contact.pickup').map(([label, text], index) => <div key={label} className={index >= 3 ? 'col-span-3 border-t border-[#e7e2d8] pt-3' : 'min-w-0'}>
      <dt className="text-xs font-medium text-[#6d7974]">{t(label)}</dt>
      <dd className="mt-1 whitespace-pre-wrap text-sm font-semibold [overflow-wrap:anywhere]">{text || '—'}</dd>
    </div>)}
  </dl>;
}
