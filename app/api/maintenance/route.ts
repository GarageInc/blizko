import { env } from "cloudflare:workers";
import { hash, json } from "@/lib/server/core";
import { runMaintenance } from "@/lib/server/maintenance";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export async function POST(request: Request) {
    const token = request.headers.get("authorization")?.replace(/^Bearer /, "");
    if (!env.MAINTENANCE_TOKEN || !token || await hash(token) !== await hash(env.MAINTENANCE_TOKEN)) return json({ error: { code: "NOT_FOUND" } }, 404);
    try { return json(await runMaintenance(env)); }
    catch { console.error(JSON.stringify({ operation: "maintenance", code: "MAINTENANCE_FAILED" })); return json({ error: { code: "MAINTENANCE_FAILED" } }, 500); }
}
