import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from './server-fixture.ts';

test('hiding active tasks cancels work atomically and leaves both participants able to delete their accounts',async()=>{
 for(const state of ['assigned','completion_requested','disputed','completed']){
  const f=fixture();try{
   const customer=await f.identity('moderation-customer'),pro=await f.professional('moderation-pro'),admin=await f.admin(),task=await f.task(customer.cookie);
   const bid=await(await f.request(`tasks/${task.id}/bids`,'POST',{message:'Available to help with this task',price:1000},pro.cookie)).json() as {id:string};
   assert.equal((await f.request(`tasks/${task.id}/select`,'POST',{bidId:bid.id},customer.cookie)).status,200);
   if(state!=='assigned')assert.equal((await f.request(`tasks/${task.id}/complete`,'POST',{},pro.cookie)).status,200);
   if(state==='disputed')assert.equal((await f.request(`tasks/${task.id}/dispute`,'POST',{reason:'Synthetic dispute requiring moderation'},customer.cookie)).status,200);
   if(state==='completed')assert.equal((await f.request(`tasks/${task.id}/confirm`,'POST',{},customer.cookie)).status,200);
   const report=await(await f.request('reports','POST',{targetType:'task',targetId:task.id,reason:'Synthetic moderation report'},customer.cookie)).json() as {id:string};
   assert.equal((await f.request(`admin/reports/${report.id}`,'PATCH',{resolution:'hide'},admin.cookie)).status,200);
   const stored=f.sqlite.prepare('SELECT hidden,status FROM tasks WHERE id=?').get(task.id)!;
   assert.equal(stored.hidden,1);assert.equal(stored.status,state==='completed'?'completed':'cancelled');
   for(const actor of [customer,pro])assert.equal((await f.request('account/deletion','POST',{confirm:true,expectedOwnerId:actor.user.id},actor.cookie)).status,202,state);
  }finally{f.sqlite.close();}
 }
});
test('competing report resolutions have one winner and cannot apply the losing side effect',async()=>{
 const f=fixture();try{
  const customer=await f.identity('moderation-race'),admin=await f.admin(),task=await f.task(customer.cookie);
  const report=await(await f.request('reports','POST',{targetType:'task',targetId:task.id,reason:'Synthetic race report'},customer.cookie)).json() as {id:string};
  const responses=await Promise.all(['dismiss','hide'].map(resolution=>f.request(`admin/reports/${report.id}`,'PATCH',{resolution},admin.cookie)));
  assert.deepEqual(responses.map(r=>r.status).sort(),[200,409]);
  const resolved=f.sqlite.prepare('SELECT status FROM reports WHERE id=?').get(report.id)!.status;
  assert.equal(f.sqlite.prepare('SELECT hidden FROM tasks WHERE id=?').get(task.id)!.hidden,resolved==='actioned'?1:0);
 }finally{f.sqlite.close();}
});
test('admin open-report pagination cannot be buried by newer resolved reports or lose equal-timestamp rows',async()=>{
 const f=fixture();try{
  const customer=await f.identity('moderation-pages'),admin=await f.admin(),task=await f.task(customer.cookie),now=new Date().toISOString();
  const insert=f.sqlite.prepare('INSERT INTO reports(id,reporter_id,target_type,target_id,reason,status,created_at) VALUES(?,?,?,?,?,?,?)');
  for(let i=0;i<205;i++)insert.run(`open-${String(i).padStart(3,'0')}`,customer.user.id,'task',task.id,'Synthetic open case','open',now);
  for(let i=0;i<101;i++)insert.run(`closed-${i}`,customer.user.id,'task',task.id,'Synthetic resolved case','dismissed',new Date(Date.now()+1000).toISOString());
  const seen=new Set<string>();let cursor='';
  do{
   const response=await f.request('admin/reports?limit=100'+(cursor?'&cursor='+encodeURIComponent(cursor):''),'GET',undefined,admin.cookie);
   assert.equal(response.status,200);const page=await response.json() as {reports:{id:string;status:string}[];nextCursor:string|null};
   for(const report of page.reports){assert.equal(report.status,'open');assert.ok(!seen.has(report.id));seen.add(report.id);}cursor=page.nextCursor??'';
  }while(cursor);
  assert.equal(seen.size,205);
  assert.equal((await f.request('admin/reports?status=bad','GET',undefined,admin.cookie)).status,400);
  const first=await(await f.request('admin/reports?limit=1','GET',undefined,admin.cookie)).json() as {nextCursor:string};
  assert.equal((await f.request('admin/reports?limit=1&status=all&cursor='+encodeURIComponent(first.nextCursor),'GET',undefined,admin.cookie)).status,409);
  assert.equal((await f.request('admin/reports')).status,401);
  assert.equal((await f.request('admin/reports','GET',undefined,customer.cookie)).status,403);
 }finally{f.sqlite.close();}
});
test('completed-work count is served by the covering professional/status/visibility index',()=>{
 const f=fixture();try{
  const plan=f.sqlite.prepare("EXPLAIN QUERY PLAN SELECT COUNT(*) FROM tasks WHERE pro_id=? AND status='completed' AND hidden=0").all('synthetic-pro');
  assert.ok(plan.some(row=>String(row.detail).includes('COVERING INDEX task_pro_completed')),JSON.stringify(plan));
 }finally{f.sqlite.close();}
});

test('upgrade repairs previously hidden active work without cancelling visible or completed tasks',async()=>{
 const f=fixture();try{
  const customer=await f.identity('legacy-moderation'),pro=await f.professional('legacy-moderation-pro');
  const ids:string[]=[];
  for(const status of ['assigned','completion_requested','disputed','completed','cancelled']){
   const task=await f.task(customer.cookie,status);ids.push(task.id);
   f.sqlite.prepare('UPDATE tasks SET pro_id=?,status=?,hidden=1 WHERE id=?').run(pro.user.id,status,task.id);
  }
  const other=await f.identity('visible-moderation'),otherPro=await f.professional('visible-moderation-pro'),visible=await f.task(other.cookie);
  f.sqlite.prepare("UPDATE tasks SET status='assigned',pro_id=? WHERE id=?").run(otherPro.user.id,visible.id);
  // Schema was unchanged except this index; replay the upgrade on a pre-fix data shape.
  f.sqlite.exec('DROP INDEX task_pro_completed');f.sqlite.exec(readFileSync(new URL('../drizzle/0020_swift_thunderbolt_ross.sql',import.meta.url),'utf8'));
  assert.deepEqual(ids.map(id=>f.sqlite.prepare('SELECT status FROM tasks WHERE id=?').get(id)!.status),['cancelled','cancelled','cancelled','completed','cancelled']);
  assert.equal(f.sqlite.prepare('SELECT status FROM tasks WHERE id=?').get(visible.id)!.status,'assigned');
  for(const actor of [customer,pro])assert.equal((await f.request('account/deletion','POST',{confirm:true,expectedOwnerId:actor.user.id},actor.cookie)).status,202);
 }finally{f.sqlite.close();}
});
