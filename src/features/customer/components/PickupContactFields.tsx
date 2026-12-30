import type { PickupContact } from '../customer.types';

const fields = [
  { name: 'fullName', label: 'Full name', type: 'text', autoComplete: 'name' },
  { name: 'phone', label: 'Phone number', type: 'tel', autoComplete: 'tel' },
  { name: 'email', label: 'Email', type: 'email', autoComplete: 'email' },
  { name: 'note', label: 'Note for the Store (optional)', type: 'textarea', autoComplete: 'off' },
] as const;

export type ContactErrors = Partial<Record<keyof PickupContact, string>>;

export function contactErrors(contact: PickupContact) {
  const errors: ContactErrors = {};
  const length = Array.from(contact.fullName.trim()).length;
  if (length < 2 || length > 150) errors.fullName = 'Enter a full name of 2 to 150 characters.';
  if (!/^(?:0|\+84)[1-9][0-9]{8}$/.test(contact.phone.replace(/[ .-]/g, '')))
    errors.phone = 'Enter a Vietnamese phone number starting with 0 or +84.';
  if (contact.email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.email.trim()))
    errors.email = 'Enter a valid email address of up to 254 characters.';
  if (Array.from(contact.note ?? '').length > 500) errors.note = 'Enter up to 500 characters.';
  return errors;
}

export function PickupContactFields({ value, errors, locked, change }: {
  value: PickupContact; errors: ContactErrors; locked: boolean;
  change: (name: keyof PickupContact, text: string) => void;
}) {
  return <fieldset className="checkout-contact" disabled={locked}>
    <legend>Contact information</legend>
    <p>Pick up your order at the store. Changes here apply only to this order.</p>
    {fields.map(({ name, label, type, autoComplete }) => {
      const error = errors[name];
      const props = {
        name, autoComplete, value: value[name] ?? '', required: name !== 'note',
        'aria-invalid': !!error, 'aria-describedby': error ? 'contact-error-' + name : undefined,
        onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => change(name, event.target.value),
      };
      return <label key={name}>{label}
        {type === 'textarea' ? <textarea {...props} rows={3} /> : <input {...props} type={type} />}
        {error && <span id={'contact-error-' + name} className="customer-checkout-error">{error}</span>}
      </label>;
    })}
  </fieldset>;
}

export function PickupDetails({ contact }: { contact?: PickupContact | null }) {
  return <dl className="grid grid-cols-3 gap-x-2 gap-y-3 sm:gap-x-5">
    {[
      ['Recipient', contact?.fullName], ['Phone number', contact?.phone], ['Email', contact?.email],
      ['Note', contact?.note], ['Pickup at store', contact ? 'In-store collection' : null],
    ].map(([label, text], index) => <div key={label} className={index >= 3 ? 'col-span-3 border-t border-[#e7e2d8] pt-3' : 'min-w-0'}>
      <dt className="text-xs font-medium text-[#6d7974]">{label}</dt>
      <dd className="mt-1 whitespace-pre-wrap text-sm font-semibold [overflow-wrap:anywhere]">{text || '—'}</dd>
    </div>)}
  </dl>;
}
