import { type Industry, industries } from '../../storeManagement/storeManagement.api';
import { expiryDefault } from '../f02.forms';
import {useId, type ReactNode} from 'react';
import {CalendarClock, Calendar, ChevronDown} from 'lucide-react';
import type {F02Category,F02Product,F02Status} from '../store.api';
import {DESCRIPTION_MAX,type ProductForm} from '../f02.forms';
import {GeneratedCodeField} from './GeneratedCodeField';
import {ProductUnitInput} from './ProductUnitInput';
import {ProductImageEditor} from './ProductImageEditor';

const inputClass='mt-2 w-full rounded-xl border border-[#E7E2D8] bg-white px-3 py-2.5 text-sm outline-none transition focus:border-[#689477] focus:ring-2 focus:ring-[#356B54]/10';
export function ProductFields({industry,form,categories,onChange,product,display,details=false}:{industry?:Industry;form:ProductForm;categories:F02Category[];onChange:(form:ProductForm)=>void;product?:F02Product|null;display?:ReactNode;details?:boolean}) {
 const radioName=useId(),descriptionId=useId();
 return <div className="space-y-6 text-sm text-[#405447]">
  <section aria-label="Product information" className="space-y-4"><h3 className="text-base font-semibold text-[#1E3A2F]">Product information</h3>
   {!details&&<GeneratedCodeField label="SKU" code={product?.sku}/>}
   <label className="block">Product name *<input aria-label="Product name" required maxLength={180} value={form.name} onChange={e=>onChange({...form,name:e.target.value})} className={inputClass}/></label>
   <div className="grid gap-4 sm:grid-cols-2"><label className="block">Category<span className="f02-unit-control block"><select aria-label="Category" value={form.categoryId} onChange={e=>onChange({...form,categoryId:e.target.value})} className="f02-product-select appearance-none"><option value="">No category</option>{categories.map(c=><option key={c.id} value={c.id}>{c.name}{c.status==='INACTIVE'?' (Inactive)':''}</option>)}</select><span className="f02-select-chevron" aria-hidden="true"><ChevronDown size={16}/></span></span></label><ProductUnitInput value={form.unit} onChange={unit=>onChange({...form,unit})}/></div>
   <label className="block">Status *<span className="f02-unit-control block"><select aria-label="Product status" value={form.status} onChange={e=>onChange({...form,status:e.target.value as F02Status})} className="f02-product-select appearance-none"><option value="ACTIVE">Active</option><option value="INACTIVE">Inactive</option></select><span className="f02-select-chevron" aria-hidden="true"><ChevronDown size={16}/></span></span></label>
  </section>
  <section aria-label="Pricing" className="space-y-4 border-t border-[#E7E2D8] pt-5"><div className="flex items-center justify-between"><h3 className="text-base font-semibold text-[#1E3A2F]">Pricing</h3><span className="rounded-md bg-[#F8F7F4] px-2 py-1 text-xs font-semibold">VND</span></div>
   <div className="grid gap-4 sm:grid-cols-2">{(['costPrice','sellingPrice'] as const).map(key=>{const label=key==='costPrice'?'Cost price':'Selling price';return <label key={key}>{label} *<div className="relative"><input aria-label={label} type="number" min="0" step="any" required value={form[key]} onChange={e=>onChange({...form,[key]:e.target.value})} className={inputClass+' pr-14'}/><span aria-hidden="true" className="absolute right-3 top-5 text-xs text-[#6D7974]">VND</span></div></label>;})}</div>
   {form.sellingPrice.trim()&&form.costPrice.trim()&&Number(form.sellingPrice)<Number(form.costPrice)&&<p role="note" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">The selling price is below the cost price. You can still save this product.</p>}
  </section>
  <div><label className="block">Description<textarea aria-label="Description" aria-describedby={descriptionId} maxLength={DESCRIPTION_MAX} rows={4} value={form.description} onChange={event=>onChange({...form,description:event.target.value})} className={inputClass}/></label><p id={descriptionId} className="mt-1 text-right text-xs tabular-nums text-[#6D7974]">{form.description.length}/{DESCRIPTION_MAX}</p></div>
  <section aria-label="Inventory settings" className="border-t border-[#E7E2D8] pt-5"><h3 className="mb-4 text-base font-semibold text-[#1E3A2F]">Inventory settings</h3>
   <fieldset><legend className="font-semibold text-[#1E3A2F]">Expiry date requirement</legend><p className="mt-1 text-sm text-[#6D7974]">{industry ? industries[industry] + ' defaults to ' + (expiryDefault(industry) ? 'required' : 'optional') + ' expiry dates. You can change this for this product.' : 'Choose whether inventory batches must have an expiry date.'}</p>
    <div className="mt-3 grid gap-3 sm:grid-cols-2">{(industry && !expiryDefault(industry) ? [false,true] : [true,false]).map(required=>{const selected=form.requiresExpiry===required,Icon=required?CalendarClock:Calendar;return <label key={String(required)} className={'flex cursor-pointer items-start gap-3 rounded-xl border p-4 transition focus-within:ring-2 focus-within:ring-[#356B54] focus-within:ring-offset-2 '+(selected?'border-[#689477] bg-[#F0F6F1]':'border-[#E7E2D8] bg-white hover:border-[#689477]')}>
     <input type="radio" name={radioName} value={String(required)} checked={selected} onChange={()=>onChange({...form,requiresExpiry:required})} className="mt-1 h-4 w-4 shrink-0 accent-[#356B54]"/><span className="min-w-0"><Icon aria-hidden="true" className="mb-2 h-5 w-5 text-[#356B54]"/><span className="block font-semibold text-[#1E3A2F]">Expiry date {required?'required':'optional'}</span><span className="mt-1 block text-xs leading-5 text-[#6D7974]">{required?'Every inventory batch must have an expiry date.':'Inventory batches can be saved without an expiry date.'}</span><span className="mt-2 block text-xs leading-5 text-[#6D7974]">{required?'Uses expiry risk based on batch push days.':'A Merchandiser can set stock priority.'}</span></span>
    </label>;})}</div>
   </fieldset>
  </section>
  <section aria-label="Product display" className="space-y-4 border-t border-[#E7E2D8] pt-5"><h3 className="text-base font-semibold text-[#1E3A2F]">{details?'Product image':'Product display'}</h3>{display??<ProductImageEditor product={product??null} form={form} onChange={onChange} onProduct={()=>{}} onBusyChange={()=>{}}/>}</section>
 </div>;
}
