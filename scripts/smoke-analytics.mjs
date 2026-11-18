// Loopback only: disposable SQLite and synthetic identities. Never reads local runtime secrets.
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
import {DatabaseSync} from 'node:sqlite';
import {randomUUID,randomBytes,createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const directory=mkdtempSync(join(tmpdir(),'blizko-analytics-'));
const origin='https://analytics-qa.invalid',port=Number(process.env.ANALYTICS_QA_PORT||5198),base=`http://127.0.0.1:${port}`;
const hash=value=>createHash('sha256').update(value).digest('base64url');
const env={PATH:process.env.PATH,HOME:process.env.HOME,NODE_ENV:'production',BLIZKO_DATA_DIR:directory,APP_ORIGIN:origin,SITES_AUTH_ENABLED:'false',LEGAL_READY:'true',DATA_REGION:'RU',LEGAL_OPERATOR_NAME:'Synthetic QA operator',LEGAL_OPERATOR_ADDRESS:'Synthetic QA address',LEGAL_CONTACT_EMAIL:'privacy@example.test',LEGAL_POLICY_VERSION:'qa-v1',ANALYTICS_ENABLED:'true',ANALYTICS_POLICY_VERSION:'qa-stats-v1',ANALYTICS_RELEASE:'local-qa',ANALYTICS_RETENTION_DAYS:'14',ADMIN_GOOGLE_EMAIL:'qa-owner@example.test',MAINTENANCE_TOKEN:randomBytes(32).toString('base64url')};
let server,db;
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function request(path,{body,headers={},method=body?'POST':'GET'}={}){
 return fetch(base+'/api'+path,{method,headers:{Origin:origin,'Content-Type':'application/json',...headers},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(5000)});
}
try{
 const migration=spawnSync(process.execPath,['deploy/migrate.mjs'],{env,encoding:'utf8'});assert.equal(migration.status,0,'Disposable migration failed');
 db=new DatabaseSync(join(directory,'app.sqlite'));db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000');
 const expires=new Date(Date.now()+3600_000).toISOString(),now=new Date().toISOString();
 function identity(admin=false){
  const id=randomUUID(),token=randomBytes(32).toString('base64url');
  db.prepare('INSERT INTO users(id,name,role,created_at) VALUES(?,?,?,?)').run(id,'Synthetic QA person','customer',now);
  if(admin)db.prepare('INSERT INTO oauth_accounts(id,user_id,provider,subject,email,email_verified) VALUES(?,?,?,?,?,1)').run(randomUUID(),id,'google',randomUUID(),env.ADMIN_GOOGLE_EMAIL);
  db.prepare('INSERT INTO sessions(token_hash,user_id,expires_at,auth_provider,verified_email) VALUES(?,?,?,?,?)').run(hash(token),id,expires,admin?'google':null,admin?env.ADMIN_GOOGLE_EMAIL:null);
  return {Cookie:`blizko_session=${token}`};
 }
 const customer=identity(),admin=identity(true);
 server=spawn(process.execPath,['node_modules/next/dist/bin/next','start','--hostname','127.0.0.1','--port',String(port)],{env,stdio:'ignore'});
 for(let i=0;i<100;i++){try{if((await request('/analytics/config')).ok)break;}catch{}await sleep(100);}
 const config=await(await request('/analytics/config?lang=en')).json();assert.equal(config.enabled,true);
 assert.equal((await request('/maintenance',{method:'POST',body:{}})).status,404);
 assert.equal((await request('/maintenance',{method:'POST',body:{},headers:{Authorization:'Bearer '+env.MAINTENANCE_TOKEN}})).status,200);
 // Exercise the exact shared client tracker against production HTTP handlers.
 const {createTracker}=await import('../lib/analytics/tracker.ts');
 let capHeaders={};const tracker=createTracker({request:async(path,init)=>{
  if(path==='/analytics/events')capHeaders={...init.headers};
  return fetch(base+'/api'+path,{...init,headers:{...init.headers,Origin:origin},signal:AbortSignal.timeout(5000)});
 }});
 tracker.setIdentity('synthetic-local');tracker.emit('discovery_opened','succeeded');
 assert.equal(db.prepare('SELECT COUNT(*) n FROM analytics_events').get().n,0);
 await tracker.enable(config,{language:'en',device_class:'desktop'});
 tracker.emit('discovery_opened','succeeded');tracker.emit('profile_viewed','succeeded',{name:'FORBIDDEN_PRIVATE_NAME'});await tracker.flush();
 const body={title:'PRIVATE QA TASK TITLE',description:'PRIVATE QA TASK DESCRIPTION',category:'plumbing',lat:55.75,lng:37.61,area:'PRIVATE QA AREA',clientId:randomUUID(),processingConsent:true,processingVersion:env.LEGAL_POLICY_VERSION};
 const init={method:'POST',body:JSON.stringify(body)},trace=tracker.trace('/tasks',init);
 const result=await request('/tasks',{body,headers:{...customer,...trace.headers}});assert.equal(result.status,201);tracker.settle(trace,result.status);await tracker.flush();
 for(let i=0;i<100;i++){if(db.prepare("SELECT COUNT(*) n FROM analytics_events WHERE event='task_publication' AND source='server' AND outcome='succeeded'").get().n===1)break;await sleep(50);}
 assert.equal(db.prepare("SELECT COUNT(*) n FROM analytics_events WHERE event='task_publication' AND source='server' AND outcome='succeeded'").get().n,1);
 assert.equal((await request('/analytics/admin/events',{headers:customer})).status,403);
 const exported=await(await request('/analytics/admin/events?from='+encodeURIComponent(new Date(Date.now()-60000).toISOString())+'&to='+encodeURIComponent(new Date(Date.now()+1000).toISOString()),{headers:admin})).json();
 assert.ok(exported.events.length>=4);assert.doesNotMatch(JSON.stringify(exported),/PRIVATE QA|FORBIDDEN_PRIVATE|token_hash|consent_text|qa-owner|55\.75/);
 const {analyzeFunnel}=await import('../lib/analytics/analyze.ts');const report=analyzeFunnel(exported);assert.ok(JSON.stringify(report).includes('task_publication'));
 await tracker.optOut();assert.equal(db.prepare('SELECT COUNT(*) n FROM analytics_events').get().n,0);assert.equal(db.prepare('SELECT COUNT(*) n FROM analytics_journeys').get().n,0);
 assert.equal((await request('/analytics/events',{body:{events:[]},headers:capHeaders})).status,401);
 const normal=await request('/tasks',{body:{...body,clientId:randomUUID()},headers:customer});assert.equal(normal.status,201);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM analytics_events').get().n,0);
 console.log('PASS: production HTTP protected maintenance, opt-in, minimized ingestion, server-after-response conversion, Google-only export, offline analysis, opt-out cascade, business operation without analytics');
}finally{
 if(server){server.kill('SIGTERM');await Promise.race([new Promise(resolve=>server.once('exit',resolve)),sleep(5000)]);if(server.exitCode===null)server.kill('SIGKILL');}
 db?.close();rmSync(directory,{recursive:true,force:true});
}
