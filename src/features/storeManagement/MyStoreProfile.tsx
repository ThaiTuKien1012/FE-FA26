import {Image, MapPin, Phone} from 'lucide-react';
import type {StoreView} from './storeManagement.api';
import {StoreImagePreview, type SavedStoreImage} from './StoreBranding';

export function MyStoreProfile({store,icon,banner}:{store:StoreView;icon:SavedStoreImage;banner:SavedStoreImage}) {
 return <>
  <div aria-label="Store banner" className="flex h-48 items-center justify-center overflow-hidden bg-[#1E3A2F] sm:h-64 lg:h-72">
   {banner.src&&!banner.error?<img key={banner.src+banner.revision} src={banner.src} alt="Store banner" className="h-full w-full object-cover object-center" onLoad={banner.loaded} onError={banner.failed}/>:<div className="flex flex-col items-center gap-3 p-5 text-sm text-white/80"><Image aria-hidden="true" className="h-9 w-9"/><span>{banner.error?'Store banner preview unavailable':banner.loading?'Loading store banner…':'No store banner uploaded'}</span></div>}
  </div>
  <div className="my-store-profile-heading"><div className="my-store-profile-icon"><StoreImagePreview image={icon} kind="icon" identity/></div><div className="my-store-profile-title"><div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5"><h2 className="break-words text-xl font-semibold text-[#1E3A2F] sm:text-2xl">{store.name}</h2></div></div></div>
 </>;
}

export function MyStoreContact({store}:{store:StoreView}) {
 return <>
  <p className="mb-3 text-sm">Home delivery: {store.delivery?.enabled ? 'On' : 'Off'}</p>
  <dl className="grid gap-4 sm:grid-cols-2">{([['Address',store.address,MapPin],['Phone number',store.phone,Phone]] as const).map(([label,value,Icon])=><div key={label} className="flex min-w-0 items-start gap-3 rounded-xl border border-[#E7E2D8] bg-[#F8F7F4] p-4"><span className="rounded-lg bg-white p-2 text-[#356B54]"><Icon aria-hidden="true" className="h-5 w-5"/></span><div className="min-w-0"><dt className="text-xs font-medium text-[#6D7974]">{label}</dt><dd className="mt-1 whitespace-pre-wrap break-words text-sm font-medium leading-6 text-[#1E3A2F]">{value||'Not set'}</dd></div></div>)}</dl></>;
}
