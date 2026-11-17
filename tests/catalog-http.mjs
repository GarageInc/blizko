import {localQaConsent} from './http-qa.mjs';
// Mutations are restricted to loopback; public production checks are read-only.
import assert from 'node:assert/strict';
const origin=process.argv[2]||'http://127.0.0.1:5195';if(!['localhost','127.0.0.1','[::1]'].includes(new URL(origin).hostname))throw new Error('Loopback required');
const qaConsent=await localQaConsent(origin);
async function api(path,method='GET',body,cookie){if(body&&((path==='tasks'&&method==='POST')||(path==='profile'&&method==='PATCH')||(path==='profile/publication'&&body.published===true)))body={...qaConsent,...body};return fetch(`${origin}/api/${path}`,{method,headers:{Origin:origin,'Content-Type':'application/json',...(cookie?{Cookie:cookie}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});}
const login=await api('auth/demo','POST',{role:'pro'});assert.equal(login.status,200);const cookie=login.headers.get('set-cookie').split(';')[0],id=(await login.json()).user.id;
assert.equal((await api('profile','PATCH',{name:'Private local QA',category:'plumbing',bio:'Private local runtime biography, not public.',priceFrom:837,lat:55.75,lng:37.61,area:'Private local area',available:true},cookie)).status,200);
const value={published:true,name:'Local public QA',bio:'A locally created public profile for integration checks only.',city:'Тестоград',yearsExperience:3,photoUrl:null};
try{
 await api('profile/publication','PATCH',{published:false},cookie);
 const bytes=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jBz8AAAAASUVORK5CYII=','base64');
 const photo=await fetch(`${origin}/api/profile/publication/photo`,{method:'POST',headers:{Origin:origin,Cookie:cookie,'Content-Type':'image/png','X-File-Name':'portrait.png'},body:bytes});assert.ok([200,429].includes(photo.status));const photoUrl=new URL(photo.status===200?(await photo.json()).photoUrl:(await (await api('profile/publication','GET',undefined,cookie)).json()).publication.photoUrl).pathname;
 assert.equal((await fetch(origin+photoUrl)).status,404);
 assert.equal((await api('profile/publication','PATCH',value,cookie)).status,200);
 const page=await fetch(`${origin}/masters/${id}`);assert.equal(page.status,200);assert.equal(page.headers.get('Cache-Control'),'no-store');const html=await page.text();assert.ok(html.includes('Local public QA'));assert.ok(!html.includes('Private local runtime biography'));
 assert.equal((await fetch(origin+photoUrl)).status,200);
 const collection=`/masters/services/plumbing/${encodeURIComponent('тестоград')}`;assert.equal((await fetch(origin+collection)).status,200);
 const feed=await (await fetch(`${origin}/feeds/yandex/plumbing.yml`)).text();assert.ok(feed.includes(id));assert.ok(feed.includes('<price from="true">837</price>'));
 await api('profile','PATCH',{name:'Private local QA',category:'plumbing',bio:'Private local runtime biography, not public.',priceFrom:941,lat:55.75,lng:37.61,area:'Private local area',available:true},cookie);
 assert.ok((await (await fetch(`${origin}/feeds/yandex/plumbing.yml`)).text()).includes('<price from="true">941</price>'));
 assert.ok((await (await fetch(`${origin}/sitemaps/masters/start.xml`)).text()).includes(id));
 await api('profile/publication','PATCH',{published:false},cookie);
 assert.equal((await fetch(`${origin}/masters/${id}`)).status,404);assert.equal((await fetch(origin+photoUrl)).status,404);assert.equal((await fetch(origin+collection)).status,404);
 assert.ok(!(await (await fetch(`${origin}/feeds/yandex/plumbing.yml`)).text()).includes(id));assert.ok(!(await (await fetch(`${origin}/sitemaps/masters/start.xml`)).text()).includes(id));
 console.log(JSON.stringify({status:'passed',checks:'HTTP opt-in,public SSR,private fields excluded,R2 photo consent,live price feed,sitemap,withdrawal404'}));
}finally{await api('profile/publication','PATCH',{published:false},cookie);}
