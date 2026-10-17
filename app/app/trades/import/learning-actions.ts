'use server';
import {getSessionUser} from '@/lib/auth/session';
import {requirePaidAccess} from '@/lib/billing/access';
import {offerSharedImportLayout} from '@/lib/firestore/import-learning';
/** TODO(codex-4aj): column suggestion only; timezone and all original confirmations stay required. */
export async function offerSharedImportLayoutAction(input:unknown) {
  const user=await getSessionUser();if(user)await requirePaidAccess(user.uid);
  return user?offerSharedImportLayout(user.uid,input):{ok:false as const,code:'unauthenticated' as const};
}
