import "server-only";
import {archiveImportSessionSource,getArchivedImportSession} from "@/lib/firestore/import-source-retention";
export const archiveImportSessionSourceForUser=(uid:string,input:unknown)=>archiveImportSessionSource(uid,input);
export const getArchivedImportSessionForUser=(uid:string,input:unknown)=>getArchivedImportSession(uid,input);
