import {test} from 'node:test';import assert from 'node:assert/strict';import {api,ApiError,isUncertain} from '../lib/client/api.ts';
test('a server error remains uncertain; a validation conflict is safe to edit with a new operation key',async()=>{
 const original=globalThis.fetch;try{
  globalThis.fetch=async()=>Response.json({error:{code:'INTERNAL_ERROR'}},{status:503});try{await api('/task');assert.fail('must fail');}catch(error){assert.ok(error instanceof ApiError);assert.equal(error.status,503);assert.equal(isUncertain(error),true);}
  globalThis.fetch=async()=>Response.json({error:{code:'QUOTE_CHANGED'}},{status:409});try{await api('/task');assert.fail('must fail');}catch(error){assert.ok(error instanceof ApiError);assert.equal(error.status,409);assert.equal(isUncertain(error),false);}
  globalThis.fetch=async()=>{throw new Error('offline');};try{await api('/task');assert.fail('must fail');}catch(error){assert.equal(isUncertain(error),true);}
 }finally{globalThis.fetch=original;}
});
