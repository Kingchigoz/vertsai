import {hasOnlyKeys,inspectBoundedJson,isPlainRecord} from './contract-runtime.ts';
import {decodeImportSessionRequest,type ImportSessionResult} from './session-contract.ts';
import type {SharedImportLayout} from './shared-layout.ts';
export interface OfferSharedImportLayoutRequest {version:1;accountId:string;sessionId:string;platformRevision:number}
export interface SharedImportLayoutOffer {version:1;status:'suggested'|'official';layout:SharedImportLayout;agreeingTraders:number;confirmationRequired:true;columnSuggestionsOnly:true}
export function decodeOfferSharedImportLayoutRequest(input:unknown):ImportSessionResult<OfferSharedImportLayoutRequest> {
  const keys=['version','accountId','sessionId','platformRevision'];
  try{if(inspectBoundedJson(input)||!isPlainRecord(input)||!hasOnlyKeys(input,keys)||Object.keys(input).length!==keys.length||input.version!==1||!Number.isSafeInteger(input.platformRevision)||Number(input.platformRevision)<1)return {ok:false,code:'session-request-invalid'};
    const ref=decodeImportSessionRequest({accountId:input.accountId,sessionId:input.sessionId});return ref.ok?{ok:true,value:{version:1,...ref.value,platformRevision:Number(input.platformRevision)}}:ref;
  }catch{return {ok:false,code:'session-request-invalid'};}
}
