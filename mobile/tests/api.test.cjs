const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const ts=require('typescript');
const crypto=require('node:crypto');
function client(fetcher,browser={},storedOrigin="https://example.test"){
 let stored=JSON.stringify({apiOrigin:storedOrigin,accessToken:'expired',refreshToken:'refresh-example',user:{id:'example-user'},expiresIn:900});
 const output=ts.transpileModule(fs.readFileSync('src/api.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const exports={};
 const secure={getItemAsync:async()=>stored,setItemAsync:async(k,v)=>{stored=v;},deleteItemAsync:async()=>{stored=null;}};
 const context={exports,require:n=>n==='./config'?{origin:'https://example.test'}:n==='./analytics'?{nativeAnalytics:{trace:()=>null,settle(){},setIdentity(){},emit(){}}}:n==='expo-secure-store'?secure:n==='expo-crypto'?{randomUUID:crypto.randomUUID,getRandomBytesAsync:async n=>crypto.randomBytes(n),digestStringAsync:async(a,v)=>crypto.createHash('sha256').update(v).digest('base64'),CryptoDigestAlgorithm:{SHA256:'sha256'},CryptoEncoding:{BASE64:'base64'}}: n==='expo-web-browser'?browser:{},process:{env:{EXPO_PUBLIC_API_URL:'https://example.test'}},fetch:fetcher,AbortController,URL,URLSearchParams,setTimeout,clearTimeout};
 vm.runInNewContext(output,context);return {api:exports,stored:()=>stored};
}
function response(status,body){return{ok:status<400,status,json:async()=>body};}
test('concurrent expired requests rotate refresh token exactly once',async()=>{
 let refreshes=0;const c=client(async(url,init)=>{if(url.endsWith('/refresh')){refreshes++;await new Promise(r=>setTimeout(r,5));return response(200,{accessToken:'new',refreshToken:'rotated',user:{id:'example-user'},expiresIn:900});}return init.headers.Authorization==='Bearer new'?response(200,{ok:true}):response(401,{error:{code:'AUTH_REQUIRED'}});});
 await c.api.restore();await Promise.all([c.api.api('/one'),c.api.api('/two')]);assert.equal(refreshes,1);assert.equal(JSON.parse(c.stored()).refreshToken,'rotated');
});
test('uncertain refresh removes tokens and never retries old refresh token',async()=>{
 let refreshes=0;const c=client(async url=>{if(url.endsWith('/refresh')){refreshes++;throw Error('network');}return response(401,{error:{code:'AUTH_REQUIRED'}});});
 await c.api.restore();await assert.rejects(c.api.api('/one'));await assert.rejects(c.api.api('/two'));assert.equal(refreshes,1);assert.equal(c.stored(),null);assert.equal(c.api.headers().Authorization,'');
});
test('uncertain mutation retries immutable payload and UUID',async()=>{
 const bodies=[];const c=client(async(url,init)=>{bodies.push(init.body);if(bodies.length===1)throw Error('network');return response(200,{ok:true});});
 await assert.rejects(c.api.mutate('task','/tasks',{title:'original'}));assert.equal(c.api.pending('task'),true);await c.api.mutate('task','/tasks',{title:'edited'});assert.equal(bodies[0],bodies[1]);assert.equal(c.api.pending('task'),false);
});
test('logout during refresh cannot restore credentials',async()=>{
 let release;const gate=new Promise(r=>release=r);const c=client(async url=>{if(url.endsWith('/refresh')){await gate;return response(200,{accessToken:'new',refreshToken:'rotated',user:{id:'example-user'}});}return response(401,{error:{code:'AUTH_REQUIRED'}});});
 await c.api.restore();const request=c.api.api('/one');await new Promise(r=>setTimeout(r,0));await c.api.clearSession();release();await assert.rejects(request);assert.equal(c.stored(),null);assert.equal(c.api.headers().Authorization,'');
});

test('a session stored for another origin is discarded before any request',async()=>{let authorization;const c=client(async(url,init)=>{authorization=init.headers.Authorization;return response(200,{});},{},'https://other.example.test');await c.api.restore();await c.api.api('/me');assert.equal(authorization,'');assert.equal(c.stored(),null);});
test('logout while browser login is open cannot restore credentials',async()=>{let state,release,opened;const didOpen=new Promise(r=>opened=r),gate=new Promise(r=>release=r);let exchanges=0;const c=client(async url=>{if(url.includes('/start?')){state=new URL(url).searchParams.get('state');return response(200,{url:'https://example.test/auth/google/start'});}exchanges++;return response(200,{accessToken:'new',refreshToken:'new-refresh',user:{id:'example-user'}});},{openAuthSessionAsync:async()=>{opened();await gate;return{type:'success',url:'blizko://auth/callback?code=example-code&state='+state};}});const request=c.api.login('google');await didOpen;await c.api.clearSession();release();await assert.rejects(request);assert.equal(exchanges,0);assert.equal(c.stored(),null);});
test('a late unauthorized mutation from a previous session never retries with the new account',async()=>{
 let release,state,calls=0,refreshes=0;const gate=new Promise(r=>release=r);
 const c=client(async url=>{
  if(url.includes('/start?')){state=new URL(url).searchParams.get('state');return response(200,{url:'https://example.test/auth/google/start'});}
  if(url.endsWith('/exchange'))return response(200,{accessToken:'account-two',refreshToken:'two-refresh',user:{id:'two'}});
  if(url.endsWith('/refresh')){refreshes++;return response(200,{});}
  calls++;await gate;return response(401,{error:{code:'AUTH_REQUIRED'}});
 },{openAuthSessionAsync:async()=>({type:'success',url:'blizko://auth/callback?code=example-code&state='+state})});
 await c.api.restore();const old=c.api.mutate('task','/tasks',{title:'Previous private draft'});await new Promise(setImmediate);
 await c.api.clearSession();c.api.resetOperations();await c.api.login('google');release();await assert.rejects(old);
 assert.equal(calls,1);assert.equal(refreshes,0);assert.equal(c.api.headers().Authorization,'Bearer account-two');
});
