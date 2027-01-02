import {useEffect, useState} from 'react';

export type AddressUnit = { code: string; name: string };
const empty: AddressUnit[] = [];

function useUnits(path: string) {
  const [data, setData] = useState<{path: string; units: AddressUnit[]; failed: boolean}>();
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    const {signal} = controller;
    void fetch(path, {signal, credentials: 'omit'}).then(async response => {
      if (!response.ok) throw new Error();
      const units: AddressUnit[] = await response.json();
      if (!signal.aborted) setData({path, units, failed: false});
    }).catch(() => {
      if (!signal.aborted) setData({path, units: empty, failed: true});
    });
    return () => controller.abort();
  }, [path]);
  return data?.path === path ? data : {units: empty, failed: false};
}

export function useAddressDirectory(province: string) {
  const provinces = useUnits('/api/public/provinces');
  const wards = useUnits(province ? '/api/public/provinces/' + encodeURIComponent(province) + '/wards' : '');
  return {provinces: provinces.units, wards: wards.units, failed: provinces.failed || wards.failed};
}
