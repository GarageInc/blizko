import { deliverNotifications } from "../lib/server/notifications";
import { runMaintenance } from "../lib/server/maintenance";
import { hash, json } from "../lib/server/core";
import handler from "vinext/server/fetch-handler";
import { runWithConnectorBinding } from "../lib/connector-context";
import type { ConnectorBinding } from "../lib/connector-contract.mjs";

const worker = {
  async fetch(request: Request, env: Cloudflare.Env, ctx: ExecutionContext<{ CONNECTORS?: ConnectorBinding }>) {
    if (new URL(request.url).pathname === "/api/maintenance") {
      const token = request.headers.get("authorization")?.replace(/^Bearer /, "");
      if (request.method !== "POST" || !env.MAINTENANCE_TOKEN || !token || await hash(token) !== await hash(env.MAINTENANCE_TOKEN)) return json({error:{code:"NOT_FOUND"}},404);
      try { return json(await runMaintenance(env)); }
      catch { console.error(JSON.stringify({operation:"maintenance",code:"MAINTENANCE_FAILED"})); return json({error:{code:"MAINTENANCE_FAILED"}},500); }
    }
    let binding = ctx.props?.CONNECTORS;
    // Local preview emulates the same request-scoped capability. This branch and
    // the auxiliary service binding are absent from production builds.
    if (import.meta.env.DEV && !binding && env.CONNECTORS) {
      const preview = env.CONNECTORS;
      const expiresAt = Date.now() + 60_000;
      binding = {
        async getContext() {
          if (Date.now() >= expiresAt) return { status: "request_context_expired" };
          return preview.getContext?.() ?? { status: "binding_unavailable" };
        },
        async invoke(connectorId, actionName, args) {
          if (Date.now() >= expiresAt) {
            return { status: "request_context_expired", message: "This request has expired. Please try again." };
          }
          return preview.invoke(connectorId, actionName, args);
        },
      };
    }
    const response = await runWithConnectorBinding(binding, () => handler.fetch(request, env, ctx));
    if (request.method !== "GET" && response.ok && env.DB) ctx.waitUntil(deliverNotifications(env).catch(() => { console.error(JSON.stringify({operation:"push.dispatch",code:"PUSH_DISPATCH_FAILED"})); }));
    const url=new URL(request.url);
    if(url.pathname==='/admin'||url.pathname.startsWith('/api/')||url.pathname.startsWith('/auth/')||url.pathname.includes('with-chatgpt')||(url.pathname==='/'&&url.search)){
      const privateResponse=new Response(response.body,response);privateResponse.headers.set('X-Robots-Tag','noindex, nofollow');if(!privateResponse.headers.get('Cache-Control')?.includes('no-store'))privateResponse.headers.set('Cache-Control','no-store');return privateResponse;
    }
    return response;
  },
};

export default worker;
