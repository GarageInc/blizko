import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fixture} from './server-fixture.ts';
import {handleApi} from '../lib/server/api.ts';
import {cleanupPendingTaskPhotos} from '../lib/server/task-photos.ts';

for(const identical of [false,true])test(`concurrent chat retry ${identical?'keeps one identical message':'rejects changed content'}`,async()=>{
 const f=fixture();try{
 const c=await f.identity('chat-c'),p=await f.professional('chat-p'),t=await f.task(c.cookie);
 await f.request(`tasks/${t.id}/bids`,'POST',{message:'Ready to help'},p.cookie);
 const original=f.db.prepare.bind(f.db);let arrived=0;let release!:()=>void;const barrier=new Promise<void>(r=>release=r);
 f.db.prepare=(sql:string)=>{const wrap=(statement:D1PreparedStatement):D1PreparedStatement=>new Proxy(statement,{get(target,key){if(key==='bind')return (...values:unknown[])=>wrap(target.bind(...values));if(key==='first')return async()=>{const row=await target.first();if(sql.startsWith('SELECT id,task_id AS taskId,thread_pro_id AS proId FROM messages WHERE sender_id=')){if(++arrived===2)release();await barrier;}return row;};return Reflect.get(target,key);}});return wrap(original(sql));};
 const responses=await Promise.all(['First message',identical?'First message':'Different message'].map(body=>f.request(`chats/${t.id}/${p.user.id}/messages`,'POST',{body,clientId:'same-operation-id'},p.cookie)));
 assert.deepEqual(responses.map(response=>response.status).sort(),identical?[200,201]:[201,409]);
 if(!identical)assert.equal(((await responses.find(response=>response.status===409)!.json()) as {error:{code:string}}).error.code,'IDEMPOTENCY_CONFLICT');
 assert.equal(f.sqlite.prepare("SELECT COUNT(*) AS n FROM messages WHERE kind='text'").get()!.n,1);
 }finally{f.sqlite.close();}
});

test('hidden completed tasks disappear from profile reviews and signed/anonymous rating aggregates',async()=>{
 const f=fixture();try{
 const c=await f.identity('review-c'),p=await f.professional('review-p'),t=await f.task(c.cookie);
 const bid=await(await f.request(`tasks/${t.id}/bids`,'POST',{message:'Ready to help'},p.cookie)).json() as {id:string};
 await f.request(`tasks/${t.id}/select`,'POST',{bidId:bid.id},c.cookie);await f.request(`tasks/${t.id}/complete`,'POST',{},p.cookie);await f.request(`tasks/${t.id}/confirm`,'POST',{},c.cookie);
 assert.equal((await f.request(`tasks/${t.id}/review`,'POST',{rating:5,comment:'Review of hidden task'},c.cookie)).status,201);
 const admin=await f.admin(),report=await(await f.request('reports','POST',{targetType:'task',targetId:t.id,reason:'Hide entire task content'},c.cookie)).json() as {id:string};
 assert.equal((await f.request(`admin/reports/${report.id}`,'PATCH',{resolution:'hide'},admin.cookie)).status,200);
 const detail=await(await f.request(`profiles/${p.user.id}`,'GET',undefined,admin.cookie)).json() as {reviews:unknown[];profile:{rating:number;reviewCount:number;completedCount:number}};
 assert.deepEqual(detail.reviews,[]);assert.equal(detail.profile.rating,0);assert.equal(detail.profile.reviewCount,0);assert.equal(detail.profile.completedCount,0);
 const guest=await(await f.request(`profiles?profileId=${p.user.id}`)).json() as {profiles:{rating:number;reviewCount:number}[]};assert.equal(guest.profiles[0].rating,0);assert.equal(guest.profiles[0].reviewCount,0);
 }finally{f.sqlite.close();}
});

async function photoFixture(){
 const f=fixture(),c=await f.identity('photo-c'),p=await f.professional('photo-p'),t=await f.task(c.cookie);
 const bid=await(await f.request(`tasks/${t.id}/bids`,'POST',{message:'Ready to help'},p.cookie)).json() as {id:string};
 const objects=new Map<string,Uint8Array>();let onDelete:()=>Promise<void>=async()=>{};
 f.env.BUCKET={put:async(key:string,value:Uint8Array)=>{objects.set(key,value);},get:async(key:string)=>objects.has(key)?{body:objects.get(key)}:null,delete:async(key:string)=>{await onDelete();objects.delete(key);}} as unknown as R2Bucket;
 const upload=()=>handleApi(new Request(`http://localhost/api/tasks/${t.id}/photos`,{method:'POST',headers:{Cookie:c.cookie,'Content-Type':'image/png','X-Client-Id':'audit-photo-client','X-File-Name':'test.png'},body:new Uint8Array([137,80,78,71,13,10,26,10,1])}),f.env);
 const response=await upload();assert.equal(response.status,201);const {photo}=await response.json() as {photo:{id:string}};
 return {...f,c,p,t,bid,photo,objects,upload,onDelete:(fn:()=>Promise<void>)=>{onDelete=fn;}};
}

test('photo deletion reservation blocks both assignment paths until object deletion finishes',async()=>{
 const f=await photoFixture();try{
 const route=`chats/${f.t.id}/${f.p.user.id}`;
 const proposed=await f.request(`${route}/quotes`,'POST',{labor:100,materials:0,travel:0,scope:'Replace leaking tap',appointmentAt:new Date(Date.now()+86400_000).toISOString()},f.p.cookie);
 assert.equal(proposed.status,201);const {quote}=await proposed.json() as {quote:{id:string}};
 f.onDelete(async()=>{
  assert.equal((await f.request(`tasks/${f.t.id}/select`,'POST',{bidId:f.bid.id},f.c.cookie)).status,409);
  assert.equal((await f.request(`${route}/quotes/${quote.id}/accept`,'POST',{},f.c.cookie)).status,409);
  assert.equal(f.objects.size,1);
 });
 assert.equal((await f.request(`task-photos/${f.photo.id}`,'DELETE',undefined,f.c.cookie)).status,200);
 assert.equal(f.objects.size,0);
 assert.equal((await f.request(`tasks/${f.t.id}/select`,'POST',{bidId:f.bid.id},f.c.cookie)).status,200);
 assert.equal((await f.request(`task-photos/${f.photo.id}`,'DELETE',undefined,f.c.cookie)).status,200);
 }finally{f.sqlite.close();}
});

test('assignment winning before photo deletion preserves the object and metadata',async()=>{
 const f=await photoFixture();try{
 const original=f.db.prepare.bind(f.db);let assigned=false;
 f.db.prepare=(sql:string)=>{const wrap=(statement:D1PreparedStatement):D1PreparedStatement=>new Proxy(statement,{get(target,key){if(key==='bind')return (...values:unknown[])=>wrap(target.bind(...values));if(key==='run'&&sql.startsWith("UPDATE task_photos SET deletion_state='pending'"))return async()=>{if(!assigned){assigned=true;assert.equal((await f.request(`tasks/${f.t.id}/select`,'POST',{bidId:f.bid.id},f.c.cookie)).status,200);}return target.run();};return Reflect.get(target,key);}});return wrap(original(sql));};
 f.onDelete(async()=>assert.fail('Assigned photo must not reach object deletion'));
 assert.equal((await f.request(`task-photos/${f.photo.id}`,'DELETE',undefined,f.c.cookie)).status,409);assert.equal(assigned,true);
 assert.equal(f.objects.size,1);assert.equal(f.sqlite.prepare('SELECT deletion_state AS state FROM task_photos WHERE id=?').get(f.photo.id)!.state,'active');
 }finally{f.sqlite.close();}
});

test('failed photo deletion remains visible and retries after cancellation/moderation; cleanup recovers abandoned pending deletion',async()=>{
 const f=await photoFixture();try{
 f.onDelete(async()=>{throw new Error('Simulated storage outage');});
 assert.equal((await f.request(`task-photos/${f.photo.id}`,'DELETE',undefined,f.c.cookie)).status,500);
 const listing=await(await f.request(`tasks/${f.t.id}/photos`,'GET',undefined,f.c.cookie)).json() as {photos:{id:string}[];canUpload:boolean};assert.equal(listing.canUpload,true);assert.equal(listing.photos[0].id,f.photo.id);
 assert.equal((await f.upload()).status,409);
 await f.request(`tasks/${f.t.id}/cancel`,'POST',{},f.c.cookie);f.sqlite.prepare('UPDATE tasks SET hidden=1 WHERE id=?').run(f.t.id);
 f.onDelete(async()=>{});
 assert.equal((await f.request(`task-photos/${f.photo.id}`,'DELETE',undefined,f.c.cookie)).status,200);
 assert.equal(f.objects.size,0);assert.equal(f.sqlite.prepare('SELECT name FROM task_photos WHERE id=?').get(f.photo.id)!.name,'');
 }finally{f.sqlite.close();}
 const abandoned=await photoFixture();try{
 abandoned.onDelete(async()=>{throw new Error('Simulated process interruption');});await abandoned.request(`task-photos/${abandoned.photo.id}`,'DELETE',undefined,abandoned.c.cookie);
 abandoned.onDelete(async()=>{});assert.equal(await cleanupPendingTaskPhotos(abandoned.env),1);assert.equal(await cleanupPendingTaskPhotos(abandoned.env),0);
 assert.equal((await abandoned.upload()).status,409);
 assert.equal((await abandoned.request(`tasks/${abandoned.t.id}/select`,'POST',{bidId:abandoned.bid.id},abandoned.c.cookie)).status,200);
 }finally{abandoned.sqlite.close();}
});

test('a delayed upload repair cannot resurrect a deleted photo object',async()=>{
 const f=await photoFixture();try{
  f.objects.clear();let deleted=false;
  f.env.BUCKET!.get=(async()=>{
   if(!deleted){deleted=true;assert.equal((await f.request(`task-photos/${f.photo.id}`,'DELETE',undefined,f.c.cookie)).status,200);}
   return null;
  }) as R2Bucket['get'];
  assert.equal((await f.upload()).status,409);
  assert.equal(f.objects.size,0);
  assert.equal(f.sqlite.prepare('SELECT deletion_state AS state FROM task_photos WHERE id=?').get(f.photo.id)!.state,'deleted');
 }finally{f.sqlite.close();}
});
