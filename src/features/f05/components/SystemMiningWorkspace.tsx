import { useEffect, useMemo, useRef, useState } from 'react';
import { authService, type AuthUser } from '../../../services/authService';
import { f05SystemApi } from '../f05.system.api';
import { systemMiningReader } from '../f05.reader';
import { useMiningLocation, type MiningView } from '../f05.navigation';
import { F05ApiError } from '../f05.api';
import type { MiningConfiguration, MiningConfigurationUpdate, StoreView } from '../f05.types';
import { MiningConfigurationView, type MiningSettingsSaveIssue } from './MiningConfigurationView';
import { SystemHistoryStorePicker } from './SystemHistoryStorePicker';
import { SystemMiningHistory } from './SystemMiningHistory';
import { SystemMiningDashboard } from './SystemMiningDashboard';

function saveIssue(error: unknown): MiningSettingsSaveIssue {
  const status = error instanceof F05ApiError ? error.status : null;
  switch (status) {
    case 409:
      return { conflict: true, requiresRefresh: true, message: 'Refresh to review the latest settings before saving again.' };
    case 400:
    case 422:
      return { requiresRefresh: false, message: 'The minimum utility settings were rejected. Review the threshold method and value before saving again.' };
    case 401:
      return { requiresRefresh: false, message: 'Your session has expired. Sign in again to save mining settings.' };
    case 403:
      return { requiresRefresh: false, message: 'You do not have permission to save mining settings.' };
    case null:
      return { requiresRefresh: true, message: 'The connection was interrupted and the save could not be confirmed. Refresh to review the latest settings before saving again.' };
    default:
      return { requiresRefresh: true, message: 'The save could not be confirmed. Refresh to review the latest settings before saving again.' };
  }
}

function loadError(error: unknown): string {
  const status = error instanceof F05ApiError ? error.status : null;
  if (status === 401) return 'Your session has expired. Sign in again to view mining settings.';
  if (status === 403) return 'You do not have permission to view mining settings.';
  return 'Mining settings could not be loaded. Refresh to try again.';
}

export function SystemMiningWorkspace({initialView}:{currentUser:AuthUser;initialView:MiningView}) {
  const {location,navigate}=useMiningLocation(true,initialView);
  const storeId=location.storeId;
  const reader=useMemo(()=>storeId===null?null:systemMiningReader(storeId),[storeId]);
  const [configResult,setConfigResult]=useState<{token:string|null;revision:number;data?:MiningConfiguration;error?:string}|null>(null);
  const [configRevision,setConfigRevision]=useState(0),[saving,setSaving]=useState(false),[notice,setNotice]=useState('');
  const [saveFailure,setSaveFailure]=useState<{token:string|null;issue:MiningSettingsSaveIssue}|null>(null);
  const token=authService.getSessionId()||authService.getToken(),busy=useRef(false),mounted=useRef(true);
  const currentConfig=configResult?.token===token?configResult:null,config=currentConfig?.data??null;
  const loading=currentConfig?.revision!==configRevision;
  const issue=saveFailure?.token===token?saveFailure.issue:null;
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  useEffect(()=>{
    const controller=new AbortController();
    const current=()=>!controller.signal.aborted&&(authService.getSessionId()||authService.getToken())===token;
    setNotice('');
    f05SystemApi.getConfiguration(controller.signal).then(data=>{
      if(!current())return;
      setConfigResult({token,revision:configRevision,data});
      setSaveFailure(null);
    }).catch(error=>{
      if(!current())return;
      setConfigResult(previous=>({token,revision:configRevision,data:previous?.token===token?previous.data:undefined,error:loadError(error)}));
    });
    return()=>controller.abort();
  },[token,configRevision]);
  const refresh=()=>{
    if(!loading&&!busy.current)setConfigRevision(revision=>revision+1);
  };
  const save=async(payload:MiningConfigurationUpdate)=>{
    const current=()=>mounted.current&&(authService.getSessionId()||authService.getToken())===token;
    if(!current()||busy.current||loading||currentConfig?.error||issue?.requiresRefresh||!config||config.version!==payload.expectedVersion)return;
    busy.current=true;
    setSaving(true);setNotice('');setSaveFailure(null);
    try {
      const data=await f05SystemApi.updateConfiguration(payload);
      if(!current())return;
      setConfigResult({token,revision:configRevision,data});
      setNotice('Settings saved. New analyses will use configuration version '+data.version+'.');
    } catch(error) {
      if(current())setSaveFailure({token,issue:saveIssue(error)});
    } finally {
      busy.current=false;
      if(mounted.current)setSaving(false);
    }
  };
  const tab=location.view==='configuration'?'configuration':location.view==='history'?'history':'dashboard';
  const chooseStore=(store:StoreView)=>navigate(tab,store.storeId);
  const storeSelector=<SystemHistoryStorePicker key={token} context="overview" storeId={storeId} onSelect={chooseStore}/>;
  return <div className={tab==='history'?'w-full min-w-0 space-y-6 text-[#191C1B]':'w-full min-w-0 space-y-5 text-[#191C1B]'}>
    {tab==='history'&&<header><h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-[#191C1B]">Mining History</h1><p className="mt-1 text-sm sm:text-base leading-6 text-[#6D7974]">Track sales analyses and review processing results across stores.</p></header>}
    {location.error&&<p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{location.error}</p>}
    {tab==='configuration'&&<MiningConfigurationView key={token} config={config} loading={loading} saving={saving} saveIssue={issue} error={loading?'':currentConfig?.error??''} notice={notice} onRefresh={refresh} onSave={save}/>}
    {tab==='dashboard'&&<SystemMiningDashboard config={config} loading={loading} error={loading?'':currentConfig?.error??''} reader={reader} storeSelector={storeSelector} onHistory={()=>navigate('history',storeId)} onRefresh={refresh} onConfigure={()=>navigate('configuration',storeId)} onRequest={id=>navigate('history',storeId,id)}/>}
    {tab==='history'&&<SystemMiningHistory key={token} storeId={storeId} reader={reader} requestId={location.requestId} runId={location.runId} onSelectStore={chooseStore} onSelect={(id,runId=null)=>navigate('history',storeId,id,runId)}/>}
  </div>;
}
