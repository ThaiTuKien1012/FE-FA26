import {LocationMap} from '../LocationMap';
import {useAddressDirectory} from '../useAddressDirectory';
import type {DeliveryDraft} from './storeDelivery';

export function StoreDeliveryFields({draft, change, field}: {
  draft: DeliveryDraft; change: (value: DeliveryDraft) => void; field: string;
}) {
  const {provinces, wards, failed} = useAddressDirectory(draft.provinceCode);
  return <fieldset className="grid min-w-0 gap-3 text-sm sm:grid-cols-2">
    <legend className="mb-2 font-semibold">Store location</legend>
    {failed && <p role="alert" className="text-red-800 sm:col-span-2">Address list unavailable. Reopen the form to retry.</p>}
    <label>Province or city<select required className={field} value={draft.provinceCode}
      onChange={event => change({...draft, provinceCode: event.target.value, wardCode: '', latitude: '', longitude: ''})}>
      <option value="">Select a province</option>
      {provinces.map(unit => <option key={unit.code} value={unit.code}>{unit.name}</option>)}
    </select></label>
    <label>Ward or commune<select required disabled={!draft.provinceCode} className={field} value={draft.wardCode}
      onChange={event => change({...draft, wardCode: event.target.value})}>
      <option value="">Select a ward</option>
      {wards.map(unit => <option key={unit.code} value={unit.code}>{unit.name}</option>)}
    </select></label>
    <label className="sm:col-span-2">Street and house number<input className={field} required maxLength={160}
      autoComplete="address-line1" value={draft.street} onChange={event => change({...draft, street: event.target.value})}/></label>
    <label className="flex min-h-11 items-center gap-2 sm:col-span-2">
      <input type="checkbox" checked={draft.enabled} onChange={event => change({...draft, enabled: event.target.checked})}/>
      Offer home delivery
    </label>
    <p className="sm:col-span-2">Enter both coordinates to enable delivery. They determine the shipping fee.</p>
    <div className="sm:col-span-2"><LocationMap title="Store position"
      unavailable="Map unavailable. Enter latitude and longitude below."
      point={draft.latitude && draft.longitude ? {lat:Number(draft.latitude),lng:Number(draft.longitude)} : undefined}
      onPick={p => change({...draft,latitude:p.lat.toFixed(7),longitude:p.lng.toFixed(7)})}/></div>
    {(['latitude', 'longitude'] as const).map(key => {
      const bound = key === 'latitude' ? 90 : 180;
      return <label key={key}>{key === 'latitude' ? 'Latitude' : 'Longitude'}
        <input type="number" step="any" min={-bound} max={bound} required={draft.enabled} className={field}
          value={draft[key]} onChange={event => change({...draft, [key]: event.target.value})}/>
      </label>;
    })}
  </fieldset>;
}
