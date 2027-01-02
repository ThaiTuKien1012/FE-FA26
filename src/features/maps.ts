import type {Point} from './customer/delivery';

type Location = {toJSON():Point};
type Component = {types:string[]; longText:string};
export type PlacePrediction = {
  text: {toString():string};
  toPlace(): {fetchFields(request:{fields:string[]}): Promise<unknown>; location: Location; addressComponents?: Component[]};
};
type MapView = {
  setCenter(point:Point):void; setZoom(zoom:number):void;
  addListener(event:string, cb:(e:{latLng:Location})=>void): {remove():void};
};
export type Maps = {
  Map: new (node:HTMLElement,settings:object)=>MapView;
  marker:{AdvancedMarkerElement:new (options:object)=>{
    map:MapView|null;position: Point|Location|null;
    addListener(event:string, cb:()=>void): {remove():void};
  }};
  places:{
    AutocompleteSessionToken: new ()=>object;
    AutocompleteSuggestion:{fetchAutocompleteSuggestions(input:object):Promise<{suggestions:{placePrediction?:PlacePrediction}[]}>};
  };
};
let ready: Promise<Maps> | undefined;
export function maps(): Promise<Maps> {
  const current = () => (window as Window & {google?:{maps?:Maps}}).google?.maps;
  const loaded = current();
  if (loaded?.places && loaded?.marker) return Promise.resolve(loaded);
  const key = import.meta.env.VITE_GOOGLE_MAPS_KEY;
  if (!key) return Promise.reject(new Error('Maps unavailable'));
  return ready ??= new Promise<Maps>((resolve,reject) => {
    const script = document.createElement('script');
    const timer = window.setTimeout(() => reject(new Error('Maps unavailable')), 12000);
    script.onload = () => {
      clearTimeout(timer);
      const api = current();
      if (api?.places && api.marker) resolve(api);
      else reject(new Error('Maps unavailable'));
    };
    script.onerror = () => { clearTimeout(timer); reject(new Error('Maps unavailable')); };
    script.src = 'https://maps.googleapis.com/maps/api/js?' + new URLSearchParams({key,libraries:'places,marker',language:'vi'});
    document.head.append(script);
  });
}
