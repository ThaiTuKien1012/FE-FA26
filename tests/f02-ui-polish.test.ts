import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {createElement as h} from 'react';
import {renderToStaticMarkup as render} from 'react-dom/server';
import {acceptsMyStorePhone,myStorePhoneError,storeFieldErrors,storeInput} from '../src/features/storeManagement/storeManagement.presentation';
import {MyStoreProfile,MyStoreContact} from '../src/features/storeManagement/MyStoreProfile';
import {StoreManagementForm} from '../src/features/storeManagement/StoreManagementForm';
import type {SavedStoreImage} from '../src/features/storeManagement/StoreBranding';
import type {StoreView} from '../src/features/storeManagement/storeManagement.api';
import {ProductFields} from '../src/features/store/components/ProductFields';
import {emptyProductForm} from '../src/features/store/f02.forms';

const store:StoreView={storeId:1,name:'Fixture store',slug:'fixture',status:'ACTIVE',address:null,phone:null,iconUrl:null,bannerUrl:null,version:1,createdAt:null,updatedAt:null,deactivatedAt:null};
const image:SavedStoreImage={key:'fixture',src:'',error:'',loading:false,exists:false,revision:0,retry:()=>{},loaded:()=>{},failed:()=>{}};
test('My Store phone rejects the whole invalid edit and requires exactly ten digits or empty on submit',()=>{
 for(const value of ['', '0','012345678','0123456789'])assert.equal(acceptsMyStorePhone(value),true,value);
 for(const value of ['01234567890','abcdefghij','+8491234567','012 345678','１２３４５６７８９０','0123456789\n'])assert.equal(acceptsMyStorePhone(value),false,value);
 for(const value of ['', '0123456789'])assert.equal(myStorePhoneError(value),undefined);
 for(const value of ['012345678','01234567890','letters',' 0123456789 '])assert.equal(myStorePhoneError(value),'Enter a 10-digit phone number.');
});
test('My Store contact form keeps legacy data while System Admin retains the existing contract',()=>{
 const common={store:{...store,phone:'+84 (123).45-6'},busy:false,serverError:'',onSubmit:async()=>true,onCancel:()=>{}};
 const profile=render(h(StoreManagementForm,{...common,identity:false}));
 assert.match(profile,/value="\+84 \(123\).45-6"/);assert.match(profile,/type="tel" inputMode="numeric"/);assert.match(profile,/<textarea[^>]*maxLength="255"/);assert.ok(profile.includes('0/255'));
 const admin=render(h(StoreManagementForm,{...common,identity:true}));assert.doesNotMatch(admin,/<textarea/);assert.match(admin,/maxLength="30"/);
 const fields={name:'Fixture',slug:'fixture',address:' Địa chỉ số 12! ',phone:'+84 (123).45-6'};
 assert.deepEqual(storeFieldErrors(fields,true),{});assert.equal(storeInput(fields).address,'Địa chỉ số 12!');
});
test('My Store profile banner is display only and contact placeholders are explicit without storefront links',()=>{
 const html=render(h(MyStoreProfile,{store,icon:image,banner:image}));
 assert.ok(html.includes('No store banner uploaded'));assert.doesNotMatch(html, /View storefront|ExternalLink|<a\b|storefront\?store=/);assert.doesNotMatch(html,/<button|type="file"|Upload|Replace|Remove/);
 const contact=render(h(MyStoreContact,{store}));assert.equal((contact.match(/Not set/g)||[]).length,2);
 const saved=render(h(MyStoreProfile,{store,icon:image,banner:{...image,src:'/fixture.png',exists:true}}));assert.match(saved,/alt="Store banner"/);assert.match(saved,/object-cover object-center/);
});
test('Product sections follow requested order; expiry cards reflect the persisted boolean',()=>{
 for(const requiresExpiry of [true,false]){
  const html=render(h(ProductFields,{form:{...emptyProductForm,requiresExpiry},categories:[],onChange:()=>{}}));
  const labels=['Product information','Pricing','Inventory settings','Product display'];
  const description=html.indexOf('aria-label="Description"');
  assert.ok(description>html.indexOf('aria-label="Pricing"')&&description<html.indexOf('aria-label="Inventory settings"'));
  assert.equal((html.match(/aria-label="Description"/g)||[]).length,1);
  assert.doesNotMatch(html.slice(html.indexOf('aria-label="Product display"')),/<textarea/);
  assert.deepEqual(labels.map(label=>html.indexOf('aria-label="'+label+'"')),[...labels.map(label=>html.indexOf('aria-label="'+label+'"'))].sort((a,b)=>a-b));
  const radios=html.match(/<input[^>]*type="radio"[^>]*>/g)||[];
  assert.equal(radios.length,2);assert.equal(radios.filter(input=>input.includes('checked=""')).length,1);
  assert.ok(radios.find(input=>input.includes('value="'+requiresExpiry+'"'))?.includes('checked=""'));
  assert.ok(html.includes('Every inventory batch must have an expiry date.'));assert.ok(html.includes('Inventory batches can be saved without an expiry date.'));assert.ok(html.includes('0/2000'));assert.ok(html.includes('VND'));assert.doesNotMatch(html,/type="checkbox"/);
 }
});
test('Details reuses product fields while showing SKU only in the saved overview; Add retains generated SKU',()=>{
 const common={form:emptyProductForm,categories:[],onChange:()=>{}};
 const details=render(h(ProductFields,{...common,details:true}));
 assert.doesNotMatch(details,/aria-label="SKU"|Product ID|Catalog information/);
 assert.ok(details.includes('Product image'));assert.ok(details.includes('maxLength="2000"'));
 assert.ok(details.indexOf('aria-label="Description"')<details.indexOf('aria-label="Inventory settings"'));
 assert.match(render(h(ProductFields,common)),/aria-label="SKU"/);
});
test('Add product keeps the same primary button style as Add batch and Add category',()=>{
  for(const [file,label] of [['ProductInventoryView','Add product'],['StoreBatchesView','Add batch'],['StoreCategoriesView','Add category']]) {
    const source=readFileSync(new URL(`../src/features/store/components/${file}.tsx`,import.meta.url),'utf8');
    assert.match(source,new RegExp(`className="f02-add-button">${label}`,'i'),label);
  }
});
