import {useEffect, useId, useRef, useState} from 'react';
import {useTranslate} from '../../../i18n/LanguageProvider';
import {maps, type PlacePrediction} from '../../maps';
import {LocationMap} from '../../LocationMap';
import {useAddressDirectory} from '../../useAddressDirectory';
import {matchUnit, type Address, type Point} from '../delivery';

export function DeliveryFields({address, change, locked}:{
  address:Address; change:(a:Address)=>void; locked:boolean;
}) {
  const t=useTranslate();
  const {provinces, wards, failed}=useAddressDirectory(address.provinceCode);
  const [query,setQuery]=useState('');
  const [results,setResults]=useState<PlacePrediction[]>([]);
  const [active,setActive]=useState(-1);
  const [message,setMessage]=useState<'delivery.maps'|'delivery.denied'|'delivery.wardHelp'>();
  const [lookup,setLookup]=useState<{provinceCode:string;name:string}>();
  const token=useRef<object | null>(null);
  const generation=useRef(0);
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
        if(live) setResults(response.suggestions.flatMap((s:{placePrediction?:PlacePrediction})=>s.placePrediction?[s.placePrediction]:[]));
      } catch {if(live) setMessage('delivery.maps');}
    },300);
    return ()=>{live=false;clearTimeout(timer);};
  },[query,locked]);
  useEffect(()=>{
    if (!lookup || locked || !wards.length || lookup.provinceCode!==address.provinceCode) return;
    const wardCode=matchUnit(lookup.name,wards);
    setLookup(undefined);
    setMessage(wardCode?undefined:'delivery.wardHelp');
    change({...address,wardCode});
  },[address,change,lookup,wards,locked]);
  function close() {setResults([]);setActive(-1);setQuery('');}
  function edit(patch:Partial<Address>) {
    generation.current++;
    setLookup(undefined);
    setMessage(undefined);
    change({...address,...patch});
  }
  async function choose(prediction:PlacePrediction) {
    const current=++generation.current;
    close();
    token.current=null;
    change({...address,point:undefined});
    try {
      const place=prediction.toPlace();
      await place.fetchFields({fields:['location','addressComponents']});
      if(current!==generation.current) return;
      const part=(key:string)=>place.addressComponents?.find(c=>c.types.includes(key))?.longText ?? '';
      const provinceCode=matchUnit(part('administrative_area_level_1'),provinces);
      const ward=part('administrative_area_level_3')||part('sublocality_level_1')||part('administrative_area_level_2');
      change({provinceCode,wardCode:'',street:[part('street_number'),part('route')].filter(Boolean).join(' '),
        point:place.location.toJSON()});
      if(provinceCode) setLookup({provinceCode,name:ward});
      else setMessage('delivery.wardHelp');
    } catch {if(current===generation.current) setMessage('delivery.maps');}
  }
  function pin(point:Point) {edit({point});}
  function locate() {
    const current=++generation.current;
    const fail=()=>{if(current===generation.current)setMessage('delivery.denied');};
    if (!navigator.geolocation) return fail();
    navigator.geolocation.getCurrentPosition(({coords})=>{
      if(current===generation.current) pin({lat:coords.latitude,lng:coords.longitude});
    },fail,{timeout:10000});
  }
  const field='mt-1 block min-h-11 w-full rounded-xl border border-gray-300 bg-white px-3 text-base';
  return <fieldset disabled={locked} className="grid min-w-0 gap-3 text-sm">
    <label>{t('delivery.search')}
      <input className={field} role="combobox" autoComplete="off" aria-autocomplete="list"
        aria-controls={list} aria-expanded={!!results.length} aria-activedescendant={active>=0?list+'-'+active:undefined}
        value={query} onChange={e=>{close();setQuery(e.target.value);edit({point:undefined});}}
        onKeyDown={e=>{
          if(e.nativeEvent.isComposing||!results.length)return;
          if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close();}
          if(e.key==='ArrowDown'||e.key==='ArrowUp'){
            e.preventDefault();setActive((active+(e.key==='ArrowDown'?1:-1)+results.length)%results.length);
          }
          if(e.key==='Enter' && active>=0){e.preventDefault();void choose(results[active]);}
        }}/>
    </label>
    <ul id={list} role="listbox" aria-label={t('delivery.search')} hidden={!results.length}>
      {results.map((item,i)=><li key={i} role="option" aria-selected={active===i} id={list+'-'+i}
        className={'min-h-11 cursor-pointer p-3 '+(active===i?'bg-gray-200':'')} onClick={()=>{if(!locked)void choose(item);}}>
        {item.text.toString()}</li>)}
    </ul>
    {results.length>0 && <small>Google Maps</small>}
    <button type="button" className="min-h-11 text-left font-semibold underline" onClick={locate}>{t('delivery.locate')}</button>
    <LocationMap point={address.point} locked={locked} onPick={pin} title={t('delivery.pin')} unavailable={t('delivery.maps')}/>
    {!address.point && <p role="status">{t('delivery.position')}</p>}
    {(failed||message) && <p role="alert">{failed?t('delivery.directory'):message&&t(message)}</p>}
    <label>{t('delivery.province')}<select className={field} value={address.provinceCode} autoComplete="address-level1"
      onChange={e=>edit({provinceCode:e.target.value,wardCode:'',point:undefined})}>
      <option value="">—</option>{provinces.map(p=><option key={p.code} value={p.code}>{p.name}</option>)}
    </select></label>
    <label>{t('delivery.ward')}<select className={field} value={address.wardCode} autoComplete="address-level2"
      onChange={e=>edit({wardCode:e.target.value})}>
      <option value="">—</option>{wards.map(p=><option key={p.code} value={p.code}>{p.name}</option>)}
    </select></label>
    <label>{t('delivery.street')}<input className={field} autoComplete="address-line1" maxLength={160}
      value={address.street} onChange={e=>edit({street:e.target.value})}/></label>
  </fieldset>;
}
