import assert from 'node:assert/strict';
import test from 'node:test';
import {fixture} from './server-fixture.ts';
import {componentHarness} from './component-harness.ts';
import {ApiError} from '../lib/client/api.ts';

test('autosave and unmount cannot transfer stale text to a different cookie account',async()=>{
    const f=fixture();let harness:ReturnType<typeof componentHarness>|undefined;
    try{
        const a=await f.identity('draft-A'),b=await f.identity('draft-B');let actor=a;
        const first=await f.request('drafts/chat:task:pro','GET',undefined,a.cookie),device=first.headers.get('set-cookie')!.split(';')[0];
        let ready!:()=>void,finished!:()=>void;const loaded=new Promise<void>(resolve=>{ready=resolve;}),saved=new Promise<void>(resolve=>{finished=resolve;});let postStatus=0;
        const api=async(path:string,options?:RequestInit)=>{
            const method=options?.method||'GET',headers=Object.fromEntries(new Headers(options?.headers));
            const response=await f.request(path.slice(1),method,options?.body?JSON.parse(String(options.body)):undefined,`${actor.cookie}; ${device}`,false,headers);
            const result=await response.json() as {error?:{code:string}};
            if(method==='POST'){postStatus=response.status;finished();}else ready();
            if(!response.ok)throw new ApiError(result.error!.code,response.status);return result;
        };
        harness=componentHarness('../lib/client/use-server-draft.ts',{'./api':{api,ApiError}},{document:{addEventListener(){},removeEventListener(){}}});
        harness.call('useServerDraft',a.user.id,'chat:task:pro',{body:'Private A text'},()=>{},true);
        await loaded;await new Promise(setImmediate);actor=b;harness.unmount();await saved;
        assert.equal(postStatus,409);assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM user_drafts').get()!.n,0);
        const restore=await f.request('drafts/chat:task:pro','GET',undefined,`${b.cookie}; ${device}`,false,{'X-Draft-Owner':a.user.id});
        assert.equal(restore.status,409);
        const missing=await f.request('drafts/chat:task:pro','POST',{draft:{body:'Unbound'},expectedRevision:0},`${b.cookie}; ${device}`);
        assert.equal(missing.status,409);
    }finally{harness?.unmount();f.sqlite.close();}
});
