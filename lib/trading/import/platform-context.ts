import {hasOnlyKeys, inspectBoundedJson, isPlainRecord} from './contract-runtime.ts';
import {decodeImportSessionRequest, type ImportSessionResult} from './session-contract.ts';
import {isImportPlatformId, type ImportPlatformId} from './platforms.ts';
export interface SetImportPlatformRequest {
  version: 1;
  accountId: string;
  sessionId: string;
  /** Platform revision, independent of the mapping draft revision. Legacy/unset is zero. */
  expectedRevision: number;
  platformId: ImportPlatformId;
}
export interface ImportPlatformContext {
  version: 1;
  accountId: string;
  sessionId: string;
  platformId: ImportPlatformId | null;
  platformRevision: number;
}
export function decodeSetImportPlatformRequest(input: unknown): ImportSessionResult<SetImportPlatformRequest> {
  try {
    const keys=['version','accountId','sessionId','expectedRevision','platformId'];
    if(inspectBoundedJson(input)||!isPlainRecord(input)||!hasOnlyKeys(input,keys)||!keys.every(key=>Object.hasOwn(input,key))||input.version!==1||!isImportPlatformId(input.platformId)||!Number.isSafeInteger(input.expectedRevision)||Number(input.expectedRevision)<0) return {ok:false,code:'session-request-invalid'};
    const ref=decodeImportSessionRequest({accountId:input.accountId,sessionId:input.sessionId});
    return ref.ok?{ok:true,value:{version:1,...ref.value,expectedRevision:Number(input.expectedRevision),platformId:input.platformId}}:ref;
  }catch{return {ok:false,code:'session-request-invalid'};}
}
