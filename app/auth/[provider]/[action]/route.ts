import { env } from "cloudflare:workers";
import { handleOAuth } from "@/lib/server/auth";
export function GET(request: Request) { return handleOAuth(request, env, import.meta.env.DEV); }
