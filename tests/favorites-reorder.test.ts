import assert from 'node:assert/strict';
import test from 'node:test';
import {fixture} from './server-fixture.ts';
import type {Task} from '../lib/server/contracts.ts';
const body=async<T>(response:Response)=>await response.json() as T;
import {requestAccountDeletion,processAccountDeletion} from '../lib/server/account-deletion.ts';

test('favorites are private, idempotent, filterable and exclude hidden or closing professionals',async()=>{
 const f=fixture();try{const a=await f.identity('fav-a'),b=await f.identity('fav-b'),p=await f.professional('fav-p');
 assert.equal((await f.request(`favorites/${p.user.id}`,'POST',{})).status,401);
 for(let i=0;i<2;i++)assert.equal((await f.request(`favorites/${p.user.id}`,'POST',{},a.cookie)).status,200);
 assert.deepEqual((await body<{ids:string[]}>(await f.request('favorites','GET',undefined,a.cookie))).ids,[p.user.id]);
 assert.deepEqual((await body<{ids:string[]}>(await f.request('favorites','GET',undefined,b.cookie))).ids,[]);
 const list=await body<{profiles:{id:string}[]}>(await f.request('profiles?favorites=true&limit=1','GET',undefined,a.cookie));assert.equal(list.profiles[0].id,p.user.id);
 assert.equal((await f.request('profiles?favorites=true')).status,401);
 f.sqlite.prepare('UPDATE profiles SET hidden=1 WHERE id=?').run(p.user.id);assert.deepEqual((await body<{ids:string[]}>(await f.request('favorites','GET',undefined,a.cookie))).ids,[]);
 assert.equal((await f.request(`favorites/${p.user.id}`,'POST',{},b.cookie)).status,409);
 f.sqlite.prepare('UPDATE profiles SET hidden=0 WHERE id=?').run(p.user.id);await requestAccountDeletion(f.env,p.user.id);
 assert.deepEqual((await body<{profiles:unknown[]}>(await f.request('profiles?favorites=true','GET',undefined,a.cookie))).profiles,[]);
 for(let i=0;i<2;i++)assert.equal((await f.request(`favorites/${p.user.id}`,'DELETE',{},a.cookie)).status,200);
 }finally{f.sqlite.close();}
});
test('repeat order is an owner-only editable invitation draft; new order retains no prior agreement or files',async()=>{
 const f=fixture();try{const c=await f.identity('repeat-c'),stranger=await f.identity('repeat-x'),p=await f.professional('repeat-p'),t=await f.task(c.cookie);
 f.sqlite.prepare("UPDATE tasks SET status='completed',pro_id=?,accepted_quote_id='old-quote',completed_at=? WHERE id=?").run(p.user.id,new Date().toISOString(),t.id);
 assert.equal((await f.request(`tasks/${t.id}/reorder`,'GET',undefined,stranger.cookie)).status,403);
 const response=await f.request(`tasks/${t.id}/reorder`,'GET',undefined,c.cookie);assert.equal(response.status,200);const {draft}=await body<{draft:Record<string,unknown>}>(response);
 assert.equal(draft.invitedProId,p.user.id);for(const field of ['id','acceptedQuoteId','budget','preferredTime','photoIds','visitId'])assert.equal(field in draft,false);
 const created=await f.request('tasks','POST',{...draft,clientId:'repeat-order-key'},c.cookie);assert.equal(created.status,201);const next=(await body<{task:Task}>(created)).task;
 assert.notEqual(next.id,t.id);assert.equal(next.invitedProId,p.user.id);assert.equal(next.status,'open');assert.equal(next.acceptedQuoteId,null);
 assert.equal((await f.request(`tasks/${next.id}`,'GET',undefined,stranger.cookie)).status,404);
 assert.equal((await f.request('tasks','POST',{...draft,clientId:'repeat-order-key'},c.cookie)).status,200);
 f.sqlite.prepare('UPDATE profiles SET hidden=1 WHERE id=?').run(p.user.id);assert.equal((await f.request(`tasks/${t.id}/reorder`,'GET',undefined,c.cookie)).status,409);
 }finally{f.sqlite.close();}
});
test('deletion winning a selection race prevents assignment and late drafts/profile writes at the SQL boundary',async()=>{
 const f=fixture();try{const c=await f.identity('race-c'),p=await f.professional('race-p'),t=await f.task(c.cookie);const bid=(await body<{id:string}>(await f.request(`tasks/${t.id}/bids`,'POST',{message:'Ready for task'},p.cookie))).id;
 const original=f.db.batch.bind(f.db);let fired=false;
 f.db.batch=async statements=>{if(!fired){fired=true;await requestAccountDeletion(f.env,p.user.id);}return original(statements);};
 assert.equal((await f.request(`tasks/${t.id}/select`,'POST',{bidId:bid},c.cookie)).status,409);assert.equal(fired,true);assert.equal(f.sqlite.prepare('SELECT status FROM tasks WHERE id=?').get(t.id)!.status,'open');
 await assert.rejects(f.db.prepare("INSERT INTO user_drafts(id,user_id,device_hash,context,payload,revision,updated_at) VALUES('late',?,'d','profile:own','{}',1,'2026-01-01')").bind(p.user.id).run(),/ACCOUNT_NOT_ACTIVE/);
 }finally{f.sqlite.close();}
});
test('late attachment storage write is removed after account cleanup has completed',async()=>{
 const f=fixture();try{const c=await f.identity('file-c'),p=await f.professional('file-p'),t=await f.task(c.cookie);await f.request(`tasks/${t.id}/bids`,'POST',{message:'Ready'},p.cookie);const objects=new Map();let fired=false;
 f.env.BUCKET={put:async(key:string,bytes:Uint8Array)=>{if(!fired){fired=true;const deletion=await requestAccountDeletion(f.env,p.user.id) as {id:string};await processAccountDeletion(f.env,deletion.id);}objects.set(key,bytes);},delete:async(key:string)=>{objects.delete(key);},get:async()=>null} as unknown as R2Bucket;
 const request=new Request(`http://localhost/api/chats/${t.id}/${p.user.id}/attachments`,{method:'POST',headers:{Origin:'http://localhost',Cookie:p.cookie,'Content-Type':'image/png','X-Client-Id':'late-upload-key','X-File-Name':'test.png'},body:new Uint8Array([137,80,78,71,13,10,26,10,1])});const {handleApi}=await import('../lib/server/api.ts');
 const response=await handleApi(request,f.env);assert.equal(response.status,409);assert.equal(objects.size,0);
 }finally{f.sqlite.close();}
});
