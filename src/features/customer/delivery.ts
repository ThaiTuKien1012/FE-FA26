import type {AddressUnit} from '../useAddressDirectory';
import type {Language} from '../../i18n/translate';

export type Point = {lat: number; lng: number};
/** `resolving`: the position is known and its address is still being looked up. Never sent. */
export type Address = {street: string; provinceCode: string; wardCode: string; point?: Point; resolving?: boolean};
export type Destination = {method: 'DELIVERY'; street: string; provinceCode: string; wardCode: string; latitude: number; longitude: number};
/** One Google result: a place, or one answer for a position. */
export type AddressResult = {types: string[]; parts: {types: string[]; longText: string}[]};

const plain = (name: string) => name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replaceAll('đ','d').replace(/[’']/g,'').trim();
function normalize(name: string) {
  return plain(name).replace(/^(thanh pho|tp\.?|tinh|phuong|xa|dac khu)\s+/, '')
    .replace(/\s+(province|city|ward|commune)$/, '').replace(/\s+/g,' ');
}
export function matchUnit(name: string, list: AddressUnit[]) {
  const matches = list.filter(unit => normalize(unit.name) === normalize(name));
  return matches.length === 1 ? matches[0].code : '';
}
/** The code of the only ward that the names lead to, otherwise empty: the customer chooses. */
export function oneWard(names: string[], list: AddressUnit[]) {
  const codes = [...new Set(names.map(name => matchUnit(name,list)).filter(Boolean))];
  return codes.length === 1 ? codes[0] : '';
}

/** A district in a Google result identifies an address that needs manual ward selection. */
export function legacyDistrict(results: AddressResult[]) {
  for (const result of results.filter(item => !item.types.includes('plus_code'))) {
    const district = result.parts.find(part => part.types.includes('administrative_area_level_2'))?.longText;
    if (district && !/^(phuong|xa|dac khu) /.test(plain(district))) {
      const isWard = (part: AddressResult['parts'][number]) => part.types.includes('administrative_area_level_3') || part.types.includes('sublocality_level_1');
      const ward = result.parts.find(isWard)?.longText ?? results.filter(item => !item.types.includes('plus_code')).flatMap(item => item.parts).find(isWard)?.longText;
      return {place: [ward,district].filter(Boolean).join(', ')};
    }
  }
}

/** The street is from the nearest result only, so that two places are never mixed into one address. */
export function addressOf(results: AddressResult[], provinces: AddressUnit[]) {
  const places = results.filter(result => !result.types.includes('plus_code'));
  const part = (result: AddressResult | undefined, type: string) => result?.parts.find(item => item.types.includes(type))?.longText ?? '';
  const route = part(places[0],'route');
  const street = /^(unnamed road|duong khong (co )?ten)$/.test(plain(route)) ? '' : [part(places[0],'street_number'),route].filter(Boolean).join(' ');
  const wards = places.flatMap(result => {
    // The old district level often has the name of a new ward, so it counts only when it says that it is a ward.
    const second = part(result,'administrative_area_level_2');
    return part(result,'administrative_area_level_3') || part(result,'sublocality_level_1')
      || (/^(phuong|xa|dac khu) /.test(plain(second)) ? second : '') || [];
  });
  const province = places.map(result => part(result,'administrative_area_level_1')).find(Boolean) ?? '';
  return {street, provinceCode: matchUnit(province,provinces), wards: [...new Set(wards)]};
}

export function destination(a: Address): Destination | undefined {
  if (a.point && !a.resolving && a.street.trim() && a.provinceCode && a.wardCode) return {
    method:'DELIVERY', street:a.street.trim(), provinceCode:a.provinceCode,
    wardCode:a.wardCode, latitude:a.point.lat, longitude:a.point.lng,
  };
}

/** For display only. The fee is calculated by the server from the exact distance. */
export function kilometres(km: number | null | undefined, language: Language) {
  return km == null ? '—' : new Intl.NumberFormat(language === 'vi' ? 'vi-VN' : 'en-US',
    {minimumFractionDigits: 1, maximumFractionDigits: 1}).format(Math.ceil(Math.round(km * 1e9) / 1e8) / 10) + ' km';
}
