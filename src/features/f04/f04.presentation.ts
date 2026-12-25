import { F04ApiError } from './f04.api';
import type { TransactionLine, TransactionView } from './f04.types';

const unreadable='These details could not be read. Refresh or contact your administrator.';
/** F04-only presentation, identical for both Store roles. Never render service diagnostics. */
export function f04Message(message:string|null|undefined,depth=0):string {
  if(!message)return 'No additional details provided.';
  if(depth>4)return unreadable;
  if(/^\s*[\[{]/.test(message)){
    try{
      const value:unknown=JSON.parse(message),entries=Array.isArray(value)?value:[value];
      const messages=entries.flatMap(entry=>{
        if(!entry||typeof entry!=='object')return [];
        const row=entry as Record<string,unknown>,text=typeof row.message==='string'?row.message:typeof row.error==='string'?row.error:null;
        return text?[f04Message((typeof row.field==='string'?row.field+': ':'')+f04Message(text,depth+1),depth+1)]:[];
      });
      return messages.length?messages.join('\n'):unreadable;
    }catch{return unreadable;}
  }
  message=message.replace(/^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+:\s*/,'');
  if(/exception|\bSQL\b|\bJDBC\b|JdbcTemplate|Hibernate|stack trace|\bat [\w.$]+\(|<\/?[a-z][^>]*>|\bJSON\b/i.test(message)||/[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+/.test(message)||/[{\[]\s*["{\[]/.test(message))return unreadable;
  const text=message.replace(/\(?\bHTTP\s+\d{3}\)?\s*[:·-]?\s*/gi,'').trim()
    .replace(/\bf03Eligible\b/g,'Product analysis').replace(/\b(?:source_order_id|sourceOrderId)\b/g,'Order ID').replace(/\b(?:occurred_at|occurredAt)\b/g,'Sale date and time')
    .replace(/\b(?:unit_price|unitPrice)\b/g,'Unit price').replace(/\b(?:unit_cost|unitCost)\b/g,'Unit cost').replace(/^sku:/,'SKU:').replace(/\bbackend\b/gi,'system').replace(/\bapproved F04 template\b/g,'approved template');
  return text||'The request could not be completed. Refresh and try again.';
}

export function f04ReadError(error:unknown,resource:'Import batch'|'Transaction'):string {
  if(error instanceof F04ApiError){
    if(error.status===null)return 'Connection error. Check your connection and try again.';
    if(error.status===401)return 'Your session has expired or is missing. Please sign in again.';
    if(error.status===403)return 'Access denied. Use a Store Admin or Merchandiser account assigned to this store.';
    if(error.status===404)return resource+' not found. It may no longer be available to your store.';
    if(error.status===429)return 'Please wait a moment before trying again.';
    if(error.status>=500)return 'The service is temporarily unavailable. Try again later.';
  }
  return 'The information could not be loaded. Refresh or contact your administrator.';
}

export function hasBelowCostPrice(item:TransactionLine):boolean {
  return Number.isFinite(item.unitPrice)&&Number.isFinite(item.unitCost)&&item.unitPrice<item.unitCost;
}
/** Explain the server flag using available evidence; never recompute it. */
export function transactionAnalysisDescription(transaction:TransactionView):string {
  if(transaction.f03Eligible)return 'This sale can be included in product analysis.';
  switch(transaction.status){
    case 'CANCELLED':return 'Cancelled sales cannot be included in product analysis.';
    case 'REFUNDED':return 'Refunded sales cannot be included in product analysis.';
    case 'PARTIAL_REFUND':return 'Partially refunded sales cannot be included in product analysis.';
    case 'COMPLETED':if(transaction.items?.some(hasBelowCostPrice))return 'One or more products have a selling price below their unit cost.';
  }
  return 'This sale cannot currently be included in product analysis. No specific reason is available in this record.';
}
