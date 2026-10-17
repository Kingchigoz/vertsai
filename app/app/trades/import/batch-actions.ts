'use server';
import {getSessionUser} from '@/lib/auth/session';
import {requirePaidAccess} from '@/lib/billing/access';
import {applyImportSessionReviewBatchForUser} from '@/lib/server/import-review-batch';
import type {ImportSessionReviewActionMutation,ImportSessionReviewActionResult} from '@/lib/trading/import/session-review-action-contract';
export async function applyImportDraftBatchAction(input:unknown):Promise<ImportSessionReviewActionResult<ImportSessionReviewActionMutation>>{const user=await getSessionUser();if(!user)return {ok:false,code:'unauthenticated'};await requirePaidAccess(user.uid);return applyImportSessionReviewBatchForUser(user.uid,input,'edits');}
export async function confirmImportDetailsBatchAction(input:unknown):Promise<ImportSessionReviewActionResult<ImportSessionReviewActionMutation>>{const user=await getSessionUser();if(!user)return {ok:false,code:'unauthenticated'};await requirePaidAccess(user.uid);return applyImportSessionReviewBatchForUser(user.uid,input,'confirmations');}
