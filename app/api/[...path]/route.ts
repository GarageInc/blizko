import { env } from "cloudflare:workers";
import { handleApi } from "@/lib/server/api";
function handler(request: Request) { return handleApi(request, env, import.meta.env.DEV); }
export { handler as GET, handler as POST, handler as PATCH, handler as DELETE };
