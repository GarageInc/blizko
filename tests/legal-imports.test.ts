import assert from 'node:assert/strict';
import test from 'node:test';
import {fixture} from './server-fixture.ts';
import {getPublicProfile} from '../lib/server/public-catalog.ts';
const consent={processingConsent:true,processingVersion:'test-v1',importConsent:true,importVersion:'test-v1',rightsConfirmed:true,sourceKind:'own-file',draft:{name:'Own public name',bio:'A description written by the profile owner.',city:'Москва',yearsExperience:4},sourceUrl:'https://example.test/my-profile'};
test('unconfigured/foreign collection is closed before account, email or import writes; existing withdrawal stays available',async()=>{
 const f=fixture();try{const owner=await f.professional('collection-closed');delete f.env.LEGAL_READY;
 assert.equal((await f.request('profile/imports','POST',consent,owner.cookie)).status,503);
 assert.equal((await f.request('email/subscriptions','POST',{email:'reader@example.test'},owner.cookie)).status,503);
 assert.equal((await f.request('profile/publication','PATCH',{published:false},owner.cookie)).status,200);
 f.env.SITES_AUTH_ENABLED='true';const me=await f.request('me','GET',undefined,undefined,false,{'oai-authenticated-user-id':'new-person','oai-authenticated-user-full-name':'Must not store'});assert.equal((await me.json() as {user:unknown}).user,null);
 assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS count FROM users').get()!.count,1);assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS count FROM profile_imports').get()!.count,0);
 }finally{f.sqlite.close();}
});
test('own-file import has versioned rights evidence, rejects third-party fields and stays private after review',async()=>{
 const f=fixture();try{const owner=await f.professional('private-own-source'),other=await f.professional('other-owner');
 for(const value of [{...consent,rightsConfirmed:false},{...consent,importVersion:'old'},{...consent,draft:{...consent.draft,reviews:[{rating:5}]}},{...consent,sourceUrl:'http://localhost/profile'}])assert.equal((await f.request('profile/imports','POST',value,owner.cookie)).status,400);
 const result=await f.request('profile/imports','POST',consent,owner.cookie);assert.equal(result.status,201);const draft=await result.json() as {id:string};
 assert.equal((await f.request(`profile/imports/${draft.id}/apply`,'POST',{reviewed:true},other.cookie)).status,404);
 assert.equal((await f.request(`profile/imports/${draft.id}/apply`,'POST',{reviewed:false},owner.cookie)).status,400);
 assert.equal((await f.request(`profile/imports/${draft.id}/apply`,'POST',{reviewed:true},owner.cookie)).status,200);
 assert.equal(await getPublicProfile(f.env,owner.user.id),null);
 const stored=f.sqlite.prepare('SELECT name,published FROM public_profiles WHERE pro_id=?').get(owner.user.id)!;assert.equal(stored.name,consent.draft.name);assert.equal(stored.published,0);
 assert.equal(f.sqlite.prepare("SELECT COUNT(*) AS count FROM consent_receipts WHERE user_id=? AND purpose='import'").get(owner.user.id)!.count,1);
 const cleared=f.sqlite.prepare('SELECT payload,source_url FROM profile_imports WHERE id=?').get(draft.id)!;assert.equal(cleared.payload,'{}');assert.equal(cleared.source_url,null);
 }finally{f.sqlite.close();}
});
test('publication and processing are separate; revocation closes public access and privacy requests are owner scoped',async()=>{
 const f=fixture();try{const owner=await f.professional('publication-consents');const body={...consent.draft,published:true,processingConsent:true,processingVersion:'test-v1',publicationConsent:true,publicationVersion:'test-v1',photoUrl:null};
 assert.equal((await f.request('profile/publication','PATCH',{...body,publicationConsent:false},owner.cookie)).status,400);
 assert.equal((await f.request('profile/publication','PATCH',body,owner.cookie)).status,200);assert.ok(await getPublicProfile(f.env,owner.user.id));
 const receipt=f.sqlite.prepare("SELECT id FROM consent_receipts WHERE user_id=? AND purpose='publication'").get(owner.user.id)!;
 const other=await f.identity('unrelated');await f.request(`legal/consents/${receipt.id}`,'DELETE',undefined,other.cookie);assert.ok(await getPublicProfile(f.env,owner.user.id));
 await f.request(`legal/consents/${receipt.id}`,'DELETE',undefined,owner.cookie);assert.equal(await getPublicProfile(f.env,owner.user.id),null);
 assert.equal((await f.request('legal/export')).status,401);const exported=await f.request('legal/export','GET',undefined,owner.cookie);assert.equal(exported.status,200);assert.equal(exported.headers.get('Cache-Control'),'no-store');
 const request=await f.request('legal/requests','POST',{kind:'deletion'},owner.cookie);assert.equal(request.status,201);assert.equal((await (await f.request('legal/requests','GET',undefined,other.cookie)).json() as {requests:unknown[]}).requests.length,0);
 assert.equal((await f.request('legal/admin/requests','GET',undefined,other.cookie)).status,403);
 }finally{f.sqlite.close();}
});
test('closed enrollment preserves existing trusted gateway rights access without creating new users',async()=>{
 const f=fixture();try{
  f.env.SITES_AUTH_ENABLED='true';const headers={'oai-authenticated-user-id':'existing-gateway-user'};
  const before=await (await f.request('me','GET',undefined,undefined,false,headers)).json() as {user:{id:string}|null};assert.ok(before.user);
  f.env.LEGAL_READY='false';const after=await (await f.request('me','GET',undefined,undefined,false,headers)).json() as {user:{id:string}|null};assert.equal(after.user!.id,before.user!.id);
  assert.equal((await f.request('legal/export','GET',undefined,undefined,false,headers)).status,200);
  assert.equal((await f.request('profile/imports','POST',consent,undefined,false,headers)).status,503);
  await f.request('me','GET',undefined,undefined,false,{'oai-authenticated-user-id':'must-not-enroll'});assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS count FROM users').get()!.count,1);
  f.env.RUNTIME_KIND='node';assert.equal((await (await f.request('me','GET',undefined,undefined,false,headers)).json() as {user:unknown}).user,null);
 }finally{f.sqlite.close();}
});
