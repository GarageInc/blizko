import {ApiError} from './core.ts';
// Reserve BEFORE storage I/O. A terminated writer remains visible to deletion
// processing; no timeout silently assumes an external write has stopped.
export async function putAccountObject(env:Cloudflare.Env,userId:string,key:string,bytes:Uint8Array,options:R2PutOptions){
 const db=env.DB!,bucket=env.BUCKET!,id=crypto.randomUUID();
 const reserved=await db.prepare("INSERT INTO account_uploads(id,user_id,object_key,status,started_at) SELECT ?,?,?,'writing',? WHERE EXISTS(SELECT 1 FROM users WHERE id=? AND account_state='active')").bind(id,userId,key,new Date().toISOString(),userId).run();
 if(!reserved.meta.changes)throw new ApiError('ACCOUNT_NOT_ACTIVE',409);
 let failure:unknown;
 try{await bucket.put(key,bytes,options);}catch(error){failure=error;}
 const active=await db.prepare("SELECT id FROM users WHERE id=? AND account_state='active'").bind(userId).first();
 if(!active){
  await db.batch([
   db.prepare("INSERT INTO account_deletion_objects(id,key,request_id,status,attempts) SELECT ?,?,id,'queued',0 FROM account_deletions WHERE user_id=? ON CONFLICT(key) DO UPDATE SET status='queued',lease_until=NULL").bind(crypto.randomUUID(),key,userId),
   db.prepare("UPDATE account_deletions SET status='processing',completed_at=NULL,updated_at=? WHERE user_id=? AND status<>'held'").bind(new Date().toISOString(),userId),
  ]);
  // Compensation is best effort only AFTER a durable retry has been recorded.
  try{await bucket.delete(key);}catch{/* maintenance owns the persisted retry */}
 }
 await db.prepare("UPDATE account_uploads SET status='finished' WHERE id=?").bind(id).run();
 if(!active)throw new ApiError('ACCOUNT_NOT_ACTIVE',409);
 if(failure)throw failure;
}
