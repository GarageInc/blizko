import { env } from "cloudflare:workers";
import { handlePublicDiscovery } from "../server/public-discovery";
export async function discoveryRoute(request: Request) {
    try {
        const response = await handlePublicDiscovery(request, env);
        if (!response) return new Response(null, { status: 404 });
        return request.method === "HEAD" ? new Response(null, response) : response;
    } catch {
        console.error(JSON.stringify({ operation: "public_discovery", code: "READ_FAILED" }));
        return new Response("Temporarily unavailable", { status: 503, headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
    }
}
