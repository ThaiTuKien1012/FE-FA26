import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AccountOverview } from '../src/features/users/components/UsersRolesView';
import { AccountSelect } from '../src/features/users/components/AccountSelect';
import { AccountStatusBadge } from '../src/features/users/components/AccountStatusBadge';
import { SystemMiningDashboard } from '../src/features/f05/components/SystemMiningDashboard';
import { MiningStatusBadge } from '../src/features/f05/components/MiningStatusBadge';
import { formatMiningNumber, formatThreshold } from '../src/features/f05/f05.display';
import { benchmarkRuntimeDifference } from '../src/features/f05/f05.results';
import { ROLE_PERMISSIONS } from '../src/services/authService';
import type { UserAccount } from '../src/types/users';
import { configuration, requestFixture, benchmarkFixture } from './f05.fixtures';

test('utility display preserves decimal meaning; only sampled heap presentation uses two decimals',()=>{
  assert.equal(formatMiningNumber(898000),'898,000');
  assert.equal(formatMiningNumber(0),'0');
  assert.equal(formatMiningNumber(null),'Not measured');
  assert.equal(formatMiningNumber(12.123456),'12.123456');
  assert.equal(formatMiningNumber(11.135678,2),'11.14');
  assert.equal(formatThreshold(0.5,'PERCENTAGE'),'0.5%');
  assert.equal(formatThreshold(898000,'ABSOLUTE'),'898,000 frozen utility units');
});

test('runtime summary uses only compatible measured MATCH results, including ties and nulls',()=>{
  const request=requestFixture('COMPLETED');
  const hui=benchmarkFixture(),efim=benchmarkFixture('EFIM');
  hui.run.runtimeMillis=289;efim.run.runtimeMillis=242;
  assert.deepEqual(benchmarkRuntimeDifference(request,[hui,efim]),{algorithm:'EFIM',differenceMillis:47});
  hui.run.runtimeMillis=200;
  assert.deepEqual(benchmarkRuntimeDifference(request,[hui,efim]),{algorithm:'HUI_MINER',differenceMillis:42});
  hui.run.runtimeMillis=242;
  assert.deepEqual(benchmarkRuntimeDifference(request,[hui,efim]),{algorithm:null,differenceMillis:0});
  for(const status of ['PENDING','FAILED','BLOCKED'] as const)assert.equal(benchmarkRuntimeDifference({...request,comparisonStatus:status},[hui,efim]),null);
  efim.run.runtimeMillis=null;assert.equal(benchmarkRuntimeDifference(request,[hui,efim]),null);
  efim.run.runtimeMillis=242;efim.run.environment='other environment';
  assert.equal(benchmarkRuntimeDifference(request,[hui,efim]),null);
});

const accounts:UserAccount[]=[
  {id:'1',name:'Admin',email:'admin@example.invalid',role:'System Admin',status:'Active'},
  {id:'2',name:'Store',email:'store@example.invalid',role:'Store Admin',status:'Active'},
  {id:'3',name:'Merch',email:'merch@example.invalid',role:'Merchandiser',status:'Inactive'},
  {id:'4',name:'Customer',email:'customer@example.invalid',role:'End-Customer',status:'Inactive'},
  {id:'5',name:'Merch 2',email:'merch2@example.invalid',role:'Merchandiser',status:'Active'}
];
test('account selects keep native controls with a single decorative chevron and status badges use exact labels',()=>{
  const select=renderToStaticMarkup(createElement(AccountSelect,{className:'mt-2 h-11 px-3.5',disabled:true,'aria-label':'Account Role'},createElement('option',{value:'System Admin'},'System Admin')));
  assert.equal((select.match(/<select\b/g)??[]).length,1);
  assert.equal((select.match(/<svg\b/g)??[]).length,1);
  assert.ok(select.includes('appearance-none'));assert.ok(select.includes('pr-11'));
  assert.ok(select.includes('disabled=""'));assert.ok(select.includes('aria-hidden="true"'));
  for(const status of ['Active','Inactive','Pending Activation'] as const){
    const html=renderToStaticMarkup(createElement(AccountStatusBadge,{status}));
    assert.ok(html.includes(status));assert.ok(html.includes('whitespace-nowrap'));
  }
});
test('account overview counts all loaded users by status',()=>{
  const html=renderToStaticMarkup(createElement(AccountOverview,{users:accounts,loading:false,error:null}));
  const numbers=[...html.matchAll(/data-account-value="true">(\d+)<\/span>/g)].map(match=>Number(match[1]));
  assert.deepEqual(numbers,[5,3,2,0]);
  for(const old of ['Active Directory','Role Profiles','Admin Privileges','Verified','RBAC matrix tiers'])assert.equal(html.includes(old),false);
  assert.ok(html.includes('All registered users.'));
  assert.equal(html.includes('Statistics reflect the loaded account list, not system-wide totals.'),false);assert.ok(html.includes('aria-label="User statistics"'));
  assert.equal(html.includes('>Loaded list only<'),false);
  assert.equal(html.includes('Account Overview'),false);
  assert.equal(html.includes('Counts cover the accounts returned'),false);
});
test('account failures and loading never masquerade as successful zero counts',()=>{
  for(const [loading,error] of [[true,null],[false,'offline']] as const){
    const html=renderToStaticMarkup(createElement(AccountOverview,{users:[],loading,error}));
    assert.equal(/data-account-value="true">0<\/span>/.test(html),false);
    assert.ok(html.includes(loading?'Loading users':'User data unavailable'));
  }
  const empty=renderToStaticMarkup(createElement(AccountOverview,{users:[],loading:false,error:null}));
  assert.equal([...empty.matchAll(/data-account-value="true">0<\/span>/g)].length,4);
});

test('pending accounts remain separate from inactive KPI counts',()=>{
  const pending:UserAccount={id:'6',name:'Pending',email:'pending@example.invalid',role:'Merchandiser',storeId:1,status:'Pending Activation',emailVerified:false};
  const html=renderToStaticMarkup(createElement(AccountOverview,{users:[...accounts,pending],loading:false,error:null}));
  assert.deepEqual([...html.matchAll(/data-account-value="true">(\d+)<\/span>/g)].map(match=>Number(match[1])),[6,3,2,1]);
  const cards=html.match(/<article\b[\s\S]*?<\/article>/g)??[];
  assert.equal(cards.length,4);
  assert.ok(html.includes('Pending Activation'));
  assert.ok(html.includes('Awaiting activation.'));
  const noPending=renderToStaticMarkup(createElement(AccountOverview,{users:accounts,loading:false,error:null}));
  assert.ok(noPending.includes('Pending Activation'));
});
test('Dashboard separates global settings from the Store selector and activity, with no configuration form',()=>{
  const html=renderToStaticMarkup(createElement(SystemMiningDashboard,{config:configuration,loading:false,error:'',reader:null,storeSelector:createElement('div',{'data-test-store':'true'},'Store selector'),onRefresh:()=>{},onConfigure:()=>{},onRequest:()=>{}}));
  assert.ok(html.includes('Current Mining Configuration'));
  assert.ok(html.indexOf('Current Mining Configuration')<html.indexOf('data-test-store'));
  assert.ok(html.indexOf('data-test-store')<html.indexOf('Recent Analyses'));
  assert.equal(html.includes('<form'),false);assert.equal(html.includes('Policy version'),false);
  assert.ok(html.includes('Global settings applied to all stores.'));assert.ok(html.includes('Configuration Version'));
});
test('friendly status labels and unrelated role permissions remain accurate',()=>{
  const html=renderToStaticMarkup(createElement(MiningStatusBadge,{kind:'run',status:'TIMED_OUT',friendly:true}));
  assert.ok(html.includes('>Timed out<'));
  assert.ok(ROLE_PERMISSIONS.Merchandiser.allowedScreens.includes('f03-preview'));
  assert.ok(ROLE_PERMISSIONS.Merchandiser.allowedScreens.includes('f03-configuration'));
  for(const screen of ['store-inventory','store-batches','f04-import-transactions','f04-import-history','f04-transactions'] as const)assert.ok(ROLE_PERMISSIONS['Store Admin'].allowedScreens.includes(screen));
});

