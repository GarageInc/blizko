export class ApiError extends Error {
    constructor(public code: string) {
        super(code);
    }
}
export async function api<T>(path: string, options?: RequestInit): Promise<T> {
    let response: Response;
    try {
        response = await fetch(`/api${path}`, {
            ...options,
            headers: {
                "Content-Type": "application/json",
                ...options?.headers,
            },
        });
    } catch {
        throw new ApiError("NETWORK_ERROR");
    }
    let data: { error?: { code?: string } };
    try {
        data = (await response.json()) as { error?: { code?: string } };
    } catch {
        throw new ApiError("NETWORK_ERROR");
    }
    if (!response.ok) throw new ApiError(data.error?.code || "UNKNOWN");
    return data as T;
}
export function post<T>(path: string, data: unknown = {}): Promise<T> {
    return api<T>(path, { method: "POST", body: JSON.stringify(data) });
}
