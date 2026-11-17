const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const ts=require('typescript');
const crypto=require('node:crypto');
function client(fetcher){
 let stored=JSON.stringify({accessToken:'expired',refreshToken:'refresh-example',user:{id:'example-user'},expiresIn:900});
 const output=ts.transpileModule(fs.readFileSync('src/api.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const exports={};
 const secure={getItemAsync:async()=>stored,setItemAsync:async(k,v)=>{stored=v;},deleteItemAsync:async()=>{stored=null;}};
 const context={exports,require:n=>n==='expo-secure-store'?secure:n==='expo-crypto'?{randomUUID:crypto.randomUUID}: {},process:{env:{EXPO_PUBLIC_API_URL:'https://example.test'}},fetch:fetcher,AbortController,URL,URLSearchParams,setTimeout,clearTimeout};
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
