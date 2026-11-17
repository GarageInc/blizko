// Next may expose its internal listener URL behind a reverse proxy. The operator's
// configured origin, never arbitrary forwarding headers, defines OAuth/CSRF/cookies.
export function runtimeRequest(request: Request, environment: { RUNTIME_KIND?: string; APP_ORIGIN?: string }): Request {
    if (environment.RUNTIME_KIND !== "node" || !environment.APP_ORIGIN) return request;
    const configured = new URL(environment.APP_ORIGIN);
    if (configured.protocol !== "https:" || configured.username || configured.password || configured.pathname !== "/" || configured.search || configured.hash) throw new Error("Invalid native APP_ORIGIN");
    const source = new URL(request.url);
    const target = new URL(configured.origin);
    target.pathname = source.pathname; target.search = source.search;
    return new Request(target, request);
}
