import {test} from 'node:test';
import assert from 'node:assert/strict';
import {addressOf, destination, kilometres, matchUnit, oneWard} from '../src/features/customer/delivery';

const provinces = [{code:'01', name:'Thành phố Hà Nội'}, {code:'79', name:'Thành phố Hồ Chí Minh'}];
const part = (longText: string, ...types: string[]) => ({longText, types});

test('only a unique local administrative unit may be inferred', () => {
  const wards = [{code:'00004', name:'Phường Ba Đình'}];
  assert.equal(matchUnit('Xa Ba Dinh',wards),'00004');
  assert.equal(matchUnit('Ba Đình',[...wards,{code:'00005',name:'Xã Ba Đình'}]),'');
  assert.equal(matchUnit('Old district',wards),'');
});

test('an address takes its street from the nearest result and never from a plus code', () => {
  const found = addressOf([
    {types: ['plus_code'], parts: [part('7P8X+2V','plus_code'), part('Hà Nội','administrative_area_level_1')]},
    {types: ['street_address'], parts: [part('12','street_number'), part('Phố Mẫu','route'), part('Phường Cống Vị','sublocality_level_1'), part('Hà Nội','administrative_area_level_1')]},
    {types: ['administrative_area_level_3'], parts: [part('Phường Ba Đình','administrative_area_level_3'), part('Hà Nội','administrative_area_level_1')]},
  ], provinces);
  assert.deepEqual(found, {street: '12 Phố Mẫu', provinceCode: '01', wards: ['Phường Cống Vị','Phường Ba Đình']});
  assert.equal(addressOf([{types: [], parts: [part('Unnamed Road','route'), part('Hà Nội','administrative_area_level_1')]}], provinces).street, '');
  assert.deepEqual(addressOf([], provinces), {street: '', provinceCode: '', wards: []});
});

test('an old district is not read as a new ward of the same name', () => {
  const at = (name: string) => addressOf([{types: [], parts: [part(name,'administrative_area_level_2')]}], provinces).wards;
  assert.deepEqual(at('Ba Đình'), []);
  assert.deepEqual(at('Quận Ba Đình'), []);
  assert.deepEqual(at('Phường Ba Đình'), ['Phường Ba Đình']);
});

test('the ward is filled only when all names lead to one ward', () => {
  const wards = [{code:'00004', name:'Phường Ba Đình'}, {code:'00008', name:'Phường Ngọc Hà'}];
  assert.equal(oneWard(['Phường Cống Vị','Ba Dinh ward'], wards), '00004');
  assert.equal(oneWard(['Ba Đình','Phường Ba Đình'], wards), '00004');
  assert.equal(oneWard(['Ba Đình','Ngọc Hà'], wards), '');
  assert.equal(oneWard([], wards), '');
});

test('a distance shows one decimal in the language of the page', () => {
  assert.equal(kilometres(6.137, 'vi'), '6,2 km');
  assert.equal(kilometres(6.137, 'en'), '6.2 km');
  assert.equal(kilometres(5, 'en'), '5.0 km');
  assert.equal(kilometres(5.04, 'vi'), '5,1 km');
  assert.equal(kilometres(6.1, 'en'), '6.1 km');
  assert.equal(kilometres(1137.42, 'vi'), '1.137,5 km');
  assert.equal(kilometres(null, 'en'), '—');
});

test('an address that is still being looked up cannot be priced', () => {
  const address = {street: '12 Demo', provinceCode: '01', wardCode: '00004', point: {lat: 21, lng: 105}};
  assert.equal(destination({...address, resolving: true}), undefined);
  assert.deepEqual(destination(address), {method: 'DELIVERY', street: '12 Demo', provinceCode: '01', wardCode: '00004', latitude: 21, longitude: 105});
});

test('an old district prevents automatic ward selection and preserves both names', async () => {
  const {legacyDistrict} = await import('../src/features/customer/delivery');
  const old = [{types: [], parts: [part('Phường An Phú','administrative_area_level_3'), part('Quận 2','administrative_area_level_2')]}];
  assert.deepEqual(legacyDistrict(old), {place: 'Phường An Phú, Quận 2'});
  assert.equal(legacyDistrict([{types: [], parts: [part('Phường An Phú','administrative_area_level_3')]}]), undefined);
  assert.deepEqual(legacyDistrict([{types: [], parts: [part('Quận 2','administrative_area_level_2')]}, {types: [], parts: [part('Phường An Phú','administrative_area_level_3')]}]), {place: 'Phường An Phú, Quận 2'});
});

test('the old address message shows only the parts that Google gave', async () => {
  const {legacyDistrict} = await import('../src/features/customer/delivery');
  const {translators} = await import('../src/i18n/translate');
  const said = (language: 'en' | 'vi', ...parts: ReturnType<typeof part>[]) =>
    translators[language].of({key: 'delivery.oldWard', params: legacyDistrict([{types: [], parts}])!});
  const district = part('Quận 2','administrative_area_level_2'), ward = part('Phường An Phú','administrative_area_level_3');
  assert.equal(said('en',district), 'Google gave an old address: Quận 2. Please choose the new ward or commune.');
  assert.equal(said('vi',district), 'Google ghi địa chỉ cũ: Quận 2. Vui lòng chọn phường, xã mới.');
  assert.equal(said('en',ward,district), 'Google gave an old address: Phường An Phú, Quận 2. Please choose the new ward or commune.');
  assert.equal(said('vi',ward,district), 'Google ghi địa chỉ cũ: Phường An Phú, Quận 2. Vui lòng chọn phường, xã mới.');
});
