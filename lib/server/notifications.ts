import {legalReadiness} from "./legal.ts";
import { browserDevice } from "./device.ts";
import { buildPushPayload } from '@block65/webcrypto-web-push';
import { ApiError, hash, json, readBody, textField } from './core.ts';
import type { User } from './contracts.ts';

type Bind = string | number | null;
export function notificationStatement(db:D1Database,userId:string,taskId:string|null,kind:string,eventId:string,guard?:{sql:string;bindings:Bind[]}) {
    return db.prepare(`INSERT OR IGNORE INTO notification_outbox(id,user_id,task_id,kind,created_at) SELECT ?,?,?,?,?${guard?` WHERE ${guard.sql}`:''}`)
        .bind(`${eventId}:${userId}`,userId,taskId,kind,new Date().toISOString(),...(guard?.bindings||[]));
}
export function validatePushEndpoint(value:unknown) {
    const endpoint=textField(value,2048);let url:URL;try{url=new URL(endpoint);}catch{throw new ApiError('INVALID_SUBSCRIPTION');}
    const host=url.hostname;
    const allowed=host==='fcm.googleapis.com'||host==='web.push.apple.com'||host==='updates.push.services.mozilla.com'||host.endsWith('.push.services.mozilla.com')||host.endsWith('.notify.windows.com')||host.endsWith('.wns.windows.com');
    if(url.protocol!=='https:'||url.username||url.password||url.port||url.hash||!allowed)throw new ApiError('INVALID_SUBSCRIPTION');
    return endpoint;
}
function decodeKey(value:unknown,size:number) {
    const key=textField(value,200);if(!/^[A-Za-z0-9_-]+$/.test(key))throw new ApiError('INVALID_SUBSCRIPTION');
    try{const bytes=Uint8Array.from(atob(key.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));if(bytes.length!==size||(size===65&&bytes[0]!==4))throw new Error();}catch{throw new ApiError('INVALID_SUBSCRIPTION');}return key;
}
export async function handleNotifications(request:Request,env:Cloudflare.Env,user:User|null,path:string):Promise<Response|null> {
    if(path!=='notifications'&&!path.startsWith('notifications/'))return null;
    if(!user)throw new ApiError('AUTH_REQUIRED',401);const db=env.DB!;
    if(request.method==='GET'&&path==='notifications'){
        const rows=(await db.prepare('SELECT id,task_id AS taskId,kind,created_at AS createdAt,read_at AS readAt FROM notification_outbox WHERE user_id=? ORDER BY created_at DESC,id DESC LIMIT 100').bind(user.id).all()).results;
        const counts=await db.prepare('SELECT (SELECT COUNT(*) FROM notification_outbox WHERE user_id=? AND read_at IS NULL) AS unread,(SELECT COUNT(*) FROM push_subscriptions WHERE user_id=?) AS subscriptionCount').bind(user.id,user.id).first();
        const device=await browserDevice(request);const subscribed=device.setCookie?null:await db.prepare("SELECT id FROM push_subscriptions WHERE user_id=? AND device_hash=? LIMIT 1").bind(user.id,device.hash).first();
        return json({notifications:rows,...counts,deviceSubscribed:Boolean(subscribed),pushConfigured:Boolean(env.VAPID_PUBLIC_KEY&&env.VAPID_PRIVATE_KEY&&env.APP_ORIGIN),publicKey:env.VAPID_PUBLIC_KEY||null});
    }
    if(request.method==='POST'&&path==='notifications/read'){
        const input=await readBody(request);const now=new Date().toISOString();
        if(input.taskId){const taskId=textField(input.taskId,100);await db.prepare('UPDATE notification_outbox SET read_at=? WHERE user_id=? AND task_id=? AND read_at IS NULL').bind(now,user.id,taskId).run();}
        else if(Array.isArray(input.ids)&&input.ids.length>0&&input.ids.length<=100){const ids=input.ids.map(v=>textField(v,240));await db.prepare(`UPDATE notification_outbox SET read_at=? WHERE user_id=? AND id IN (${ids.map(()=>'?').join(',')})`).bind(now,user.id,...ids).run();}
        else throw new ApiError('INVALID_INPUT');return json({ok:true});
    }
    if(path==='notifications/subscriptions'&&request.method==='POST'){
        if(!env.VAPID_PUBLIC_KEY||!env.VAPID_PRIVATE_KEY)throw new ApiError('PUSH_UNAVAILABLE',503);
        const input=await readBody(request);const endpoint=validatePushEndpoint(input.endpoint);const keys=input.keys as Record<string,unknown>|undefined;
        const p256dh=decodeKey(keys?.p256dh,65),auth=decodeKey(keys?.auth,16);const lang=['ru','en','de'].includes(String(input.lang))?String(input.lang):'en';
        const id=await hash(endpoint);const now=new Date().toISOString();const device=await browserDevice(request);
        const result=await db.prepare(`INSERT INTO push_subscriptions(id,user_id,endpoint,p256dh,auth,lang,created_at,device_hash) SELECT ?,?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM push_subscriptions WHERE user_id=?)<5 OR EXISTS(SELECT 1 FROM push_subscriptions WHERE id=? AND user_id=?) ON CONFLICT(endpoint) DO UPDATE SET user_id=excluded.user_id,p256dh=excluded.p256dh,auth=excluded.auth,lang=excluded.lang,created_at=excluded.created_at,device_hash=excluded.device_hash`).bind(id,user.id,endpoint,p256dh,auth,lang,now,device.hash,user.id,id,user.id).run();
        if(!result.meta.changes)throw new ApiError('SUBSCRIPTION_LIMIT',429);
        // Opt-in concerns future alerts; older events remain unread in the application.
        await db.prepare('UPDATE notification_outbox SET delivered_at=? WHERE user_id=? AND delivered_at IS NULL AND created_at<?').bind(now,user.id,now).run();return json({ok:true},200,device.setCookie?{'Set-Cookie':device.setCookie}:{});
    }
    if(path==='notifications/subscriptions'&&request.method==='DELETE'){
        const input=await readBody(request);const endpoint=validatePushEndpoint(input.endpoint);await db.prepare('DELETE FROM push_subscriptions WHERE user_id=? AND endpoint=?').bind(user.id,endpoint).run();return json({ok:true});
    }
    throw new ApiError('NOT_FOUND',404);
}
const copy={ru:['Близко','Есть обновление по вашему заказу. Откройте приложение.'],en:['Blizko','There is an update about your task. Open the app.'],de:['Blizko','Es gibt Neuigkeiten zu Ihrem Auftrag. Öffnen Sie die App.']};
export async function deliverNotifications(env:Cloudflare.Env,limit=2) {
    if(!legalReadiness(env).ready)return {delivered:0};
    if(!env.DB||!env.VAPID_PUBLIC_KEY||!env.VAPID_PRIVATE_KEY||!env.APP_ORIGIN)return {delivered:0};
    const db=env.DB;const now=new Date().toISOString();
    const rows=(await db.prepare(`SELECT id,user_id AS userId,task_id AS taskId,kind,attempts FROM notification_outbox WHERE delivered_at IS NULL AND attempts<8 AND (next_attempt_at IS NULL OR next_attempt_at<=?) AND (lease_until IS NULL OR lease_until<?) AND EXISTS(SELECT 1 FROM push_subscriptions WHERE user_id=notification_outbox.user_id) ORDER BY created_at LIMIT ?`).bind(now,now,Math.min(50,limit)).all<{id:string;userId:string;taskId:string|null;kind:string;attempts:number}>()).results;
    let delivered=0;
    for(const row of rows){
        const claimed=await db.prepare('UPDATE notification_outbox SET lease_until=?,attempts=attempts+1 WHERE id=? AND delivered_at IS NULL AND (lease_until IS NULL OR lease_until<?)').bind(new Date(Date.now()+60_000).toISOString(),row.id,now).run();if(!claimed.meta.changes)continue;
        const subscriptions=(await db.prepare('SELECT id,endpoint,p256dh,auth,lang FROM push_subscriptions WHERE user_id=? LIMIT 5').bind(row.userId).all<{id:string;endpoint:string;p256dh:string;auth:string;lang:keyof typeof copy}>()).results;
        let failed=false;
        await Promise.all(subscriptions.map(async sub=>{
            try{
                validatePushEndpoint(sub.endpoint);const words=copy[sub.lang]||copy.en;
                const payload=await buildPushPayload({data:JSON.stringify({title:words[0],body:words[1],tag:row.id,url:row.taskId?`/?tab=mine&task=${encodeURIComponent(row.taskId)}`:'/?tab=chats'}),options:{ttl:3600}},{endpoint:sub.endpoint,expirationTime:null,keys:{p256dh:sub.p256dh,auth:sub.auth}},{subject:env.APP_ORIGIN,publicKey:env.VAPID_PUBLIC_KEY,privateKey:env.VAPID_PRIVATE_KEY});
                const response=await fetch(sub.endpoint,{...payload,redirect:'manual',signal:AbortSignal.timeout(5000)});
                if(response.status===404||response.status===410)await db.prepare('DELETE FROM push_subscriptions WHERE id=?').bind(sub.id).run();
                else if(response.ok)await db.prepare('UPDATE push_subscriptions SET last_used_at=? WHERE id=?').bind(now,sub.id).run();
                else failed=true;
            }catch{failed=true;console.error(JSON.stringify({operation:'push.delivery',code:'PUSH_DELIVERY_FAILED'}));}
        }));
        if(!failed){await db.prepare('UPDATE notification_outbox SET delivered_at=?,lease_until=NULL WHERE id=?').bind(now,row.id).run();delivered++;}
        else await db.prepare('UPDATE notification_outbox SET lease_until=NULL,next_attempt_at=? WHERE id=?').bind(new Date(Date.now()+Math.min(3600_000,30_000*2**row.attempts)).toISOString(),row.id).run();
    }
    return {delivered};
}

/** Place immediately after a conditional task transition in the same D1 batch. */
export function taskEventStatements(db:D1Database,taskId:string,senderId:string,kind:string,now:string){
    const eventId=crypto.randomUUID();
    return [
        db.prepare("INSERT INTO messages(id,task_id,thread_pro_id,sender_id,body,created_at,kind) SELECT ?,id,pro_id,?,?,?,? FROM tasks WHERE id=? AND pro_id IS NOT NULL AND changes()>0").bind(eventId,senderId,kind,now,kind,taskId),
        db.prepare("INSERT OR IGNORE INTO notification_outbox(id,user_id,task_id,kind,created_at) SELECT ?,CASE WHEN customer_id=? THEN pro_id ELSE customer_id END,id,?,? FROM tasks WHERE id=? AND EXISTS(SELECT 1 FROM messages WHERE id=?)").bind(eventId+':notification',senderId,kind,now,taskId,eventId)
    ];
}
