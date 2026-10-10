import "server-only";
import { approveImportSessionPreview,readImportSessionHandoff } from "@/lib/firestore/import-sessions";
export async function approveImportSessionPreviewForUser(uid:string,input:unknown){return approveImportSessionPreview(uid,input);}
export async function readImportSessionHandoffForUser(uid:string,input:unknown){return readImportSessionHandoff(uid,input);}
