import "server-only";
import {getImportJobProgress,listImportJobPage,controlImportJob} from "@/lib/firestore/import-job-progress";
export const getImportJobProgressForUser=(uid:string,input:unknown)=>getImportJobProgress(uid,input);
export const listImportJobPageForUser=(uid:string,input:unknown)=>listImportJobPage(uid,input);
export const controlImportJobForUser=(uid:string,input:unknown)=>controlImportJob(uid,input);
