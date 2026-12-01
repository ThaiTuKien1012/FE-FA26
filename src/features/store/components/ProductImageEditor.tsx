import {useEffect,useRef,useState} from 'react';
import {Package,ImagePlus} from 'lucide-react';
import {validateProductImage} from '../productImage';
import {f02ErrorMessage,storeApi,type F02Product} from '../store.api';
import {imageUrlValue,IMAGE_URL_MAX,type ProductForm} from '../f02.forms';

const inputClass='mt-2 w-full rounded-xl border border-[#E7E2D8] bg-white px-3 py-2.5 text-sm outline-none focus:border-[#689477] focus:ring-2 focus:ring-[#356B54]/10';
const buttonClass='inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-[#E7E2D8] bg-white px-3 py-2 text-sm font-semibold text-[#1E3A2F] hover:bg-[#F0F6F1] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356B54] disabled:opacity-40';
export function ProductImageEditor({product,form,onChange,onProduct,onBusyChange,disabled=false,selectedFile,onFileChange}:{
 product:F02Product|null;form:ProductForm;onChange:(form:ProductForm)=>void;onProduct:(product:F02Product)=>void;onBusyChange:(busy:boolean)=>void;disabled?:boolean;
 selectedFile?:File|null;onFileChange?:(file:File|null)=>void;
}) {
 const [localFile,setLocalFile]=useState<File|null>(null),[preview,setPreview]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),[failed,setFailed]=useState('');
 const file=onFileChange?selectedFile??null:localFile,setFile=onFileChange??setLocalFile;
 const selection=useRef(0),locked=useRef(false),input=useRef<HTMLInputElement>(null);
 useEffect(()=>()=>{selection.current++;},[]);
 useEffect(()=>{if(!file){setPreview('');return;}const url=URL.createObjectURL(file);setPreview(url);return()=>URL.revokeObjectURL(url);},[file]);
 let external='';try{external=imageUrlValue(form.imageUrl)??'';}catch{/* An invalid link has no preview; submit shows the validation error. */}
 const savedImage=form.imageUrl.trim()?external:form.currentImageUrl||'',image=file?preview:savedImage;
 const choose=async(selected?:File)=>{
  if(!selected||disabled||locked.current)return;const version=++selection.current;
  setError('');setBusy(true);onBusyChange(true);
  try{await validateProductImage(selected);if(version===selection.current){setFile(selected);onChange({...form,imageUrl:''});}}
  catch(problem){if(version===selection.current)setError(f02ErrorMessage(problem));}
  finally{if(version===selection.current){setBusy(false);onBusyChange(false);}}
 };
 const mutate=async(action:'upload'|'remove')=>{
  if(!product||locked.current||disabled)return;locked.current=true;setBusy(true);onBusyChange(true);setError('');
  try{
   const saved=action==='upload'&&file?await storeApi.uploadImage(product.id,file):await storeApi.removeImage(product.id);
   const apply=(updated:F02Product)=>{onProduct(updated);onChange({...form,imageUrl:updated.imageUrl?.startsWith('/api/public/products/')?'':updated.imageUrl??'',currentImageUrl:updated.imageUrl?.startsWith('/api/public/products/')?updated.imageUrl:null});};
   apply(saved);setFile(null);
   try{apply(await storeApi.getProduct(product.id));}catch{setError('The image was saved, but the latest product could not be loaded. Refresh product details before editing again.');}
  }catch(problem){setError(f02ErrorMessage(problem));}
  finally{locked.current=false;setBusy(false);onBusyChange(false);}
 };
 return <div aria-label="Product image" className="space-y-4">
  <div className="flex h-44 w-full items-center justify-center overflow-hidden rounded-xl border border-dashed border-[#E7E2D8] bg-[#F8F7F4]">
   {image&&failed!==image?<img src={image} alt={file?'Unsaved product image preview':'Current product image'} onError={()=>setFailed(image)} className="h-full w-full object-contain p-2"/>:<div className="flex flex-col items-center gap-2 text-xs text-[#6D7974]"><Package aria-label="No product image" className="h-8 w-8 text-[#89988E]"/><span>{image?'Image preview unavailable':'No product image selected'}</span></div>}
  </div>
  {product&&(image||file)&&<p className="text-xs font-medium text-[#6D7974]">{file?'Unsaved image preview':form.imageUrl.trim()&&form.imageUrl.trim()!==product.imageUrl?'Unsaved image URL preview':'Saved product image'}</p>}
  <div className="flex flex-wrap gap-2"><button type="button" className={buttonClass} disabled={busy||disabled} onClick={()=>input.current?.click()}><ImagePlus aria-hidden="true" className="h-4 w-4"/>{product&&savedImage?'Replace image':'Choose image'}</button>
   <input ref={input} aria-label="Choose image file" className="hidden" type="file" accept="image/png,image/jpeg" disabled={busy||disabled} onChange={event=>{const selected=event.target.files?.[0];event.target.value='';void choose(selected);}}/>
   {(file||savedImage||form.imageUrl)&&<button type="button" className={buttonClass} disabled={busy||disabled} onClick={()=>{
    if(file){setFile(null);setError('');return;}
    if(form.currentImageUrl&&!form.imageUrl.trim()&&product)void mutate('remove');
    else{onChange({...form,imageUrl:'',currentImageUrl:form.imageUrl.trim()?form.currentImageUrl:null});setFile(null);}
   }}>Remove image</button>}
  </div>
  <p className="text-xs text-[#6D7974]">PNG or JPEG · 2 MiB maximum · up to 4000 × 4000 px</p>
  {file&&<div className="space-y-2 rounded-xl bg-[#F0F6F1] p-3"><p className="break-all text-xs text-[#356B54]">{file.name}</p>{product?<><p className="text-xs text-[#6D7974]">Not uploaded yet. Choose Upload to save this image; Save changes does not upload it.</p><button type="button" disabled={busy||disabled} onClick={()=>void mutate('upload')} className={buttonClass}>Upload</button><button type="button" disabled={busy||disabled} onClick={()=>setFile(null)} className={buttonClass+' ml-2'}>Discard preview</button></>:<p className="text-xs text-[#6D7974]">This image will be uploaded when you add the product.</p>}</div>}
  {busy&&<p role="status" className="text-sm text-[#6D7974]">Processing image…</p>}{error&&<p role="alert" className="text-sm text-red-700">{error}</p>}
  <div className="flex items-center gap-3 text-xs text-[#6D7974]"><span className="h-px flex-1 bg-[#E7E2D8]"/>or<span className="h-px flex-1 bg-[#E7E2D8]"/></div>
  <label className="block">Image URL<input aria-label="Image URL" type="url" inputMode="url" maxLength={IMAGE_URL_MAX} placeholder="https://…" value={form.imageUrl} disabled={busy||disabled} onChange={event=>{setFile(null);setError('');onChange({...form,imageUrl:event.target.value});}} className={inputClass}/></label>
 </div>;
}
