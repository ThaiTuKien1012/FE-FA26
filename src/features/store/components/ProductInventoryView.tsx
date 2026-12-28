import { storesApi, type Industry } from '../../storeManagement/storeManagement.api';
import { ProductImageEditor } from './ProductImageEditor';
import { ProductDeleteDialog } from './ProductDeleteDialog';
import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Check, Package, RefreshCw, X, type LucideIcon } from 'lucide-react';
import { ProductTableHeader } from '../../../components/common/ProductTableHeader';
import { STORE_PRODUCT_LIMIT, canManageCatalog, f02ErrorMessage, storeApi, type F02Category, type F02Product, type F02Status } from '../store.api';
import { newProductForm, emptyProductForm, money, productRequest, type ProductForm } from '../f02.forms';
import { F02Dialog } from './F02Dialog';
import { ProductNameConfirmation, useProductSave } from './ProductNameConfirmation';
import { F02FilterSummary, F02TableFrame, F02TablePagination, F02TableEmpty } from './F02Table';
import { productUnitScope, rememberProductUnit } from './ProductUnitInput';
import { nextTableSort, type SortDirection } from '../f02.tables';
import { restoreProductViewState } from '../f02.product-view';
import { useProductStats } from '../f02.product-stats';
import { CatalogLimitMeter } from './CatalogLimitMeter';


export const productForm = (p: F02Product): ProductForm => ({ name: p.name, categoryId: p.category ? String(p.category.id) : '', unit: p.unit, requiresExpiry: p.requiresExpiry, sellingPrice: String(p.sellingPrice), costPrice: String(p.costPrice), status: p.status, imageUrl: p.imageUrl?.startsWith('/api/public/products/') ? '' : p.imageUrl ?? '', currentImageUrl: p.imageUrl?.startsWith('/api/public/products/') ? p.imageUrl : null, description: p.description ?? '' });

export { ProductFields } from './ProductFields';
import { ProductFields } from './ProductFields';

const productViewStateKey = 'f02-products-view-state';
const readProductViewState = () => { try { return restoreProductViewState(sessionStorage.getItem(productViewStateKey)); } catch { return restoreProductViewState(null); } };
export const ProductInventoryView: React.FC<{ onOpenProduct?: (id: number) => void }> = ({ onOpenProduct }) => {
  const canManage = canManageCatalog(), restoredState = readProductViewState(), unitScope = productUnitScope();
  const [industry, setIndustry] = useState<Industry>();
  const [opening, setOpening] = useState(false);
  async function openNewProduct() {
    setOpening(true);
    try {
      const profile = await storesApi.profile();
      setIndustry(profile.industry);
      setForm(newProductForm(profile.industry ?? 'FOOD_BEVERAGE'));
      setCreated(null);
      setImageFile(null);
      setFormError('');
      setUploadError('');
      productSave.reset();
      setNotice(null);
      setShowForm(true);
    } catch {
      setNotice({type: 'error', text: 'Could not load the store industry. Please try again.'});
    } finally {
      setOpening(false);
    }
  }
  const stats = useProductStats();
  const [lastKnownAtLimit, setLastKnownAtLimit] = useState(false);
  const totalProducts = stats.values?.total;
  const atLimit = totalProducts === undefined ? lastKnownAtLimit : totalProducts >= STORE_PRODUCT_LIMIT;
  useEffect(() => { if (totalProducts !== undefined) setLastKnownAtLimit(totalProducts >= STORE_PRODUCT_LIMIT); }, [totalProducts]);
  const [products, setProducts] = useState<F02Product[]>([]), [categories, setCategories] = useState<F02Category[]>([]);
  const [page, setPage] = useState(restoredState.page ?? 0), [totalPages, setTotalPages] = useState(1);
  const [sortBy, setSortBy] = useState<string>(restoredState.sortBy);
  const [sortDirection, setSortDirection] = useState<SortDirection>(restoredState.sortDirection === 'desc' ? 'desc' : 'asc');
  const sort = (field: string) => { const next = nextTableSort({ by: sortBy, direction: sortDirection }, field); setSortBy(next.by); setSortDirection(next.direction); setPage(0); };
  const [totalElements, setTotalElements] = useState(0);
  const pageSize = 10;
  const [query, setQuery] = useState(restoredState.query ?? ''), [status, setStatus] = useState(restoredState.status ?? ''), [categoryId, setCategoryId] = useState(restoredState.categoryId ?? '');
  const requestVersion = useRef(0), pending = useRef(false);
  const [loading, setLoading] = useState(true), [statusBusy, setBusy] = useState(false), [loadError, setLoadError] = useState(''), [formError, setFormError] = useState('');
  const [notice, setNotice] = useState<{ type: 'error' | 'success'; text: string } | null>(null);
  const [form, setForm] = useState(emptyProductForm), [showForm, setShowForm] = useState(false);
  const [imageBusy, setImageBusy] = useState(false);
  const [imageFile,setImageFile]=useState<File|null>(null),[created,setCreated]=useState<F02Product|null>(null),[uploadError,setUploadError]=useState('');
  const finishCreated=(saved:F02Product)=>{setShowForm(false);setCreated(null);setImageFile(null);setUploadError('');setNotice({type:'success',text:'Product created successfully. SKU: '+saved.sku+' · ID '+saved.id});};
  const [deleting, setDeleting] = useState<F02Product | null>(null);
  const productSave = useProductSave(async (saved, _wasEditing, file) => {
    rememberProductUnit(saved.unit, unitScope);
    setCreated(saved);
    if(file){
      try{finishCreated(await storeApi.uploadImage(saved.id,file));}
      catch(error){setUploadError('Product created successfully (ID '+saved.id+'), but its image could not be uploaded. Retry only the image upload. '+f02ErrorMessage(error));}
    }else finishCreated(saved);
    await Promise.all([load(),stats.refresh()]);
  }, async () => {
    setLastKnownAtLimit(true);
    await Promise.all([load(),stats.refresh()]);
  });
  const retryImage=async()=>{
    if(!created||!imageFile||pending.current)return;
    pending.current=true;setImageBusy(true);setUploadError('');
    try{finishCreated(await storeApi.uploadImage(created.id,imageFile));await Promise.all([load(),stats.refresh()]);}
    catch(error){setUploadError('Product already exists (ID '+created.id+'). Its image could not be uploaded. '+f02ErrorMessage(error));}
    finally{pending.current=false;setImageBusy(false);}
  };
  const busy = statusBusy || productSave.saving || imageBusy;
  const load = async () => {
    const version = ++requestVersion.current;
    setLoading(true); setLoadError('');
    try {
      const [result, cats] = await Promise.all([storeApi.listProducts({ search: query, status: status || undefined, categoryId: categoryId || undefined, page, pageSize, sortBy, sortDirection }), storeApi.listCategories()]);
      if (version !== requestVersion.current) return;
      setProducts(result.content); setTotalElements(result.totalElements); setTotalPages(Math.max(result.totalPages, 1)); setCategories(cats);
      if (page >= Math.max(result.totalPages, 1)) setPage(Math.max(result.totalPages - 1, 0));
    } catch (e) { if (version === requestVersion.current) setLoadError(f02ErrorMessage(e)); }
    finally { if (version === requestVersion.current) setLoading(false); }
  };
  useEffect(() => { try { sessionStorage.setItem(productViewStateKey, JSON.stringify({ page, query, status, categoryId, sortBy, sortDirection })); } catch { /* Catalog remains usable if preferences cannot be saved. */ } }, [page, query, status, categoryId, sortBy, sortDirection]);
  useEffect(() => { void load(); return () => { ++requestVersion.current; }; }, [query, status, categoryId, page, sortBy, sortDirection]);
  const statCards: Array<[string, number | undefined, LucideIcon, string]> = [['TOTAL PRODUCTS', stats.values?.total, Package, 'text-[#1e3a2f]'], ['ACTIVE PRODUCTS', stats.values?.active, Check, 'text-[#059669]'], ['INACTIVE PRODUCTS', stats.values?.inactive, AlertTriangle, 'text-[#b45309]']];
  const submit = async (event: React.FormEvent) => {
    event.preventDefault(); if (pending.current || busy || stats.loading || atLimit || created || productSave.uncertain || productSave.confirmation || !canManage) return;
    setFormError(''); setNotice(null); productSave.clearError();
    try { await productSave.submit(undefined, productRequest(form, categories), imageFile); }
    catch (e) { setFormError(f02ErrorMessage(e)); }
  };
  const toggleStatus = async (p: F02Product) => {
    if (pending.current || !canManage) return;
    pending.current = true; setBusy(true); setNotice(null);
    try { await storeApi.updateProductStatus(p.id, p.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE'); setNotice({ type: 'success', text: 'Product status updated successfully.' }); await Promise.all([load(), stats.refresh()]); }
    catch (e) { setNotice({ type: 'error', text: f02ErrorMessage(e) }); }
    finally { pending.current = false; setBusy(false); }
  };
  const clearFilters = () => { setQuery(''); setCategoryId(''); setStatus(''); setPage(0); };
  const statusButton = (product: F02Product) => <button disabled={!canManage || busy || loading} onClick={() => void toggleStatus(product)} aria-label={'Change status for ' + product.name} title={'Change status for ' + product.name} className={'f02-status-button rounded-full px-2 py-1 text-xs font-semibold disabled:cursor-default ' + (product.status === 'ACTIVE' ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700')}>{product.status === 'ACTIVE' ? 'Active' : 'Inactive'}</button>;
  const detailButton = (product: F02Product) => canManage && onOpenProduct && <button type="button" disabled={busy || loading}
    onClick={() => onOpenProduct(product.id)} aria-label={'Manage ' + product.name} className="f02-product-manage">Manage</button>;
  const deleteButton = (product: F02Product) => canManage && <button type="button" disabled={busy || loading}
    onClick={() => setDeleting(product)} aria-label={'Delete ' + product.name} className="f02-product-delete">Delete</button>;
  const refreshDeleted = (id: number) => {
    setProducts(current => current.filter(product => product.id !== id));
    void Promise.all([load(), stats.refresh()]);
  };
  const emptyMessage = loading ? 'Loading products...' : loadError ? 'Product data is unavailable. Please retry.' : query || status || categoryId ? 'No matching products.' : 'This store has no products yet.';
  return <div className="f02-product-view f02-wide-table-view mx-auto max-w-[1680px] space-y-6 bg-[#F8F7F4] text-[#191c1b]">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-3xl font-semibold tracking-tight">Product Management</h1><p className="mt-1 text-[#6d7974]">Manage your store's products and pricing.</p></div><div className="flex gap-2"><button aria-label="Refresh products" disabled={busy || loading || stats.loading} onClick={() => void Promise.all([load(), stats.refresh()])} className="rounded-lg border border-[#e7e2d8] bg-white p-3 text-[#1e3a2f] shadow-sm disabled:opacity-40"><RefreshCw className="h-4 w-4" /></button>{canManage && <button disabled={opening || busy || loading || stats.loading || atLimit || Boolean(loadError)} aria-describedby={atLimit ? 'product-limit-reason' : undefined} onClick={openNewProduct} className="f02-add-button">Add product</button>}</div></div>
    {notice && <div role={notice.type === 'error' ? 'alert' : 'status'} className={`flex items-center justify-between rounded-xl border px-4 py-3 ${notice.type === 'error' ? 'border-red-200 bg-red-50 text-red-700' : 'border-emerald-200 bg-emerald-50 text-emerald-700'}`}><span>{notice.text}</span><button aria-label="Dismiss message" onClick={() => setNotice(null)}><X className="h-4 w-4" /></button></div>}
    {loadError && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-red-700">{loadError} {products.length > 0 && <span>Showing the previous results. </span>}<button disabled={loading || busy} onClick={() => void load()} className="ml-2 underline">Retry products</button></p>}
    <section aria-label="Store product statistics" aria-busy={stats.loading}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">{statCards.map(([label, value, Icon, iconColor], index) => <div key={label} className="min-w-0 rounded-2xl border border-[#e7e2d8] bg-white p-5 shadow-sm"><Icon className={`mb-3 h-5 w-5 ${iconColor}`} /><div className="text-xs font-semibold uppercase tracking-wide text-[#89938f]">{label}</div><div className={'mt-1 flex min-h-9 items-center font-bold ' + (!stats.loading && value === undefined ? 'text-base' : 'text-3xl')}><span data-product-stat={label}>{stats.loading ? '—' : value === undefined ? 'Unavailable' : value.toLocaleString('en-GB')}</span>{index === 0 && value !== undefined && <span className="ml-1.5 text-sm font-medium text-[#6D7974]"> / {STORE_PRODUCT_LIMIT}</span>}</div>{index === 0 && value !== undefined && <CatalogLimitMeter label="Store product limit" count={value} limit={STORE_PRODUCT_LIMIT} />}{index === 0 && atLimit && <p id="product-limit-reason" className="mt-2 text-xs text-[#6D7974]">Delete a product to free a slot. Inactive products still count.</p>}</div>)}</div>
      {stats.error && <p role="alert" className="mt-2 text-sm text-red-700">Product statistics are unavailable. {stats.error} <button disabled={busy || stats.loading} onClick={() => void stats.refresh()} className="underline">Retry statistics</button></p>}
    </section>
    <div className="f02-toolbar" role="search" aria-label="Product filters">
      <label className="f02-toolbar-search">Search<input aria-label="Search name or SKU" disabled={busy} value={query} onChange={e => { setQuery(e.target.value); setPage(0); }} placeholder="Search name or SKU" /></label>
      <label>Category<select aria-label="Filter by category" disabled={busy} value={categoryId} onChange={e => { setCategoryId(e.target.value); setPage(0); }}><option value="">All categories</option>{categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
      <label>Status<select aria-label="Filter by status" disabled={busy} value={status} onChange={e => { setStatus(e.target.value); setPage(0); }}><option value="">All statuses</option><option value="ACTIVE">Active</option><option value="INACTIVE">Inactive</option></select></label>
      <F02FilterSummary active={Boolean(query || categoryId || status)} onClearAll={clearFilters} />
    </div>
    <div className="f02-product-responsive"><F02TableFrame label="Products" loading={loading} hasData={products.length > 0}>
      <table className="f02-data-table f02-product-table" style={{ '--f02-row-height': '64px' } as React.CSSProperties}>
        <colgroup>{(canManage ? [27, 16, 11, 11, 8, 9, 18] : [32, 16, 16, 16, 10, 10]).map((width, index) => <col key={index} style={{ width: width + '%' }} />)}</colgroup>
        <thead><tr>{([['Product', 'name', 'Product name'], ['Category', 'category', 'Category'], ['Cost price', 'costPrice', 'Cost price'], ['Selling price', 'sellingPrice', 'Selling price'], ['Stock', 'stockQuantity', 'Total stock'], ['Status', 'status', 'Status']] as const).map(([label, field, description]) => <ProductTableHeader key={field} label={label} description={description} column={field} sort={{ by: sortBy, direction: sortDirection }} onSort={sort} disabled={busy} />)}{canManage && <th scope="col">Actions</th>}</tr></thead>
        <tbody>{products.map(product => <tr key={product.id}>
          <td><span className="f02-cell-text font-semibold" title={product.name}>{product.name}</span><span className="f02-product-sku mt-1 font-mono text-xs text-[#6D7974]" title={product.sku}>{product.sku}</span></td>
          <td><span className="f02-cell-text" title={product.category?.name || 'Uncategorized'}>{product.category?.name || 'Uncategorized'}</span></td>
          <td className="f02-numeric"><span className="f02-cell-amount" title={money(product.costPrice)}>{money(product.costPrice)}</span></td>
          <td className="f02-numeric"><span className="f02-cell-amount" title={money(product.sellingPrice)}>{money(product.sellingPrice)}</span></td>
          <td className="f02-numeric font-semibold"><span className="f02-cell-amount" title={product.stockQuantity.toLocaleString('en-GB')}>{product.stockQuantity.toLocaleString('en-GB')}</span></td>
          <td>{statusButton(product)}</td>{canManage && <td><div className="f02-product-actions">{detailButton(product)}{deleteButton(product)}</div></td>}
        </tr>)}<F02TableEmpty columns={canManage ? 7 : 6} message={!products.length ? emptyMessage : undefined} /></tbody>
      </table>
      <div className="f02-product-cards" aria-label="Product cards">{products.map(product => <article key={product.id} className="f02-product-card">
        <h2 className="f02-cell-text font-semibold" title={product.name}>{product.name}</h2><span className="f02-product-sku mt-1 font-mono text-xs text-[#6D7974]" title={product.sku}>{product.sku}</span>
        <dl><div><dt>Category</dt><dd className="f02-cell-text" title={product.category?.name || 'Uncategorized'}>{product.category?.name || 'Uncategorized'}</dd></div><div><dt>Cost price</dt><dd>{money(product.costPrice)}</dd></div><div><dt>Selling price</dt><dd>{money(product.sellingPrice)}</dd></div><div><dt>Stock</dt><dd>{product.stockQuantity.toLocaleString('en-GB')}</dd></div><div><dt>Status</dt><dd>{statusButton(product)}</dd></div></dl>
        {canManage && <div className="f02-product-actions mt-3">{detailButton(product)}{deleteButton(product)}</div>}
      </article>)}{!products.length && <p className="f02-empty-card-message">{emptyMessage}</p>}</div>
    </F02TableFrame></div>
    <F02TablePagination label="Products" page={page} totalPages={totalPages} total={totalElements} count={products.length} disabled={busy || loading} onPage={setPage} />
    {deleting && canManage && <ProductDeleteDialog product={deleting} onClose={() => setDeleting(null)}
      onDeleted={() => { refreshDeleted(deleting.id); setDeleting(null); setNotice({ type: 'success', text: 'Product deleted successfully.' }); }}
      onNotFound={() => { void Promise.all([load(), stats.refresh()]); }} />}
    {showForm && canManage && <F02Dialog title="Add product" formLayout busy={busy} onClose={()=>setShowForm(false)}>
      <form onSubmit={submit} className="flex min-h-0 flex-col">
        <div className="min-h-0 space-y-4 overflow-y-auto overscroll-contain px-5 py-5 sm:px-6">
          {(formError||productSave.error)&&<p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{formError||productSave.error}</p>}
          {uploadError&&<p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{uploadError}</p>}
          <fieldset disabled={busy||Boolean(productSave.confirmation)||Boolean(created)||productSave.uncertain}>
            <ProductFields industry={industry} form={form} categories={categories} onChange={setForm} display={<ProductImageEditor product={null} form={form} onChange={setForm} selectedFile={imageFile} onFileChange={setImageFile} onProduct={()=>{}} onBusyChange={setImageBusy} disabled={busy||Boolean(created)||productSave.uncertain}/>}/>
          </fieldset>
        </div>
        <footer className="flex shrink-0 flex-wrap justify-end gap-3 border-t border-[#E7E2D8] bg-[#F8F7F4] px-5 py-4 sm:px-6">
          <button type="button" disabled={busy} onClick={()=>setShowForm(false)} className="rounded-xl border border-[#E7E2D8] bg-white px-4 py-2.5 text-sm font-semibold text-[#1E3A2F] focus-visible:outline-2 focus-visible:outline-[#356B54] disabled:opacity-40">{created?'Done':'Cancel'}</button>
          {productSave.uncertain?<button type="button" onClick={()=>{setShowForm(false);void Promise.all([load(),stats.refresh()]);}} className="rounded-xl bg-[#1E3A2F] px-4 py-2.5 text-sm font-semibold text-white">Check product list</button>:created?<button type="button" disabled={busy} onClick={()=>void retryImage()} className="rounded-xl bg-[#1E3A2F] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-40">{busy?'Uploading…':'Retry image upload'}</button>:<button type="submit" disabled={busy||stats.loading||atLimit||Boolean(productSave.confirmation)} className="rounded-xl bg-[#1E3A2F] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#356B54] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356B54] disabled:opacity-40">{busy?'Saving…':'Add product'}</button>}
        </footer>
      </form>
    </F02Dialog>}
    <ProductNameConfirmation save={productSave} />
  </div>;
};
