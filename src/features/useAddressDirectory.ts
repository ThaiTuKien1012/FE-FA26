import {useEffect, useState} from 'react';

export type AddressUnit = { code: string; name: string };
const empty: AddressUnit[] = [];

function useUnits(path: string, attempt: number) {
  const [data, setData] = useState<{path: string; units: AddressUnit[]; failed: boolean}>();
  const loaded = data?.path === path && !data.failed;
  useEffect(() => {
    if (!path || loaded) return;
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
  }, [path, attempt, loaded]);
  return data?.path === path ? data : {units: empty, failed: false};
}

export function useAddressDirectory(province: string) {
  const [attempt, setAttempt] = useState(0);
  const provinces = useUnits('/api/public/provinces', attempt);
  const wards = useUnits(province ? '/api/public/provinces/' + encodeURIComponent(province) + '/wards' : '', attempt);
  return {provinces: provinces.units, wards: wards.units, failed: provinces.failed || wards.failed,
    retry: () => setAttempt(attempt + 1)};
}
