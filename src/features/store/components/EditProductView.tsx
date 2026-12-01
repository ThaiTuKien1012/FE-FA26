import { ProductImageEditor } from './ProductImageEditor';
import { ProductDeleteDialog } from './ProductDeleteDialog';
import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, RefreshCw, Package } from 'lucide-react';
import type { ActiveNavScreen } from '../../../types/mining';
import { canManageCatalog, f02ErrorMessage, storeApi, type F02Category, type F02Product } from '../store.api';
import { emptyProductForm, money, productRequest } from '../f02.forms';
import { productUnitScope, rememberProductUnit } from './ProductUnitInput';
import { ProductFields, productForm } from './ProductInventoryView';
import { StoreBatchesView } from './StoreBatchesView';
import { ProductNameConfirmation, useProductSave } from './ProductNameConfirmation';

interface Props { productId?: string; onNavigate: (screen: ActiveNavScreen) => void; products?: unknown[]; onProductUpdated?: (product: any) => void; onProductDeleted?: (id: string) => void; }
export const EditProductView: React.FC<Props> = ({ productId, onNavigate, onProductUpdated, onProductDeleted }) => {
  const [product, setProduct] = useState<F02Product | null>(null), [categories, setCategories] = useState<F02Category[]>([]);
  const [form, setForm] = useState(emptyProductForm), [loading, setLoading] = useState(true), [error, setError] = useState(''), [success, setSuccess] = useState('');
  const [imageBusy, setImageBusy] = useState(false);
  const [tab,setTab]=useState<'information'|'batches'>('information'),[imageFile,setImageFile]=useState<File|null>(null),[imageRevision,setImageRevision]=useState(0),[failedImage,setFailedImage]=useState('');
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteNotFound, setDeleteNotFound] = useState(false);
  const version = useRef(0), canManage = canManageCatalog();
  const id = Number(productId), unitScope = productUnitScope();
  const load = async () => {
    const current = ++version.current;
    setLoading(true); setError('');
    if (!Number.isSafeInteger(id) || id < 1) { setError('No product was selected. Return to the inventory list and choose a product.'); setLoading(false); return; }
    if (!canManage) { setLoading(false); return; }
    try { const [p, cats] = await Promise.all([storeApi.getProduct(id), storeApi.listCategories()]); if (current !== version.current) return; setProduct(p); setFailedImage(''); setForm(productForm(p)); setCategories(cats); }
    catch (e) { if (current === version.current) setError(f02ErrorMessage(e)); }
    finally { if (current === version.current) setLoading(false); }
  };
  useEffect(() => { setTab('information');setImageFile(null);setDeleteOpen(false);setSuccess('');void load(); return () => { ++version.current; }; }, [id]);
  const refreshStock = async () => { const updated = await storeApi.getProduct(id); setProduct(updated); onProductUpdated?.(updated); };
  const productSave = useProductSave(updated => {
    rememberProductUnit(updated.unit, unitScope);
    setProduct(updated); setForm(productForm(updated)); onProductUpdated?.(updated); setSuccess('Product updated successfully.');
  });
  const saving = productSave.saving || Boolean(productSave.confirmation) || imageBusy;
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); if (!product || saving || !canManage || !dirty || !valid) return;
    setError(''); setSuccess(''); productSave.clearError();
    try { await productSave.submit(product.id, productRequest(form, categories)); }
    catch (e) { setError(f02ErrorMessage(e)); }
  };
  const baseline=product?productForm(product):emptyProductForm;
  let dirty=false,valid=false,draftError='';
  if(product){
    dirty=JSON.stringify(form)!==JSON.stringify(baseline);
    try{const body=productRequest(form,categories);valid=true;dirty=JSON.stringify(body)!==JSON.stringify(productRequest(baseline,categories));}catch(problem){draftError=f02ErrorMessage(problem);}
  }
  const cancel=()=>{if(!product||saving)return;setForm(productForm(product));setImageFile(null);setImageRevision(n=>n+1);setError('');setSuccess('');productSave.clearError();};
  if (!canManage) return <p role="alert" className="p-6">You do not have permission to edit products.</p>;
  return <div className="f02-product-details mx-auto max-w-6xl space-y-5 text-[#191C1B]">
    <header className="flex flex-wrap items-center justify-between gap-3"><div><button type="button" onClick={()=>onNavigate('store-inventory')} className="mb-2 inline-flex items-center gap-2 rounded text-sm font-medium text-[#356B54] focus-visible:outline-2"><ArrowLeft aria-hidden="true" className="h-4 w-4"/>Back to products</button><h1 className="text-3xl font-semibold tracking-tight">Product Details</h1><p className="mt-1 text-sm text-[#6D7974] sm:text-base">Manage product information and inventory.</p></div><div className="flex flex-wrap items-center gap-2"><button type="button" aria-label="Refresh product details" disabled={loading||saving} onClick={()=>void load()} className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[#E7E2D8] bg-white text-[#1E3A2F] hover:bg-[#F0F6F1] focus-visible:outline-2 focus-visible:outline-[#356B54] disabled:opacity-40"><RefreshCw aria-hidden="true" className="h-4 w-4"/></button></div></header>
    {(error||productSave.error)&&<p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error||productSave.error}{!product&&<button onClick={()=>void load()} className="ml-2 underline">Retry product</button>}</p>}
    {success&&<p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">{success}</p>}
    {loading?<p role="status" className="rounded-2xl bg-white p-8 text-center">Loading product…</p>:product&&<>
      <section aria-label="Product overview" className="rounded-2xl border border-[#E7E2D8] bg-white p-5 sm:p-6">
        <div className="flex items-start gap-4"><div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[#E7E2D8] bg-[#F8F7F4] sm:h-24 sm:w-24">{product.imageUrl&&failedImage!==product.imageUrl?<img src={product.imageUrl} alt="Saved product overview image" className="h-full w-full object-contain p-2" onError={()=>setFailedImage(product.imageUrl??'')}/>:<Package aria-label="Product image unavailable" className="h-8 w-8 text-[#89988E]"/>}</div><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-3"><div className="flex min-w-0 flex-1 basis-full flex-wrap items-center gap-3 sm:basis-auto"><h2 className="break-words text-xl font-semibold text-[#1E3A2F] sm:text-2xl">{product.name}</h2><span className={'rounded-full px-2.5 py-1 text-xs font-semibold '+(product.status==='ACTIVE'?'bg-[#F0F6F1] text-[#356B54]':'bg-red-50 text-red-700')}>{product.status==='ACTIVE'?'Active':'Inactive'}</span></div><button type="button" disabled={saving||loading||!product} onClick={()=>{setDeleteNotFound(false);setDeleteOpen(true);}} className="ml-auto inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-red-200 bg-white px-4 py-2.5 text-sm font-semibold text-red-700 hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700 disabled:opacity-40">Delete product</button></div><p className="mt-2 break-all font-mono text-xs text-[#6D7974]">SKU: {product.sku}</p><p className="mt-1 break-words text-sm text-[#6D7974]">{product.category?.name||'Uncategorized'}</p></div></div>
        <dl className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">{[['Cost price',money(product.costPrice)],['Selling price',money(product.sellingPrice)],['Total stock',product.stockQuantity.toLocaleString('en-GB')]].map(([label,value])=><div key={label} className="min-w-0 rounded-xl border border-[#E7E2D8] bg-[#F3F6F3] px-4 py-3"><dt className="text-xs font-medium text-[#6D7974]">{label}</dt><dd data-overview-value={label} className="mt-2 break-words text-lg font-semibold tabular-nums text-[#1E3A2F]">{value}</dd></div>)}</dl>
      </section>
      <div role="tablist" aria-label="Product sections" className="grid grid-cols-2 gap-1 rounded-xl border border-[#E7E2D8] bg-white p-1">{(['information','batches'] as const).map((value,index)=><button key={value} type="button" role="tab" id={'product-tab-'+value} aria-controls={'product-panel-'+value} aria-selected={tab===value} tabIndex={tab===value?0:-1} onClick={()=>setTab(value)} onKeyDown={event=>{if(['ArrowLeft','ArrowRight','Home','End'].includes(event.key)){event.preventDefault();const next=event.key==='Home'?'information':event.key==='End'?'batches':index===0?'batches':'information';setTab(next);document.getElementById('product-tab-'+next)?.focus();}}} className={'min-h-11 rounded-lg px-3 py-2.5 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356B54] '+(tab===value?'bg-[#1E3A2F] text-white':'text-[#6D7974] hover:bg-[#F0F6F1]')}>{value==='information'?'Product Information':'Inventory Batches'}</button>)}</div>
      <div role="tabpanel" id="product-panel-information" aria-labelledby="product-tab-information" hidden={tab!=='information'} className="space-y-5">
        <form onSubmit={save} className="overflow-hidden rounded-2xl border border-[#E7E2D8] bg-white"><fieldset disabled={saving} className="min-w-0 p-5 sm:p-6">{dirty&&draftError&&<p role="alert" className="mb-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">{draftError}</p>}<ProductFields details form={form} categories={categories} onChange={setForm} product={product} display={<ProductImageEditor key={imageRevision} product={product} form={form} onChange={setForm} selectedFile={imageFile} onFileChange={setImageFile} onProduct={updated=>{setProduct(updated);onProductUpdated?.(updated);}} onBusyChange={setImageBusy} disabled={saving}/>}/></fieldset><footer className="flex justify-end gap-3 border-t border-[#E7E2D8] bg-[#F8F7F4] px-5 py-4 sm:px-6"><button type="button" disabled={saving||(!dirty&&!imageFile)} onClick={cancel} className="rounded-xl border border-[#E7E2D8] bg-white px-4 py-2.5 text-sm font-semibold text-[#1E3A2F] disabled:opacity-40">Cancel</button><button type="submit" disabled={saving||!dirty||!valid} className="rounded-xl bg-[#1E3A2F] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#356B54] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356B54] disabled:opacity-40">{saving?'Saving…':'Save changes'}</button></footer></form>

      </div>
      <div role="tabpanel" id="product-panel-batches" aria-labelledby="product-tab-batches" hidden={tab!=='batches'}><StoreBatchesView embedded key={product.id} product={product} onInventoryChanged={refreshStock}/></div>
      {deleteOpen&&<ProductDeleteDialog product={product} onNotFound={()=>setDeleteNotFound(true)} onClose={()=>{setDeleteOpen(false);if(deleteNotFound)onNavigate('store-inventory');}} onDeleted={()=>{onProductDeleted?.(String(product.id));onNavigate('store-inventory');}}/>}
    </>}
    <ProductNameConfirmation save={productSave}/>
  </div>;
};
