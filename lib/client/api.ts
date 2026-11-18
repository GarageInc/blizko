import {privacySignal,webAnalytics,webPreferences} from './analytics.ts';
export class ApiError extends Error {
    code: string;
    status: number;
    constructor(code: string, status = 0) { super(code); this.code = code; this.status = status; }
}
export function isUncertain(error: unknown): boolean {
    return !(error instanceof ApiError) || error.status === 0 || error.status >= 500 || error.code === "NETWORK_ERROR";
}
export async function api<T>(path: string, options?: RequestInit): Promise<T> {
    const trace=privacySignal()?null:webAnalytics.trace(path,options||{});
    let response: Response;
    try {
        response = await fetch(`/api${path}`, {
            ...options,
            headers: {
                "Content-Type": "application/json",
                ...options?.headers,
                ...trace?.headers,
            },
        });
    } catch {
        webAnalytics.settle(trace,0);
        throw new ApiError("NETWORK_ERROR");
    }
    let data: { error?: { code?: string } };
    try {
        data = (await response.json()) as { error?: { code?: string } };
    } catch {
        webAnalytics.settle(trace,0);
        throw new ApiError("NETWORK_ERROR");
    }
    webAnalytics.settle(trace,response.status);
    if (!response.ok) throw new ApiError(data.error?.code || "UNKNOWN", response.status);
    if (path==="/account/deletion" && options?.method==="POST") void webPreferences.stop().catch(()=>{});
    return data as T;
}
export function post<T>(path: string, data: unknown = {}): Promise<T> {
    return api<T>(path, { method: "POST", body: JSON.stringify(data) });
}
