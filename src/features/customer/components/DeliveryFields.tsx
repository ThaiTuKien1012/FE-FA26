import {useCallback, useEffect, useId, useRef, useState} from 'react';
import {useTranslate} from '../../../i18n/LanguageProvider';
import {maps, type PlacePrediction} from '../../maps';
import {LocationMap} from '../../LocationMap';
import {useAddressDirectory} from '../../useAddressDirectory';
import {useAddressLookup, type LookupMessage} from '../../useAddressLookup';
import type {Address} from '../delivery';

export function DeliveryFields({address, change, locked}:{
  address:Address; change:(a:Address)=>void; locked:boolean;
}) {
  const t=useTranslate();
  const {provinces, wards, failed, retry}=useAddressDirectory(address.provinceCode);
  const [query,setQuery]=useState('');
  const [results,setResults]=useState<PlacePrediction[]>([]);
  const [active,setActive]=useState(-1);
  const [message,setMessage]=useState<LookupMessage>();
  const [checkPin,setCheckPin]=useState(false);
  const lastPin=useRef(address.point);
  useEffect(()=>{
    const previous=lastPin.current;
    if (previous && address.point && (previous.lat !== address.point.lat || previous.lng !== address.point.lng)) setCheckPin(false);
    lastPin.current=address.point;
  },[address.point]);
  const say=useCallback((next?:LookupMessage)=>setMessage(next),[]);
  const lookup=useAddressLookup({address,provinces,wards,locked,change,say});
  const token=useRef<object | null>(null);
  const list=useId();
  useEffect(()=>{
    if(locked || query.trim().length < 3) return;
    let live=true;
    const timer=setTimeout(async()=>{
      try {
        const {places}=await maps();
        if (!live) return;
        token.current ??= new places.AutocompleteSessionToken();
        const response=await places.AutocompleteSuggestion.fetchAutocompleteSuggestions({
          input:query,sessionToken:token.current,includedRegionCodes:['vn'],language:'vi',
        });
        if(!live) return;
        setMessage(previous=>previous==='delivery.searchFailed'?undefined:previous);
        setResults(response.suggestions.flatMap((s:{placePrediction?:PlacePrediction})=>s.placePrediction?[s.placePrediction]:[]));
      } catch {if(live) setMessage('delivery.searchFailed');}
    },300);
    return ()=>{live=false;clearTimeout(timer);};
  },[query,locked]);
  function close() {setResults([]);setActive(-1);setQuery('');}
  function edit(patch:Partial<Address>) {
    lookup.cancel();
    change({...address,resolving:undefined,...patch});
  }
  function choose(prediction:PlacePrediction) {
    close();
    token.current=null;
    setCheckPin(false);
    void lookup.choose(prediction);
  }
  const field='mt-1 block min-h-11 w-full rounded-xl border border-gray-300 bg-white px-3 text-base';
  return <fieldset disabled={locked} className="my-4 grid min-w-0 gap-3 text-sm">
    <label>{t('delivery.search')}
      <input className={field} role="combobox" autoComplete="off" aria-autocomplete="list"
        aria-controls={list} aria-expanded={!!results.length} aria-activedescendant={active>=0?list+'-'+active:undefined}
        value={query} onChange={e=>{close();setQuery(e.target.value);}}
        onKeyDown={e=>{
          if(e.nativeEvent.isComposing||!results.length)return;
          if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close();}
          if(e.key==='ArrowDown'||e.key==='ArrowUp'){
            e.preventDefault();setActive((active+(e.key==='ArrowDown'?1:-1)+results.length)%results.length);
          }
          if(e.key==='Enter' && active>=0){e.preventDefault();choose(results[active]);}
        }}/>
    </label>
    <ul id={list} role="listbox" aria-label={t('delivery.search')} hidden={!results.length}>
      {results.map((item,i)=><li key={i} role="option" aria-selected={active===i} id={list+'-'+i}
        className={'min-h-11 cursor-pointer p-3 '+(active===i?'bg-gray-200':'')} onClick={()=>{if(!locked)choose(item);}}>
        {item.text.toString()}</li>)}
    </ul>
    {results.length>0 && <small>Google Maps</small>}
    <button type="button" className="min-h-11 text-left font-semibold underline" onClick={lookup.locate}>{t('delivery.locate')}</button>
    <LocationMap point={address.point} locked={locked} onPick={point=>{setCheckPin(false);void lookup.place(point);}} title={t('delivery.pin')}
      unavailable={t('delivery.maps')} retry={t('common.tryAgain')}/>
    {checkPin && <p role="status">{t('delivery.checkPin')}</p>}
    {(address.resolving || !address.point) && <p role="status">{t(address.resolving?'delivery.finding':'delivery.position')}</p>}
    {message && <p role="alert">{t.of(message)}</p>}
    {failed && <div role="alert"><p>{t('delivery.directory')}</p>
      <button type="button" className="min-h-11 font-semibold underline" onClick={retry}>{t('common.tryAgain')}</button></div>}
    <label>{t('delivery.province')}<select className={field} value={address.provinceCode} autoComplete="address-level1"
      onChange={e=>{setCheckPin(false);edit({provinceCode:e.target.value,wardCode:'',point:undefined});}}>
      <option value="">—</option>{provinces.map(p=><option key={p.code} value={p.code}>{p.name}</option>)}
    </select></label>
    <label>{t('delivery.ward')}<select className={field} value={address.wardCode} autoComplete="address-level2"
      onChange={e=>{setCheckPin(Boolean(address.point) && e.target.value !== address.wardCode);edit({wardCode:e.target.value});}}>
      <option value="">—</option>{wards.map(p=><option key={p.code} value={p.code}>{p.name}</option>)}
    </select></label>
    <label>{t('delivery.street')}<input className={field} autoComplete="address-line1" maxLength={160}
      value={address.street} onChange={e=>edit({street:e.target.value})}/></label>
  </fieldset>;
}
