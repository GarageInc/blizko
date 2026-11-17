import assert from 'node:assert/strict';
import test from 'node:test';
import {fixture} from './server-fixture.ts';
import {getPublicProfile,listPublicCities,listPublicProfiles,publicCollectionPath} from '../lib/server/public-catalog.ts';
import {handlePublicDiscovery,yandexFeed,xmlEscape} from '../lib/server/public-discovery.ts';
const publication={processingConsent:true,processingVersion:'test-v1',publicationConsent:true,publicationVersion:'test-v1',published:true,name:'Public & <Professional>',bio:'Only this description is public, never the private biography.',city:'Москва',yearsExperience:5,photoUrl:'https://example.test/public-photo.png'};
const request=(path:string)=>new Request(`https://example.test${path}`);
test('publication is explicit, owner scoped and live across edits, withdrawal and moderation',async()=>{
 const f=fixture();try{
  const pro=await f.professional('Private identity secret'),other=await f.professional('Other private identity');
  assert.equal(await getPublicProfile(f.env,pro.user.id),null);assert.equal((await listPublicProfiles(f.env)).total,0);
  assert.equal((await f.request('profile/publication','PATCH',publication)).status,401);
  assert.equal((await f.request('profile/publication','PATCH',publication,pro.cookie)).status,200);
  const publicProfile=await getPublicProfile(f.env,pro.user.id);assert.equal(publicProfile!.name,publication.name);assert.equal(publicProfile!.rating,0);
  const serialized=JSON.stringify(publicProfile);for(const secret of ['Private identity secret','Experienced local plumbing','Test area','lat','lng','authorName','email'])assert.ok(!serialized.includes(`"${secret}"`));
  assert.equal(publicProfile!.bio,publication.bio);assert.equal((await listPublicProfiles(f.env,{city:' МОСКВА ',category:'plumbing'})).total,1);
  const ownOther=await (await f.request('profile/publication','GET',undefined,other.cookie)).json() as {publication:{published:boolean;name:string}};assert.equal(ownOther.publication.published,false);assert.equal(ownOther.publication.name,'Other private identity');
  await f.db.prepare('UPDATE profiles SET price_from=742,available=0 WHERE id=?').bind(pro.user.id).run();
  assert.equal((await getPublicProfile(f.env,pro.user.id))!.priceFrom,742);assert.equal((await getPublicProfile(f.env,pro.user.id))!.available,false);
  await f.request('profile/publication','PATCH',{...publication,city:'Тула'},pro.cookie);
  assert.equal((await listPublicProfiles(f.env,{city:'Москва'})).total,0);assert.equal((await listPublicCities(f.env))[0].city,'Тула');
  await f.db.prepare('UPDATE profiles SET hidden=1 WHERE id=?').bind(pro.user.id).run();assert.equal(await getPublicProfile(f.env,pro.user.id),null);
  await f.db.prepare('UPDATE profiles SET hidden=0 WHERE id=?').bind(pro.user.id).run();
  assert.equal((await f.request('profile/publication','PATCH',{published:false},pro.cookie)).status,200);assert.equal(await getPublicProfile(f.env,pro.user.id),null);
  assert.ok(!(await (await yandexFeed(f.env,'plumbing')).text()).includes(pro.user.id));
 }finally{f.sqlite.close();}
});
test('feed, discovery and aggregates update from database without an export job; hidden review text remains private',async()=>{
 const f=fixture();try{
  const pro=await f.professional('feed-private-name'),customer=await f.identity('private-review-author');await f.request('profile/publication','PATCH',publication,pro.cookie);
  const task=await f.task(customer.cookie);await f.db.prepare("UPDATE tasks SET pro_id=?,status='completed',completed_at=? WHERE id=?").bind(pro.user.id,new Date().toISOString(),task.id).run();
  await f.db.prepare('INSERT INTO reviews(id,task_id,author_id,pro_id,rating,comment,created_at) VALUES(?,?,?,?,?,?,?)').bind('public-aggregate-test',task.id,customer.user.id,pro.user.id,4,'Private review with a private address',new Date().toISOString()).run();
  assert.equal((await getPublicProfile(f.env,pro.user.id))!.rating,4);assert.deepEqual((await getPublicProfile(f.env,pro.user.id))!.reviews,[]);
  const feed=await (await yandexFeed(f.env,'plumbing')).text();assert.ok(feed.includes('Public &amp; &lt;Professional&gt;'));assert.ok(feed.includes('<param name="Рейтинг">4</param>'));assert.ok(feed.includes('<param name="Число отзывов">1</param>'));assert.ok(!feed.includes('Private review'));assert.ok(feed.includes(xmlEscape(publicCollectionPath('plumbing','Москва'))));
  const sitemap=await (await handlePublicDiscovery(request('/sitemap.xml'),f.env))!.text();assert.ok(sitemap.includes('/sitemaps/masters/start.xml'));
  const shard=await (await handlePublicDiscovery(request('/sitemaps/masters/start.xml'),f.env))!.text();assert.ok(shard.includes(`/masters/${pro.user.id}`));
  await f.db.prepare('UPDATE reviews SET hidden=1 WHERE id=?').bind('public-aggregate-test').run();assert.equal((await getPublicProfile(f.env,pro.user.id))!.reviewCount,0);
  await f.db.prepare('UPDATE profiles SET availability_updated_at=? WHERE id=?').bind('2000-01-01T00:00:00.000Z',pro.user.id).run();assert.ok(!(await (await yandexFeed(f.env,'plumbing')).text()).includes('<offer id='));assert.equal((await getPublicProfile(f.env,pro.user.id))!.available,false);
  await f.request('profile/publication','PATCH',{published:false},pro.cookie);
  assert.ok(!(await (await handlePublicDiscovery(request('/sitemaps/pages.xml'),f.env))!.text()).includes('/masters/services/'));
  assert.ok(!(await (await handlePublicDiscovery(request('/sitemaps/masters/start.xml'),f.env))!.text()).includes(pro.user.id));
 }finally{f.sqlite.close();}
});
test('feed skips incomplete publication and never includes private/default profiles; publication validates city and image URL',async()=>{
 const f=fixture();try{
  const pro=await f.professional('Incomplete feed');
  for(const input of [{...publication,city:'Москва, улица 123'},{...publication,photoUrl:'javascript:alert(1)'},{...publication,yearsExperience:1.5}])assert.equal((await f.request('profile/publication','PATCH',input,pro.cookie)).status,400);
  await f.request('profile/publication','PATCH',{...publication,photoUrl:null,yearsExperience:null},pro.cookie);
  assert.equal((await listPublicProfiles(f.env)).total,1);assert.ok(!(await (await yandexFeed(f.env,'plumbing')).text()).includes('<offer id='));
  assert.equal(await handlePublicDiscovery(request('/feeds/yandex/unknown.yml'),f.env),null);
 }finally{f.sqlite.close();}
});
test('public photo is owner controlled, private before consent and inaccessible immediately after withdrawal',async()=>{
 const f=fixture();try{
  const objects=new Map<string,{bytes:Uint8Array;httpMetadata:{contentType:string}}>();
  f.env.BUCKET={put:async(key:string,bytes:Uint8Array,options:{httpMetadata:{contentType:string}})=>{objects.set(key,{bytes,httpMetadata:options.httpMetadata});},get:async(key:string)=>{const object=objects.get(key);return object?{body:object.bytes,httpMetadata:object.httpMetadata}:null;},delete:async(key:string)=>{objects.delete(key);}} as unknown as R2Bucket;
  const pro=await f.professional('public-photo');const {handleApi}=await import('../lib/server/api.ts');const {publicPhoto}=await import('../lib/server/publication.ts');
  const bytes=new Uint8Array([137,80,78,71,13,10,26,10,1]);
  const upload=()=>handleApi(new Request('http://localhost/api/profile/publication/photo',{method:'POST',headers:{Origin:'http://localhost',Cookie:pro.cookie,'Content-Type':'image/png','X-File-Name':'portrait.png'},body:bytes.slice().buffer}),f.env,false);
  assert.equal((await upload()).status,200);assert.equal((await upload()).status,429);assert.equal(objects.size,1);
  assert.equal((await publicPhoto(request('/'),f.env,pro.user.id)).status,404);
  assert.equal((await f.request('profile/publication','PATCH',{...publication,photoUrl:null},pro.cookie)).status,200);
  assert.equal((await publicPhoto(request('/'),f.env,pro.user.id)).status,200);assert.ok((await getPublicProfile(f.env,pro.user.id))!.photoUrl!.includes('/media/masters/'));
  await f.request('profile/publication','PATCH',{published:false},pro.cookie);assert.equal((await publicPhoto(request('/'),f.env,pro.user.id)).status,404);
 }finally{f.sqlite.close();}
});
