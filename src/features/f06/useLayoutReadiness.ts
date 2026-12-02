import {useEffect,useMemo,useState} from 'react';
import {authService} from '../../services/authService';
import {f07f08Api} from '../f07f08/f07f08.api';
import type {RecommendationBrowseState} from './f06.browse';

export function useLayoutReadiness(state:RecommendationBrowseState,generationAttempted:boolean){
 const user=authService.getCurrentUser(),scope=JSON.stringify([authService.getSessionId(),user?.id,user?.storeId,user?.role]);
 const runId=state.sourceRun?.runId??null;
 const busy=state.sourceLoading||state.loading||state.refreshing||state.reviewPending||state.availabilityLoading||state.reviewNeedsRefresh;
 const token=useMemo(()=>({scope,runId}),[scope,runId,busy,state.list,state.runTotal,state.reviewNotice,generationAttempted]);
 const [result,setResult]=useState<{token:typeof token;count:number|null;error:boolean}|null>(null);
 useEffect(()=>{
   if(!runId||busy)return;
   const controller=new AbortController();
   void f07f08Api.analysisRecommendationCount(runId,controller.signal).then(count=>{if(!controller.signal.aborted)setResult({token,count,error:false});}).catch(()=>{if(!controller.signal.aborted)setResult({token,count:null,error:true});});
   return()=>controller.abort();
 },[token,busy,runId]);
 const current=result?.token===token?result:null,loading=!!runId&&(busy||!current),error=current?.error===true;
 const enabled=!loading&&!error&&(current?.count??0)>0;
 const message=error?'Unable to check layout availability. Refresh recommendations to retry.':loading?'Checking approved recommendations…':enabled?'Use your approved recommendations.':state.runTotal===0&&!generationAttempted?'Generate recommendations to get started.':'Approve eligible recommendations to design your layout.';
 return {enabled,loading,error,message};
}
