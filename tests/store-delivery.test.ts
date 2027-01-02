import {test} from 'node:test';
import assert from 'node:assert/strict';
import {deliveryInput} from '../src/features/storeManagement/storeDelivery';

test('store delivery requires a complete location, including a zero coordinate', () => {
  const original = { enabled: true, provinceCode: '01', wardCode: '00004', street: ' Demo ', latitude: '0', longitude: '105' };
  assert.deepEqual(deliveryInput(original), {...original, street: 'Demo', latitude: 0, longitude: 105});
  for (const change of [{latitude:''},{longitude:'181'},{street:' '},{wardCode:''},{latitude:'91'}])
    assert.equal(deliveryInput({...original,...change}), null);
  assert.equal(deliveryInput({...original,enabled:false,latitude:'',longitude:''})?.enabled,false);
});

test('store delivery waits for the address of a new pin and never sends that state', () => {
  const draft = { enabled: true, provinceCode: '01', wardCode: '00004', street: 'Demo', latitude: '21', longitude: '105' };
  assert.equal(deliveryInput({...draft, resolving: true}), null);
  assert.deepEqual(Object.keys(deliveryInput({...draft, resolving: false})!).sort(), Object.keys(draft).sort());
});
