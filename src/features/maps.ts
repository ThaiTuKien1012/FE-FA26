import type {AddressResult, Point} from './customer/delivery';

type Location = {toJSON():Point};
export type PlacePrediction = {
  text: {toString():string};
  toPlace(): {fetchFields(request:{fields:string[]}): Promise<unknown>; location: Location;
    addressComponents?: {types:string[]; longText:string}[]};
};
type MapView = {
  setCenter(point:Point):void; setZoom(zoom:number):void;
  addListener(event:string, cb:(e:{latLng:Location})=>void): {remove():void};
};
export type Maps = {
  Map: new (node:HTMLElement,settings:object)=>MapView;
  Geocoder: new ()=>{geocode(request:{location:Point; language:string; region:string}):
    Promise<{results:{types:string[]; address_components:{types:string[]; long_name:string}[]}[]}>};
  marker:{AdvancedMarkerElement:new (options:object)=>{
    map:MapView|null;position: Point|Location|null;
    addListener(event:string, cb:()=>void): {remove():void};
  }};
  places:{
    AutocompleteSessionToken: new ()=>object;
    AutocompleteSuggestion:{fetchAutocompleteSuggestions(input:object):Promise<{suggestions:{placePrediction?:PlacePrediction}[]}>};
  };
};
type GoogleWindow = Window & {
  google?:{maps?:Partial<Maps> & {importLibrary?(name:string):Promise<unknown>}};
  gm_authFailure?():void; paspmMapsReady?():void;
};

const mapsKey = (): string | undefined => import.meta.env.VITE_GOOGLE_MAPS_KEY;
const libraries = ['places','marker','geocoding'];
const unavailable = () => new Error('Maps unavailable');
let pending: Promise<Maps> | undefined;
let refused = false;
const watchers = new Set<()=>void>();

/** False when loading again cannot help: this build has no key, or Google refused it. */
export const canRetryMaps = () => Boolean(mapsKey()) && !refused;

/** Google reports a refused key only after the script has loaded. */
export function onMapsRefused(callback:()=>void) {
  watchers.add(callback);
  return () => {watchers.delete(callback);};
}

function loaded(): Maps | undefined {
  const api = (window as GoogleWindow).google?.maps;
  return api?.Map && api.Geocoder && api.places && api.marker ? api as Maps : undefined;
}

export function within<T>(work:Promise<T>, ms:number): Promise<T> {
  let timer: number;
  return Promise.race([work, new Promise<never>((_,reject) => {timer = window.setTimeout(() => reject(unavailable()),ms);})])
    .finally(() => clearTimeout(timer));
}

function load(key:string): Promise<Maps> {
  const page = window as GoogleWindow;
  const script = document.createElement('script');
  page.gm_authFailure = () => {refused = true;watchers.forEach(callback => callback());};
  return within(new Promise<Maps>((resolve,reject) => {
    // With loading=async the API is ready at the callback, not at the load event of the script.
    page.paspmMapsReady = () => {
      Promise.all(libraries.map(name => page.google?.maps?.importLibrary?.(name))).then(() => {
        const api = loaded();
        if (api) resolve(api); else reject(unavailable());
      },reject);
    };
    script.onerror = () => reject(unavailable());
    script.src = 'https://maps.googleapis.com/maps/api/js?' + new URLSearchParams({
      key,libraries:libraries.join(','),language:'vi',region:'VN',loading:'async',callback:'paspmMapsReady',
    });
    document.head.append(script);
  }),12000).catch(error => {script.remove();throw error;});
}

/** Loads Google Maps once. After a failure the next call tries again. */
export function maps(): Promise<Maps> {
  if (refused) return Promise.reject(unavailable());
  const api = loaded();
  if (api) return Promise.resolve(api);
  const key = mapsKey();
  if (!key) return Promise.reject(unavailable());
  return pending ??= load(key).finally(() => {pending = undefined;});
}

/** What Google knows about one position, the nearest first. */
export async function addressesAt(location:Point): Promise<AddressResult[]> {
  const api = await maps();
  const {results} = await within(new api.Geocoder().geocode({location,language:'vi',region:'VN'}),10000);
  if (!results.length) throw unavailable();
  return results.map(result => ({types:result.types,
    parts:result.address_components.map(part => ({types:part.types,longText:part.long_name}))}));
}

export async function addressOfPlace(prediction:PlacePrediction): Promise<{point:Point; results:AddressResult[]}> {
  const place = prediction.toPlace();
  await within(place.fetchFields({fields:['location','addressComponents']}),10000);
  return {point:place.location.toJSON(),results:[{types:[],parts:place.addressComponents ?? []}]};
}
