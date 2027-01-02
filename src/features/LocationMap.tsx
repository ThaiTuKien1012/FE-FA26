import {useEffect, useRef, useState} from 'react';
import {canRetryMaps, maps, onMapsRefused, type Maps} from './maps';
import type {Point} from './customer/delivery';

export function LocationMap({point, onPick, unavailable, retry, title, locked=false}: {
  point?:Point; onPick:(p:Point)=>void; unavailable:string; retry:string; title:string; locked?:boolean;
}) {
  const node = useRef<HTMLDivElement>(null);
  const callback = useRef(onPick);
  const [failed,setFailed] = useState(false);
  const [attempt,setAttempt] = useState(0);
  const [api,setApi] = useState<Maps>();
  const instance = useRef<InstanceType<Maps['Map']> | null>(null);
  useEffect(() => {callback.current = onPick;},[onPick]);
  useEffect(() => onMapsRefused(() => setFailed(true)),[]);
  useEffect(() => {
    let live = true;
    maps().then(m => {
      if (!live || !node.current) return;
      instance.current = new m.Map(node.current,{center:{lat:16,lng:106}, zoom:5,mapId:'DEMO_MAP_ID',streetViewControl:false});
      setApi(m);
    }).catch(()=>{if (live) setFailed(true);});
    return () => {live=false;instance.current=null;};
  },[attempt]);
  const lat=point?.lat, lng=point?.lng;
  useEffect(()=>{
    const map = instance.current;
    if (!map || !api) return;
    const select = !locked && map.addListener('click',e=>{if(e.latLng) callback.current(e.latLng.toJSON());});
    const position = lat != null && lng != null ? {lat,lng} : null;
    const pin = position && new api.marker.AdvancedMarkerElement({map,position,gmpDraggable:!locked,title});
    if(position) {map.setCenter(position);map.setZoom(16);}
    const drag = pin?.addListener('dragend',()=>{
      const pos=pin.position;
      if(pos && !locked) callback.current('toJSON' in pos ? pos.toJSON() : pos);
    });
    return ()=>{if(select) select.remove();drag?.remove();if(pin)pin.map=null;};
  },[api,lat,lng,title,locked]);
  if (failed) return <div role="status" className="grid justify-items-start gap-1">
    <p>{unavailable}</p>
    {canRetryMaps() && <button type="button" className="min-h-11 font-semibold underline"
      onClick={()=>{setApi(undefined);setFailed(false);setAttempt(attempt+1);}}>{retry}</button>}
  </div>;
  return <div aria-label={title} className="h-56 w-full rounded-xl" ref={node}/>;
}
