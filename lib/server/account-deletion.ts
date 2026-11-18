import {ApiError,database,hash,json,readBody,textField} from './core.ts';
import {isAdminSession} from './auth.ts';
import type {User} from './contracts.ts';
const active="SELECT 1 FROM tasks WHERE (customer_id=? OR pro_id=?) AND status IN ('assigned','completion_requested','disputed')";
export const deletionRetentionNote='Удаляются данные профиля, собственные тексты и файлы, контакты входа и сессии. Сохраняются непрямые идентификаторы, суммы/даты общей истории и минимальные доказательства согласий; сроки их необходимого хранения проверяет оператор. Тексты других участников и внешние резервные копии не считаются удалёнными. Хеши прежних способов входа сохраняются для предотвращения восстановления удалённого аккаунта.';
export async function requestAccountDeletion(env:Cloudflare.Env,userId:string){
 const db=database(env),now=new Date().toISOString(),id=crypto.randomUUID();
 const identities=(await db.prepare('SELECT provider,subject FROM oauth_accounts WHERE user_id=?').bind(userId).all<{provider:string;subject:string}>()).results;
 const hashes=await Promise.all(identities.map(async a=>({provider:a.provider,digest:await hash(`${a.provider}:${a.subject}`)})));
 const guard="EXISTS(SELECT 1 FROM account_deletions WHERE user_id=?)";
 await db.batch([
  db.prepare(`INSERT INTO account_deletions(id,user_id,status,requested_at,updated_at,retention_note) SELECT ?,?,'pending',?,?,? WHERE NOT EXISTS(${active}) ON CONFLICT(user_id) DO NOTHING`).bind(id,userId,now,now,deletionRetentionNote,userId,userId),
  db.prepare(`UPDATE users SET account_state='deleting' WHERE id=? AND account_state='active' AND ${guard}`).bind(userId,userId),
  ...hashes.map(a=>db.prepare(`INSERT OR IGNORE INTO deleted_identities(provider,subject_hash,created_at) SELECT ?,?,? WHERE ${guard}`).bind(a.provider,a.digest,now,userId)),
  db.prepare(`DELETE FROM sessions WHERE user_id=? AND ${guard}`).bind(userId,userId),
  db.prepare(`UPDATE mobile_sessions SET revoked_at=COALESCE(revoked_at,?) WHERE user_id=? AND ${guard}`).bind(now,userId,userId),
  db.prepare(`DELETE FROM push_subscriptions WHERE user_id=? AND ${guard}`).bind(userId,userId),
  db.prepare(`UPDATE profiles SET hidden=1,available=0 WHERE id=? AND ${guard}`).bind(userId,userId),
  db.prepare(`UPDATE public_profiles SET published=0 WHERE pro_id=? AND ${guard}`).bind(userId,userId),
  db.prepare(`UPDATE tasks SET status='cancelled',hidden=1 WHERE status='open' AND (customer_id=? OR invited_pro_id=?) AND ${guard}`).bind(userId,userId,userId),
  db.prepare(`UPDATE neighborhood_visits SET status='cancelled' WHERE pro_id=? AND status='open' AND ${guard}`).bind(userId,userId),
 ]);
 const result=await db.prepare('SELECT id,status,retention_note AS retentionNote FROM account_deletions WHERE user_id=?').bind(userId).first();
 if(!result)throw new ApiError('ACTIVE_TASKS_REMAIN',409);
 return result;
}
export async function processAccountDeletion(env:Cloudflare.Env,id:string,limit=25){
 const db=database(env),row=await db.prepare('SELECT user_id AS userId,status FROM account_deletions WHERE id=?').bind(id).first<{userId:string;status:string}>();
 if(!row)throw new ApiError('NOT_FOUND',404);if(['held','completed'].includes(row.status))return {id,status:row.status};
 const u=row.userId,now=new Date().toISOString();
 const guard="EXISTS(SELECT 1 FROM account_deletions WHERE id=? AND status='processing')";
 const statements=[
  db.prepare(`UPDATE account_deletions SET status='blocked',updated_at=? WHERE id=? AND status IN ('pending','blocked') AND EXISTS(${active})`).bind(now,id,u,u),
  // Maintenance serves the oldest attempt first, including jobs waiting for a writer or storage retry.
  db.prepare(`UPDATE account_deletions SET status='processing',updated_at=? WHERE id=? AND status IN ('pending','blocked','processing') AND NOT EXISTS(${active})`).bind(now,id,u,u),
 ];
 // Queue exact storage keys in the same transaction BEFORE dropping their references.
 for(const [table,owner,key] of [['attachments','uploader_id','object_key'],['task_photos','uploader_id','object_key'],['public_profiles','pro_id','photo_key'],['account_uploads','user_id','object_key'],['portfolio_photos','pro_id','object_key']] as const){
  statements.push(db.prepare(`INSERT OR IGNORE INTO account_deletion_objects(id,key,request_id,status,attempts) SELECT lower(hex(randomblob(16))),${key},?,'queued',0 FROM ${table} WHERE ${owner}=? AND ${key} IS NOT NULL AND ${key}!='' AND ${guard}`).bind(id,u,id));
 }
 const cleanup:[string,unknown[]][]=[
  ['DELETE FROM portfolio_photos WHERE pro_id=?',[u]],
  ['DELETE FROM attachments WHERE uploader_id=?',[u]],['DELETE FROM task_photos WHERE uploader_id=?',[u]],['DELETE FROM public_profiles WHERE pro_id=?',[u]],
  ['DELETE FROM profile_imports WHERE user_id=?',[u]],['DELETE FROM user_drafts WHERE user_id=?',[u]],['DELETE FROM checkins WHERE pro_id=? OR task_id IN(SELECT id FROM tasks WHERE customer_id=?)',[u,u]],
  ['DELETE FROM push_subscriptions WHERE user_id=?',[u]],['DELETE FROM notification_outbox WHERE user_id=?',[u]],['DELETE FROM chat_reads WHERE user_id=?',[u]],['DELETE FROM entitlements WHERE user_id=?',[u]],
  ['DELETE FROM favorites WHERE user_id=? OR pro_id=?',[u,u]],
  ["UPDATE profiles SET hidden=1,available=0,bio='',area='',lat=0,lng=0,price_from=0 WHERE id=?",[u]],
  ["UPDATE tasks SET title='Удалённый заказ',description='',area='',lat=0,lng=0,preferred_time=NULL,replacement_reason=NULL,dispute_reason=NULL,share_location=0,hidden=1,request_hash=NULL WHERE customer_id=?",[u]],
  ["UPDATE neighborhood_visits SET area='',lat=0,lng=0,request_hash=NULL WHERE pro_id=?",[u]],
  ["UPDATE messages SET body='[Удалено владельцем аккаунта]' WHERE sender_id=?",[u]],
  ["UPDATE bids SET message='' WHERE pro_id=?",[u]],
  ["UPDATE chat_quotes SET scope='[Удалено владельцем аккаунта]',request_hash=NULL WHERE pro_id=?",[u]],
  ["UPDATE reviews SET comment='',hidden=1 WHERE author_id=?",[u]],
  ["UPDATE reports SET reason='[Удалено владельцем аккаунта]' WHERE reporter_id=?",[u]],
  ["UPDATE consent_receipts SET scope='{}',revoked_at=COALESCE(revoked_at,?) WHERE user_id=?",[now,u]],
  ["DELETE FROM email_outbox WHERE subscription_id IN(SELECT id FROM email_subscriptions WHERE email IN(SELECT lower(email) FROM oauth_accounts WHERE user_id=? AND email_verified=1))",[u]],
  ["UPDATE email_subscriptions SET status='unsubscribed',email='deleted-'||id||'@example.invalid',advertising_consent=0,processing_consent=0,confirmation_hash=NULL,confirmation_expires_at=NULL,unsubscribe_ciphertext=NULL,unsubscribed_at=COALESCE(unsubscribed_at,?) WHERE email IN(SELECT lower(email) FROM oauth_accounts WHERE user_id=? AND email_verified=1)",[now,u]],
  ["DELETE FROM account_uploads WHERE user_id=? AND status='finished'",[u]],
  ['DELETE FROM mobile_sessions WHERE user_id=?',[u]],['DELETE FROM mobile_auth_requests WHERE user_id=?',[u]],['DELETE FROM oauth_accounts WHERE user_id=?',[u]],['DELETE FROM sessions WHERE user_id=?',[u]],
  ["UPDATE users SET name='Удалённый аккаунт',avatar_url=NULL WHERE id=?",[u]],
 ];
 for(const [sql,args] of cleanup)statements.push(db.prepare(`${sql.replace(' WHERE ',' WHERE (')}) AND ${guard}`).bind(...args,id));
 await db.batch(statements);
 const pending=(await db.prepare("SELECT id,key FROM account_deletion_objects WHERE request_id=? AND (status='queued' OR (status='deleting' AND lease_until<?)) LIMIT ?").bind(id,now,Math.max(1,Math.min(100,limit))).all<{id:string;key:string}>()).results;
 for(const object of pending){const lease=new Date(Date.now()+60000).toISOString();const claimed=await db.prepare("UPDATE account_deletion_objects SET status='deleting',attempts=attempts+1,lease_until=? WHERE id=? AND (status='queued' OR (status='deleting' AND lease_until<?))").bind(lease,object.id,new Date().toISOString()).run();if(!claimed.meta.changes)continue;
  try{if(!env.BUCKET)throw new Error();await env.BUCKET.delete(object.key);await db.prepare("UPDATE account_deletion_objects SET status='deleted',lease_until=NULL,last_error=NULL,key='deleted:'||id WHERE id=? AND lease_until=?").bind(object.id,lease).run();}
  catch{await db.prepare("UPDATE account_deletion_objects SET status='queued',lease_until=NULL,last_error='OBJECT_DELETE_FAILED' WHERE id=? AND lease_until=?").bind(object.id,lease).run();}
 }
 await db.batch([
  db.prepare(`UPDATE users SET account_state='deleted',deleted_at=? WHERE id=? AND ${guard} AND NOT EXISTS(SELECT 1 FROM account_uploads WHERE user_id=users.id AND status='writing') AND NOT EXISTS(SELECT 1 FROM account_deletion_objects WHERE request_id=? AND status!='deleted') AND NOT EXISTS(${active})`).bind(new Date().toISOString(),u,id,id,u,u),
  db.prepare("UPDATE account_deletions SET status='completed',completed_at=?,updated_at=? WHERE id=? AND status='processing' AND EXISTS(SELECT 1 FROM users WHERE id=? AND account_state='deleted')").bind(new Date().toISOString(),new Date().toISOString(),id,u),
 ]);
 return db.prepare('SELECT id,status,retention_note AS retentionNote FROM account_deletions WHERE id=?').bind(id).first();
}
export async function maintainAccountDeletions(env:Cloudflare.Env,limit=5){const rows=(await database(env).prepare("SELECT id FROM account_deletions WHERE status IN ('pending','processing','blocked') ORDER BY updated_at LIMIT ?").bind(Math.min(20,limit)).all<{id:string}>()).results;for(const row of rows)await processAccountDeletion(env,row.id);return {processed:rows.length};}
export async function handleAccountDeletion(request:Request,env:Cloudflare.Env,user:User|null,path:string):Promise<Response|null>{
 const receipt=path.match(/^account\/deletion\/([\w-]{1,128})$/);
 if(receipt&&request.method==='GET'){
  // Receipt UUID is a private read capability; expose no account, reason or file keys.
  const result=await database(env).prepare('SELECT status,completed_at AS completedAt FROM account_deletions WHERE id=?').bind(receipt[1]).first();
  if(!result)throw new ApiError('NOT_FOUND',404);return json(result);
 }
 if(path!=='account/deletion'&&!path.startsWith('legal/admin/deletions'))return null;if(!user)throw new ApiError('AUTH_REQUIRED',401);const db=database(env);
 if(path==='account/deletion'){
  if(request.method==='GET')return json({account:{id:user.id,name:user.name},activeTasks:(await db.prepare("SELECT id,status FROM tasks WHERE (customer_id=? OR pro_id=?) AND status IN ('assigned','completion_requested','disputed')").bind(user.id,user.id).all()).results,deletion:await db.prepare('SELECT id,status,reason,retention_note AS retentionNote FROM account_deletions WHERE user_id=?').bind(user.id).first()});
  if(request.method==='POST'){const input=await readBody(request);if(input.confirm!==true)throw new ApiError('DELETION_CONFIRMATION_REQUIRED');if(input.expectedOwnerId!==user.id)throw new ApiError('ACCOUNT_CHANGED',409);return json(await requestAccountDeletion(env,user.id),202,{'Set-Cookie':'blizko_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Secure'});}
 }
 if(path.startsWith('legal/admin/deletions')){
  if(!await isAdminSession(request,env,user))throw new ApiError('FORBIDDEN',403);
  if(path==='legal/admin/deletions'&&request.method==='GET')return json({deletions:(await db.prepare("SELECT id,user_id AS userId,status,reason,requested_at AS requestedAt,retention_note AS retentionNote,(SELECT COUNT(*) FROM account_deletion_objects o WHERE o.request_id=account_deletions.id AND o.status!='deleted') AS pendingObjects,(SELECT COUNT(*) FROM account_uploads up WHERE up.user_id=account_deletions.user_id AND up.status='writing') AS pendingUploads FROM account_deletions ORDER BY requested_at DESC LIMIT 100").all()).results});
  const match=path.match(/^legal\/admin\/deletions\/([\w-]{1,128})$/);
  if(match&&request.method==='POST'){const body=await readBody(request),reason=textField(body.reason,1000,5);if(!['hold','process','resolve-uploads'].includes(String(body.action)))throw new ApiError('INVALID_INPUT');
   if(body.action==='resolve-uploads'){
    if(body.confirmUploadsStopped!==true)throw new ApiError('UPLOAD_STOP_CONFIRMATION_REQUIRED');
    const job=await db.prepare("SELECT user_id AS userId FROM account_deletions WHERE id=? AND status IN ('pending','blocked','held','processing')").bind(match[1]).first<{userId:string}>();if(!job)throw new ApiError('NOT_FOUND',404);
    await db.batch([
     db.prepare("UPDATE account_uploads SET status='finished' WHERE user_id=? AND status='writing' AND started_at<?").bind(job.userId,new Date(Date.now()-15*60000).toISOString()),
     db.prepare('UPDATE account_deletions SET reason=?,updated_at=? WHERE id=?').bind(reason,new Date().toISOString(),match[1]),
    ]);return json({ok:true});
   }
   const result=await db.prepare("UPDATE account_deletions SET status=?,reason=?,updated_at=? WHERE id=? AND status IN ('pending','blocked','held')").bind(body.action==='hold'?'held':'pending',reason,new Date().toISOString(),match[1]).run();
   if(!result.meta.changes){const existing=await db.prepare('SELECT status FROM account_deletions WHERE id=?').bind(match[1]).first<{status:string}>();if(!existing)throw new ApiError('NOT_FOUND',404);if(body.action==='hold'||existing.status!=='processing')throw new ApiError('INVALID_STATE',409);await db.prepare("UPDATE account_deletions SET reason=?,updated_at=? WHERE id=? AND status='processing'").bind(reason,new Date().toISOString(),match[1]).run();}
   return json(body.action==='process'?await processAccountDeletion(env,match[1]):{id:match[1],status:'held'});
  }
 }
 throw new ApiError('NOT_FOUND',404);
}
