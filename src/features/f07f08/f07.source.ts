import type {CampaignView} from './f07f08.api';
export function campaignForSource(campaigns:Pick<CampaignView,'campaignId'|'miningRunId'|'snapshotId'>[],current:number|null,miningRunId:number|null,snapshotId:number|null=null):number|null {
 const candidates=miningRunId!==null?campaigns.filter(c=>c.miningRunId===miningRunId):campaigns;
 if(current!==null&&candidates.some(c=>c.campaignId===current))return current;
 if(miningRunId!==null)return candidates[0]?.campaignId??null;
 return candidates.find(c=>c.snapshotId===snapshotId)?.campaignId??candidates[0]?.campaignId??null;
}
