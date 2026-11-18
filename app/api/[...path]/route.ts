import { env } from "cloudflare:workers";
import { after } from "next/server";
import { handleApi } from "@/lib/server/api";
import {processAccountDeletion} from "@/lib/server/account-deletion";
import { deliverNotifications } from "@/lib/server/notifications";
import { runtimeRequest } from "@/lib/runtime/request";
import {needsAnalyticsRecord,recordAnalyticsSafely} from '@/lib/server/analytics';
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
async function handler(request: Request) {
    const apiRequest=runtimeRequest(request,env);
    const response = await handleApi(apiRequest, env, process.env.NODE_ENV !== "production",false);
    if(env.RUNTIME_KIND==='node'&&needsAnalyticsRecord(apiRequest,env)){const copy=response.clone();after(()=>recordAnalyticsSafely(apiRequest,copy,env));}
    const deletionReceipt=request.method==='POST'&&new URL(request.url).pathname==='/api/account/deletion'&&response.ok?response.clone():null;
    if (process.env.NEXT_RUNTIME === "nodejs" && request.method !== "GET" && response.ok) after(async () => {
        if(deletionReceipt)try{const receipt=await deletionReceipt.json() as {id:string};await processAccountDeletion(env,receipt.id);}catch{console.error(JSON.stringify({operation:"account.erase",code:"ACCOUNT_ERASE_FAILED"}));}
        try { await deliverNotifications(env); }
        catch { console.error(JSON.stringify({ operation: "push.dispatch", code: "PUSH_DISPATCH_FAILED" })); }
    });
    response.headers.set("X-Robots-Tag", "noindex, nofollow");
    response.headers.set("Cache-Control", "no-store");
    return response;
}
export { handler as GET, handler as POST, handler as PATCH, handler as DELETE };
