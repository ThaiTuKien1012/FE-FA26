import type {AddressUnit} from '../useAddressDirectory';

export type Point = {lat: number; lng: number};
export type Address = {street: string; provinceCode: string; wardCode: string; point?: Point};
export type Destination = {method: 'DELIVERY'; street: string; provinceCode: string; wardCode: string; latitude: number; longitude: number};

function normalize(name: string) {
  return name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replaceAll('đ','d')
    .replace(/[’']/g,'').trim().replace(/^(thanh pho|tp\.?|tinh|phuong|xa|dac khu)\s+/, '')
    .replace(/\s+(province|city|ward|commune)$/, '').replace(/\s+/g,' ');
}
export function matchUnit(name: string, list: AddressUnit[]) {
  const matches = list.filter(unit => normalize(unit.name) === normalize(name));
  return matches.length === 1 ? matches[0].code : '';
}
export function destination(a: Address): Destination | undefined {
  if (a.point && a.street.trim() && a.provinceCode && a.wardCode) return {
    method:'DELIVERY', street:a.street.trim(), provinceCode:a.provinceCode,
    wardCode:a.wardCode, latitude:a.point.lat, longitude:a.point.lng,
  };
}
