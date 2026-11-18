import {ApiError,hash,json} from './core.ts';
import {readPhoto} from './task-photos.ts';
import {putAccountObject} from './account-upload.ts';
import {requireLegalReady,requireConsent,consentText} from './legal.ts';
import type {User} from './contracts.ts';
const visible="x.status='published' AND p.hidden=0 AND u.account_state='active' AND c.revoked_at IS NULL AND c.expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now')";
const joins='FROM portfolio_photos x JOIN profiles p ON p.id=x.pro_id JOIN users u ON u.id=p.id JOIN consent_receipts c ON c.id=x.consent_id';
export async function cleanupPortfolio(env:Cloudflare.Env){
 const db=env.DB!;await db.prepare("UPDATE portfolio_photos SET status='deleting' WHERE status IN ('uploading','published') AND (EXISTS(SELECT 1 FROM consent_receipts c WHERE c.id=consent_id AND (c.revoked_at IS NOT NULL OR c.expires_at<=?)) OR (status='uploading' AND created_at<?))").bind(new Date().toISOString(),new Date(Date.now()-86400000).toISOString()).run();
 if(!env.BUCKET)return;
 const rows=(await db.prepare("SELECT id,object_key AS key,cleanup_revision AS revision FROM portfolio_photos WHERE status='deleting' LIMIT 20").all<{id:string;key:string;revision:number}>()).results;
 for(const row of rows){
  await env.BUCKET.delete(row.key);
  // A late PUT may have rewritten the object while storage was acknowledging this delete.
  await db.prepare(`UPDATE portfolio_photos SET status='deleted',object_key='',mime='',size=0
   WHERE id=? AND status='deleting' AND cleanup_revision=?
   AND NOT EXISTS(SELECT 1 FROM account_uploads WHERE object_key=? AND status='writing')`).bind(row.id,row.revision,row.key).run();
 }
}
export async function handlePortfolio(request:Request,env:Cloudflare.Env,user:User|null,path:string):Promise<Response|null>{
 const listing=path.match(/^profiles\/([^/]+)\/portfolio$/),media=path.match(/^portfolio-photos\/([^/]+)$/),own=path==='profile/portfolio';if(!listing&&!media&&!own)return null;const db=env.DB!;
 if(request.method==='GET'&&(listing||own)){
  if(own&&!user)throw new ApiError('AUTH_REQUIRED',401);
  const rows=own?(await db.prepare("SELECT id,status,created_at AS createdAt FROM portfolio_photos WHERE pro_id=? AND status<>'deleted' ORDER BY created_at DESC LIMIT 12").bind(user!.id).all()).results:(await db.prepare(`SELECT x.id,x.created_at AS createdAt ${joins} WHERE x.pro_id=? AND ${visible} ORDER BY x.created_at DESC LIMIT 12`).bind(listing![1]).all()).results;
  return json({photos:rows.map(row=>({...row,url:`/api/portfolio-photos/${row.id}`}))});
 }
 if(media&&request.method==='GET'){
  const row=await db.prepare(`SELECT x.object_key AS key,x.mime,x.size ${joins} WHERE x.id=? AND ${visible}`).bind(media[1]).first<{key:string;mime:string;size:number}>();if(!row)throw new ApiError('NOT_FOUND',404);if(!env.BUCKET)throw new ApiError('STORAGE_UNAVAILABLE',503);const file=await env.BUCKET.get(row.key);if(!file)throw new ApiError('NOT_FOUND',404);return new Response(file.body,{headers:{'Content-Type':row.mime,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox"}});
 }
 if(!user)throw new ApiError('AUTH_REQUIRED',401);
 if(media&&request.method==='DELETE'){
  const changed=await db.prepare("UPDATE portfolio_photos SET status=CASE WHEN status='deleted' THEN status ELSE 'deleting' END WHERE id=? AND pro_id=?").bind(media[1],user.id).run();if(!changed.meta.changes)throw new ApiError('NOT_FOUND',404);
  await db.prepare("UPDATE consent_receipts SET revoked_at=COALESCE(revoked_at,?) WHERE id IN(SELECT consent_id FROM portfolio_photos WHERE id=? AND pro_id=?)").bind(new Date().toISOString(),media[1],user.id).run();await cleanupPortfolio(env);return json({ok:true});
 }
 if(!own||request.method!=='POST')throw new ApiError('NOT_FOUND',404);if(!env.BUCKET)throw new ApiError('STORAGE_UNAVAILABLE',503);
 const config=requireLegalReady(env);requireConsent({publicationConsent:request.headers.get('x-publication-consent')==='true',publicationVersion:request.headers.get('x-publication-version')},config,'publication');
 const clientId=request.headers.get('x-client-id');if(!clientId||!/^[-\w]{8,100}$/.test(clientId))throw new ApiError('INVALID_INPUT');
 const file=await readPhoto(request),id=await hash(JSON.stringify([user.id,clientId,file.mime,Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',file.bytes))).map(v=>v.toString(16).padStart(2,'0')).join('')])),key=`portfolio/${id}`,now=new Date().toISOString();
 let row=await db.prepare('SELECT id,status FROM portfolio_photos WHERE pro_id=? AND client_id=?').bind(user.id,clientId).first<{id:string;status:string}>();
 if(row&&(row.id!==id||!['uploading','published'].includes(row.status)))throw new ApiError('IDEMPOTENCY_CONFLICT',409);
 if(!row){const consentId=crypto.randomUUID();await db.batch([
  db.prepare("INSERT INTO portfolio_photos(id,pro_id,client_id,object_key,mime,size,status,created_at) SELECT ?,?,?,?,?,?,'uploading',? WHERE EXISTS(SELECT 1 FROM profiles p JOIN users u ON u.id=p.id WHERE p.id=? AND p.hidden=0 AND u.account_state='active') AND (SELECT COUNT(*) FROM portfolio_photos WHERE pro_id=? AND status<>'deleted')<12 AND COALESCE((SELECT SUM(size) FROM portfolio_photos WHERE pro_id=? AND created_at>=?),0)+?<=83886080 ON CONFLICT(pro_id,client_id) DO NOTHING").bind(id,user.id,clientId,key,file.mime,file.size,now,user.id,user.id,user.id,now.slice(0,10),file.size),
  db.prepare("INSERT INTO consent_receipts(id,user_id,purpose,version,consent_text,scope,created_at,expires_at) SELECT ?,?,'publication',?,?,?,?,? WHERE EXISTS(SELECT 1 FROM portfolio_photos WHERE id=? AND consent_id IS NULL)").bind(consentId,user.id,config.policyVersion,consentText(config,'publication'),JSON.stringify({portfolioPhoto:id}),now,new Date(Date.now()+365*86400000).toISOString(),id),
  db.prepare('UPDATE portfolio_photos SET consent_id=? WHERE id=? AND consent_id IS NULL AND EXISTS(SELECT 1 FROM consent_receipts WHERE id=?)').bind(consentId,id,consentId)
 ]);row=await db.prepare('SELECT id,status FROM portfolio_photos WHERE pro_id=? AND client_id=?').bind(user.id,clientId).first();if(!row)throw new ApiError('PORTFOLIO_LIMIT',409);if(row.id!==id)throw new ApiError('IDEMPOTENCY_CONFLICT',409);}
 const photo={id,url:`/api/portfolio-photos/${id}`};
 if(row.status==='uploading'){
  await putAccountObject(env,user.id,key,file.bytes,{httpMetadata:{contentType:file.mime}});
  const published=await db.prepare(`UPDATE portfolio_photos SET status='published' WHERE id=? AND status='uploading'
   AND EXISTS(SELECT 1 FROM consent_receipts c WHERE c.id=consent_id AND c.revoked_at IS NULL AND c.expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now'))
   AND EXISTS(SELECT 1 FROM users WHERE id=? AND account_state='active')`).bind(id,user.id).run();
  if(published.meta.changes)return json(photo,201);
  // A deletion can finish before this PUT. Restore its cleanup key without changing another writer's publication.
  await db.prepare("UPDATE portfolio_photos SET status='deleting',object_key=?,cleanup_revision=cleanup_revision+1 WHERE id=? AND status<>'published'").bind(key,id).run();
 }
 const published=await db.prepare(`SELECT x.id ${joins} WHERE x.id=? AND ${visible}`).bind(id).first();
 if(published)return json(photo);
 await cleanupPortfolio(env);
 throw new ApiError('INVALID_STATE',409);
}
