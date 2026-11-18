import {ApiError,database,hash,isLocalDevelopment,json,randomToken,readBody,textField} from './core.ts';
import {requireLegalReady} from './legal.ts';
import type {AuthProvider,User} from './contracts.ts';
const accessMilliseconds=15*60_000;
const requestLifetime=10*60_000;
function nativeRedirect(env:Cloudflare.Env,value:string){
    const allowed=(env.MOBILE_REDIRECT_URIS||'blizko://auth/callback').split(',').map(item=>item.trim());
    if(!allowed.includes(value))throw new ApiError('INVALID_MOBILE_REDIRECT');
    const url=new URL(value);
    if(url.search||url.hash||url.username||url.password||!['https:','blizko:'].includes(url.protocol))throw new ApiError('INVALID_MOBILE_REDIRECT');
    return value;
}
interface Pending {id:string;provider:string;redirectUri:string;state:string;challenge:string;userId:string|null;expiresAt:string}
export async function mobileOAuthRequest(env:Cloudflare.Env,id:string,provider:string){
    const row=await database(env).prepare('SELECT id,provider,redirect_uri AS redirectUri,state,code_challenge AS challenge,user_id AS userId,expires_at AS expiresAt FROM mobile_auth_requests WHERE id=? AND provider=? AND expires_at>? AND user_id IS NULL').bind(id,provider,new Date().toISOString()).first<Pending>();
    if(!row)throw new ApiError('MOBILE_AUTH_INVALID');nativeRedirect(env,row.redirectUri);return row;
}
export async function completeMobileOAuth(env:Cloudflare.Env,id:string,provider:string,user:User){
    const pending=await mobileOAuthRequest(env,id,provider),code=randomToken();
    const result=await database(env).prepare("UPDATE mobile_auth_requests SET user_id=?,code_hash=?,code_expires_at=? WHERE id=? AND provider=? AND user_id IS NULL AND expires_at>? AND EXISTS(SELECT 1 FROM users WHERE id=? AND account_state='active')").bind(user.id,await hash(code),new Date(Date.now()+60_000).toISOString(),id,provider,new Date().toISOString(),user.id).run();
    if(!result.meta.changes)throw new ApiError('MOBILE_AUTH_INVALID');
    const target=new URL(pending.redirectUri);target.search=new URLSearchParams({code,state:pending.state}).toString();return target.toString();
}
export async function mobileOAuthError(env:Cloudflare.Env,id:string,provider:string,error:string){
    const pending=await mobileOAuthRequest(env,id,provider);const target=new URL(pending.redirectUri);target.search=new URLSearchParams({error,state:pending.state}).toString();return target.toString();
}
export async function mobileUser(request:Request,env:Cloudflare.Env):Promise<User|null>{
    const authorization=request.headers.get('authorization');if(!authorization)return null;
    const match=authorization.match(/^Bearer ([A-Za-z0-9_-]{43})$/);if(!match)throw new ApiError('AUTH_REQUIRED',401);
    const user=await database(env).prepare("SELECT u.id,u.name,u.role,u.avatar_url AS avatarUrl FROM mobile_sessions s JOIN users u ON u.id=s.user_id WHERE s.access_hash=? AND s.revoked_at IS NULL AND s.expires_at>? AND s.refresh_expires_at>? AND u.account_state='active'").bind(await hash(match[1]),new Date().toISOString(),new Date().toISOString()).first<User>();
    if(!user)throw new ApiError('AUTH_REQUIRED',401);return user;
}
export async function revokeMobileBearer(request:Request,env:Cloudflare.Env){
    const token=request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1];if(!token)return;
    await database(env).prepare('UPDATE mobile_sessions SET revoked_at=COALESCE(revoked_at,?) WHERE family_id IN(SELECT family_id FROM mobile_sessions WHERE access_hash=?)').bind(new Date().toISOString(),await hash(token)).run();
}
function credentials(){return {id:crypto.randomUUID(),accessToken:randomToken(),refreshToken:randomToken()};}
async function tokens(env:Cloudflare.Env,value:ReturnType<typeof credentials>,userId:string){
    const user=await database(env).prepare("SELECT id,name,role,avatar_url AS avatarUrl FROM users WHERE id=? AND account_state='active'").bind(userId).first<User>();
    if(!user)throw new ApiError('AUTH_REQUIRED',401);
    return json({accessToken:value.accessToken,refreshToken:value.refreshToken,expiresIn:900,user});
}
export async function handleMobileAuth(request:Request,env:Cloudflare.Env,development:boolean,available:AuthProvider[],path:string):Promise<Response|null>{
    if(!path.startsWith('mobile/auth/'))return null;
    const db=database(env),url=new URL(request.url),action=path.slice('mobile/auth/'.length),now=new Date().toISOString();
    if(action==='start'&&request.method==='GET'){
        if(!isLocalDevelopment(request,development))requireLegalReady(env);
        const provider=textField(url.searchParams.get('provider'),20),challenge=textField(url.searchParams.get('code_challenge'),43,43),state=textField(url.searchParams.get('state'),128,16),redirect=nativeRedirect(env,textField(url.searchParams.get('redirect_uri'),500));
        if(!/^[\w-]{43}$/.test(challenge)||!/[\w-]/.test(state)||!/^[\w-]+$/.test(state))throw new ApiError('INVALID_INPUT');
        if(!available.some(item=>item.id===provider&&item.available))throw new ApiError('OAUTH_UNAVAILABLE',503);
        const origin=env.APP_ORIGIN?new URL(env.APP_ORIGIN).origin:url.origin;
        if(!isLocalDevelopment(request,development)&&(origin!==url.origin||new URL(origin).protocol!=='https:'))throw new ApiError('INVALID_AUTH_ORIGIN');
        const id=crypto.randomUUID();const result=await db.prepare('INSERT INTO mobile_auth_requests(id,provider,code_challenge,redirect_uri,state,created_at,expires_at) SELECT ?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM mobile_auth_requests WHERE expires_at>?)<5000').bind(id,provider,challenge,redirect,state,now,new Date(Date.now()+requestLifetime).toISOString(),now).run();
        if(!result.meta.changes)throw new ApiError('AUTH_LIMIT',429);
        return json({url:`${origin}/auth/${provider}/start?mobileRequest=${id}`});
    }
    if(request.method!=='POST')throw new ApiError('NOT_FOUND',404);
    const input=await readBody(request);
    if(action==='exchange'){
        const code=textField(input.code,43,43),verifier=textField(input.code_verifier,128,43),redirect=nativeRedirect(env,textField(input.redirect_uri,500));
        if(!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier))throw new ApiError('INVALID_INPUT');
        const challenge=await hash(verifier),codeHash=await hash(code);
        const pending=await db.prepare("SELECT id,user_id AS userId FROM mobile_auth_requests WHERE code_hash=? AND code_challenge=? AND redirect_uri=? AND consumed_at IS NULL AND code_expires_at>? AND expires_at>? AND user_id IS NOT NULL").bind(codeHash,challenge,redirect,now,now).first<{id:string;userId:string}>();
        if(!pending)throw new ApiError('AUTH_CODE_INVALID',401);
        const value=credentials(),accessHash=await hash(value.accessToken),refreshHash=await hash(value.refreshToken);
        const results=await db.batch([
            db.prepare("UPDATE mobile_auth_requests SET consumed_at=? WHERE id=? AND code_hash=? AND code_challenge=? AND redirect_uri=? AND consumed_at IS NULL AND code_expires_at>? AND expires_at>? AND EXISTS(SELECT 1 FROM users WHERE id=mobile_auth_requests.user_id AND account_state='active')").bind(now,pending.id,codeHash,challenge,redirect,now,now),
            db.prepare("INSERT INTO mobile_sessions(id,user_id,family_id,access_hash,refresh_hash,expires_at,refresh_expires_at,created_at) SELECT ?,?,?,?,?,?,?,? WHERE changes()>0").bind(value.id,pending.userId,value.id,accessHash,refreshHash,new Date(Date.now()+accessMilliseconds).toISOString(),new Date(Date.now()+30*86400_000).toISOString(),now),
        ]);
        if(!results[1].meta.changes)throw new ApiError('AUTH_CODE_INVALID',401);
        return tokens(env,value,pending.userId);
    }
    if(action==='refresh'||action==='logout'){
        const token=textField(input.refreshToken,43,43),tokenHash=await hash(token);
        const row=await db.prepare('SELECT id,user_id AS userId,family_id AS familyId,refresh_expires_at AS refreshExpiresAt,revoked_at AS revokedAt FROM mobile_sessions WHERE refresh_hash=?').bind(tokenHash).first<{id:string;userId:string;familyId:string;refreshExpiresAt:string;revokedAt:string|null}>();
        if(action==='logout'){
            if(row)await db.prepare('UPDATE mobile_sessions SET revoked_at=COALESCE(revoked_at,?) WHERE family_id=?').bind(now,row.familyId).run();
            return json({ok:true});
        }
        if(!row||row.refreshExpiresAt<=now)throw new ApiError('AUTH_REQUIRED',401);
        if(row.revokedAt){await db.prepare('UPDATE mobile_sessions SET revoked_at=COALESCE(revoked_at,?) WHERE family_id=?').bind(now,row.familyId).run();throw new ApiError('TOKEN_REUSED',401);}
        const value=credentials(),accessHash=await hash(value.accessToken),refreshHash=await hash(value.refreshToken);
        const results=await db.batch([
            db.prepare("UPDATE mobile_sessions SET revoked_at=? WHERE id=? AND refresh_hash=? AND revoked_at IS NULL AND refresh_expires_at>? AND EXISTS(SELECT 1 FROM users WHERE id=mobile_sessions.user_id AND account_state='active')").bind(now,row.id,tokenHash,now),
            db.prepare("INSERT INTO mobile_sessions(id,user_id,family_id,access_hash,refresh_hash,expires_at,refresh_expires_at,created_at) SELECT ?,?,?,?,?,?,?,? WHERE changes()>0").bind(value.id,row.userId,row.familyId,accessHash,refreshHash,new Date(Math.min(Date.now()+accessMilliseconds,Date.parse(row.refreshExpiresAt))).toISOString(),row.refreshExpiresAt,now),
        ]);
        if(!results[1].meta.changes){await db.prepare('UPDATE mobile_sessions SET revoked_at=COALESCE(revoked_at,?) WHERE family_id=?').bind(now,row.familyId).run();throw new ApiError('TOKEN_REUSED',401);}
        return tokens(env,value,row.userId);
    }
    throw new ApiError('NOT_FOUND',404);
}
