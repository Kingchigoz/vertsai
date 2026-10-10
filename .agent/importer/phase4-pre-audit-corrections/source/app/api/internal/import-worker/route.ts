import {handleImportWorkerPost} from "@/lib/server/import-worker";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export const maxDuration=60;
export async function POST(request:Request){return handleImportWorkerPost(request);}
