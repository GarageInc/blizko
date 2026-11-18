import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fixture} from './server-fixture.ts';
import {hash} from '../lib/server/core.ts';
import {cleanupAnalytics} from '../lib/server/analytics.ts';
import {recordAnalyticsSafely} from '../lib/server/analytics.ts';
import {handleApi} from '../lib/server/api.ts';
type F=ReturnType<typeof fixture>;
function configured(){const f=fixture();Object.assign(f.env,{ANALYTICS_ENABLED:'true',ANALYTICS_POLICY_VERSION:'stats-v1',ANALYTICS_RETENTION_DAYS:'14',ANALYTICS_RELEASE:'qa-release'});return f;}
async function journey(f:F,lang='en'){
 const r=await f.request('analytics/journeys','POST',{consent:true,policy_version:'stats-v1',language:lang,device_class:'desktop'});assert.equal(r.status,201);
 const j=await r.json() as {id:string;token:string};return {...j,headers:{'X-Blizko-Journey':j.id,'X-Blizko-Analytics':j.token}};
}
function event(id:string,sequence=1){return {schema_version:1,event_id:crypto.randomUUID(),journey_id:id,sequence,occurred_at:new Date().toISOString(),event:'profile_viewed',outcome:'succeeded'};}
function trace(j:Awaited<ReturnType<typeof journey>>,sequence:number,action=crypto.randomUUID()){return {...j.headers,'X-Blizko-Sequence':String(sequence),'X-Blizko-Event':crypto.randomUUID(),'X-Blizko-Action':action};}
const taskBody={title:'Synthetic local analytics task',description:'Private QA description must not enter analytics',category:'plumbing',lat:55.75,lng:37.61,area:'Private QA area'};
test('analytics is disabled without explicit complete setup, separate consent and browser privacy signals',async()=>{
 const f=configured();try{
  for(const key of ['ANALYTICS_ENABLED','ANALYTICS_POLICY_VERSION','ANALYTICS_RELEASE','LEGAL_READY'] as const){const previous=f.env[key];f.env[key]='';assert.equal((await(await f.request('analytics/config')).json() as {enabled:boolean}).enabled,false);assert.equal((await f.request('analytics/journeys','POST',{})).status,503);f.env[key]=previous;}
  f.env.ANALYTICS_RETENTION_DAYS='100';assert.equal((await(await f.request('analytics/config')).json() as {enabled:boolean}).enabled,false);f.env.ANALYTICS_RETENTION_DAYS='14';
  assert.equal((await f.request('analytics/journeys','POST',{consent:false,policy_version:'stats-v1',language:'en',device_class:'desktop'})).status,400);
  assert.equal((await f.request('analytics/journeys','POST',{consent:true,policy_version:'old',language:'en',device_class:'desktop'})).status,400);
  for(const header of ['DNT','Sec-GPC'])assert.equal((await(await f.request('analytics/config','GET',undefined,undefined,false,{[header]:'1'})).json() as {enabled:boolean}).enabled,false);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM analytics_journeys').get()!.n,0);
 }finally{f.sqlite.close();}
});
test('events are strictly projected, consent is localized, tokens hashed, duplicates safe and forged successes rejected',async()=>{
 const f=configured();try{const j=await journey(f),row=f.sqlite.prepare('SELECT * FROM analytics_journeys WHERE id=?').get(j.id)!;assert.equal(row.token_hash,await hash(j.token));assert.ok(String(row.consent_text).includes('I voluntarily'));
  const input={...event(j.id),description:'PRIVATE SECRET',name:'PRIVATE NAME',url:'https://private.invalid?token=secret',coordinates:[1,2]};
  for(let i=0;i<2;i++)assert.equal((await f.request('analytics/events','POST',{events:[input]},undefined,false,j.headers)).status,200);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM analytics_events').get()!.n,1);assert.doesNotMatch(JSON.stringify(f.sqlite.prepare('SELECT * FROM analytics_events').all()),/PRIVATE|private\.invalid|secret/);
  assert.equal((await f.request('analytics/events','POST',{events:[{...input,outcome:'failed'}]},undefined,false,j.headers)).status,409);
  assert.equal((await f.request('analytics/events','POST',{events:[{...event(j.id,2),event:'task_publication'}]},undefined,false,j.headers)).status,400);
  assert.equal((await f.request('analytics/events','POST',{events:[{...event(j.id,2),reason:'PRIVATE SECRET'}]},undefined,false,j.headers)).status,400);
  assert.equal((await f.request('analytics/events','POST',{events:[event(j.id,2)]},undefined,false,{'X-Blizko-Journey':j.id,'X-Blizko-Analytics':'x'.repeat(43)})).status,401);
  const de=await journey(f,'de');assert.ok(String(f.sqlite.prepare('SELECT consent_text FROM analytics_journeys WHERE id=?').get(de.id)!.consent_text).includes('freiwillig'));
 }finally{f.sqlite.close();}
});
test('server confirms real commits once per action, records rejection and never stores business content',async()=>{
 const f=configured();try{const j=await journey(f),actor=await f.identity('analytics-customer'),action=crypto.randomUUID(),body={...taskBody,clientId:crypto.randomUUID()};
  const first=await f.request('tasks','POST',body,actor.cookie,false,trace(j,1,action));assert.equal(first.status,201);
  assert.equal((await f.request('tasks','POST',body,actor.cookie,false,trace(j,2,action))).status,200);
  const rows=f.sqlite.prepare('SELECT * FROM analytics_events').all();assert.equal(rows.length,1);assert.equal(rows[0].source,'server');assert.equal(rows[0].outcome,'succeeded');assert.equal(rows[0].request_id,first.headers.get('X-Request-Id'));assert.doesNotMatch(JSON.stringify(rows),/Private|analytics-customer|qa-release/);
  assert.equal((await f.request('tasks','POST',{...body,clientId:crypto.randomUUID(),description:'bad'},actor.cookie,false,trace(j,3))).status,400);
  assert.equal(f.sqlite.prepare("SELECT reason FROM analytics_events WHERE outcome='failed'").get()!.reason,'validation');
 }finally{f.sqlite.close();}
});
test('optional analytics storage failure cannot fail a committed business request',async()=>{
 const f=configured(),original=console.error;const logs:string[]=[];try{const j=await journey(f),actor=await f.identity('analytics-resilient'),db=f.env.DB!;
  f.env.DB=new Proxy(db,{get(target,key){if(key==='prepare')return (query:string)=>{if(query.includes('INSERT INTO analytics_events'))throw new Error('storage unavailable');return target.prepare(query);};return Reflect.get(target,key);}});
  console.error=(value:unknown)=>{logs.push(String(value));};assert.equal((await f.request('tasks','POST',taskBody,actor.cookie,false,trace(j,1))).status,201);assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM tasks').get()!.n,1);assert.equal(logs.length,1);assert.match(logs[0],/ANALYTICS_WRITE_FAILED/);assert.doesNotMatch(logs[0],/Private|description|customer/);
 }finally{console.error=original;f.sqlite.close();}
});
test('opt-out, end, inactivity and policy changes revoke ingestion; deletion and retention remain available when disabled',async()=>{
 const f=configured();try{let j=await journey(f);assert.equal((await f.request('analytics/events','POST',{events:[event(j.id)]},undefined,false,j.headers)).status,200);
  assert.equal((await f.request('analytics/journeys/end','POST',{},undefined,false,j.headers)).status,200);assert.equal((await f.request('analytics/events','POST',{events:[event(j.id,2)]},undefined,false,j.headers)).status,401);
  f.env.LEGAL_READY='false';f.env.ANALYTICS_ENABLED='false';assert.equal((await f.request('analytics/journeys','DELETE',undefined,undefined,false,j.headers)).status,200);assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM analytics_events').get()!.n,0);
  f.env.LEGAL_READY='true';f.env.ANALYTICS_ENABLED='true';j=await journey(f);f.sqlite.prepare("UPDATE analytics_journeys SET last_seen_at='2000-01-01T00:00:00.000Z'").run();assert.equal((await f.request('analytics/events','POST',{events:[event(j.id)]},undefined,false,j.headers)).status,401);
  f.sqlite.prepare('UPDATE analytics_journeys SET last_seen_at=?').run(new Date().toISOString());f.env.ANALYTICS_POLICY_VERSION='stats-v2';assert.equal((await f.request('analytics/events','POST',{events:[event(j.id)]},undefined,false,j.headers)).status,401);
  f.env.ANALYTICS_POLICY_VERSION='stats-v1';assert.equal((await f.request('analytics/events','POST',{events:[event(j.id)]},undefined,false,j.headers)).status,200);
  f.sqlite.prepare("UPDATE analytics_journeys SET delete_after='2000-01-01T00:00:00.000Z'").run();f.env.ANALYTICS_ENABLED='false';await cleanupAnalytics(f.env);assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM analytics_events').get()!.n,0);assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM analytics_journeys').get()!.n,0);
 }finally{f.sqlite.close();}
});
test('parallel batches cannot exceed per-minute, per-journey or global daily limits',async()=>{
 const f=configured();try{const j=await journey(f),now=new Date().toISOString();
  const seed=f.sqlite.prepare("INSERT INTO analytics_events(event_id,journey_id,sequence,event,outcome,source,occurred_at,received_at,payload_hash) VALUES(?,?,?,'profile_viewed','succeeded','client',?,?,'fixture')");
  for(let i=1;i<=59;i++)seed.run(crypto.randomUUID(),j.id,i,now,now);
  const send=(start:number)=>f.request('analytics/events','POST',{events:Array.from({length:20},(_,i)=>event(j.id,start+i))},undefined,false,j.headers);
  await Promise.all([send(60),send(80)]);assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM analytics_events').get()!.n,60);
  f.sqlite.prepare('UPDATE analytics_events SET received_at=?').run(new Date(Date.now()-120_000).toISOString());
  for(let i=100;i<239;i++)seed.run(crypto.randomUUID(),j.id,i,now,new Date(Date.now()-120_000).toISOString());
  await Promise.all([send(300),send(320)]);assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM analytics_events').get()!.n,200);
  const other=await journey(f);for(let i=1000;i<10799;i++)seed.run(crypto.randomUUID(),j.id,i,now,now);
  await Promise.all([1,2].map(i=>f.request('analytics/events','POST',{events:[event(other.id,i)]},undefined,false,other.headers)));assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM analytics_events').get()!.n,10000);
 }finally{f.sqlite.close();}
});
test('only verified Google web admin exports a minimized fixed-window keyset page',async()=>{
 const f=configured();try{const j=await journey(f);await f.request('analytics/events','POST',{events:[event(j.id,1),event(j.id,2)]},undefined,false,j.headers);
  const from=new Date(Date.now()-86400_000).toISOString(),to=new Date(Date.now()+60000).toISOString(),path=`analytics/admin/events?limit=1&from=${from}&to=${to}`;
  assert.equal((await f.request(path)).status,401);const actor=await f.identity('not-analytics-admin');assert.equal((await f.request(path,'GET',undefined,actor.cookie)).status,403);
  const admin=await f.admin();const first=await(await f.request(path,'GET',undefined,admin.cookie)).json() as {events:Record<string,unknown>[];nextCursor:string};assert.equal(first.events.length,1);assert.ok(first.nextCursor);assert.equal(first.events[0].release,'qa-release');assert.equal(first.events[0].funnel,'customer');assert.doesNotMatch(JSON.stringify(first),/token_hash|consent_text|payload_hash|owner@example|user_id/);
  const next=await(await f.request(path+'&cursor='+encodeURIComponent(first.nextCursor),'GET',undefined,admin.cookie)).json() as {events:{event_id:string}[];hasMore:boolean};assert.equal(next.hasMore,false);assert.notEqual(first.events[0].event_id,next.events[0].event_id);
  assert.equal((await f.request(path.replace('limit=1','limit=2')+'&cursor='+encodeURIComponent(first.nextCursor),'GET',undefined,admin.cookie)).status,409);
  const token='a'.repeat(43),now=new Date().toISOString(),future=new Date(Date.now()+60000).toISOString();f.sqlite.prepare('INSERT INTO mobile_sessions(id,user_id,family_id,access_hash,refresh_hash,expires_at,refresh_expires_at,created_at) VALUES(?,?,?,?,?,?,?,?)').run(crypto.randomUUID(),admin.user.id,crypto.randomUUID(),await hash(token),await hash('r'.repeat(43)),future,future,now);
  assert.equal((await f.request(path,'GET',undefined,admin.cookie,false,{Authorization:`Bearer ${token}`})).status,403);
 }finally{f.sqlite.close();}
});
test('a batch delayed after consent lookup cannot write after withdrawal deletes the journey',async()=>{
 const f=configured();let release!:()=>void;try{const j=await journey(f),db=f.env.DB!;let entered!:()=>void;const blocked=new Promise<void>(resolve=>entered=resolve),gate=new Promise<void>(resolve=>release=resolve);
  f.env.DB=new Proxy(db,{get(target,key){if(key==='batch')return async(statements:D1PreparedStatement[])=>{entered();await gate;return target.batch(statements);};return Reflect.get(target,key);}});
  const pending=f.request('analytics/events','POST',{events:[event(j.id)]},undefined,false,j.headers);await blocked;
  assert.equal((await f.request('analytics/journeys','DELETE',undefined,undefined,false,j.headers)).status,200);release();assert.equal((await pending).status,200);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM analytics_events').get()!.n,0);assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM analytics_journeys').get()!.n,0);
 }finally{release?.();f.sqlite.close();}
});
test('deferred server results can confirm pre-boundary work, but never survive explicit deletion',async()=>{
 const f=configured();try{const j=await journey(f),actor=await f.identity('analytics-deferred');
  const request=new Request('http://localhost/api/tasks',{method:'POST',headers:{Cookie:actor.cookie,'Content-Type':'application/json',...trace(j,1)},body:JSON.stringify({...taskBody,clientId:crypto.randomUUID(),processingConsent:true,processingVersion:'test-v1'})});
  const result=await handleApi(request,f.env,false,false);assert.equal(result.status,201);assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM analytics_events').get()!.n,0);
  await new Promise(resolve=>setTimeout(resolve,3));await f.request('analytics/journeys/end','POST',{},undefined,false,j.headers);await recordAnalyticsSafely(request,result.clone(),f.env);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM analytics_events').get()!.n,1);
  await f.request('analytics/journeys','DELETE',undefined,undefined,false,j.headers);await recordAnalyticsSafely(request,result.clone(),f.env);assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM analytics_events').get()!.n,0);
 }finally{f.sqlite.close();}
});
test('deferred recording never revives idle consent or attaches request IDs to conflicting client events',async()=>{
 const f=configured();try{
  const j=await journey(f),actor=await f.identity('analytics-deferred'),headers=trace(j,2);
  const request=new Request('http://localhost/api/tasks',{method:'POST',headers:{'Content-Type':'application/json',Origin:'http://localhost',Cookie:actor.cookie,...headers},body:JSON.stringify({...taskBody,clientId:crypto.randomUUID(),processingConsent:true,processingVersion:f.env.LEGAL_POLICY_VERSION})});
  const response=await handleApi(request,f.env,false,false);assert.equal(response.status,201);
  // Simulate an old committed response: callback processing time must not extend activity.
  const before=new Date(Date.now()-31*60_000).toISOString(),completed=new Date(Date.now()-30*60_000-1000).toISOString();
  f.sqlite.prepare('UPDATE analytics_journeys SET created_at=?,last_seen_at=? WHERE id=?').run(before,before,j.id);
  response.headers.set('X-Blizko-Response-At',completed);await recordAnalyticsSafely(request,response,f.env);
  assert.equal(f.sqlite.prepare('SELECT last_seen_at FROM analytics_journeys WHERE id=?').get(j.id)!.last_seen_at,completed);
  assert.equal((await f.request('analytics/events','POST',{events:[event(j.id,3)]},undefined,false,j.headers)).status,401);
  const other=await journey(f),collision={...event(other.id),event_id:headers['X-Blizko-Event']};
  // Remove old result to re-use the same random event ID in this controlled collision fixture.
  f.sqlite.prepare('DELETE FROM analytics_events WHERE event_id=?').run(collision.event_id);
  assert.equal((await f.request('analytics/events','POST',{events:[collision]},undefined,false,other.headers)).status,200);
  const collidingRequest=new Request(request.url,{method:'POST',headers:new Headers({...headers,...other.headers,Origin:'http://localhost'})});
  response.headers.set('X-Blizko-Response-At',new Date().toISOString());await recordAnalyticsSafely(collidingRequest,response,f.env);
  const stored=f.sqlite.prepare('SELECT source,request_id FROM analytics_events WHERE event_id=?').get(collision.event_id)!;
  assert.equal(stored.source,'client');assert.equal(stored.request_id,null);
 }finally{f.sqlite.close();}
});
