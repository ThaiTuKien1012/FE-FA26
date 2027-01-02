import {useCallback, useEffect, useRef, useState} from 'react';
import {addressesAt, addressOfPlace, type PlacePrediction} from './maps';
import {addressOf, legacyDistrict, oneWard, type Address, type AddressResult, type Point} from './customer/delivery';
import type {AddressUnit} from './useAddressDirectory';

export type LookupMessage = {key: 'delivery.oldWard'; params: {ward: string; district: string}} | 'delivery.checkWard' | 'delivery.wardHelp' | 'delivery.noAddress' | 'delivery.searchFailed' | 'delivery.denied';

/** Fills in the address of a position for the checkout and the Store profile. Any newer choice or edit makes an older answer void. */
export function useAddressLookup({address, provinces, wards, locked=false, change, say}: {
  address: Address; provinces: AddressUnit[]; wards: AddressUnit[]; locked?: boolean;
  change: (address: Address) => void; say: (message?: LookupMessage) => void;
}) {
  const generation = useRef(0);
  const [wanted, setWanted] = useState<{provinceCode: string; names: string[]; street: string}>();
  const latest = useRef({address, change, provinces, say});
  useEffect(() => {latest.current = {address, change, provinces, say};});

  /** Call it before every edit by hand. */
  const cancel = useCallback(() => {
    generation.current++;
    setWanted(undefined);
    latest.current.say(undefined);
    return generation.current;
  },[]);
  useEffect(() => {
    // A lookup that was running when the form closed has no answer any more.
    const {address, change} = latest.current;
    if (address.resolving) change({...address, resolving: undefined});
    return () => {generation.current++;};
  },[]);

  const fill = useCallback((results: AddressResult[], point: Point) => {
    const {wards: names, ...found} = addressOf(results,latest.current.provinces);
    const legacy = legacyDistrict(results);
    if (legacy) {
      latest.current.change({...found, wardCode: '', point});
      latest.current.say({key: 'delivery.oldWard', params: legacy});
      return;
    }
    latest.current.change({...found, wardCode: '', point});
    if (found.provinceCode) setWanted({provinceCode: found.provinceCode, names, street: found.street});
    else latest.current.say('delivery.wardHelp');
  },[]);

  useEffect(() => {
    if (!wanted || locked || !wards.length || wanted.provinceCode !== address.provinceCode) return;
    const wardCode = oneWard(wanted.names,wards);
    setWanted(undefined);
    say(wardCode && wanted.street ? 'delivery.checkWard' : 'delivery.wardHelp');
    change({...address,wardCode});
  },[address,change,locked,say,wanted,wards]);

  const place = useCallback(async (point: Point) => {
    const current = cancel();
    latest.current.change({...latest.current.address, point, resolving: true});
    try {
      const results = await addressesAt(point);
      if (current === generation.current) fill(results,point);
    } catch {
      if (current !== generation.current) return;
      latest.current.change({...latest.current.address, point, resolving: undefined});
      latest.current.say('delivery.noAddress');
    }
  },[cancel,fill]);

  const choose = useCallback(async (prediction: PlacePrediction) => {
    const current = cancel();
    latest.current.change({...latest.current.address, point: undefined, resolving: undefined});
    try {
      const {point, results} = await addressOfPlace(prediction);
      if (current === generation.current) fill(results,point);
    } catch {
      if (current === generation.current) latest.current.say('delivery.searchFailed');
    }
  },[cancel,fill]);

  const locate = useCallback(() => {
    const current = cancel();
    const fail = () => {if (current === generation.current) latest.current.say('delivery.denied');};
    if (!navigator.geolocation) return fail();
    navigator.geolocation.getCurrentPosition(({coords}) => {
      if (current === generation.current) void place({lat:coords.latitude,lng:coords.longitude});
    },fail,{timeout:10000});
  },[cancel,place]);

  return {cancel, place, choose, locate};
}
