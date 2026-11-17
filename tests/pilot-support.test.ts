import type { ChatMessage } from '../lib/client/chat-text.ts';
import type { Task } from '../lib/server/contracts.ts';
import {test} from 'node:test';import assert from 'node:assert/strict';
import {fixture} from './server-fixture.ts';import {handleApi} from '../lib/server/api.ts';
import {notificationStatement,deliverNotifications,validatePushEndpoint} from '../lib/server/notifications.ts';import {runMaintenance} from '../lib/server/maintenance.ts';
function bucket(){const objects=new Map<string,Uint8Array>();return {objects,binding:{async put(k:string,v:Uint8Array){objects.set(k,v);},async get(k:string){return objects.has(k)?{body:objects.get(k)}:null;},async delete(k:string|string[]){for(const key of Array.isArray(k)?k:[k])objects.delete(key);}} as unknown as R2Bucket};}
const b64=(b:ArrayBuffer)=>Buffer.from(b).toString('base64url');
test('task photos are private, retry-safe, bounded and visible to matching professionals before a bid',async()=>{
 const f=fixture();try{const storage=bucket();f.env.BUCKET=storage.binding;const c=await f.identity('photos-c'),pro=await f.professional('photos-pro'),stranger=await f.identity('photos-stranger');const task=await f.task(c.cookie);const bytes=new Uint8Array([137,80,78,71,13,10,26,10,1,2]);const id=crypto.randomUUID();
 const upload=(clientId=id,body=bytes,cookie=c.cookie)=>handleApi(new Request(`http://localhost/api/tasks/${task.id}/photos`,{method:'POST',headers:{Origin:'http://localhost',Cookie:cookie,'Content-Type':'image/png','X-File-Name':'problem.png','X-Client-Id':clientId},body:body.slice().buffer}),f.env,false);
 assert.equal((await upload(id,bytes,pro.cookie)).status,403);assert.equal((await upload(id,new Uint8Array([1,2]))).status,415);
 const saved=await upload();assert.equal(saved.status,201);const photo=(await saved.json() as { photo: { id: string } }).photo;assert.equal((await upload()).status,200);assert.equal(storage.objects.size,1);
 assert.equal((await upload(id,new Uint8Array([...bytes,3]))).status,409);
 assert.equal((await f.request(`task-photos/${photo.id}`)).status,401);assert.equal((await f.request(`task-photos/${photo.id}`,'GET',undefined,stranger.cookie)).status,404);
 const visible=await f.request(`task-photos/${photo.id}`,'GET',undefined,pro.cookie);assert.equal(visible.status,200);assert.equal(visible.headers.get('Cache-Control'),'private, no-store');
 const privateTask=await f.request('tasks','POST',{title:'Private task photograph',description:'Private task for the invited professional',category:'plumbing',lat:55.75,lng:37.61,area:'Area',invitedProId:pro.user.id},c.cookie);const privateId=(await privateTask.json() as { task: Task }).task.id;const other=await f.professional('photos-other');assert.equal((await f.request(`tasks/${privateId}/photos`,'GET',undefined,other.cookie)).status,404);
 assert.equal((await f.request(`task-photos/${photo.id}`,'DELETE',{},c.cookie)).status,200);assert.equal(storage.objects.size,0);
 }finally{f.sqlite.close();}
});
test('push subscriptions reject internal endpoints, encrypted delivery drains once and expired endpoints are removed',async()=>{
 const f=fixture(),original=globalThis.fetch;try{const c=await f.identity('push-c');const keys=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);const pub=await crypto.subtle.exportKey('jwk',keys.publicKey),priv=await crypto.subtle.exportKey('jwk',keys.privateKey);f.env.VAPID_PUBLIC_KEY=Buffer.concat([Buffer.from([4]),Buffer.from(pub.x!,'base64url'),Buffer.from(pub.y!,'base64url')]).toString('base64url');f.env.VAPID_PRIVATE_KEY=priv.d;f.env.APP_ORIGIN='https://example.test';
 const receiver=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);const subscription={endpoint:'https://fcm.googleapis.com/fcm/send/test-subscription',keys:{p256dh:b64(await crypto.subtle.exportKey('raw',receiver.publicKey)),auth:Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString('base64url')},lang:'ru'};
 assert.throws(()=>validatePushEndpoint('https://127.0.0.1/push'));assert.throws(()=>validatePushEndpoint('https://fcm.googleapis.com.evil.test/push'));assert.equal((await f.request('notifications/subscriptions','POST',{...subscription,endpoint:'http://localhost'},c.cookie)).status,400);
 assert.equal((await f.request('notifications/subscriptions','POST',subscription,c.cookie)).status,200);
 await notificationStatement(f.db,c.user.id,null,'message','test-event').run();const inbox=(await (await f.request('notifications','GET',undefined,c.cookie)).json() as { unread: number });assert.equal(inbox.unread,1);
 let requests=0;globalThis.fetch=async(input,init)=>{requests++;assert.equal(String(input),subscription.endpoint);assert.match(String(new Headers(init?.headers).get('authorization')),/^vapid /);assert.equal(new Headers(init?.headers).get('content-encoding'),'aes128gcm');return new Response('',{status:201});};
 assert.equal((await deliverNotifications(f.env)).delivered,1);assert.equal((await deliverNotifications(f.env)).delivered,0);assert.equal(requests,1);
 const outsider=await f.identity('push-outsider');await f.request('notifications/read','POST',{ids:['test-event:'+c.user.id]},outsider.cookie);assert.equal((await (await f.request('notifications','GET',undefined,c.cookie)).json() as { unread: number }).unread,1);
 await f.request('notifications/read','POST',{ids:['test-event:'+c.user.id]},c.cookie);assert.equal((await (await f.request('notifications','GET',undefined,c.cookie)).json() as { unread: number }).unread,0);
 await notificationStatement(f.db,c.user.id,null,'bid','expired-event').run();globalThis.fetch=async()=>new Response(null,{status:410});await deliverNotifications(f.env);assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM push_subscriptions').get()!.n,0);
 }finally{globalThis.fetch=original;f.sqlite.close();}
});
test('global maintenance removes abandoned uploads without a returning uploader and preserves sent attachments',async()=>{
 const f=fixture();try{const storage=bucket();f.env.BUCKET=storage.binding;const c=await f.identity('cleanup-c'),p=await f.professional('cleanup-p'),task=await f.task(c.cookie);const old=new Date(Date.now()-48*3600_000).toISOString();
 await f.db.prepare('INSERT INTO messages(id,task_id,sender_id,body,created_at,thread_pro_id) VALUES(?,?,?,?,?,?)').bind('sent',task.id,c.user.id,'Receipt',old,p.user.id).run();
 for(const [id,message,at] of [['abandoned',null,old],['sent-file','sent',old],['recent',null,new Date().toISOString()]] as const){await f.db.prepare('INSERT INTO attachments(id,task_id,pro_id,uploader_id,message_id,object_key,name,mime,size,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)').bind(id,task.id,p.user.id,c.user.id,message,id,'receipt.png','image/png',1,at).run();storage.objects.set(id,new Uint8Array([1]));}
 assert.equal((await runMaintenance(f.env)).removed,1);assert.equal(storage.objects.has('abandoned'),false);assert.equal(storage.objects.has('sent-file'),true);assert.equal(storage.objects.has('recent'),true);
 }finally{f.sqlite.close();}
});
test('city search uses a fixed upstream, rounds returned locations and rejects invalid queries',async()=>{
 const f=fixture(),original=globalThis.fetch;try{let called=0;globalThis.fetch=async input=>{called++;const url=new URL(String(input));assert.equal(url.origin,'https://photon.komoot.io');assert.equal(url.searchParams.get('layer'),'city');return Response.json({features:[{properties:{name:'Test city',country:'Test country'},geometry:{coordinates:[37.611234,55.751234]}}]});};
 assert.equal((await f.request('locations?q=a')).status,400);const response=await f.request('locations?q=unique-city-fixture&lang=en');assert.equal(response.status,200);assert.deepEqual((await response.json() as { locations: { label: string; lat: number; lng: number }[] }).locations,[{label:'Test city, Test country',lat:55.75,lng:37.61}]);await f.request('locations?q=unique-city-fixture&lang=en');assert.equal(called,1);
 }finally{globalThis.fetch=original;f.sqlite.close();}
});

test('pilot metrics require the verified owner and count actual database results',async()=>{
 const f=fixture();try{const c=await f.identity('pilot-c');assert.equal((await f.request('admin/pilot')).status,401);assert.equal((await f.request('admin/pilot','GET',undefined,c.cookie)).status,403);const owner=await f.admin();await f.task(c.cookie);const response=await f.request('admin/pilot','GET',undefined,owner.cookie);assert.equal(response.status,200);const m=(await response.json() as { metrics: { requests: number; completed: number; firstReplyMinutes: number | null; professionals: number } }).metrics;assert.equal(m.requests,1);assert.equal(m.completed,0);assert.equal(m.firstReplyMinutes,null);assert.equal(m.professionals,0);
 }finally{f.sqlite.close();}
});

test('assignment, completion request and customer confirmation atomically notify the right participant',async()=>{
 const f=fixture();try{const c=await f.identity('lifecycle-c'),p=await f.professional('lifecycle-p'),task=await f.task(c.cookie);
 const bid=await f.request(`tasks/${task.id}/bids`,'POST',{message:'Ready to repair the tap'},p.cookie);const bidId=(await bid.json() as { id: string }).id;
 assert.equal((await f.request(`tasks/${task.id}/select`,'POST',{bidId},c.cookie)).status,200);
 assert.equal(f.sqlite.prepare("SELECT COUNT(*) AS n FROM notification_outbox WHERE user_id=? AND kind='task_assigned'").get(p.user.id)!.n,1);
 assert.equal((await f.request(`tasks/${task.id}/complete`,'POST',{},p.cookie)).status,200);
 assert.equal(f.sqlite.prepare("SELECT COUNT(*) AS n FROM notification_outbox WHERE user_id=? AND kind='completion_requested'").get(c.user.id)!.n,1);
 assert.equal((await f.request(`tasks/${task.id}/confirm`,'POST',{},p.cookie)).status,403);
 assert.equal((await f.request(`tasks/${task.id}/confirm`,'POST',{},c.cookie)).status,200);
 assert.equal(f.sqlite.prepare("SELECT COUNT(*) AS n FROM notification_outbox WHERE user_id=? AND kind='task_completed'").get(p.user.id)!.n,1);
 assert.deepEqual((await (await f.request(`tasks/${task.id}`,'GET',undefined,c.cookie)).json() as { messages: ChatMessage[] }).messages,[]);
 const history=(await (await f.request(`chats/${task.id}/${p.user.id}`,'GET',undefined,c.cookie)).json() as { messages: ChatMessage[] }).messages;assert.deepEqual(history.map((m)=>m.kind).sort(),['completion_requested','task_assigned','task_completed']);
 }finally{f.sqlite.close();}
});

test('reading a chat clears matching notification events without clearing another bidder conversation',async()=>{
 const f=fixture();try{const c=await f.identity('read-c'),a=await f.professional('read-a'),b=await f.professional('read-b'),task=await f.task(c.cookie);
 for(const pro of[a,b])await f.request(`tasks/${task.id}/bids`,'POST',{message:'Ready to help with the work'},pro.cookie);
 await f.request('notifications/read','POST',{taskId:task.id},c.cookie);
 const send=async(pro:typeof a)=>{const r=await f.request(`chats/${task.id}/${pro.user.id}/messages`,'POST',{body:'Please check these details',clientId:crypto.randomUUID()},pro.cookie);return(await r.json() as { message: ChatMessage }).message;};
 const ma=await send(a);await send(b);assert.equal((await(await f.request('notifications','GET',undefined,c.cookie)).json() as { unread: number }).unread,2);
 await f.request(`chats/${task.id}/${a.user.id}/read`,'POST',{messageId:ma.id},c.cookie);assert.equal((await(await f.request('notifications','GET',undefined,c.cookie)).json() as { unread: number }).unread,1);
 }finally{f.sqlite.close();}
});
