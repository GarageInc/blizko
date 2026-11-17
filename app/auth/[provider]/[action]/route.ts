import { env } from "cloudflare:workers";
import { handleOAuth } from "@/lib/server/auth";
import { runtimeRequest } from "@/lib/runtime/request";
export function GET(request: Request) { return handleOAuth(runtimeRequest(request, env), env, process.env.NODE_ENV !== "production"); }

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
