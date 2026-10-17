'use server';
import {getSessionUser} from '@/lib/auth/session';
import {requirePaidAccess} from '@/lib/billing/access';
import {readImportPlatform, setImportPlatform} from '@/lib/firestore/import-platform';
/** TODO(codex-4aj): Claude wires platform choice; this action never selects an adapter. */
export async function setImportPlatformAction(input: unknown) {
  const user=await getSessionUser();
  if(user)await requirePaidAccess(user.uid);
  return user?setImportPlatform(user.uid,input):{ok:false as const,code:'unauthenticated' as const};
}
export async function readImportPlatformAction(input: unknown) {
  const user=await getSessionUser();
  return user?readImportPlatform(user.uid,input):{ok:false as const,code:'unauthenticated' as const};
}
