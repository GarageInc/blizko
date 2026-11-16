export class ApiError extends Error {
    status: number;
    code: string;
    constructor(code: string, status = 400) { super(code); this.code = code; this.status = status; }
}
export function json(data: unknown, status = 200, headers: HeadersInit = {}) {
    return Response.json(data, { status, headers: { "Cache-Control": "no-store", "X-Robots-Tag":"noindex, nofollow", ...headers } });
}
export function textField(value: unknown, max: number, min = 1): string {
    if (typeof value !== "string" || value.trim().length < min || value.trim().length > max) throw new ApiError("INVALID_INPUT");
    return value.trim();
}
export function numberField(value: unknown, min: number, max: number): number {
    if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) throw new ApiError("INVALID_INPUT");
    return value;
}
export function approximateLocation(lat: unknown, lng: unknown) {
    return { lat: Math.round(numberField(lat, -90, 90) * 100) / 100, lng: Math.round(numberField(lng, -180, 180) * 100) / 100 };
}
export const categories = ["plumbing", "electrical", "handyman"] as const;
export function categoryField(value: unknown) {
    if (!categories.includes(value as typeof categories[number])) throw new ApiError("INVALID_CATEGORY");
    return value as typeof categories[number];
}
export async function readBody(request: Request): Promise<Record<string, unknown>> {
    if (request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase() !== "application/json") throw new ApiError("JSON_REQUIRED", 415);
    if (Number(request.headers.get("content-length") ?? 0) > 16_384) throw new ApiError("BODY_TOO_LARGE", 413);
    const reader = request.body?.getReader();
    if (!reader) throw new ApiError("INVALID_JSON");
    const chunks: Uint8Array[] = []; let size = 0;
    while (true) {
        const { done, value } = await reader.read(); if (done) break;
        size += value.byteLength;
        if (size > 16_384) { await reader.cancel(); throw new ApiError("BODY_TOO_LARGE", 413); }
        chunks.push(value);
    }
    const bytes = new Uint8Array(size); let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
    try {
        const value: unknown = JSON.parse(new TextDecoder().decode(bytes));
        if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("shape");
        return value as Record<string, unknown>;
    } catch { throw new ApiError("INVALID_JSON"); }
}
export function assertSameOrigin(request: Request) {
    const origin = request.headers.get("origin");
    if ((origin && origin !== new URL(request.url).origin) || request.headers.get("sec-fetch-site") === "cross-site") throw new ApiError("CROSS_ORIGIN", 403);
}
export function isLocalDevelopment(request: Request, development: boolean) {
    return development && ["localhost", "127.0.0.1", "[::1]"].includes(new URL(request.url).hostname);
}
export async function hash(value: string) {
    const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
    return btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}
export function randomToken() {
    return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}
export function cookie(request: Request, name: string, value: string, maxAge: number) {
    return `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${new URL(request.url).protocol === "https:" ? "; Secure" : ""}`;
}
export function readCookie(request: Request, name: string) {
    return request.headers.get("cookie")?.split(";").map(x => x.trim()).find(x => x.startsWith(`${name}=`))?.slice(name.length + 1);
}
export function database(env: Cloudflare.Env) {
    if (!env.DB) throw new ApiError("DATABASE_UNAVAILABLE", 503);
    return env.DB;
}
