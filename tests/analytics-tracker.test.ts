import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createTracker} from '../lib/analytics/tracker.ts';
import type {AnalyticsConfig,EventProperties} from '../lib/analytics/contract.ts';
const config:AnalyticsConfig={enabled:true,policy_version:'test-v1',retention_days:14,consent_text:'Separate opt-in analytics terms'};
const context={language:'en' as const,device_class:'desktop' as const};
function harness(hook?:(path:string,init:RequestInit)=>Promise<Response|undefined>){
 let clock=Date.now();const calls:{path:string;init:RequestInit}[]=[];
 const tracker=createTracker({now:()=>clock,monotonic:()=>clock,request:async(path,init)=>{
  calls.push({path,init});const response=await hook?.(path,init);if(response)return response;
  if(path==='/analytics/journeys'&&init.method==='POST')return Response.json({id:crypto.randomUUID(),token:'t'.repeat(43),expires_at:new Date(clock+2*3600000).toISOString()});
  return Response.json({ok:true});
 }});
 return {tracker,calls,advance:(ms:number)=>{clock+=ms;},events:()=>calls.filter(c=>c.path==='/analytics/events').flatMap(c=>(JSON.parse(String(c.init.body)) as {events:Record<string,unknown>[]}).events)};
}
test('nothing is sent before opt-in and client payload projection never sends private request content',async()=>{
 const h=harness();try{
  h.tracker.emit('discovery_opened','succeeded');assert.equal(h.tracker.trace('/tasks',{method:'POST',body:'private'}),null);await h.tracker.flush();assert.equal(h.calls.length,0);
  await h.tracker.enable(config,context);
  h.tracker.emit('profile_viewed','succeeded',{category:'PRIVATE QUERY',reason:'PRIVATE EMAIL',name:'PRIVATE NAME'} as unknown as EventProperties);
  h.tracker.emit('task_publication','succeeded');
  const trace=h.tracker.trace('/tasks',{method:'POST',body:JSON.stringify({title:'PRIVATE TITLE',description:'PRIVATE DESCRIPTION'})})!;assert.ok(trace.headers['X-Blizko-Analytics']);
  await h.tracker.flush();const text=JSON.stringify(h.events());assert.doesNotMatch(text,/PRIVATE/);assert.ok(h.events().some(e=>e.event==='task_publication'&&e.outcome==='started'));assert.ok(!h.events().some(e=>e.event==='task_publication'&&e.outcome==='succeeded'));
 }finally{await h.tracker.optOut();}
});
test('uncertain retries preserve action identity, reserve distinct result events and retry batches with stable IDs',async()=>{
 let fail=true;const h=harness(async path=>{if(path==='/analytics/events'&&fail){fail=false;throw new Error('offline');}return undefined;});try{
  await h.tracker.enable(config,context);const init={method:'POST',body:'{"title":"private"}'},first=h.tracker.trace('/tasks',init)!;
  h.tracker.settle(first,0);const second=h.tracker.trace('/tasks',init)!;assert.equal(first.action_id,second.action_id);assert.notEqual(first.headers['X-Blizko-Event'],second.headers['X-Blizko-Event']);assert.ok(Number(second.headers['X-Blizko-Sequence'])>Number(first.headers['X-Blizko-Sequence']));
  await h.tracker.flush();await h.tracker.flush();const batches=h.calls.filter(c=>c.path==='/analytics/events');assert.equal(batches.length,2);assert.equal(batches[0].init.body,batches[1].init.body);
  h.tracker.settle(second,200);assert.notEqual(h.tracker.trace('/tasks',init)!.action_id,first.action_id);
 }finally{await h.tracker.optOut();}
});
test('opt-out during activation cannot restore collection or leak a later event',async()=>{
 let release!:(r:Response)=>void;const pending=new Promise<Response>(resolve=>release=resolve),h=harness(async(path,init)=>path==='/analytics/journeys'&&init.method==='POST'?pending:undefined);
 const activating=h.tracker.enable(config,context);const stop=h.tracker.optOut();release(Response.json({id:crypto.randomUUID(),token:'s'.repeat(43),expires_at:new Date(Date.now()+60000).toISOString()}));await assert.rejects(activating,/CANCELLED/);await stop;
 assert.equal(h.tracker.isActive(),false);h.tracker.emit('discovery_opened','succeeded');await h.tracker.flush();assert.equal(h.events().length,0);assert.ok(h.calls.some(c=>c.init.method==='DELETE'));
});
test('identity and idle boundaries clear opt-in, rotate IDs and reject late settlements from the old account',async()=>{
 const h=harness();try{
  h.tracker.setIdentity(null);await h.tracker.enable(config,context);const old=h.tracker.trace('/profile',{method:'PATCH',body:'{}'})!;
  h.tracker.setIdentity('private-user-one');assert.equal(h.tracker.isActive(),false);await h.tracker.enable(config,context);
  h.tracker.settle(old,0);h.tracker.emit('profile_viewed','succeeded');await h.tracker.flush();const entries=h.events();assert.ok(entries.every(e=>e.journey_id!==old.headers['X-Blizko-Journey']));assert.equal(entries[0].sequence,1);assert.doesNotMatch(JSON.stringify(h.calls.map(c=>c.init.body)),/private-user-one/);
  h.advance(31*60000);h.tracker.emit('profile_viewed','succeeded');assert.equal(h.tracker.isActive(),false);await h.tracker.enable(config,context);h.advance(2*3600000+1);assert.equal(h.tracker.trace('/tasks',{method:'POST'}),null);
 }finally{await h.tracker.optOut();}
});
test('withdrawal immediately stops traces and a late failed flush cannot requeue events',async()=>{
 let release!:(r:Response)=>void;const gate=new Promise<Response>(resolve=>release=resolve);const h=harness(async path=>path==='/analytics/events'?gate:undefined);try{
  await h.tracker.enable(config,context);h.tracker.emit('discovery_opened','succeeded');const flush=h.tracker.flush();await h.tracker.optOut();assert.equal(h.tracker.trace('/tasks',{method:'POST'}),null);
  release(Response.json({}, {status:500}));await flush;await h.tracker.flush();assert.equal(h.calls.filter(c=>c.path==='/analytics/events').length,1);
 }finally{release?.(Response.json({}));await h.tracker.optOut();}
});
