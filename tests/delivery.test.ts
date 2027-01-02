import {test} from 'node:test';
import assert from 'node:assert/strict';
import {matchUnit} from '../src/features/customer/delivery';
test('only a unique local administrative unit may be inferred', () => {
  const wards = [{code:'00004', name:'Phường Ba Đình'}];
  assert.equal(matchUnit('Xa Ba Dinh',wards),'00004');
  assert.equal(matchUnit('Ba Đình',[...wards,{code:'00005',name:'Xã Ba Đình'}]),'');
  assert.equal(matchUnit('Old district',wards),'');
});
