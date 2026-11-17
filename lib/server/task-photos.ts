import {putAccountObject} from './account-upload.ts';
import { ApiError, hash, json, textField } from './core.ts';
import type { User } from './contracts.ts';
interface Photo {id:string;taskId:string;uploaderId:string;objectKey:string;name:string;mime:string;size:number;clientId:string|null;deletionState:'active'|'pending'|'deleted'}
async function permission(db:D1Database,taskId:string,user:User|null){
    if(!user)throw new ApiError('AUTH_REQUIRED',401);
    const task=await db.prepare('SELECT customer_id AS customerId,pro_id AS proId,invited_pro_id AS invitedProId,category,status FROM tasks WHERE id=? AND hidden=0').bind(taskId).first<{customerId:string;proId:string|null;invitedProId:string|null;category:string;status:string}>();
    if(!task)throw new ApiError('NOT_FOUND',404);
    const participant=task.customerId===user.id||task.proId===user.id;
    const pro=await db.prepare('SELECT id FROM profiles WHERE id=? AND hidden=0 AND (category=? OR id=?)').bind(user.id,task.category,task.invitedProId).first();
    if(!participant&&(!pro||task.status!=='open'||(task.invitedProId&&task.invitedProId!==user.id)))throw new ApiError('NOT_FOUND',404);
    return {task,canUpload:task.customerId===user.id&&task.status==='open'};
}
export async function readPhoto(request:Request){
    const max=8*1024*1024;if(Number(request.headers.get('content-length'))>max)throw new ApiError('FILE_TOO_LARGE',413);
    const reader=request.body?.getReader();if(!reader)throw new ApiError('INVALID_FILE');const chunks:Uint8Array[]=[];let size=0;
    for(;;){const value=await reader.read();if(value.done)break;size+=value.value.length;if(size>max){await reader.cancel();throw new ApiError('FILE_TOO_LARGE',413);}chunks.push(value.value);}
    const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
    const mime=request.headers.get('content-type')?.split(';')[0];const ascii=(a:number,b:number)=>new TextDecoder().decode(bytes.slice(a,b));
    const valid=mime==='image/jpeg'?bytes[0]===255&&bytes[1]===216&&bytes[2]===255:mime==='image/png'?bytes.slice(0,8).join(',')==='137,80,78,71,13,10,26,10':mime==='image/webp'?ascii(0,4)==='RIFF'&&ascii(8,12)==='WEBP':false;
    if(!valid)throw new ApiError('UNSUPPORTED_FILE',415);
    let name;try{name=decodeURIComponent(request.headers.get('x-file-name')||'photo');}catch{throw new ApiError('INVALID_INPUT');}
    name=textField(name,180).replace(/[\x00-\x1f\x7f/\\]/g,'_');return {bytes,size,mime:mime!,name};
}
const result=(row:{id:string;name:string;mime:string;size:number})=>({...row,url:`/api/task-photos/${row.id}`});
export async function handleTaskPhotos(request:Request,env:Cloudflare.Env,user:User|null,path:string):Promise<Response|null>{
    const match=path.match(/^tasks\/([^/]+)\/photos$/),fileMatch=path.match(/^task-photos\/([^/]+)$/);if(!match&&!fileMatch)return null;
    const db=env.DB!;const method=request.method;
    if(match){
        const taskId=match[1];const access=await permission(db,taskId,user);
        if(method==='GET'){const photos=(await db.prepare("SELECT id,name,mime,size FROM task_photos WHERE task_id=? AND deletion_state<>'deleted' ORDER BY created_at,id LIMIT 6").bind(taskId).all<{id:string;name:string;mime:string;size:number}>()).results;return json({photos:photos.map(result),canUpload:access.canUpload});}
        if(method!=='POST')throw new ApiError('NOT_FOUND',404);if(!access.canUpload)throw new ApiError('FORBIDDEN',403);if(!env.BUCKET)throw new ApiError('STORAGE_UNAVAILABLE',503);
        const clientId=textField(request.headers.get('x-client-id'),100);if(!/^[\w-]{8,100}$/.test(clientId))throw new ApiError('INVALID_INPUT');
        const file=await readPhoto(request);const digest=await crypto.subtle.digest('SHA-256',file.bytes);const checksum=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
        const id=await hash(JSON.stringify([user!.id,clientId,taskId,file.name,file.mime,checksum]));const existing=await db.prepare('SELECT id,task_id AS taskId,name,mime,size,deletion_state AS deletionState FROM task_photos WHERE uploader_id=? AND client_id=?').bind(user!.id,clientId).first<{id:string;taskId:string;name:string;mime:string;size:number;deletionState:string}>();
        if(existing){if(existing.deletionState!=='active')throw new ApiError('IDEMPOTENCY_CONFLICT',409);if(existing.id!==id||existing.taskId!==taskId||existing.mime!==file.mime||existing.name!==file.name)throw new ApiError('IDEMPOTENCY_CONFLICT',409);const photo={id:existing.id,name:existing.name,mime:existing.mime,size:existing.size};if(!await env.BUCKET.get(`task-photo/${id}`)){
                await putAccountObject(env,user!.id,`task-photo/${id}`,file.bytes,{httpMetadata:{contentType:file.mime}});
                // A repair can outlive deletion. Tombstones prevent key reuse, so
                // remove any object restored after deletion reserved this identity.
                const live=await db.prepare("SELECT id FROM task_photos WHERE id=? AND deletion_state='active'").bind(id).first();
                if(!live){await env.BUCKET.delete(`task-photo/${id}`);throw new ApiError('IDEMPOTENCY_CONFLICT',409);}
            }return json({photo:result(photo)});}
        const objectKey=`task-photo/${id}`;const now=new Date().toISOString();
        // Stable object identity makes repeated puts safe; only committed metadata is listed.
        await putAccountObject(env,user!.id,objectKey,file.bytes,{httpMetadata:{contentType:file.mime}});
        let inserted:D1Result;
        try { inserted=await db.prepare(`INSERT INTO task_photos(id,task_id,uploader_id,object_key,name,mime,size,created_at,client_id) SELECT ?,?,?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM task_photos WHERE task_id=? AND deletion_state<>'deleted')<6 AND EXISTS(SELECT 1 FROM tasks WHERE id=? AND customer_id=? AND status='open' AND hidden=0) AND COALESCE((SELECT SUM(size) FROM task_photos WHERE uploader_id=? AND created_at>=? AND deletion_state<>'deleted'),0)+?<=83886080 ON CONFLICT(uploader_id,client_id) DO NOTHING`).bind(id,taskId,user!.id,objectKey,file.name,file.mime,file.size,now,clientId,taskId,taskId,user!.id,user!.id,`${now.slice(0,10)}T00:00:00.000Z`,file.size).run(); }
        catch(error){const committed=await db.prepare('SELECT id FROM task_photos WHERE id=?').bind(id).first().catch(()=>({id}));if(!committed)await env.BUCKET.delete(objectKey);throw error;}
        if(!inserted.meta.changes){const retry=await db.prepare('SELECT id,deletion_state AS deletionState FROM task_photos WHERE uploader_id=? AND client_id=?').bind(user!.id,clientId).first<{id:string;deletionState:string}>();if(retry?.id===id){if(retry.deletionState!=='active'){await env.BUCKET.delete(objectKey);throw new ApiError('IDEMPOTENCY_CONFLICT',409);}return json({photo:result({id,...file,bytes:undefined} as {id:string;name:string;mime:string;size:number})});}await env.BUCKET.delete(objectKey);throw new ApiError(retry?'IDEMPOTENCY_CONFLICT':'PHOTO_LIMIT',409);}
        return json({photo:result({id,name:file.name,mime:file.mime,size:file.size})},201);
    }
    const photo=await db.prepare('SELECT id,task_id AS taskId,uploader_id AS uploaderId,object_key AS objectKey,name,mime,size,deletion_state AS deletionState FROM task_photos WHERE id=?').bind(fileMatch![1]).first<Photo>();if(!photo)throw new ApiError('NOT_FOUND',404);
    if(method==='DELETE'){
        if(!user)throw new ApiError('AUTH_REQUIRED',401);
        if(photo.uploaderId!==user.id)throw new ApiError('FORBIDDEN',403);
        if(photo.deletionState==='deleted')return json({ok:true});
        if(!env.BUCKET)throw new ApiError('STORAGE_UNAVAILABLE',503);
        // Reserve in SQLite before touching R2. Both assignment paths exclude pending rows.
        // An existing pending operation can finish even after cancellation/moderation.
        const reserved=await db.prepare(`UPDATE task_photos SET deletion_state='pending' WHERE id=? AND uploader_id=? AND (deletion_state='pending' OR (deletion_state='active' AND EXISTS(SELECT 1 FROM tasks WHERE id=task_photos.task_id AND customer_id=? AND status='open' AND hidden=0)))`).bind(photo.id,user.id,user.id).run();
        if(!reserved.meta.changes)throw new ApiError('INVALID_STATE',409);
        await finishPhotoDeletion(env,photo);
        return json({ok:true});
    }
    if(photo.deletionState==='deleted')throw new ApiError('NOT_FOUND',404);
    await permission(db,photo.taskId,user);if(!env.BUCKET)throw new ApiError('STORAGE_UNAVAILABLE',503);
    if(method==='GET'){const object=await env.BUCKET.get(photo.objectKey);if(!object)throw new ApiError('NOT_FOUND',404);return new Response(object.body,{headers:{'Content-Type':photo.mime,'Content-Length':String(photo.size),'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox"}});}
    throw new ApiError('NOT_FOUND',404);
}
async function finishPhotoDeletion(env:Cloudflare.Env,photo:{id:string;objectKey:string}) {
    await env.BUCKET!.delete(photo.objectKey);
    // Keep the retry identity, but not file metadata, so an old concurrent DELETE cannot
    // remove a fresh upload recreated with the same clientId/object key.
    await env.DB!.prepare("UPDATE task_photos SET deletion_state='deleted',object_key='',name='',mime='',size=0 WHERE id=? AND deletion_state='pending'").bind(photo.id).run();
}
export async function cleanupPendingTaskPhotos(env:Cloudflare.Env,limit=20) {
    if(!env.DB||!env.BUCKET)return 0;
    const rows=(await env.DB.prepare("SELECT id,object_key AS objectKey FROM task_photos WHERE deletion_state='pending' ORDER BY created_at,id LIMIT ?").bind(Math.min(100,Math.max(1,limit))).all<{id:string;objectKey:string}>()).results;
    for(const photo of rows)await finishPhotoDeletion(env,photo);
    return rows.length;
}
