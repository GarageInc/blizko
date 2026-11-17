import assert from 'node:assert/strict';
import test from 'node:test';
import {fixture} from './server-fixture.ts';
import {notificationPath} from '../lib/client/mobile-navigation.ts';

test('notification navigation accepts only local task/inbox routes',()=>{
    const origin='https://example.test';
    assert.equal(notificationPath('/?tab=mine&task=abc-123',origin),'/?tab=mine&task=abc-123');
    assert.equal(notificationPath('/?tab=chats',origin),'/?tab=chats');
    for(const path of ['https://evil.test/?tab=chats','/admin','/?tab=chats&dialog=login','/?tab=mine&task=a/b'])assert.equal(notificationPath(path,origin),null);
});
test('private device drafts restore with revisions and cannot be overwritten by stale tab',async()=>{
    const f=fixture();try{
        const actor=await f.identity('draft-owner'),other=await f.identity('other-draft-owner');
        const first=await f.request('drafts/chat:task1:pro1','GET',undefined,actor.cookie);
        assert.equal(first.status,200);assert.equal(first.headers.get('X-Robots-Tag'),'noindex, nofollow');
        const device=first.headers.get('set-cookie')!.split(';')[0];const cookie=`${actor.cookie}; ${device}`;
        assert.equal((await f.request('drafts/chat:task1:pro1','POST',{draft:{body:'Private unsent message'},expectedRevision:0},cookie,false,{'X-Draft-Owner':actor.user.id})).status,200);
        const restored=await f.request('drafts/chat:task1:pro1','GET',undefined,cookie);
        assert.deepEqual(await restored.json(),{draft:{body:'Private unsent message'},revision:1,updatedAt:(await f.db.prepare('SELECT updated_at FROM user_drafts').first<{updated_at:string}>())!.updated_at});
        assert.equal((await f.request('drafts/chat:task1:pro1','POST',{draft:{body:'stale'},expectedRevision:0},cookie,false,{'X-Draft-Owner':actor.user.id})).status,409);
        assert.equal((await (await f.request('drafts/chat:task1:pro1','GET',undefined,`${other.cookie}; ${device}`)).json() as {draft:unknown}).draft,null);
        assert.equal((await (await f.request('drafts/chat:task1:pro1','GET',undefined,actor.cookie)).json() as {draft:unknown}).draft,null);
        assert.equal((await f.request('drafts/chat:task1:pro1','POST',{draft:null,expectedRevision:1},cookie,false,{'X-Draft-Owner':actor.user.id})).status,200);
        assert.equal((await f.request('drafts/chat:task1:pro1','POST',{draft:{body:'ABA stale'},expectedRevision:0},cookie,false,{'X-Draft-Owner':actor.user.id})).status,409);
        assert.equal((await f.request('drafts/task:new')).status,401);
        assert.equal((await f.request('auth/logout','POST',{},cookie)).status,200);
        assert.equal((await f.db.prepare('SELECT COUNT(*) AS count FROM user_drafts').first<{count:number}>())!.count,0);
        assert.equal((await (await f.request('me','GET',undefined,cookie)).json() as {user:unknown}).user,null);
    }finally{f.sqlite.close();}
});
test('logout revokes current device push and session atomically, preserving another device',async()=>{
    const f=fixture();try{
        const actor=await f.identity('push-logout');
        const device='A'.repeat(43),otherDevice='B'.repeat(43);
        const {hash}=await import('../lib/server/core.ts');
        for(const [id,token] of [['current',device],['other',otherDevice]])await f.db.prepare(`INSERT INTO push_subscriptions(id,user_id,endpoint,p256dh,auth,lang,created_at,device_hash) VALUES(?,?,?,?,?,?,?,?)`).bind(id,actor.user.id,`https://push.example.test/${id}`,'key','auth','ru',new Date().toISOString(),await hash(token)).run();
        assert.equal((await f.request('auth/logout','POST',{},`${actor.cookie}; blizko_device=${device}`)).status,200);
        assert.deepEqual((await f.db.prepare('SELECT id FROM push_subscriptions').all<{id:string}>()).results.map(row=>row.id),['other']);
    }finally{f.sqlite.close();}
});

test('push setup has a bounded wait and retries registration after a timeout',async()=>{
    const original=Object.getOwnPropertyDescriptor(globalThis,'navigator');let calls=0;
    const registration={active:{},pushManager:{}};
    Object.defineProperty(globalThis,'navigator',{configurable:true,value:{serviceWorker:{register:()=>{calls++;return calls===1?new Promise(()=>{}):Promise.resolve(registration);},ready:new Promise(()=>{})}}});
    try{
        const {pushRegistration}=await import('../lib/client/service-worker.ts');
        await assert.rejects(pushRegistration(5),/SW_TIMEOUT/);
        assert.equal(await pushRegistration(100),registration);assert.equal(calls,2);
    }finally{if(original)Object.defineProperty(globalThis,'navigator',original);else Reflect.deleteProperty(globalThis,'navigator');}
});
