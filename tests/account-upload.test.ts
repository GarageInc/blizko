import assert from 'node:assert/strict';
import test from 'node:test';
import{fixture}from'./server-fixture.ts';
import{putAccountObject}from'../lib/server/account-upload.ts';
import{requestAccountDeletion,processAccountDeletion,handleAccountDeletion}from'../lib/server/account-deletion.ts';

test('late storage write and failed compensation stay queued and cannot falsely complete deletion',async()=>{
 const f=fixture();try{const actor=await f.identity('late-storage'),objects=new Map<string,Uint8Array>();let deletionId='',failDelete=true;
 f.env.BUCKET={put:async(key:string,bytes:Uint8Array)=>{const job=await requestAccountDeletion(f.env,actor.user.id) as {id:string};deletionId=job.id;const status=await processAccountDeletion(f.env,job.id) as {status:string};assert.equal(status.status,'processing');objects.set(key,bytes);},delete:async(key:string)=>{if(failDelete)throw new Error('Storage unavailable');objects.delete(key);}} as unknown as R2Bucket;
 await assert.rejects(putAccountObject(f.env,actor.user.id,'private-late-object',new Uint8Array([1]),{}),/ACCOUNT_NOT_ACTIVE/);
 assert.equal(objects.size,1);assert.equal(f.sqlite.prepare('SELECT status FROM account_deletions').get()!.status,'processing');assert.ok(Number(f.sqlite.prepare("SELECT COUNT(*) AS n FROM account_deletion_objects WHERE status!='deleted'").get()!.n)>0);
 failDelete=false;await processAccountDeletion(f.env,deletionId);assert.equal(objects.size,0);assert.equal(f.sqlite.prepare('SELECT status FROM account_deletions').get()!.status,'completed');
 }finally{f.sqlite.close();}
});
test('a crashed writer needs explicit authorized confirmation before deletion may finish',async()=>{
 const f=fixture();try{const actor=await f.identity('crashed-writer');f.env.BUCKET={delete:async()=>{}} as unknown as R2Bucket;
 f.sqlite.prepare("INSERT INTO account_uploads(id,user_id,object_key,status,started_at) VALUES('crashed',?,'private-key','writing',?)").run(actor.user.id,new Date().toISOString());const job=await requestAccountDeletion(f.env,actor.user.id) as {id:string};await processAccountDeletion(f.env,job.id);assert.equal(f.sqlite.prepare('SELECT status FROM account_deletions').get()!.status,'processing');
 const admin=await f.admin(),path=`legal/admin/deletions/${job.id}`,req=(body:unknown)=>new Request('http://localhost/api/'+path,{method:'POST',headers:{'Content-Type':'application/json',Cookie:admin.cookie},body:JSON.stringify(body)});
 await assert.rejects(handleAccountDeletion(req({action:'resolve-uploads',reason:'Checked storage writers'}),f.env,admin.user,path),/UPLOAD_STOP_CONFIRMATION_REQUIRED/);
 await handleAccountDeletion(req({action:'resolve-uploads',reason:'Checked storage writers',confirmUploadsStopped:true}),f.env,admin.user,path);assert.equal(f.sqlite.prepare('SELECT status FROM account_uploads').get()!.status,'writing');
 f.sqlite.prepare("UPDATE account_uploads SET started_at='2000-01-01'").run();await handleAccountDeletion(req({action:'resolve-uploads',reason:'Verified process stopped and external write ended',confirmUploadsStopped:true}),f.env,admin.user,path);await processAccountDeletion(f.env,job.id);assert.equal(f.sqlite.prepare('SELECT status FROM account_deletions').get()!.status,'completed');
 }finally{f.sqlite.close();}
});
