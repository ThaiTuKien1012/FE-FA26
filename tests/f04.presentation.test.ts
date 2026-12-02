import assert from 'node:assert/strict';
import {test} from 'node:test';
import {F04ApiError} from '../src/features/f04/f04.api';
import {f04Message,f04ReadError,transactionAnalysisDescription} from '../src/features/f04/f04.presentation';
import type {TransactionView} from '../src/features/f04/f04.types';

const sale:TransactionView={transactionId:1,sourceSystem:'CSV_UPLOAD',sourceOrderId:'ORDER-1',occurredAt:'2026-11-12T02:00:00Z',status:'COMPLETED',f03Eligible:false,totalAmount:8,items:[]};
test('import validation JSON retains actionable messages and business warnings without raw data',()=>{
  assert.equal(f04Message('[{"field":"sku","message":"Unknown product"}]'),'SKU: Unknown product');
  assert.equal(f04Message('[{"field":"unit_price","message":"Must be positive"}]'),'Unit price: Must be positive');
  assert.equal(f04Message('[{"field":"sku","message":"PRODUCT_DELETED: SKU belongs to a deleted product"}]'),'SKU: SKU belongs to a deleted product');
  assert.equal(f04Message('HTTP 400 · Unknown product'),'Unknown product');
});
for(const raw of ['{"trace":"private"}','Validation failed: {"debug":1}','[invalid','SQLException: internal table','NullPointerException at secret.java:1','UNKNOWN_PRODUCT_CODE','<html>server error</html>'])test('F04 hides diagnostic details: '+raw,()=>{
  assert.equal(f04Message(raw),'These details could not be read. Refresh or contact your administrator.');
});
for(const status of [null,200,400,401,403,404,409,429,500,503])test('F04 read errors are actionable without status/debug output: '+status,()=>{
  const message=f04ReadError(new F04ApiError(status,'SQLException internal debug JSON'),'Transaction');
  assert.doesNotMatch(message,/HTTP|SQLException|debug|JSON/);assert.match(message,/connection|sign in|account|store|wait|Try again|Refresh/i);
});
test('analysis explanation follows the server flag rather than inferring eligibility from import or prices',()=>{
  const before=JSON.stringify(sale);
  assert.match(transactionAnalysisDescription(sale),/No specific reason is available/);
  for(const [status,reason] of [['CANCELLED','Cancelled'],['REFUNDED','Refunded'],['PARTIAL_REFUND','Partially refunded']] as const){
    assert.match(transactionAnalysisDescription({...sale,status}),new RegExp(reason+' sales cannot'));
  }
  const belowCost={...sale,items:[{transactionItemId:1,productId:31,sku:'SKU-31',productName:'Milk',quantity:1,unitPrice:8,unitCost:10}]};
  assert.match(transactionAnalysisDescription(belowCost),/selling price below their unit cost/);
  assert.equal(transactionAnalysisDescription({...belowCost,f03Eligible:true}),'This sale can be included in product analysis.');
  assert.equal(JSON.stringify(sale),before);
});
