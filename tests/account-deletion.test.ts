import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fixture} from './server-fixture.ts';
import {handleAccountDeletion,requestAccountDeletion,processAccountDeletion} from '../lib/server/account-deletion.ts';
import {currentUser,upsertIdentity} from '../lib/server/auth.ts';
import {ApiError} from '../lib/server/core.ts';
const req=(path:string,body:unknown,cookie?:string)=>new Request(`http://localhost/api/${path}`,{method:'POST',headers:{'Content-Type':'application/json',Origin:'http://localhost',...(cookie?{Cookie:cookie}:{})},body:JSON.stringify(body)});
async function requestId(f:ReturnType<typeof fixture>,id:string){return (await requestAccountDeletion(f.env,id) as {id:string}).id;}

test('request conceals discovery, revokes sessions, cancels open tasks and keeps a single receipt',async()=>{const f=fixture();try{const actor=await f.professional('erase-pro'),task=await f.task(actor.cookie);const id=await requestId(f,actor.user.id);assert.equal(await requestId(f,actor.user.id),id);
 assert.equal(f.sqlite.prepare('SELECT hidden FROM profiles WHERE id=?').get(actor.user.id)!.hidden,1);assert.equal(f.sqlite.prepare('SELECT status FROM tasks WHERE id=?').get(task.id)!.status,'cancelled');assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM sessions WHERE user_id=?').get(actor.user.id)!.n,0);
 assert.equal(await currentUser(new Request('http://localhost',{headers:{Cookie:actor.cookie}}),f.env,false),null);assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM deleted_identities').get()!.n,1);
 await processAccountDeletion(f.env,id);assert.equal(f.sqlite.prepare('SELECT account_state FROM users WHERE id=?').get(actor.user.id)!.account_state,'deleted');assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM oauth_accounts WHERE user_id=?').get(actor.user.id)!.n,0);
 await assert.rejects(upsertIdentity(f.db,'test','erase-pro','New name',null));
}finally{f.sqlite.close();}});

test('assigned, completion requested and disputed work blocks erasure until existing work is resolved',async()=>{for(const status of ['assigned','completion_requested','disputed']){const f=fixture();try{const customer=await f.identity('customer'),pro=await f.professional('worker'),task=await f.task(customer.cookie);f.sqlite.prepare('UPDATE tasks SET status=?,pro_id=? WHERE id=?').run(status,pro.user.id,task.id);await assert.rejects(requestId(f,pro.user.id),e=>e instanceof ApiError&&e.code==='ACTIVE_TASKS_REMAIN');assert.equal(f.sqlite.prepare('SELECT account_state FROM users WHERE id=?').get(pro.user.id)!.account_state,'active');assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM sessions WHERE user_id=?').get(pro.user.id)!.n,1);assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM account_deletions').get()!.n,0);assert.notEqual(f.sqlite.prepare('SELECT name FROM users WHERE id=?').get(pro.user.id)!.name,'Удалённый аккаунт');f.sqlite.prepare("UPDATE tasks SET status='completed' WHERE id=?").run(task.id);const id=await requestId(f,pro.user.id);await processAccountDeletion(f.env,id);assert.equal(f.sqlite.prepare('SELECT status FROM account_deletions WHERE id=?').get(id)!.status,'completed');assert.ok(f.sqlite.prepare('SELECT id FROM tasks WHERE id=?').get(task.id));}finally{f.sqlite.close();}}});

test('objects are durably queued before metadata removal; failure and expired leases resume without false completion',async()=>{const f=fixture();try{const actor=await f.professional('files-pro');f.sqlite.prepare("INSERT INTO public_profiles(pro_id,published,name,bio,city,city_key,updated_at,photo_key) VALUES(?,0,'Private name','Private bio','City','city','2026-01-01','example-object')").run(actor.user.id);let fail=true,calls=0;f.env.BUCKET={delete:async()=>{calls++;if(fail)throw new Error('synthetic storage failure');}} as unknown as R2Bucket;
 const id=await requestId(f,actor.user.id);await processAccountDeletion(f.env,id);assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM public_profiles').get()!.n,0);assert.equal(f.sqlite.prepare('SELECT status FROM account_deletions WHERE id=?').get(id)!.status,'processing');assert.equal(f.sqlite.prepare('SELECT status FROM account_deletion_objects').get()!.status,'queued');assert.equal(f.sqlite.prepare('SELECT account_state FROM users WHERE id=?').get(actor.user.id)!.account_state,'deleting');
 f.sqlite.prepare("UPDATE account_deletion_objects SET status='deleting',lease_until='2000-01-01'").run();fail=false;await processAccountDeletion(f.env,id);assert.equal(calls,2);assert.equal(f.sqlite.prepare('SELECT status FROM account_deletions WHERE id=?').get(id)!.status,'completed');await processAccountDeletion(f.env,id);assert.equal(calls,2);
}finally{f.sqlite.close();}});

test('cleanup rollback retains private object references and does not call storage',async()=>{const f=fixture();try{const actor=await f.professional('rollback-pro');f.sqlite.prepare("INSERT INTO public_profiles(pro_id,published,name,bio,city,city_key,updated_at,photo_key) VALUES(?,0,'Private','Private bio','City','city','2026-01-01','example-object')").run(actor.user.id);const id=await requestId(f,actor.user.id);let calls=0;f.env.BUCKET={delete:async()=>{calls++;}} as unknown as R2Bucket;f.env.DB=new Proxy(f.db,{get(target,key){if(key==='batch')return (statements:D1PreparedStatement[])=>target.batch([...statements,target.prepare('UPDATE nonexistent_deletion_test_table SET id=1')]);const value=Reflect.get(target,key);return typeof value==='function'?value.bind(target):value;}});await assert.rejects(processAccountDeletion(f.env,id));assert.equal(calls,0);assert.equal(f.sqlite.prepare('SELECT photo_key FROM public_profiles').get()!.photo_key,'example-object');assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM account_deletion_objects').get()!.n,0);
}finally{f.sqlite.close();}});

test('only Google-authorized admin can hold and resume deletion with an explicit reason',async()=>{const f=fixture();try{const actor=await f.identity('held-user'),stranger=await f.identity('stranger'),id=await requestId(f,actor.user.id),path=`legal/admin/deletions/${id}`;
 await assert.rejects(handleAccountDeletion(req(path,{action:'hold',reason:'Review active request'},stranger.cookie),f.env,stranger.user,path),e=>e instanceof ApiError&&e.status===403);
 const admin=await f.admin();await handleAccountDeletion(req(path,{action:'hold',reason:'Review retention scope'},admin.cookie),f.env,admin.user,path);await processAccountDeletion(f.env,id);assert.equal(f.sqlite.prepare('SELECT status FROM account_deletions WHERE id=?').get(id)!.status,'held');await handleAccountDeletion(req(path,{action:'process',reason:'Review completed; proceed'},admin.cookie),f.env,admin.user,path);assert.equal(f.sqlite.prepare('SELECT status FROM account_deletions WHERE id=?').get(id)!.status,'completed');assert.match(String(f.sqlite.prepare('SELECT retention_note FROM account_deletions WHERE id=?').get(id)!.retention_note),/резервные копии/);
}finally{f.sqlite.close();}});

test('receipt supports signed-out progress without exposing identity, reason or object keys; rights remain available when collection is closed',async()=>{
 const f=fixture();try{const actor=await f.identity('receipt-owner');f.env.LEGAL_READY='false';
 assert.equal((await f.request('account/deletion','POST',{confirm:false},actor.cookie)).status,400);
 assert.equal((await f.request('account/deletion','GET',undefined,actor.cookie)).status,200);
 const response=await f.request('account/deletion','POST',{confirm:true,expectedOwnerId:actor.user.id},actor.cookie);assert.equal(response.status,202);const {id}=await response.json() as {id:string};
 const receipt=await f.request(`account/deletion/${id}`);assert.equal(receipt.status,200);assert.deepEqual(Object.keys(await receipt.json() as object).sort(),['completedAt','status']);
 await processAccountDeletion(f.env,id);assert.equal((await(await f.request(`account/deletion/${id}`)).json() as {status:string}).status,'completed');
 assert.equal((await f.request('account/deletion/not-a-receipt')).status,404);
 }finally{f.sqlite.close();}
});

test('stale account-deletion form cannot delete a different cookie account',async()=>{
 const f=fixture();try{const a=await f.identity('delete-form-a'),b=await f.identity('delete-form-b');
 const response=await f.request('account/deletion','POST',{confirm:true,expectedOwnerId:a.user.id},b.cookie);assert.equal(response.status,409);assert.equal((await response.json() as {error:{code:string}}).error.code,'ACCOUNT_CHANGED');
 assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM account_deletions').get()!.n,0);assert.equal(f.sqlite.prepare('SELECT account_state FROM users WHERE id=?').get(b.user.id)!.account_state,'active');
 }finally{f.sqlite.close();}
});
