import React, { useEffect, useRef, useState } from 'react';
import {authService} from '../../../services/authService';
import { F02ApiError, f02ErrorMessage, isCatalogConflict, needsProductNameConfirmation, storeApi, type F02Product, type F02ProductRequest } from '../store.api';
import {validateProductImage} from '../productImage';
import { F02Dialog } from './F02Dialog';

type PendingProduct = { id?: number; body: F02ProductRequest; file?: File | null };

export function useProductSave(onSaved: (product: F02Product, editing: boolean, file?: File | null) => Promise<void> | void,
  onStoreLimit?: () => Promise<void>) {
  const [saving, setSaving] = useState(false), [error, setError] = useState('');
  const [confirmation, setConfirmation] = useState<PendingProduct | null>(null);
  const locked = useRef(false), waiting = useRef<PendingProduct | null>(null);
  const [uncertain,setUncertain]=useState(false),uncertainWrite=useRef(false);
  const active=useRef(true),scope=useRef(authService.getSessionId());
  useEffect(()=>{active.current=true;return()=>{active.current=false;};},[]);
  const current=()=>active.current&&scope.current===authService.getSessionId();
  const perform = async (snapshot: PendingProduct, confirmed = false) => {
    if (locked.current || uncertainWrite.current || !current()) return;
    locked.current = true; setSaving(true); setError('');
    try {
      const body = { ...snapshot.body, ...(confirmed ? { confirmSimilarName: true } : {}) };
      if(snapshot.file) await validateProductImage(snapshot.file);
      if(!current())return;
      let product: F02Product;
      try {
        product = snapshot.id === undefined ? await storeApi.createProduct(body) : await storeApi.updateProduct(snapshot.id, body);
        if(!Number.isSafeInteger(product.id)||product.id<1)throw new Error('The product response could not be confirmed.');
      } catch (e) {
        if(!current())return;
        if (!confirmed && needsProductNameConfirmation(e)) {
          waiting.current = snapshot; setConfirmation(snapshot); return;
        }
        if (snapshot.id === undefined && isCatalogConflict(e, 'PRODUCT_STORE_LIMIT_EXCEEDED')) await onStoreLimit?.();
        if(snapshot.id===undefined&&(!(e instanceof F02ApiError)||e.status>=500)){
          uncertainWrite.current=true;setUncertain(true);
          throw new Error('Product creation could not be confirmed. Check the product list before trying again. The request has not been retried.');
        }
        throw e;
      }
      if(!current())return;
      waiting.current = null; setConfirmation(null);
      await onSaved(product, snapshot.id !== undefined, snapshot.file);
    } catch (e) { waiting.current = null; setConfirmation(null); setError(f02ErrorMessage(e)); }
    finally { locked.current = false; setSaving(false); }
  };
  return {
    saving, error, confirmation, uncertain, clearError: () => setError(''),
    reset: () => {if(!locked.current){uncertainWrite.current=false;setUncertain(false);setError('');waiting.current=null;setConfirmation(null);}},
    submit: (id: number | undefined, body: F02ProductRequest, file?:File|null) => {
      if (waiting.current) return;
      return perform({ id, body: { ...body }, file });
    },
    confirm: () => { if (waiting.current) void perform(waiting.current, true); },
    cancel: () => { if (!locked.current) { waiting.current = null; setConfirmation(null); } }
  };
}

export function ProductNameConfirmation({ save }: { save: ReturnType<typeof useProductSave> }) {
  if (!save.confirmation) return null;
  return <F02Dialog title="Similar product name" busy={save.saving} onClose={save.cancel}>
    <p>A product with the same or a similar name already exists in your store. No changes have been saved yet.</p>
    <p className="mt-3 font-semibold">{save.confirmation.body.name}</p>
    <p className="mt-2 text-sm text-[#6d7974]">Continue Anyway to save these product values, or Cancel to return to your form.</p>
    <div className="mt-5 flex justify-end gap-2"><button type="button" disabled={save.saving} onClick={save.cancel} className="rounded-lg border px-4 py-2">Cancel</button><button type="button" disabled={save.saving} onClick={save.confirm} className="rounded-lg bg-[#1e3a2f] px-4 py-2 font-semibold text-white disabled:opacity-40">{save.saving ? 'Saving…' : 'Continue Anyway'}</button></div>
  </F02Dialog>;
}
