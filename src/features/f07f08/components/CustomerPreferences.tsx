type Props = {
  readOnly?: boolean;
  enabled: boolean;
  repeat: boolean;
  disabled: boolean;
  save: (enabled: boolean, repeat?: boolean) => void;
};

export function CustomerPreferences({ enabled, repeat, disabled, save, readOnly }: Props) {
  if (readOnly) return <p>{`Customer suggestions: ${enabled ? 'On' : 'Off'}. Buy again: ${repeat ? 'On' : 'Off'}`}</p>;
  return <fieldset className="f07-panel" disabled={disabled}
    style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '12px 24px', padding: '12px 16px 16px',
      border: '1px solid var(--line)', borderRadius: 12, background: 'var(--paper)' }}>
    <legend style={{ padding: '0 6px', fontWeight: 600 }}>Customer suggestions</legend>
    <p style={{ width: '100%', margin: 0 }}>Shows each customer products picked for them on your Store’s home page.</p>
    <label><input type="checkbox" checked={enabled} onChange={e => save(e.target.checked)} /> Personalisation</label>
    <label><input type="checkbox" checked={enabled && repeat} disabled={!enabled}
      onChange={e => save(true, e.target.checked)} /> Buy again</label>
    <small>Saved immediately. These sections appear on the customer home page when the campaign is active.</small>
  </fieldset>;
}
