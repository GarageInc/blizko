import { env } from "cloudflare:workers";
import { publicPhoto } from "@/lib/server/publication";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
async function photo(request: Request, context: { params: Promise<{ id: string }> }) {
    try { return await publicPhoto(request, env, (await context.params).id); }
    catch { console.error(JSON.stringify({ operation: "public_photo", code: "READ_FAILED" })); return new Response(null, { status: 503 }); }
}
export { photo as GET, photo as HEAD };
