import {mobileUser,mobileOAuthRequest,completeMobileOAuth,mobileOAuthError} from "./mobile-auth.ts";
import {legalReadiness} from "./legal.ts";
import type { AuthProvider, User } from "./contracts.ts";
import { ApiError, cookie, database, hash, isLocalDevelopment, randomToken, readCookie } from "./core.ts";

type ProviderId = AuthProvider["id"];
const configs = {
    google: { name: "Google", authorize: "https://accounts.google.com/o/oauth2/v2/auth", token: "https://oauth2.googleapis.com/token", userinfo: "https://openidconnect.googleapis.com/v1/userinfo", scope: "openid profile email" },
    yandex: { name: "Яндекс", authorize: "https://oauth.yandex.ru/authorize", token: "https://oauth.yandex.ru/token", userinfo: "https://login.yandex.ru/info?format=json", scope: "login:info login:avatar" },
    vk: { name: "VK", authorize: "https://id.vk.ru/authorize", token: "https://id.vk.ru/oauth2/auth", userinfo: "https://id.vk.ru/oauth2/user_info", scope: "vkid.personal_info" },
    x: { name: "X", authorize: "https://x.com/i/oauth2/authorize", token: "https://api.x.com/2/oauth2/token", userinfo: "https://api.x.com/2/users/me?user.fields=profile_image_url", scope: "users.read tweet.read" },
} as const;
function credentials(env: Cloudflare.Env, provider: ProviderId) {
    const key = provider.toUpperCase();
    const config = env as unknown as Record<string, string | undefined>;
    return { clientId: config[`${key}_CLIENT_ID`], clientSecret: config[`${key}_CLIENT_SECRET`] };
}
export function providers(env: Cloudflare.Env, request: Request, development: boolean): AuthProvider[] {
    return (["yandex", "vk", "google", "x"] as const).map(id => {
        const { clientId, clientSecret } = credentials(env, id);
        return { id, name: configs[id].name, available: Boolean((isLocalDevelopment(request,development)||legalReadiness(env).ready) && env.DB && clientId && (id === "vk" || clientSecret) && (env.APP_ORIGIN || isLocalDevelopment(request, development))), url: `/auth/${id}/start` };
    });
}
export async function currentUser(request: Request, env: Cloudflare.Env, development: boolean): Promise<User | null> {
    if(request.headers.has("authorization"))return mobileUser(request,env);
    const db = database(env);
    const token = readCookie(request, "blizko_session");
    if (token) {
        const user = await db.prepare("SELECT u.id, u.name, u.role, u.avatar_url AS avatarUrl FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>? AND u.account_state='active'").bind(await hash(token), new Date().toISOString()).first<User>();
        if (user) return user;
    }
    if(env.RUNTIME_KIND==='node')return null;
    // This capability is opt-in: the trusted gateway must strip client-supplied identity headers.
    if (env.SITES_AUTH_ENABLED !== "true" && !isLocalDevelopment(request, development)) return null;
    const subject = request.headers.get("oai-authenticated-user-id");
    if (!subject || subject.length > 256) return null;
    // During a closed launch, trusted gateway users may access an existing account
    // for their rights; never create one from these headers until collection is ready.
    if(!isLocalDevelopment(request,development)&&!legalReadiness(env).ready)return db.prepare("SELECT u.id,u.name,u.role,u.avatar_url AS avatarUrl FROM users u JOIN oauth_accounts a ON a.user_id=u.id WHERE a.provider='chatgpt' AND a.subject=? AND u.account_state='active'").bind(subject).first<User>();
    let name = request.headers.get("oai-authenticated-user-full-name") ?? "ChatGPT user";
    if (request.headers.get("oai-authenticated-user-full-name-encoding") === "percent-encoded-utf-8") {
        try { name = decodeURIComponent(name); } catch { name = "ChatGPT user"; }
    }
    try{return await upsertIdentity(db, "chatgpt", subject, name.slice(0, 100), null);}
    catch(error){if(error instanceof ApiError&&error.code==="ACCOUNT_DELETED")return null;throw error;}
}
export async function upsertIdentity(db: D1Database, provider: string, subject: string, name: string, avatarUrl: string | null): Promise<User> {
    // Deterministic provider-scoped identity prevents concurrent first-login duplication. Never merge by email.
    const digest=await hash(`${provider}:${subject}`),id=`u_${digest}`;
    const deleted=await db.prepare("SELECT 1 FROM deleted_identities WHERE provider=? AND subject_hash=? UNION ALL SELECT 1 FROM users WHERE id=? AND account_state<>'active' LIMIT 1").bind(provider,digest,id).first();
    if(deleted)throw new ApiError('ACCOUNT_DELETED',403);
    await db.batch([
        db.prepare("INSERT INTO users(id,name,role,avatar_url,created_at) VALUES(?,?,'customer',?,?) ON CONFLICT(id) DO NOTHING").bind(id, name, avatarUrl, new Date().toISOString()),
        db.prepare("INSERT INTO oauth_accounts(id,user_id,provider,subject) VALUES(?,?,?,?) ON CONFLICT(provider,subject) DO NOTHING").bind(crypto.randomUUID(), id, provider, subject),
    ]);
    const user=await db.prepare("SELECT id,name,role,avatar_url AS avatarUrl FROM users WHERE id=? AND account_state='active'").bind(id).first<User>();
    if(!user)throw new ApiError("ACCOUNT_DELETED",403);return user;
}
export async function isAdminSession(request: Request, env: Cloudflare.Env, user: User | null) {
    if(request.headers.has("authorization"))return false;
    const email = env.ADMIN_GOOGLE_EMAIL?.trim().toLowerCase();
    const token = readCookie(request, "blizko_session");
    if (!user || !email || !token) return false;
    // Authority belongs to this Google session, never to a display name, gateway header or old ID grant.
    const match = await database(env).prepare(`SELECT 1 AS allowed FROM sessions s
        JOIN oauth_accounts a ON a.user_id=s.user_id AND a.provider='google'
        WHERE s.token_hash=? AND s.user_id=? AND s.expires_at>? AND s.auth_provider='google'
        AND s.verified_email=? AND a.email=? AND a.email_verified=1`)
        .bind(await hash(token), user.id, new Date().toISOString(), email, email).first();
    return Boolean(match);
}
export async function createSession(request: Request, db: D1Database, userId: string, authentication: { provider?: string; verifiedEmail?: string | null } = {}) {
    const token = randomToken(); const now = Date.now();
    await db.batch([
        db.prepare("DELETE FROM sessions WHERE expires_at<=?").bind(new Date(now).toISOString()),
        db.prepare("INSERT INTO sessions(token_hash,user_id,expires_at,auth_provider,verified_email) VALUES(?,?,?,?,?)").bind(await hash(token), userId, new Date(now + 30 * 86400_000).toISOString(), authentication.provider ?? null, authentication.verifiedEmail ?? null),
    ]);
    return cookie(request, "blizko_session", token, 30 * 86400);
}
async function fetchObject(url: string, init: RequestInit): Promise<Record<string, unknown>> {
    const response = await fetch(url, { ...init, signal: AbortSignal.timeout(12_000) });
    if (!response.ok) throw new ApiError("OAUTH_PROVIDER_FAILED", 502);
    const value: unknown = await response.json();
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new ApiError("OAUTH_PROVIDER_FAILED", 502);
    return value as Record<string, unknown>;
}
function providerId(value: string): ProviderId {
    if (!Object.hasOwn(configs, value)) throw new ApiError("NOT_FOUND", 404);
    return value as ProviderId;
}
export async function handleOAuth(request: Request, env: Cloudflare.Env, development: boolean): Promise<Response> {
    const url = new URL(request.url); const parts = url.pathname.split("/").filter(Boolean);
    let mobileId:string|null=null;
    let returnTo = parts[1] === "google" && url.searchParams.get("returnTo") === "/admin" ? "/admin" : "/";
    try {
        const provider = providerId(parts[1] ?? ""); const action = parts[2]; const config = configs[provider];
        if (!providers(env, request, development).find(p => p.id === provider)?.available) throw new ApiError("OAUTH_UNAVAILABLE", 503);
        const db = database(env); const { clientId, clientSecret } = credentials(env, provider);
        const origin = env.APP_ORIGIN ? new URL(env.APP_ORIGIN).origin : url.origin;
        if (origin !== url.origin) throw new ApiError("INVALID_AUTH_ORIGIN", 400);
        const redirectUri = `${origin}/auth/${provider}/callback`;
        if (action === "start") {
            if(url.searchParams.has('mobileRequest')){mobileId=(await mobileOAuthRequest(env,url.searchParams.get('mobileRequest')!,provider)).id;returnTo=`mobile:${mobileId}`;}

            const state = randomToken(); const browser = randomToken(); const verifier = randomToken();
            await db.batch([
                db.prepare("DELETE FROM oauth_states WHERE expires_at<=?").bind(new Date().toISOString()),
                db.prepare("INSERT INTO oauth_states(state_hash,browser_hash,provider,verifier,expires_at,return_to) VALUES(?,?,?,?,?,?)").bind(await hash(state), await hash(browser), provider, verifier, new Date(Date.now() + 600_000).toISOString(), returnTo),
            ]);
            const target = new URL(config.authorize);
            target.search = new URLSearchParams({ response_type: "code", client_id: clientId!, redirect_uri: redirectUri, scope: config.scope, state, code_challenge: await hash(verifier), code_challenge_method: provider === "vk" ? "s256" : "S256" }).toString();
            if (provider === "google" && returnTo === "/admin") target.searchParams.set("prompt", "select_account");
            return new Response(null, { status: 302, headers: { Location: target.toString(), "Set-Cookie": cookie(request, "blizko_oauth", browser, 600), "Cache-Control": "no-store" } });
        }
        if (action !== "callback") throw new ApiError("NOT_FOUND", 404);
        const state = url.searchParams.get("state"); const browser = readCookie(request, "blizko_oauth");
        if (!state || !browser) throw new ApiError("OAUTH_STATE_INVALID", 400);
        const saved = await db.prepare("DELETE FROM oauth_states WHERE state_hash=? AND browser_hash=? AND provider=? AND expires_at>? RETURNING verifier,return_to AS returnTo").bind(await hash(state), await hash(browser), provider, new Date().toISOString()).first<{ verifier: string; returnTo: string }>();
        if (!saved) throw new ApiError("OAUTH_STATE_INVALID", 400);
        if(/^mobile:[\w-]{1,128}$/.test(saved.returnTo)){mobileId=saved.returnTo.slice(7);await mobileOAuthRequest(env,mobileId,provider);}
        returnTo = saved.returnTo === "/admin" && provider === "google" ? "/admin" : "/";
        const code = url.searchParams.get("code");
        if (!code || url.searchParams.has("error")) throw new ApiError("OAUTH_CANCELLED", 400);
        const body = new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: redirectUri, client_id: clientId!, code_verifier: saved.verifier });
        const headers: Record<string, string> = { "Content-Type": "application/x-www-form-urlencoded" };
        if (provider === "x") headers.Authorization = `Basic ${btoa(`${clientId}:${clientSecret}`)}`;
        else if (clientSecret && provider !== "vk") body.set("client_secret", clientSecret);
        if (provider === "vk") {
            const deviceId = url.searchParams.get("device_id"); if (!deviceId) throw new ApiError("OAUTH_PROVIDER_FAILED", 502);
            body.set("device_id", deviceId); body.set("state", state);
        }
        const tokens = await fetchObject(config.token, { method: "POST", headers, body });
        if (typeof tokens.access_token !== "string") throw new ApiError("OAUTH_PROVIDER_FAILED", 502);
        if (provider === "vk" && tokens.state !== state) throw new ApiError("OAUTH_STATE_INVALID", 400);
        let profile = await fetchObject(config.userinfo, provider === "vk"
            ? { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: clientId!, access_token: tokens.access_token }) }
            : { headers: { Authorization: `${provider === "yandex" ? "OAuth" : "Bearer"} ${tokens.access_token}` } });
        if (provider === "x" || provider === "vk") {
            const nested = profile[provider === "x" ? "data" : "user"];
            if (!nested || typeof nested !== "object") throw new ApiError("OAUTH_PROVIDER_FAILED", 502);
            profile = nested as Record<string, unknown>;
        }
        const subject = provider === "google" ? profile.sub : profile.sub ?? profile.id ?? profile.user_id;
        if (typeof subject !== "string" && typeof subject !== "number") throw new ApiError("OAUTH_PROVIDER_FAILED", 502);
        const displayName = profile.name ?? profile.display_name ?? [profile.first_name, profile.last_name].filter(Boolean).join(" ");
        let avatar: unknown = profile.picture ?? profile.profile_image_url ?? profile.avatar;
        if (provider === "yandex" && typeof profile.default_avatar_id === "string") avatar = `https://avatars.yandex.net/get-yapic/${encodeURIComponent(profile.default_avatar_id)}/islands-200`;
        const user = await upsertIdentity(db, provider, String(subject), (typeof displayName === "string" && displayName ? displayName : config.name).slice(0, 100), typeof avatar === "string" && avatar.startsWith("https://") ? avatar : null);
        const verifiedEmail = provider === "google" && profile.email_verified === true && typeof profile.email === "string" && profile.email.length <= 254 ? profile.email.trim().toLowerCase() : null;
        if (provider === "google") await db.prepare("UPDATE oauth_accounts SET email=?,email_verified=? WHERE user_id=? AND provider='google' AND subject=?").bind(verifiedEmail, verifiedEmail ? 1 : 0, user.id, String(subject)).run();
        if(mobileId)return new Response(null,{status:302,headers:{Location:await completeMobileOAuth(env,mobileId,provider,user),'Cache-Control':'no-store','Set-Cookie':cookie(request,'blizko_oauth','',0)}});
        const responseHeaders = new Headers({ Location: returnTo, "Cache-Control": "no-store" });
        responseHeaders.append("Set-Cookie", await createSession(request, db, user.id, { provider, verifiedEmail })); responseHeaders.append("Set-Cookie", cookie(request, "blizko_oauth", "", 0));
        return new Response(null, { status: 302, headers: responseHeaders });
    } catch (error) {
        const code = error instanceof ApiError ? error.code : "OAUTH_PROVIDER_FAILED";
        const status = error instanceof ApiError ? error.status : 502;
        if (status >= 500) console.error(JSON.stringify({ operation: "oauth", requestId: crypto.randomUUID(), status, code }));
        let location=`${returnTo.startsWith('mobile:')?'/':returnTo}?authError=${encodeURIComponent(code)}`;
        if(mobileId)try{location=await mobileOAuthError(env,mobileId,parts[1],code);}catch{/* Invalid/consumed requests never choose an untrusted redirect. */}
        return new Response(null, { status: 302, headers: { Location: location, "Cache-Control": "no-store", "Set-Cookie": cookie(request, "blizko_oauth", "", 0) } });
    }
}
