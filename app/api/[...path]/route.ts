import { env } from "cloudflare:workers";
import { after } from "next/server";
import { handleApi } from "@/lib/server/api";
import { deliverNotifications } from "@/lib/server/notifications";
import { runtimeRequest } from "@/lib/runtime/request";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
async function handler(request: Request) {
    const response = await handleApi(runtimeRequest(request, env), env, process.env.NODE_ENV !== "production");
    if (process.env.NEXT_RUNTIME === "nodejs" && request.method !== "GET" && response.ok) after(async () => {
        try { await deliverNotifications(env); }
        catch { console.error(JSON.stringify({ operation: "push.dispatch", code: "PUSH_DISPATCH_FAILED" })); }
    });
    response.headers.set("X-Robots-Tag", "noindex, nofollow");
    response.headers.set("Cache-Control", "no-store");
    return response;
}
export { handler as GET, handler as POST, handler as PATCH, handler as DELETE };
