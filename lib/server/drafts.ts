import type {User} from './contracts.ts';
import {ApiError,json,numberField,readBody,textField} from './core.ts';
import {browserDevice} from './device.ts';
export async function handleDrafts(request:Request,env:Cloudflare.Env,user:User|null,path:string):Promise<Response|null>{
    if(!path.startsWith('drafts/'))return null;
    if(!user)throw new ApiError('AUTH_REQUIRED',401);
    const owner=request.headers.get('X-Draft-Owner');
    if((request.method==='POST'||owner!==null)&&owner!==user.id)throw new ApiError('DRAFT_OWNER_CHANGED',409);
    let context:string;try{context=decodeURIComponent(path.slice(7));}catch{throw new ApiError('INVALID_INPUT');}if(!/^(task:new|profile:own|chat:[\w-]{1,128}:[\w-]{1,128}|task:[\w-]{1,128})$/.test(context))throw new ApiError('INVALID_INPUT');
    const device=await browserDevice(request),db=env.DB!;const id=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([user.id,device.hash,context])));const key=Array.from(new Uint8Array(id),v=>v.toString(16).padStart(2,'0')).join('');
    if(request.method==='GET'){
        const row=await db.prepare('SELECT payload,revision,updated_at AS updatedAt FROM user_drafts WHERE id=? AND user_id=? AND device_hash=?').bind(key,user.id,device.hash).first<{payload:string;revision:number;updatedAt:string}>();
        return json({draft:row?JSON.parse(row.payload):null,revision:row?.revision||0,updatedAt:row?.updatedAt||null},200,device.setCookie?{'Set-Cookie':device.setCookie}:{});
    }
    if(request.method!=='POST')throw new ApiError('NOT_FOUND',404);
    if(device.setCookie)throw new ApiError('DRAFT_RESTORE_REQUIRED',409);
    const input=await readBody(request);const expected=numberField(input.expectedRevision,0,1e9);if(!Number.isInteger(expected))throw new ApiError('INVALID_INPUT');
    const draft=input.draft;if(draft!==null&&(!draft||typeof draft!=='object'||Array.isArray(draft)))throw new ApiError('INVALID_INPUT');
    const payload=JSON.stringify(draft);textField(payload,12000);const now=new Date().toISOString();
    const result=await db.prepare(`INSERT INTO user_drafts(id,user_id,device_hash,context,payload,revision,updated_at)
        SELECT ?,?,?,?,?,1,? WHERE (?=0 OR EXISTS(SELECT 1 FROM user_drafts WHERE id=? AND revision=?)) AND (EXISTS(SELECT 1 FROM user_drafts WHERE id=?) OR (SELECT COUNT(*) FROM user_drafts WHERE user_id=? AND device_hash=?)<100)
        ON CONFLICT(id) DO UPDATE SET payload=excluded.payload,revision=user_drafts.revision+1,updated_at=excluded.updated_at WHERE user_drafts.revision=?`).bind(key,user.id,device.hash,context,payload,now,expected,key,expected,key,user.id,device.hash,expected).run();
    if(!result.meta.changes)throw new ApiError('DRAFT_CHANGED',409);
    return json({ok:true,revision:expected+1,updatedAt:now});
}
