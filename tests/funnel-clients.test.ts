import assert from 'node:assert/strict';
import {test} from 'node:test';
import {componentHarness} from './component-harness.ts';
import {api} from '../lib/client/api.ts';
import {privacySignal,webAnalytics,webPreferences} from '../lib/client/analytics.ts';

test('web analytics opt-in omits credentials; traced requests preserve business headers; deletion immediately stops tracing',async()=>{
    const initial=globalThis.fetch;
    const calls:{path:string;init?:RequestInit}[]=[];
    globalThis.fetch=async(input,init)=>{
        const path=String(input);
        calls.push({path,init});
        return Response.json(path==='/api/analytics/journeys'&&init?.method==='POST'?{id:crypto.randomUUID(),token:'a'.repeat(43),expires_at:new Date(Date.now()+3600000).toISOString()}:{});
    };
    try{
        await api('/tasks',{method:'POST',body:'{}'});
        assert.equal(new Headers(calls[0].init?.headers).has('X-Blizko-Journey'),false);
        await webAnalytics.enable({enabled:true,consent_text:'Choose',policy_version:'1',retention_days:1},{language:'en',device_class:'desktop'});
        await api('/tasks',{method:'POST',headers:{'X-Action-Owner':'private-owner'},body:JSON.stringify({title:'PRIVATE WORK'})});
        const traced=new Headers(calls.at(-1)?.init?.headers);
        assert.ok(traced.get('X-Blizko-Journey'));assert.equal(traced.get('X-Action-Owner'),'private-owner');
        await webAnalytics.flush();
        await api('/account/deletion',{method:'POST',body:'{}'});
        assert.equal(webAnalytics.isActive(),false);
        await new Promise(setImmediate);
        const telemetry=calls.filter(row=>row.path.startsWith('/api/analytics/'));
        assert.ok(telemetry.some(row=>row.init?.method==='DELETE'));
        for(const {init} of telemetry){
            assert.equal(init?.credentials,'omit');
            assert.equal(init?.referrerPolicy,'no-referrer');
            assert.doesNotMatch(String(init?.body),/PRIVATE WORK|private-owner/);
        }
    }finally {await webPreferences.stop();globalThis.fetch=initial;}
});
test('DNT and global privacy control exclude even the consent config request',async()=>{
    for(const field of ['doNotTrack','globalPrivacyControl']){
        const descriptor=Object.getOwnPropertyDescriptor(navigator,field);
        Object.defineProperty(navigator,field,{value:field==='doNotTrack'?'1':true,configurable:true});
        try{assert.equal(privacySignal(),true);assert.equal(await webPreferences.config('ru'),null);}
        finally{if(descriptor)Object.defineProperty(navigator,field,descriptor);else Reflect.deleteProperty(navigator,field);}
    }
});
test('owner export bounds pagination at 5,000 and keeps a fixed UTC window',async()=>{
    const params:URLSearchParams[]=[];
    const api=async(path:string)=>{
        const query=new URL(path,'https://local.test').searchParams;params.push(query);
        return {events:Array(500).fill({event:'discovery_opened'}),nextCursor:'page-'+params.length,hasMore:true,schema_version:1,retention_days:30};
    };
    const view=componentHarness('../components/AdminAnalytics.tsx',{'../lib/client/api':{api}},{URLSearchParams});
    const result=await view.call('fetchEventExport',7,new AbortController().signal) as {truncated:boolean;events:unknown[]};
    assert.equal(result.events.length,5000);assert.equal(result.truncated,true);assert.equal(params.length,10);
    assert.ok(params.every(p=>p.get('from')===params[0].get('from')&&p.get('to')===params[0].get('to')));
    assert.equal(params[9].get('cursor'),'page-9');
});
