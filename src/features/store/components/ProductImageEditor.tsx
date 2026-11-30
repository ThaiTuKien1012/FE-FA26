import { useEffect, useRef, useState } from 'react';
import { Package } from 'lucide-react';
import { validateProductImage } from '../productImage';
import { f02ErrorMessage, storeApi, type F02Product } from '../store.api';
import type { ProductForm } from '../f02.forms';

export function ProductImageEditor({ product, form, onChange, onProduct, onBusyChange, disabled = false }: {
  product: F02Product | null; form: ProductForm; onChange: (form: ProductForm) => void;
  onProduct: (product: F02Product) => void; onBusyChange: (busy: boolean) => void; disabled?: boolean;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState('');
  const selection = useRef(0);
  const locked = useRef(false);
  useEffect(() => () => { selection.current++; }, []);
  useEffect(() => {
    if (!file) { setPreview(''); return; }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  const image = form.imageUrl.trim() || form.currentImageUrl || '';
  const choose = async (selected?: File) => {
    if (!selected) return;
    const version = ++selection.current;
    setFile(null); setError(''); setBusy(true);
    try { await validateProductImage(selected); if (version === selection.current) setFile(selected); }
    catch (problem) { if (version === selection.current) setError(f02ErrorMessage(problem)); }
    finally { if (version === selection.current) setBusy(false); }
  };
  const mutate = async (action: 'upload' | 'remove') => {
    if (!product || locked.current) return;
    locked.current = true; setBusy(true); onBusyChange(true); setError('');
    try {
      const saved = action === 'upload' && file
        ? await storeApi.uploadImage(product.id, file)
        : await storeApi.removeImage(product.id);
      const apply = (updated: F02Product) => {
        onProduct(updated);
        onChange({ ...form, imageUrl: updated.imageUrl?.startsWith('/api/public/products/') ? '' : updated.imageUrl ?? '',
          currentImageUrl: updated.imageUrl?.startsWith('/api/public/products/') ? updated.imageUrl : null });
      };
      apply(saved);
      setFile(null);
      const updated = await storeApi.getProduct(product.id);
      apply(updated);
    } catch (problem) { setError(f02ErrorMessage(problem)); }
    finally { locked.current = false; setBusy(false); onBusyChange(false); }
  };
  return <section aria-label="Product image" className="space-y-3 rounded-xl border border-[#e7e2d8] p-4">
    <h3 className="font-semibold">Product image</h3>
    <div className="flex h-28 w-28 items-center justify-center rounded-xl bg-[#f6f7f4]">
      {image && failed !== image ? <img src={image} alt="Current product image" onError={() => setFailed(image)} className="h-full w-full object-contain" />
        : <Package aria-label="No product image" className="text-[#89988e]" />}
    </div>
    <p className="text-xs text-[#6d7974]">PNG or JPEG · 2 MiB maximum · up to 4000 × 4000 px</p>
    {!product && <p className="text-xs text-[#6d7974]">Save the product before uploading an image.</p>}
    <div className="flex flex-wrap gap-2">
      <label className="cursor-pointer rounded-lg border px-3 py-2 text-sm">Choose image
        <input aria-label="Choose image file" className="sr-only" type="file" accept="image/png,image/jpeg"
          disabled={!product || busy || disabled} onChange={event => { const selected = event.target.files?.[0]; event.target.value = ''; void choose(selected); }} />
      </label>
      {image && <button type="button" disabled={busy || disabled} className="rounded-lg border px-3 py-2 text-sm" onClick={() => {
        // A typed external link is only a form value: clear it first. Only an uploaded image (no link typed) is deleted on the server.
        if (form.currentImageUrl && !form.imageUrl.trim()) void mutate('remove');
        else { onChange({ ...form, imageUrl: '' , currentImageUrl: form.imageUrl.trim() ? form.currentImageUrl : null }); setFile(null); }
      }}>Remove image</button>}
    </div>
    {file && <div className="space-y-2 rounded-xl bg-[#f4f8f5] p-3">
      {preview && <img src={preview} alt="Unsaved product image preview" className="h-28 w-28 object-contain" />}
      <p className="break-all text-xs">{file.name}</p>
      <p className="text-xs text-[#6d7974]">Not uploaded yet. Choose Upload to save this image; Save changes does not upload it.</p>
      <button type="button" disabled={busy || disabled} onClick={() => void mutate('upload')} className="rounded-lg bg-[#1e3a2f] px-3 py-2 text-sm text-white">Upload</button>
      <button type="button" disabled={busy} onClick={() => setFile(null)} className="ml-2 rounded-lg border px-3 py-2 text-sm">Discard preview</button>
    </div>}
    {busy && <p role="status">Processing image…</p>}
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
  </section>;
}
