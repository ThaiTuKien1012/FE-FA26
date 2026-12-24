import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createElement as h} from 'react';
import {renderToStaticMarkup as render} from 'react-dom/server';
import {F06RecommendationDetailContent,F06RecommendationDetails} from '../src/features/f06/components/F06RecommendationDetails';
import {RecommendationBrowser} from '../src/features/f06/f06.browse';
import {ExactRecommendationNumber} from '../src/features/f06/f06.numbers';
import {recommendation,eligibility} from './f06.fixtures';
for(const type of ['BUNDLE','CROSS_SELL','FBT','BANNER'] as const)for(const status of ['PENDING_REVIEW','APPROVED','REJECTED'] as const)test(type+' '+status+' compact decision details',()=>{
 const item=recommendation({type,anchorProductId:type==='CROSS_SELL'?31:null,reviewStatus:status,reviewReason:'Private historical reason',seasonEnded:true,endedSeasons:[{seasonId:4,name:'Historical season fixture',endDate:'2026-10-31'}],currentEligibility:eligibility(status==='REJECTED'?'INELIGIBLE':'ELIGIBLE')});const before=JSON.stringify(item),html=render(h(F06RecommendationDetailContent,{item,names:{31:'Milk',32:'Bread'}}));
 for(const text of ['Recommended products','Sellable stock:','Milk','Bread','Why this recommendation?','2 transactions','33.33%','Analysis information','Product information at generation'])assert.ok(html.includes(text),text);
 assert.doesNotMatch(html,/Season information|Active season|Review History|Your Decision|Private historical reason|data-recommendation-rationale|Recorded purchase frequency/);assert.equal((html.match(/<details/g)||[]).length,1);assert.doesNotMatch(html,/<details[^>]* open/);assert.equal(JSON.stringify(item),before);
 if(type==='CROSS_SELL'){assert.ok(html.includes('Starting product'));assert.ok(html.includes('Suggested additions'));assert.ok(html.includes('Add-on purchase rate'));}
});
test('single product and missing evidence do not imply group purchases or zero',()=>{const item=recommendation({productIds:[31],type:'BANNER',evidence:{status:'EVIDENCE_UNAVAILABLE',totalTransactions:0,supportCount:null,supportRatio:null,anchorSupportCount:null,confidence:null}});const html=render(h(F06RecommendationDetailContent,{item}));assert.ok(html.includes('Times purchased'));assert.doesNotMatch(html,/Bought together|0 \/ 0|>0%/);assert.ok(html.includes('Unavailable'));});
test('Details uses 800px shell and fixed 132px action sizing',()=>{const workflow=new RecommendationBrowser(),state={...workflow.getSnapshot(),role:'Merchandiser' as const,detail:recommendation(),detailId:62};const html=render(h(F06RecommendationDetails,{state,workflow}));assert.ok(html.includes('max-w-[800px]'));assert.ok(html.includes('w-[132px]'));assert.ok(html.includes('overflow-y-auto'));assert.doesNotMatch(html,/Your Decision|Reason for/);});

test('metric captions use real counts, equal columns and directional evidence',()=>{
 const item=recommendation({type:'CROSS_SELL',anchorProductId:31,evidence:{status:'AVAILABLE',totalTransactions:1044,supportCount:10,supportRatio:0.009579,anchorSupportCount:14,confidence:0.714286}});const html=render(h(F06RecommendationDetailContent,{item}));
 for(const text of ['10 transactions','Out of 1,044 analyzed','0.96%','Of all analyzed transactions','71.43%','10 of 14 purchases included add-ons','sm:grid-cols-3','auto-rows-fr'])assert.ok(html.includes(text),text);
 const banner=render(h(F06RecommendationDetailContent,{item:{...item,type:'BANNER',productIds:[31],anchorProductId:null}}));assert.ok(banner.includes('Times purchased'));assert.ok(banner.includes('grid-cols-2'));assert.ok(!banner.includes('Add-on purchase rate'));
});

test('analysis accordion stays collapsed and keeps stock warnings and check times',()=>{
 const item=recommendation(),before=JSON.stringify(item),html=render(h(F06RecommendationDetailContent,{item,names:{31:'Milk',32:'Bread'}}));const analysis=html.slice(html.indexOf('<details'));
 for(const text of ['lucide-chart-column','lucide-chevron-down','Historical utility','Analysis date','Product information at generation','Utility score is not revenue or profit.','bg-[#F2F4F1]','grid-cols-2'])assert.ok(analysis.includes(text),text);
 assert.doesNotMatch(analysis,/<details[^>]* open|data-current-value|Stock changed|<table/);assert.equal((analysis.match(/data-status="ELIGIBLE"/g)||[]).length,2);
 assert.equal((analysis.match(/<header[^>]*>[\s\S]*?data-generation-metric="Availability"[\s\S]*?<\/header>/g)||[]).length,2);
 assert.equal((analysis.match(/<time /g)||[]).length,1);assert.equal(JSON.stringify(item),before);
 const changed={...item,generationEligibility:{...eligibility(),products:eligibility().products.map((p,i)=>i===0?{...p,status:'INELIGIBLE' as const,warnings:['Historical stock warning']}:p)}};const alternate=render(h(F06RecommendationDetailContent,{item:changed})).split('<details')[1];assert.ok(alternate.includes('data-status="INELIGIBLE"'));assert.ok(alternate.includes('Historical stock warning'));
});

test('comparison pairs by product ID across reordered and missing entries, preserving zero and precision',()=>{
 const source=eligibility();
 const withScores=(first:number|null,second:number|null)=>({...source,products:[
  {...source.products[0],productId:31,expiryPriorityScore:first},
  {...source.products[0],productId:32,expiryPriorityScore:second}
 ]});
 const generation=withScores(0.123456,0),current=withScores(0.375,null);
 const item=recommendation({generationEligibility:{...generation,products:generation.products.reverse()},currentEligibility:{...current,
  checkedAt:'2026-11-09T09:00:00Z',products:[{...current.products[0],sellableQuantity:0,status:'INELIGIBLE',warnings:['NO_SELLABLE_BATCH']}]},
  });
 const html=render(h(F06RecommendationDetailContent,{item,names:{31:'Milk',32:'Bread'}}));
 const analysis=html.slice(html.indexOf('<details'));
 for(const text of ['Expiry Priority Score','Sellable stock','Availability','09/11/2026','No sellable stock is currently available.'])assert.ok(analysis.includes(text),text);
 const [milk,bread]=[31,32].map(id=>analysis.split('data-product-at-generation="'+id+'"')[1].split('</dl>')[0]);
 assert.match(milk,/data-saved-value="true">0\.1235[\s\S]*?data-current-value="true">0\.375/);
 assert.match(milk,/data-saved-value="true">10 units[\s\S]*?data-current-value="true">0 units/);
 assert.match(milk,/Stock changed/);
 assert.match(milk,/data-status="ELIGIBLE"[\s\S]*data-status="INELIGIBLE"/);
 assert.match(milk,/<header[^>]*>[\s\S]*?data-status="INELIGIBLE"[\s\S]*?<time [^>]*>[\s\S]*?<\/header>/);
 assert.equal((milk.match(/<time /g)||[]).length,3);
 assert.match(bread,/data-saved-value="true">0<\/span>/);
 assert.match(bread,/data-saved-value="true">10 units<\/span>/);
 assert.doesNotMatch(bread,/data-current-value|Stock changed|<time/);
 assert.equal(item.generationEligibility.products[1].expiryPriorityScore,0.123456);
});

test('score changes use exact numeric equality even when values round to the same display',()=>{
 const source=eligibility();
 const scores=(values:string[])=>({...source,products:source.products.map((product,index)=>({...product,expiryPriorityScore:ExactRecommendationNumber.fromJson(values[index])}))});
 const item=recommendation({generationEligibility:scores(['0.123450000000000001','0.12500']),currentEligibility:scores(['0.123450000000000002','1.25e-1'])});
 const html=render(h(F06RecommendationDetailContent,{item}));
 assert.equal((html.match(/data-current-value=/g)||[]).length,1);
 assert.match(html,/data-saved-value="true">0\.1235[\s\S]*?data-current-value="true">0\.1235/);
 assert.match(html,/Change below display precision/);
 assert.doesNotMatch(html,/Stock changed/);
});

test('analysis lists bounded season warnings and omits diagnostic explanations',()=>{
 const show=(overrides:Parameters<typeof recommendation>[0])=>render(h(F06RecommendationDetailContent,{item:recommendation(overrides)}));
 const explanation=['Rule F06 / policy 1','Completed mining run 9, pattern 42, immutable snapshot 7','Historical support=2/6; confidence=null'];
 const source={seasonEnded:true,endedSeasons:[{seasonId:3,name:'Autumn fixture season',endDate:'2026-10-31'},{seasonId:4,name:'Winter fixture season',endDate:'2026-11-30'}],explanation};
 const ended=show(source);
 for(const value of ['Autumn fixture season','31/10/2026','Winter fixture season','30/11/2026','bg-amber-50'])assert.ok(ended.includes(value),value);
 assert.doesNotMatch(ended,/Rule F06|policy 1|pattern 42|snapshot 7|confidence=null|Recommendation explanation/);
 assert.equal(source.explanation.length,3);
 const active=show({seasonEnded:false,endedSeasons:[],explanation:[]});
 assert.doesNotMatch(active,/Autumn fixture season|Ended seasons/);
 const missing=show({seasonEnded:true,endedSeasons:[],explanation:[]});
 assert.ok(missing.includes('Season has ended'));
 assert.doesNotMatch(missing,/Autumn fixture season/);
});
