import {deliveryDraft, deliveryInput} from './storeDelivery';
import {StoreDeliveryFields} from './StoreDeliveryFields';
import { industries, type Industry } from './storeManagement.api';
import {useId,useRef,useState,type FormEvent} from 'react';
import {customerPath} from '../customer/customerRoutes';
import type {StoreView,StoreInput} from './storeManagement.api';
import {acceptsMyStorePhone,myStorePhoneError,storeFieldErrors,storeInput,suggestStoreSlug,type StoreFields} from './storeManagement.presentation';
import {ErrorNotice} from './StoreManagementShared';

const field='mt-2 h-11 w-full rounded-xl border border-[#DDE4DC] bg-white px-3.5 text-sm text-[#243C2D] outline-none transition focus:border-[#689477] focus:ring-2 focus:ring-[#356B54]/10 disabled:bg-[#F4F5F1] disabled:text-[#879180]';
const secondary='inline-flex h-11 items-center justify-center rounded-xl border border-[#D7E0D3] bg-white px-4 text-sm font-semibold text-[#47613D] transition hover:bg-[#F2F6EC] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356B54] disabled:cursor-not-allowed disabled:opacity-50';
const primary='inline-flex h-11 min-w-0 flex-1 items-center justify-center rounded-xl bg-[#1E3A2F] px-4 text-sm font-semibold text-white transition hover:bg-[#2D604A] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356B54] disabled:cursor-not-allowed disabled:opacity-50 sm:flex-none';

export function StoreManagementForm({store,identity,busy,serverError,onSubmit,onCancel,dialog=false,blocked=false}:{store?:StoreView;identity:boolean;busy:boolean;serverError:string;onSubmit:(values:StoreInput & {delivery?: StoreView["delivery"];address:string|null;phone:string|null})=>Promise<boolean>;onCancel:()=>void;dialog?:boolean;blocked?:boolean}){
 const initialIndustry = store?.industry ?? 'FOOD_BEVERAGE';
 const [industry, setIndustry] = useState<Industry>(initialIndustry);
 const initial=useRef<StoreFields>({name:store?.name??'',slug:store?.slug??'',address:store?.address??'',phone:store?.phone??''});
 const [values,setValues]=useState(initial.current),[automatic,setAutomatic]=useState(!store),[errors,setErrors]=useState<Partial<Record<keyof StoreFields,string>>>({});
 const id=useId(),creating=!store,normalized=storeInput(values),baseline=storeInput(initial.current),liveErrors=storeFieldErrors(values,identity);
 if(!identity){delete liveErrors.phone;const phoneError=myStorePhoneError(values.phone);if(phoneError)liveErrors.phone=phoneError;}
 const [location, setLocation] = useState(() => deliveryDraft(store?.delivery));
 const [structured, setStructured] = useState(!identity && !!store?.delivery?.provinceCode);
 const [invalidLocation, setInvalidLocation] = useState(false);
 const changedLocation = structured && JSON.stringify(location) !== JSON.stringify(deliveryDraft(store?.delivery));
 const dirty=identity?industry!==initialIndustry||JSON.stringify(normalized)!==JSON.stringify(baseline):changedLocation||normalized.address!==baseline.address||normalized.phone!==baseline.phone;
 const requiredInvalid=identity&&Boolean(liveErrors.name||liveErrors.slug);
 const duplicate=serverError==='Store name already exists'?'name':serverError==='Store slug already exists'?'slug':null;
 const submit=(event:FormEvent)=>{
  event.preventDefault();if(busy||blocked||(!creating&&!dirty))return;
  setErrors(liveErrors);
  if(Object.keys(liveErrors).length){document.getElementById(id+'-'+Object.keys(liveErrors)[0])?.focus();return;}
  const delivery = structured ? deliveryInput(location) : undefined;
  if (delivery === null) { setInvalidLocation(true); return; }
  void onSubmit(identity ? {...normalized,industry} : {...normalized, delivery});
 };
 const input=(key:keyof StoreFields,label:string,placeholder:string)=>{
  const message=errors[key]||(duplicate===key?(key==='name'?'This store name is already in use.':'This store URL is already in use.'):'');
  const generated=key==='slug'&&creating&&automatic;
  return <div>
   <label htmlFor={id+'-'+key} className="text-sm font-medium text-[#405447]">{label}</label>
   <input id={id+'-'+key} className={generated?field.replace('bg-white','bg-[#F5F6F2]'):field} type={key==='phone'?'tel':'text'} placeholder={placeholder}
    maxLength={{name:150,slug:50,address:255,phone:30}[key]} required={key==='name'||key==='slug'} value={values[key]} readOnly={generated} aria-readonly={generated||undefined}
    aria-describedby={message?id+'-'+key+'-error':key==='slug'?id+'-slug-help':undefined} aria-invalid={!!message||undefined}
    onChange={event=>{const value=event.target.value;setValues(current=>({...current,[key]:value,...(key==='name'&&creating&&automatic?{slug:suggestStoreSlug(value)}:{})}));setErrors(current=>({...current,[key]:undefined,...(key==='name'&&creating&&automatic?{slug:undefined}:{})}));}}
    onBlur={()=>setErrors(current=>({...current,[key]:liveErrors[key],...(key==='name'&&creating&&automatic?{slug:liveErrors.slug}:{})}))}/>
   {message&&<p id={id+'-'+key+'-error'} role="alert" className="mt-1 text-xs text-[#962626]">{message}</p>}
  </div>;
 };
 return <form noValidate onSubmit={submit} className={dialog?'flex min-h-0 flex-col':'space-y-4'}>
  <div className={dialog?'min-h-0 space-y-4 overflow-y-auto overscroll-contain px-5 py-4 sm:px-6':'space-y-4'}>
   {identity&&<fieldset disabled={busy} className="min-w-0 space-y-3">
    {dialog&&<legend className="mb-2 text-sm font-semibold text-[#2E4733]">Store Information</legend>}
    {input('name','Store Name *','Enter store name')}
    <div>{input('slug','Store URL *','your-store-name')}
     {creating?<div className="mt-1 flex flex-wrap items-center justify-between gap-2"><p id={id+'-slug-help'} className="text-xs leading-5 text-[#6D7974]">{automatic?'Automatically generated from your store name.':'Use lowercase letters, numbers and hyphens.'}</p><button type="button" className="rounded py-0.5 text-xs font-semibold text-[#356B54] underline-offset-2 hover:underline focus-visible:outline-2" onClick={()=>{if(!automatic)setValues(current=>({...current,slug:suggestStoreSlug(current.name)}));setAutomatic(!automatic);setErrors(current=>({...current,slug:undefined}));}}>{automatic?'Customize':'Auto-generate'}</button></div>:<p id={id+'-slug-help'} className="mt-1 text-xs leading-5 text-[#6D7974]">This identifies the store in its public storefront address.</p>}
     {!creating&&values.slug!==initial.current.slug&&<p role="note" className="mt-2 text-xs text-amber-900">Changing the store URL will change its public storefront address.</p>}
     <div className="mt-2 rounded-lg border border-[#E7EADF] bg-[#F4F8EF] px-3 py-2 text-xs leading-4"><p className="text-[#6D7974]">Storefront URL preview</p><p className="mt-1 break-all text-[#356B54]">{normalized.slug&&!liveErrors.slug?customerPath(normalized.slug):'Enter a valid store URL to see the preview.'}</p></div>
    </div>
    <label className="block text-sm font-medium">Industry
     <select className={field} value={industry} onChange={event=>setIndustry(event.target.value as Industry)}>
      {Object.entries(industries).map(([key,label])=><option key={key} value={key}>{label}</option>)}
     </select>
     <span className="block mt-1 text-xs text-[#526459]">Sets the expiry default for new products. Existing products keep their settings.</span>
    </label>
   </fieldset>}
   <fieldset disabled={busy} className={'min-w-0 space-y-3 '+(identity?'border-t border-[#E7EADF] pt-3':'')}>
    {identity&&<legend className="mb-2 pr-2 text-sm font-semibold text-[#2E4733]">Contact Information</legend>}
    {identity?<>{input('address','Address','Enter store address')}{input('phone','Phone Number','Enter phone number')}</>:<>
     {!structured && <div><label htmlFor={id+'-address'} className="text-sm font-medium text-[#405447]">Address</label><textarea id={id+'-address'} className={field+' !h-auto py-3'} rows={3} maxLength={255} value={values.address} aria-invalid={!!errors.address||undefined} aria-describedby={id+'-address-counter'+(errors.address?' '+id+'-address-error':'')} onChange={event=>{setValues(current=>({...current,address:event.target.value}));setErrors(current=>({...current,address:undefined}));}}/><p id={id+'-address-counter'} className="mt-1 text-right text-xs tabular-nums text-[#6D7974]">{values.address.length}/255</p>{errors.address&&<p id={id+'-address-error'} role="alert" className="text-xs text-[#962626]">{errors.address}</p>}</div>}
     {structured ? <StoreDeliveryFields draft={location} field={field} change={value => {
       setLocation(value); setInvalidLocation(false);
     }}/> : <button type="button" className={secondary} onClick={() => setStructured(true)}>Set store location and delivery</button>}
     {invalidLocation && <p role="alert" className="text-sm text-red-800">Check the address and enter both coordinates for delivery.</p>}
     <div><label htmlFor={id+'-phone'} className="text-sm font-medium text-[#405447]">Phone Number</label><input id={id+'-phone'} className={field} type="tel" inputMode="numeric" pattern="[0-9]{10}" autoComplete="tel-national" placeholder="Enter 10-digit phone number" value={values.phone} aria-invalid={!!errors.phone||undefined} aria-describedby={errors.phone?id+'-phone-error':undefined}
      onPaste={event=>{const input=event.currentTarget,next=values.phone.slice(0,input.selectionStart??0)+event.clipboardData.getData('text')+values.phone.slice(input.selectionEnd??values.phone.length);if(!acceptsMyStorePhone(next)){event.preventDefault();setErrors(current=>({...current,phone:'Enter a 10-digit phone number.'}));}}}
      onChange={event=>{const phone=event.target.value;if(!acceptsMyStorePhone(phone)){setErrors(current=>({...current,phone:'Enter a 10-digit phone number.'}));return;}setValues(current=>({...current,phone}));setErrors(current=>({...current,phone:myStorePhoneError(phone)}));}}
      onBlur={()=>setErrors(current=>({...current,phone:current.phone||myStorePhoneError(values.phone)}))}/>{errors.phone&&<p id={id+'-phone-error'} role="alert" className="mt-1 text-xs text-[#962626]">{errors.phone}</p>}</div>
    </>}
   </fieldset>
   {creating&&<p className="text-xs leading-5 text-[#6D7974]">New stores are active by default.</p>}
   {serverError&&!duplicate&&<ErrorNotice message={serverError}/>}
  </div>
  <footer className={'flex shrink-0 flex-wrap items-center justify-end gap-3 border-t border-[#E7EADF] bg-[#FAFCF7] '+(dialog?'px-5 py-4 sm:px-6':'rounded-b-xl px-4 py-3')}>
   <div className="flex w-full items-center justify-end gap-3 sm:w-auto"><button type="button" className={secondary} disabled={busy} onClick={onCancel}>Cancel</button><button type="submit" className={primary} disabled={busy||blocked||location.resolving||(creating&&requiredInvalid)||(!creating&&!dirty)}>{busy?'Saving...':creating?'Create Store':'Save changes'}</button></div>
  </footer>
 </form>;
}
