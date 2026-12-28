import { visibleExpiryWarnings } from '../f06.expiry.presentation';
import type { ReactNode } from 'react';
import { AlertTriangle, ChartColumn, ChevronDown } from 'lucide-react';
import { formatDate } from '../../../utils/dateTime';
import { miningDate } from '../../f05/f05.display';
import type { Decimal, EligibilityEvidence, RecProductPriority, RecView } from '../f06.types';
import { productNames, recommendationWarning, timesText } from '../f06.presentation';
import { detailExpiryScore, detailExpiryScoreChanged, detailPercentage } from '../f06.details.presentation';
import { RecommendationBadge, recommendationLabel as label, recommendationNumber } from './F06ReadShared';

export function AvailabilityWarnings({check,names,heading}:{check:EligibilityEvidence;names:Record<number,string>;heading?:string}){
  const productMessages=new Set(check.products.flatMap(product=>product.warnings.flatMap(message=>[message,`Product ${product.productId}: ${message}`])));
  const messages=[...new Set(visibleExpiryWarnings(check.warnings))].filter(message=>!productMessages.has(message));
  return messages.length>0?<>{heading&&<p className="mt-2 text-xs font-semibold text-amber-900">{heading}</p>}<ul className="mt-2 space-y-1 text-xs text-amber-900">{messages.map(message=><li key={message}>{recommendationWarning(message,names)}</li>)}</ul></>:null;
}
function GenerationValue({saved,changed,checkedAt,sameDisplay,alignRight=false,stockChanged=false}:{saved:ReactNode;changed?:ReactNode;checkedAt:string;sameDisplay?:boolean;alignRight?:boolean;stockChanged?:boolean}){
 return <>
  <div className={'flex flex-wrap items-center gap-x-1.5 gap-y-1 break-words '+(alignRight?'justify-end':'')}>
   <span className={'min-w-0 '+(changed!==undefined?'text-[#6D7974]':'')} data-saved-value>{saved}</span>
   {changed!==undefined&&<><span aria-hidden="true" className="text-xs text-[#6D7974]">→</span><span className="sr-only"> changed to </span><span className="min-w-0" data-current-value>{changed}</span></>}
   {stockChanged&&<span className="ml-auto rounded-full bg-[#F4DFCF] px-2 py-0.5 text-xs font-medium text-[#984018]">Stock changed</span>}
  </div>
  {changed!==undefined&&<p className="mt-0.5 break-words text-xs font-normal text-[#6D7974]">{sameDisplay&&'Change below display precision. '}Checked <time dateTime={checkedAt}>{miningDate(checkedAt)}</time></p>}
 </>;
}
/** The priority that applies to a product. Evidence without a source was saved before the stock priority existed. */
function productPriority(product:EligibilityEvidence['products'][number]|undefined):{metric:'Stock Priority'|'Expiry Priority Score';value:Decimal|null}|null{
 if(!product)return null;
 return 'prioritySource' in product&&product.prioritySource==='STOCK'
  ?{metric:'Stock Priority',value:product.priorityValue??null}
  :{metric:'Expiry Priority Score',value:product.expiryPriorityScore};
}
/** The season that raised the product in the frozen snapshot. */
function frozenSeason(product:RecProductPriority|undefined):string{
 if(!product||product.seasonWeight===null)return 'Not available';
 return Number(String(product.seasonWeight))===0?'None':`${product.seasonName??'Name not available'} (${detailExpiryScore(product.seasonWeight)})`;
}
/** Technical values of the frozen baskets. Nothing here is calculated in the browser. */
function BasketInformation({item,names}:{item:RecView;names:Record<number,string>}){
 const metrics=item.analysis?.metrics;
 if(!metrics)return <p className="rounded-xl bg-[#FAF8F5] p-3 text-xs text-[#6D7974]">Lift, lowest pair lift and bond: Not available.</p>;
 const pair=metrics.lowestPairLift;
 const fields:[string,string,string][]=[
  ...(item.type==='CROSS_SELL'?[['Lift',metrics.lift===null?'Not available':timesText(metrics.lift),'Main product and the others. 1 is chance; more means more often'] as [string,string,string]]:[]),
  ['Lowest pair lift',pair?timesText(pair.lift):'Not applicable',pair?`${productNames([pair.productA,pair.productB],names)}, compared with chance`:'One product has no pair'],
  ['Bond',detailPercentage(metrics.bond).display,`Of ${recommendationNumber(metrics.anySupportCount)} baskets with at least one of the products. For information only`],
 ];
 return <dl className="grid auto-rows-fr grid-cols-2 gap-2">{fields.map(([title,value,caption])=><div key={title} className="flex min-w-0 flex-col rounded-xl bg-[#EFF5F1] p-3">
  <dt className="text-xs text-[#586C60]">{title}</dt><dd className="mt-1 break-words text-lg font-semibold text-[#243B30]">{value}</dd><dd className="mt-auto break-words pt-2 text-xs leading-5 text-[#586C60]">{caption}</dd>
 </div>)}</dl>;
}
function ProductInformationAtGeneration({item,names}:{item:RecView;names:Record<number,string>}){
 const generation = item.generationEligibility;
 const current = item.currentEligibility;
 const atGeneration = new Map(generation.products.map(product => [product.productId, product]));
 const currentCheck = new Map(current.products.map(product => [product.productId, product]));
 const stock=(quantity:number|undefined)=>quantity===undefined?'Unavailable':recommendationNumber(quantity)+(quantity===1?' unit':' units');
 const currentCheckedAt=item.currentEligibility.checkedAt;
 return <section aria-label="Product information at generation" className="space-y-3">
  <h4 className="text-base font-semibold text-[#243B30]">Product information at generation</h4>
  <p className="text-sm text-[#6D7974]">Recorded on <time dateTime={item.generationEligibility.checkedAt}>{miningDate(item.generationEligibility.checkedAt)}</time></p>
  {item.productIds.map(id=>{
   const name=names[id]||'Product name unavailable';
   const before=atGeneration.get(id),after=currentCheck.get(id);
   const saved=productPriority(before),current=productPriority(after);
   const comparable=saved!==null&&current!==null&&saved.metric===current.metric;
   const beforeScore=detailExpiryScore(saved?.value),afterScore=detailExpiryScore(current?.value);
   const scoreChanged=comparable&&detailExpiryScoreChanged(saved.value,current.value);
   const stockChanged=before!==undefined&&after!==undefined&&before.sellableQuantity!==after.sellableQuantity;
   const rows = [
    { metric: (saved ?? current)?.metric ?? 'Expiry Priority Score', saved: beforeScore, changed: scoreChanged ? afterScore : undefined,
      sameDisplay: scoreChanged && beforeScore === afterScore },
    // The product now uses the other priority, or the recommendation is older than the stock priority.
    ...(saved && current && !comparable && current.metric === 'Stock Priority' ? [{ metric: current.metric, saved: 'Not recorded', changed: afterScore }] : []),
    { metric: 'Season', saved: frozenSeason(item.analysis?.products?.find(product => product.productId === id)) },
    { metric: 'Sellable stock', saved: stock(before?.sellableQuantity), changed: stockChanged ? stock(after.sellableQuantity) : undefined },
   ];
   const availabilityChanged=before&&after&&before.status!==after.status;
   return <div key={id} data-product-at-generation={id} className="min-w-0 rounded-2xl bg-[#F2F4F1] p-3.5">
    <header className="flex items-start justify-between gap-2">
     <h5 className="min-w-0 break-words text-base font-semibold text-[#243B30]">{name}</h5>
     <div data-generation-metric="Availability" className="max-w-3/5 min-w-0 text-right text-xs text-[#243B30] [&_[data-status]]:max-w-full [&_[data-status]]:whitespace-normal [&_[data-status]]:px-1.5 [&_[data-status]]:py-0.5 [&_[data-status]]:[overflow-wrap:anywhere]">
      <span className="sr-only">Availability at generation</span>
      <GenerationValue saved={before?<RecommendationBadge status={before.status}/>:'Unavailable'} changed={availabilityChanged?<RecommendationBadge status={after.status}/>:undefined} checkedAt={currentCheckedAt} alignRight/>
     </div>
    </header>
    <dl className="mt-3 grid grid-cols-2 gap-3 tabular-nums">
     {rows.map(({ metric, saved, changed, sameDisplay })=><div key={metric} data-generation-metric={metric} className="min-w-0">
      <dt className="break-words text-sm text-[#586C60]">{metric}</dt>
      <dd className="mt-2 min-w-0 text-base font-semibold text-[#243B30] sm:text-lg">
       <GenerationValue saved={saved} changed={changed} sameDisplay={sameDisplay} checkedAt={currentCheckedAt} stockChanged={metric==='Sellable stock'&&stockChanged}/>
      </dd>
     </div>)}
    </dl>
    {[{ heading: 'At generation', product: before }, { heading: 'Current check', product: after }].map(({ heading, product }) => {
     if(!product)return null;
     const warnings=[...new Set(visibleExpiryWarnings(product.warnings))].map(message=>recommendationWarning(message,names));
     if(product.expiryStatus==='MISSING_METADATA'&&!warnings.length)warnings.push('Required expiry information needs checking.');
     if(product.productStatus!=='ACTIVE')warnings.unshift(label(product.productStatus)+' product');
     return warnings.length>0&&<ul key={heading} className="mt-2 space-y-1 text-xs text-amber-900">
      {warnings.map((warning,indexOfWarning)=><li key={indexOfWarning}><span className="font-semibold">{heading}: </span>{warning}</li>)}
     </ul>;
    })}
   </div>;
  })}
  <AvailabilityWarnings check={generation} names={names} heading="At generation stock warnings"/>
  <AvailabilityWarnings check={current} names={names} heading="Current check stock warnings"/>
 </section>;
}
export function F06AnalysisInformation({item,names}:{item:RecView;names:Record<number,string>}){
 const metrics=[
  ['Historical utility',recommendationNumber(item.utility)],
  ['Analysis date',item.sources[0]?formatDate(item.sources[0].analysisDate):'Not recorded'],
 ];
 return <details data-recommendation-analysis className="group/analysis border-t border-[#E7E2D8] pt-3">
  <summary className="flex cursor-pointer list-none items-center gap-2 rounded-lg py-1 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-[#356B54] [&::-webkit-details-marker]:hidden">
   <ChartColumn aria-hidden="true" className="h-4 w-4 shrink-0 text-[#6D7974]"/>
   <span className="flex-1">Analysis information</span>
   <ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0 text-[#6D7974] transition-transform group-open/analysis:rotate-180"/>
  </summary>
  <div className="mt-3 space-y-3">
   <dl className="grid auto-rows-fr grid-cols-2 gap-2">{metrics.map(([title,value])=><div key={title} className="min-w-0 rounded-xl bg-[#EFF5F1] p-3">
    <dt className="text-xs text-[#586C60]">{title}</dt><dd className="mt-1 break-words text-lg font-semibold text-[#243B30]">{value}</dd>
   </div>)}</dl>
   <p className="text-xs text-[#6D7974]">Utility score is not revenue or profit.</p>
   <BasketInformation item={item} names={names}/>
   {item.seasonEnded&&<section aria-label="Ended seasons" className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 text-xs text-amber-900">
    <AlertTriangle aria-hidden="true" className="h-4 w-4 shrink-0"/>
    {item.endedSeasons?.length>0?<ul className="min-w-0 space-y-1">
     {item.endedSeasons.map(season=><li key={season.seasonId} className="flex flex-wrap gap-x-2 break-words">
      <span className="min-w-0 font-medium">{season.name}</span><time dateTime={season.endDate} className="tabular-nums">{formatDate(season.endDate)}</time>
     </li>)}
    </ul>:<p>Season has ended. Details unavailable.</p>}
   </section>}
   <ProductInformationAtGeneration item={item} names={names}/>
  </div>
 </details>;
}
