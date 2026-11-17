import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fixture} from './server-fixture.ts';
type Page={profiles?:{id:string;name:string;rating:number}[];tasks?:{id:string}[];nextCursor:string|null;hasMore:boolean};
async function pages(f:ReturnType<typeof fixture>,path:string,key:'profiles'|'tasks',cookie?:string){const rows:{id:string}[]=[];let cursor:string|null=null;for(let i=0;i<20;i++){const r=await f.request(path+(cursor?'&cursor='+encodeURIComponent(cursor):''),'GET',undefined,cookie);assert.equal(r.status,200);const page=await r.json() as Page;rows.push(...page[key]!);if(!page.hasMore){assert.equal(page.nextCursor,null);return rows;}assert.ok(page.nextCursor);cursor=page.nextCursor;}throw new Error('Pagination did not finish');}

test('profile keyset preserves ranking and guest privacy, rejects changed viewer/filter, and supports antimeridian viewport',async()=>{
 const f=fixture();try{
 const pros=[];for(let i=0;i<5;i++)pros.push(await f.professional('Page master '+i));
 f.sqlite.prepare('UPDATE profiles SET hidden=1 WHERE id=?').run(pros[4].user.id);
 for(const sort of ['rating','distance']){const query=`profiles?limit=2&lat=55.75&lng=37.61&sort=${sort}`;const all=await pages(f,query,'profiles');assert.equal(all.length,4);assert.equal(new Set(all.map(p=>p.id)).size,4);assert.deepEqual(all.map(p=>p.id),pros.slice(0,4).map(p=>p.user.id).sort());}
 const first=await(await f.request('profiles?limit=2')).json() as Page;assert.equal(first.profiles![0].name,'');
 assert.equal((await f.request(`profiles?limit=2&category=plumbing&cursor=${first.nextCursor}`)).status,409);
 assert.equal((await f.request(`profiles?limit=2&cursor=${first.nextCursor}`,'GET',undefined,pros[0].cookie)).status,409);
 assert.equal((await f.request('profiles?cursor=invalid')).status,409);
 const secret=await(await f.request('profiles?limit=1&q=Page%20master')).json() as Page;assert.deepEqual(secret.profiles,[]);
 f.sqlite.prepare('UPDATE profiles SET lat=0,lng=179.9 WHERE id=?').run(pros[0].user.id);f.sqlite.prepare('UPDATE profiles SET lat=0,lng=-179.9 WHERE id=?').run(pros[1].user.id);
 assert.equal((await pages(f,'profiles?limit=1&west=179&south=-1&east=-179&north=1','profiles')).length,2);
 assert.equal((await f.request('profiles?west=170')).status,400);
 assert.equal((await f.request('profiles?favorites=true')).status,401);
 }finally{f.sqlite.close();}
});

test('task keyset handles equal timestamps and keeps invitations private before pagination',async()=>{
 const f=fixture();try{const customer=await f.identity('page-c'),pro=await f.professional('page-p');const publicTasks=[];for(let i=0;i<4;i++)publicTasks.push(await f.task(customer.cookie,String(i)));
 const invited=await f.request('tasks','POST',{title:'Private task invitation',description:'Only invited professional can see this',category:'plumbing',lat:55.75,lng:37.61,area:'Area',invitedProId:pro.user.id},customer.cookie);assert.equal(invited.status,201);
 f.sqlite.prepare("UPDATE tasks SET created_at='2026-01-01T00:00:00.000Z'").run();
 const rows=await pages(f,'tasks?limit=2','tasks');assert.deepEqual(rows.map(t=>t.id),publicTasks.map(t=>t.id).sort().reverse());
 assert.equal((await pages(f,'tasks?mine=true&limit=2','tasks',customer.cookie)).length,5);
 }finally{f.sqlite.close();}
});

test('profile reviews and works page independently with stable ties and participant privacy',async()=>{
 const f=fixture();try{const customer=await f.identity('proof-c'),pro=await f.professional('proof-p'),viewer=await f.identity('proof-viewer');
 for(let i=0;i<5;i++){const task=await f.task(customer.cookie,String(i));f.sqlite.prepare("UPDATE tasks SET status='completed',pro_id=?,completed_at='2026-01-01T00:00:00.000Z',share_location=1,invited_pro_id=? WHERE id=?").run(pro.user.id,i===4?pro.user.id:null,task.id);f.sqlite.prepare("INSERT INTO reviews(id,task_id,author_id,pro_id,rating,comment,created_at) VALUES(?,?,?,?,5,'Review content','2026-01-01T00:00:00.000Z')").run('r'+i,task.id,customer.user.id,pro.user.id);f.sqlite.prepare("INSERT INTO checkins VALUES(?,?,55.75,37.61,'2026-01-01T00:00:00.000Z')").run(task.id,pro.user.id);}
 type Proof={reviews:{id:string}[];works:{id:string}[];reviewsPage:{hasMore:boolean;nextCursor:string|null};worksPage:{hasMore:boolean;nextCursor:string|null}};
 const path=`profiles/${pro.user.id}?reviewsLimit=2&worksLimit=2`;const first=await(await f.request(path,'GET',undefined,viewer.cookie)).json() as Proof;
 assert.equal(first.reviewsPage.hasMore,true);assert.equal(first.worksPage.hasMore,true);
 const second=await(await f.request(path+`&reviewsCursor=${first.reviewsPage.nextCursor}&worksCursor=${first.worksPage.nextCursor}`,'GET',undefined,viewer.cookie)).json() as Proof;
 assert.deepEqual([...first.reviews,...second.reviews].map(r=>r.id),['r3','r2','r1','r0']);assert.equal(new Set([...first.works,...second.works].map(w=>w.id)).size,4);assert.equal(second.reviewsPage.hasMore,false);assert.equal(second.worksPage.hasMore,false);
 assert.equal((await f.request(path+`&reviewsCursor=${first.reviewsPage.nextCursor}`,'GET',undefined,customer.cookie)).status,409);
 }finally{f.sqlite.close();}
});

test('map and task pagination use indexes for bounded candidate access',()=>{
 const f=fixture();try{
 const map=f.sqlite.prepare('EXPLAIN QUERY PLAN SELECT id FROM profiles WHERE hidden=0 AND lat BETWEEN 50 AND 60 AND lng BETWEEN 30 AND 40').all();assert.ok(JSON.stringify(map).includes('profile_map'));
 const feed=f.sqlite.prepare('EXPLAIN QUERY PLAN SELECT id,created_at FROM tasks WHERE hidden=0 ORDER BY created_at DESC,id DESC LIMIT 31').all();assert.ok(JSON.stringify(feed).includes('task_feed_page'));
 }finally{f.sqlite.close();}
});

test('My tasks status filters run before the page limit',async()=>{
 const f=fixture();try{const actor=await f.identity('status-page');const older=await f.task(actor.cookie,'older');f.sqlite.prepare("UPDATE tasks SET created_at='2000-01-01' WHERE id=?").run(older.id);
 for(let i=0;i<4;i++){const t=await f.task(actor.cookie,String(i));f.sqlite.prepare("UPDATE tasks SET status='completed' WHERE id=?").run(t.id);}
 const active=await(await f.request('tasks?mine=true&status=active&limit=1','GET',undefined,actor.cookie)).json() as {tasks:{id:string}[];hasMore:boolean};assert.deepEqual(active.tasks.map(t=>t.id),[older.id]);assert.equal(active.hasMore,false);
 const past=await pages(f,'tasks?mine=true&status=past&limit=1','tasks',actor.cookie);assert.equal(past.length,4);assert.ok(past.every(t=>t.id!==older.id));
 }finally{f.sqlite.close();}
});
