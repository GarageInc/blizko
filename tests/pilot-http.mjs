import {localQaConsent} from './http-qa.mjs';
// Real local Worker/D1/R2 contract smoke. Never creates production data.
import assert from 'node:assert/strict';
const origin=process.argv[2]||'http://127.0.0.1:5192';if(!['localhost','127.0.0.1','[::1]'].includes(new URL(origin).hostname))throw new Error('Loopback required');
const qaConsent=await localQaConsent(origin);
async function api(path,method='GET',body,cookie){if(body&&((path==='tasks'&&method==='POST')||(path==='profile'&&method==='PATCH')||(path==='profile/publication'&&body.published===true)))body={...qaConsent,...body};const response=await fetch(`${origin}/api/${path}`,{method,headers:{Origin:origin,'Content-Type':'application/json',...(cookie?{Cookie:cookie}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});return {status:response.status,data:await response.json(),cookie:response.headers.get('set-cookie')?.split(';')[0]};}
assert.equal((await api('auth/providers')).data.demoAvailable,true);
const c=await api('auth/demo','POST',{role:'customer'}),p=await api('auth/demo','POST',{role:'pro'});const customer=c.cookie,pro=p.cookie,proId=p.data.user.id;
assert.equal((await api('profile','PATCH',{name:'Local pilot QA',category:'plumbing',bio:'Local-only pilot reliability test professional profile.',priceFrom:100,lat:55.75,lng:37.61,area:'Local QA',available:true,serviceRadiusKm:7},pro)).status,200);
const own=(await api('profile','GET',undefined,pro)).data.profile;assert.equal(own.serviceRadiusKm,7);assert.ok(own.availabilityUpdatedAt);
const start=new Date(Date.now()+86400_000).toISOString(),end=new Date(Date.now()+90000_000).toISOString();
const visitInput={clientId:crypto.randomUUID(),startsAt:start,endsAt:end,capacity:2,individualPrice:1000,sharedPrice:500};const visit=await api('visits','POST',visitInput,pro);assert.equal(visit.status,201);assert.equal((await api('visits','POST',visitInput,pro)).data.id,visit.data.id);
const input={clientId:crypto.randomUUID(),title:'Local pilot reliability task',description:'Local-only QA: photograph, fixed quote and replacement.',category:'plumbing',lat:55.75,lng:37.61,area:'Local QA',preferredTime:'Tomorrow morning',visitId:visit.data.id,invitedProId:proId};
const created=await api('tasks','POST',input,customer);assert.equal(created.status,201);const taskId=created.data.task.id;
assert.equal((await api('tasks','POST',input,customer)).data.task.id,taskId);assert.equal((await api('tasks','POST',{...input,title:'Different intent with same key'},customer)).status,409);
const bytes=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jBz8AAAAASUVORK5CYII=','base64');const photoKey=crypto.randomUUID();
async function photo(){const r=await fetch(`${origin}/api/tasks/${taskId}/photos`,{method:'POST',headers:{Origin:origin,Cookie:customer,'Content-Type':'image/png','X-File-Name':'problem.png','X-Client-Id':photoKey},body:bytes});assert.ok(r.ok);return (await r.json()).photo;}
const uploaded=await photo();assert.equal((await photo()).id,uploaded.id);assert.equal((await api(`tasks/${taskId}/photos`,'GET',undefined,pro)).data.photos.length,1);
const download=await fetch(origin+uploaded.url,{headers:{Cookie:pro}});assert.equal(download.status,200);assert.deepEqual(Buffer.from(await download.arrayBuffer()),bytes);assert.equal((await fetch(origin+uploaded.url)).status,401);
assert.equal((await api(`tasks/${taskId}/bids`,'POST',{message:'I can do this work on the planned shared visit',expectedTaskRevision:created.data.task.revision},pro)).status,201);
const path=`chats/${taskId}/${proId}`;const quoteInput={clientId:crypto.randomUUID(),labor:1200,materials:100,travel:500,scope:'Install tap and test for leaks',appointmentAt:start};
const a=await api(`${path}/quotes`,'POST',quoteInput,pro);assert.equal(a.status,201);assert.equal((await api(`${path}/quotes`,'POST',quoteInput,pro)).data.quote.id,a.data.quote.id);
const notifications=(await api('notifications','GET',undefined,customer)).data;assert.ok(notifications.notifications.some(e=>e.kind==='quote'&&e.taskId===taskId));
const acceptA={clientId:crypto.randomUUID(),expectedQuoteId:null};assert.equal((await api(`${path}/quotes/${a.data.quote.id}/accept`,'POST',acceptA,customer)).status,200);
const b=await api(`${path}/quotes`,'POST',{...quoteInput,clientId:crypto.randomUUID(),labor:1300},pro);assert.equal(b.status,201);
assert.equal((await api(`${path}/quotes/${b.data.quote.id}/accept`,'POST',{clientId:crypto.randomUUID(),expectedQuoteId:a.data.quote.id},customer)).status,200);
assert.equal((await api(`${path}/quotes/${a.data.quote.id}/accept`,'POST',acceptA,customer)).status,200);assert.equal((await api(path,'GET',undefined,customer)).data.acceptedQuoteId,b.data.quote.id);
const replace={clientId:crypto.randomUUID(),reason:'Customer needs a different professional'};const replacement=await api(`tasks/${taskId}/replace`,'POST',replace,customer);assert.equal(replacement.status,201);const replacementId=replacement.data.task.id;assert.equal((await api(`tasks/${taskId}/replace`,'POST',replace,customer)).data.task.id,replacementId);
assert.equal((await api(`tasks/${taskId}/messages`,'POST',{body:'Cannot write into a closed task',clientId:crypto.randomUUID()},pro)).status,409);
assert.equal((await api(`tasks/${replacementId}/photos`,'GET',undefined,customer)).data.photos.length,0);assert.equal((await api(`tasks/${replacementId}/cancel`,'POST',{},customer)).status,200);
const invitation=await api('tasks','POST',{...input,clientId:crypto.randomUUID(),visitId:null},customer);assert.equal(invitation.status,201);assert.equal((await api(`tasks/${invitation.data.task.id}/decline`,'POST',{},pro)).status,200);
await api(`visits/${visit.data.id}`,'PATCH',{status:'cancelled'},pro);for(const cookie of [customer,pro])await api('auth/logout','POST',{},cookie);
console.log(JSON.stringify({status:'passed',runtime:'HTTP Worker/D1/R2',checks:'create retry,changed intent,photo upload/private download,quote events,version acceptance,late retry,assignment replacement,legacy closure,decline,availability radius'}));
