import assert from './f06.assert';
import {test,type TestContext} from 'node:test';
import {createElement as h} from 'react';
import {renderToStaticMarkup as render} from 'react-dom/server';
import {authService} from '../src/services/authService';
import {f05Api} from '../src/features/f05/f05.api';
import {f06Api,F06ApiError} from '../src/features/f06/f06.api';
import {RecommendationBrowser} from '../src/features/f06/f06.browse';
import {RecommendationGeneration} from '../src/features/f06/f06.generate';
import {REC_TYPES} from '../src/features/f06/f06.validation';
import type {RecListParams,RecPage,RecType} from '../src/features/f06/f06.types';
import {F06GenerationPanel} from '../src/features/f06/components/F06GenerationModal';
import {F06GenerationSummary} from '../src/features/f06/components/F06GenerationResult';
import {F06AnalysisSummary} from '../src/features/f06/components/F06AnalysisSummary';
import {F06RankedSource} from '../src/features/f06/components/F06RankedSource';
import {F06DashboardContent} from '../src/features/f06/components/F06DashboardView';
import {requestFixture,runFixture,user} from './f05.fixtures';
import {generation,policy,recommendation} from './f06.fixtures';

const source={request:requestFixture('FAILED'),run:runFixture('COMPLETED')};
const counts:Record<RecType,number>={BUNDLE:32,CROSS_SELL:0,FBT:4,BANNER:0};
function setup(t:TestContext){
 let actor={...user,role:'Merchandiser' as const,storeId:1},session='generation-fixture',notify=()=>{};
 t.mock.method(authService,'getCurrentUser',()=>actor);t.mock.method(authService,'getToken',()=> 'fixture');t.mock.method(authService,'getSessionId',()=>session);t.mock.method(authService,'subscribe',(fn:()=>void)=>{notify=fn;return()=>{};});
 t.mock.method(globalThis,'fetch',async()=>{throw Error('No live HTTP');});t.mock.method(authService,'request',async()=>new Response(null,{status:404}));
 t.mock.method(f05Api,'getRun',async(id:number)=>({...source.run,runId:id,storeId:actor.storeId}));t.mock.method(f05Api,'getRequest',async()=>({...source.request,storeId:actor.storeId}));t.mock.method(f05Api,'listRequests',async()=>({items:[],page:0,pageSize:20,totalElements:0}));
 t.mock.method(f06Api,'getConfig',async()=>policy);const post=t.mock.method(f06Api,'generate',async()=>generation);
 const read=async(params:RecListParams={}):Promise<RecPage>=>({items:[],page:params.page??0,pageSize:params.pageSize??20,totalElements:params.type?counts[params.type]:36,ordering:'RANKED_WITHIN_SOURCE_RUN'});
 const list=t.mock.method(f06Api,'list',read),browser=new RecommendationBrowser();browser.start(false);t.after(browser.stop);
 return{browser,list,read,post,change:()=>{actor={...actor,storeId:2};session+='changed';notify();}};
}

test('analysis rows keep both years across year boundaries and show actual status without selection decorations',t=>{
 setup(t);const workflow=new RecommendationBrowser(),request={...source.request,snapshot:{...source.request.snapshot,rangeStart:'2025-12-24',rangeEnd:'2026-01-05'}};
 const state={...workflow.getSnapshot(),requests:{items:[request],page:0,pageSize:20,totalElements:1}},html=render(h(F06RankedSource,{state,workflow}));
 assert.ok(html.includes('24/12/2025'));assert.ok(html.includes('05/01/2026'));assert.ok(html.includes('Failed'));assert.ok(html.includes('data-analysis-columns'));assert.equal(html.includes('<svg'),false);assert.equal(html.includes('type="radio"'),false);assert.equal(html.includes('<dialog'),false);assert.ok(html.includes('Select Analysis'));
});

for(const size of [1,2,3,4])test(`${size} selected type(s) submit only those types and existing types stay selectable`,async t=>{
 const f=setup(t),types=[...REC_TYPES].slice(0,size),flow=new RecommendationGeneration();flow.start(source);t.after(flow.stop);
 flow.selectTypes(types);await flow.generate();assert.deepEqual(f.post.mock.calls[0].arguments[0],{miningRunId:42,types});
 flow.selectTypes([]);await flow.generate();assert.equal(f.post.mock.callCount(),1);assert.ok(flow.getSnapshot().generationError.includes('Select at least one'));
});

test('main summary and generation action retain actual request/run identity and separate read-only roles',t=>{
 setup(t);const flow=new RecommendationBrowser(),state={...flow.getSnapshot(),request:source.request,sourceRun:source.run,miningRunId:42,runTotal:36};
 const summary=render(h(F06AnalysisSummary,{...source}));for(const text of ['SELECTED ANALYSIS','Analysis #17','#365E4B','#F1F5F2','Sales period','Product combinations'])assert.ok(summary.includes(text),text);
 const merchant=render(h(F06DashboardContent,{state,workflow:flow,onGenerate:()=>{}}));assert.equal((merchant.match(/>Generate More<\/button>/g)||[]).length,0);assert.equal(merchant.includes('Recommendations from Analysis #17'),false);assert.equal(merchant.includes('>Generate Recommendations</button>'),false);
 const admin=render(h(F06DashboardContent,{state:{...state,role:'Store Admin'},workflow:flow,onGenerate:()=>{}}));assert.equal(admin.includes('>Generate More</button>'),false);
});

test('generation feedback accurately distinguishes new, reused and no-result responses without altering decisions',()=>{
 for(const [created,reused,expected] of [[12,0,'12 new recommendations added'],[0,8,'8 existing recommendations retained'],[0,0,'No recommendations created']] as const){const result={...generation,createdCount:created,reusedCount:reused},before=JSON.stringify(result),html=render(h(F06GenerationSummary,{result}));assert.ok(html.includes(expected));assert.equal(JSON.stringify(result),before);if(created===0)assert.doesNotMatch(html,/>[0-9,]+ new recommendations added</);}
});

test('first generation includes all four types with static checks and no selection toolbar',t=>{
 setup(t);const html=render(h(F06GenerationPanel,{source,onClose:()=>{},onCheckSaved:()=>{},onGenerated:()=>{},onPendingChange:()=>{}}));
 for(const text of ['Generate product suggestions from your selected analysis.','Analysis #17','Product combinations','Sales period','All 4 types included','#1E3A2F','#F0F5F1','#D1E3D5','#E0EBE2','lucide-sparkles'])assert.ok(html.includes(text),text);
 assert.equal((html.match(/data-generation-type=/g)||[]).length,4);assert.equal((html.match(/lucide-circle-check|lucide-check-circle/g)||[]).length,4);assert.doesNotMatch(html,/type="checkbox"|Deselect all|Select all|of 4 types selected|Completed on|Result #|Snapshot #/);
});

test('generation notice is inside Library before tabs and never renders a foreign analysis result',t=>{
 setup(t);const flow=new RecommendationBrowser(),state={...flow.getSnapshot(),request:source.request,sourceRun:source.run,miningRunId:42,runTotal:36},result={...generation,createdCount:0,reusedCount:159};
 const html=render(h(F06DashboardContent,{state,workflow:flow,generationResult:result,onDismissGeneration:()=>{}}));assert.ok(html.indexOf('Recommendation Library')<html.indexOf('Generation summary'));assert.ok(html.indexOf('Generation summary')<html.indexOf('f06-type-BUNDLE'));assert.ok(html.includes('159 existing recommendations retained'));assert.ok(html.includes('Dismiss generation summary'));assert.ok(html.includes('No new recommendations added. Review decisions are unchanged.'));assert.doesNotMatch(html,/<details[^>]* open/);
 assert.equal(render(h(F06DashboardContent,{state,workflow:flow,generationResult:{...result,miningRunId:43}})).includes('Generation summary'),false);
 const zero=render(h(F06GenerationSummary,{result:{...generation,createdCount:0,reusedCount:0,recommendationIds:[]}}));assert.ok(zero.includes('No recommendations created'));assert.ok(!zero.includes('lucide-circle-check'));
});
