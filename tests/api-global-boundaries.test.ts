import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from './server-fixture.ts';
import {apiContracts} from './api-route-manifest.ts';
const concrete=(path:string)=>path.replace(/:[^/]+/g,'missing');

test('every registered API mutation rejects foreign Origin and cross-site metadata before any database write',async()=>{
 const f=fixture();try{
  const before=f.sqlite.prepare('SELECT total_changes() n').get()!.n;
  for(const route of apiContracts.filter(route=>route.method!=='GET')){
   for(const headers of ([{Origin:'https://attacker.invalid'},{'Sec-Fetch-Site':'cross-site'}] as Record<string,string>[])){
    const response=await f.request(concrete(route.path),route.method,{},undefined,false,headers);
    assert.equal(response.status,403,route.method+' '+route.path+' '+JSON.stringify(headers));
    const data=await response.json() as {error:{code:string};requestId:string};assert.equal(data.error.code,'CROSS_ORIGIN');assert.ok(data.requestId);
   }
  }
  assert.equal(f.sqlite.prepare('SELECT total_changes() n').get()!.n,before);
 }finally{f.sqlite.close();}
});
test('every registered API contract rejects unsupported PUT and returns a private structured error',async()=>{
 const f=fixture();try{
  for(const route of apiContracts){
   const response=await f.request(concrete(route.path),'PUT',{});
   assert.equal(response.status,405,route.path);assert.equal(response.headers.get('Cache-Control'),'no-store');assert.match(response.headers.get('X-Robots-Tag')??'',/noindex/);
   assert.equal((await response.json() as {error:{code:string}}).error.code,'METHOD_NOT_ALLOWED');
  }
 }finally{f.sqlite.close();}
});
test('private collection and actor-bound API contracts reject a guest session',async()=>{
 const f=fixture();try{
  const privateRoutes=apiContracts.filter(({path})=>path.startsWith('admin/')||path.startsWith('legal/admin/')||path.startsWith('favorites')||path.startsWith('chats')||path.startsWith('attachments/')||path.startsWith('drafts/')||path.startsWith('notifications')||['profile','profile/neighborhood','profile/publication','profile/publication/photo','profile/imports','profile/imports/:id','profile/imports/:id/apply','account/deletion','profiles/:id'].includes(path)||path==='analytics/admin/events'||(path==='profile/portfolio')||path==='tasks');
  for(const route of privateRoutes){
   if(route.path==='tasks'&&route.method==='GET')continue;
   const response=await f.request(concrete(route.path),route.method,route.method==='GET'?undefined:{});
   assert.equal(response.status,401,route.method+' '+route.path);
  }
 }finally{f.sqlite.close();}
});
test('professional portfolio owner listing is private while a public listing contains published items only',async()=>{
 const f=fixture();try{
  const pro=await f.professional('portfolio-list-owner');
  const own=await f.request('profile/portfolio','GET',undefined,pro.cookie);assert.equal(own.status,200);assert.deepEqual((await own.json() as {photos:unknown[]}).photos,[]);
  assert.equal((await f.request('profile/portfolio')).status,401);
  const publicList=await f.request(`profiles/${pro.user.id}/portfolio`);assert.equal(publicList.status,200);assert.deepEqual((await publicList.json() as {photos:unknown[]}).photos,[]);
 }finally{f.sqlite.close();}
});
