import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixture } from './server-fixture.ts';
import { ApiError, randomToken } from '../lib/server/core.ts';
import { decryptEmailBody, emailReadiness, encryptEmailBody, handleEmailSubscriptions } from '../lib/server/email-subscriptions.ts';
import type { User } from '../lib/server/contracts.ts';

function ready(env:Cloudflare.Env){Object.assign(env,{APP_ORIGIN:'https://example.test',DATA_REGION:'RU',LEGAL_READY:'true',LEGAL_OPERATOR_NAME:'Test operator',LEGAL_OPERATOR_ADDRESS:'Test address',LEGAL_CONTACT_EMAIL:'operator@example.test',LEGAL_POLICY_VERSION:'test-v1',EMAIL_SUBSCRIPTIONS_ENABLED:'true',EMAIL_OUTBOX_KEY:randomToken(),SMTP_HOST:'smtp.example.test',SMTP_FROM:'mail@example.test'});}
const consent={email:'reader@example.test',processingConsent:true,advertisingConsent:true,processingPolicyVersion:'test-v1',advertisingPolicyVersion:'test-v1',lang:'en'};
function call(env:Cloudflare.Env,path:string,body?:unknown,method='POST',user:User|null=null,cookie?:string){return handleEmailSubscriptions(new Request(`https://example.test/api/${path}`,{method,headers:{'Content-Type':'application/json',Origin:'https://example.test',...(cookie?{Cookie:cookie}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})}),env,user,path);}
function code(expected:string){return (error:unknown)=>error instanceof ApiError&&error.code===expected;}
async function links(f:ReturnType<typeof fixture>){const row=f.sqlite.prepare("SELECT body FROM email_outbox WHERE kind='confirmation' ORDER BY rowid DESC LIMIT 1").get() as {body:string};const body=await decryptEmailBody(f.env,row.body);return{body,confirm:body.match(/\/confirm#token=([\w-]{43})/)![1],unsubscribe:body.match(/\/unsubscribe#token=([\w-]{43})/)![1]};}

test('email collection fails closed until legal, RU and encrypted outbox transport are configured',async()=>{const f=fixture();try{
    delete f.env.LEGAL_READY;
    assert.equal(emailReadiness(f.env),false);await assert.rejects(call(f.env,'email/subscriptions',consent),code('LEGAL_SETUP_REQUIRED'));
    ready(f.env);f.env.DATA_REGION='EU';await assert.rejects(call(f.env,'email/subscriptions',consent),code('LEGAL_SETUP_REQUIRED'));
    f.env.DATA_REGION='RU';delete f.env.SMTP_HOST;await assert.rejects(call(f.env,'email/subscriptions',consent),code('EMAIL_SETUP_REQUIRED'));
    f.env.SMTP_HOST='smtp.example.test';f.env.EMAIL_OUTBOX_KEY='invalid';await assert.rejects(call(f.env,'email/subscriptions',consent),code('EMAIL_SETUP_REQUIRED'));
    assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM email_subscriptions').get()?.n,0);
}finally{f.sqlite.close();}});

test('independent current-version consents are required and config has no recipient tokens',async()=>{const f=fixture();try{ready(f.env);
    for(const input of [{...consent,processingConsent:false},{...consent,advertisingConsent:false},{...consent,processingConsent:'true'}])await assert.rejects(call(f.env,'email/subscriptions',input),code('EMAIL_CONSENT_REQUIRED'));
    await assert.rejects(call(f.env,'email/subscriptions',{...consent,advertisingPolicyVersion:'old'}),code('CONSENT_VERSION_CHANGED'));
    const config=await (await call(f.env,'email/subscriptions/config',undefined,'GET'))!.json() as {ready:boolean;consentText:{processing:string;advertising:string}};
    assert.equal(config.ready,true);assert.ok(config.consentText.processing);assert.ok(config.consentText.advertising);assert.doesNotMatch(JSON.stringify(config),/reader@example|token=/);
    assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM email_subscriptions').get()?.n,0);
}finally{f.sqlite.close();}});

test('double opt-in is queued once under concurrent retries, with hashed tokens and encrypted content',async()=>{const f=fixture();try{ready(f.env);
    const results=await Promise.all([call(f.env,'email/subscriptions',{...consent,email:'Reader@Example.Test'}),call(f.env,'email/subscriptions',consent),call(f.env,'email/subscriptions',consent)]);
    for(const result of results){assert.equal(result?.status,202);assert.deepEqual(await result!.json(),{accepted:true});}
    assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM email_subscriptions').get()?.n,1);assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM email_outbox').get()?.n,1);assert.equal(f.sqlite.prepare("SELECT COUNT(*) AS n FROM email_consent_events WHERE kind='requested'").get()?.n,1);
    const row=f.sqlite.prepare('SELECT * FROM email_subscriptions').get()!;const tokens=await links(f);
    assert.equal(row.email,'reader@example.test');assert.equal(row.status,'pending');assert.equal(row.confirmed_at,null);assert.notEqual(row.confirmation_hash,tokens.confirm);assert.notEqual(row.unsubscribe_hash,tokens.unsubscribe);
    const receipt=JSON.parse(String(row.consent_text));assert.ok(receipt.processing);assert.ok(receipt.advertising);assert.equal(row.policy_version,'test-v1');
    assert.equal(await decryptEmailBody(f.env,String(row.unsubscribe_ciphertext)),tokens.unsubscribe);
    const encrypted=String(f.sqlite.prepare('SELECT body FROM email_outbox').get()?.body);assert.match(encrypted,/^v1\./);assert.ok(!encrypted.includes(tokens.confirm));assert.ok(!encrypted.includes(tokens.unsubscribe));
    await assert.rejects(call(f.env,'email/confirm',undefined,'GET'),code('NOT_FOUND'));await assert.rejects(call(f.env,'email/unsubscribe',undefined,'GET'),code('NOT_FOUND'));assert.equal(f.sqlite.prepare('SELECT status FROM email_subscriptions').get()?.status,'pending');
}finally{f.sqlite.close();}});

test('confirmation checks expiry and policy version, and a successful retry is idempotent',async()=>{const f=fixture();try{ready(f.env);await call(f.env,'email/subscriptions',consent);const tokens=await links(f);
    f.sqlite.prepare("UPDATE email_subscriptions SET confirmation_expires_at='2000-01-01T00:00:00.000Z'").run();await assert.rejects(call(f.env,'email/confirm',{token:tokens.confirm}),code('EMAIL_CONFIRMATION_EXPIRED'));
    f.sqlite.prepare('UPDATE email_subscriptions SET confirmation_expires_at=?').run(new Date(Date.now()+3600_000).toISOString());f.env.LEGAL_POLICY_VERSION='test-v2';await assert.rejects(call(f.env,'email/confirm',{token:tokens.confirm}),code('CONSENT_VERSION_CHANGED'));
    f.env.LEGAL_POLICY_VERSION='test-v1';assert.equal((await call(f.env,'email/confirm',{token:tokens.confirm}))?.status,200);const confirmed=f.sqlite.prepare('SELECT confirmed_at FROM email_subscriptions').get()?.confirmed_at;
    assert.equal((await call(f.env,'email/confirm',{token:tokens.confirm}))?.status,200);assert.equal(f.sqlite.prepare('SELECT confirmed_at FROM email_subscriptions').get()?.confirmed_at,confirmed);assert.equal(f.sqlite.prepare('SELECT status FROM email_subscriptions').get()?.status,'active');assert.equal(f.sqlite.prepare("SELECT COUNT(*) AS n FROM email_consent_events WHERE kind='confirmed'").get()?.n,1);
    await assert.rejects(call(f.env,'email/confirm',{token:randomToken()}),code('EMAIL_CONFIRMATION_EXPIRED'));
}finally{f.sqlite.close();}});

test('unsubscribe works without launch readiness and cancels queued or leased messages immediately',async()=>{const f=fixture();try{ready(f.env);await call(f.env,'email/subscriptions',consent);const tokens=await links(f);await call(f.env,'email/confirm',{token:tokens.confirm});
    const id=String(f.sqlite.prepare('SELECT id FROM email_subscriptions').get()!.id);
    f.sqlite.prepare("INSERT INTO email_outbox(id,subscription_id,kind,subject,body,created_at,status,attempts) VALUES('queued',?,'campaign','subject','encrypted','2026-01-01','queued',0),('sending',?,'campaign','subject','encrypted','2026-01-01','sending',1)").run(id,id);
    f.env.LEGAL_READY='false';delete f.env.SMTP_HOST;
    assert.equal((await call(f.env,'email/unsubscribe',{token:tokens.unsubscribe}))?.status,200);assert.equal((await call(f.env,'email/unsubscribe',{token:tokens.unsubscribe}))?.status,200);
    assert.equal(f.sqlite.prepare('SELECT status FROM email_subscriptions').get()?.status,'unsubscribed');assert.equal(f.sqlite.prepare("SELECT COUNT(*) AS n FROM email_outbox WHERE status IN ('queued','sending')").get()?.n,0);assert.equal(f.sqlite.prepare("SELECT COUNT(*) AS n FROM email_consent_events WHERE kind='withdrawn'").get()?.n,1);
    assert.equal((await call(f.env,'email/unsubscribe',{token:randomToken()}))?.status,200);
}finally{f.sqlite.close();}});

test('suppressed addresses require fresh opt-in and confirmation; old unsubscribe links remain effective',async()=>{const f=fixture();try{ready(f.env);await call(f.env,'email/subscriptions',consent);const first=await links(f);await call(f.env,'email/unsubscribe',{token:first.unsubscribe});
    const original=f.sqlite.prepare("SELECT id,policy_version,consent_text,created_at FROM email_consent_events WHERE kind='requested'").get()!;
    await call(f.env,'email/subscriptions',consent);assert.equal(f.sqlite.prepare('SELECT status FROM email_subscriptions').get()?.status,'unsubscribed'); // one-hour cooldown
    f.env.LEGAL_POLICY_VERSION='test-v2';f.sqlite.prepare("UPDATE email_subscriptions SET requested_at='2000-01-01T00:00:00.000Z'").run();await call(f.env,'email/subscriptions',{...consent,processingPolicyVersion:'test-v2',advertisingPolicyVersion:'test-v2'});const next=await links(f);
    assert.deepEqual(f.sqlite.prepare('SELECT id,policy_version,consent_text,created_at FROM email_consent_events WHERE id=?').get(String(original.id)),original);assert.equal(original.policy_version,'test-v1');assert.equal(f.sqlite.prepare("SELECT COUNT(*) AS n FROM email_consent_events WHERE kind='requested' AND policy_version='test-v2'").get()?.n,1);
    assert.equal(f.sqlite.prepare('SELECT status FROM email_subscriptions').get()?.status,'pending');assert.equal(next.unsubscribe,first.unsubscribe);assert.notEqual(next.confirm,first.confirm);await assert.rejects(call(f.env,'email/confirm',{token:first.confirm}),code('EMAIL_CONFIRMATION_EXPIRED'));
    await call(f.env,'email/confirm',{token:next.confirm});await call(f.env,'email/unsubscribe',{token:first.unsubscribe});assert.equal(f.sqlite.prepare('SELECT status FROM email_subscriptions').get()?.status,'unsubscribed');
}finally{f.sqlite.close();}});

test('campaign preparation is admin-only, counts current confirmed consent and never queues a campaign',async()=>{const f=fixture();try{ready(f.env);await call(f.env,'email/subscriptions',consent);const tokens=await links(f);await call(f.env,'email/confirm',{token:tokens.confirm});
    await assert.rejects(call(f.env,'email/admin/audience',undefined,'GET'),code('FORBIDDEN'));const admin=await f.admin();
    const audience=async()=>await (await call(f.env,'email/admin/audience',undefined,'GET',admin.user,admin.cookie))!.json() as {count:number;sendEnabled:boolean};
    assert.deepEqual(await audience(),{count:1,policyVersion:'test-v1',sendEnabled:false});f.env.LEGAL_POLICY_VERSION='test-v2';assert.equal((await audience()).count,0);
    const draft=await call(f.env,'email/admin/campaigns',{subject:'A draft announcement',body:'This message is a draft, never an instruction to send.'},'POST',admin.user,admin.cookie);assert.equal(draft?.status,201);assert.equal(f.sqlite.prepare('SELECT status FROM email_campaigns').get()?.status,'draft');assert.equal(f.sqlite.prepare("SELECT COUNT(*) AS n FROM email_outbox WHERE kind='campaign'").get()?.n,0);
}finally{f.sqlite.close();}});

test('outbox encryption authenticates ciphertext and wrong keys fail without exposing contents',async()=>{const f=fixture();try{ready(f.env);const plaintext='Private confirmation token '+randomToken();const encrypted=await encryptEmailBody(f.env,plaintext);assert.equal(await decryptEmailBody(f.env,encrypted),plaintext);assert.notEqual(await encryptEmailBody(f.env,plaintext),encrypted);
    await assert.rejects(decryptEmailBody(f.env,encrypted.slice(0,-4)+'AAAA'),code('EMAIL_OUTBOX_UNAVAILABLE'));f.env.EMAIL_OUTBOX_KEY=randomToken();await assert.rejects(decryptEmailBody(f.env,encrypted),code('EMAIL_OUTBOX_UNAVAILABLE'));
}finally{f.sqlite.close();}});

test('maintenance erases stale never-confirmed requests but preserves prior consent and suppression evidence during re-opt-in',async()=>{
 const f=fixture();try{const {runMaintenance}=await import('../lib/server/maintenance.ts');const old='2000-01-01T00:00:00.000Z';
 for(const id of ['never-confirmed','previously-unsubscribed'])f.sqlite.prepare("INSERT INTO email_subscriptions(id,email,status,unsubscribe_hash,requested_at,policy_version,consent_text,advertising_consent,processing_consent) VALUES(?,?,'pending',?,?,'test-v1','{}',1,1)").run(id,`${id}@example.test`,id,old);
 f.sqlite.prepare("INSERT INTO email_consent_events(id,subscription_id,kind,policy_version,consent_text,created_at) VALUES('retained-proof','previously-unsubscribed','withdrawn','test-v1','{}',?)").run(old);
 await runMaintenance(f.env);
 assert.equal(f.sqlite.prepare("SELECT id FROM email_subscriptions WHERE id='never-confirmed'").get(),undefined);
 assert.ok(f.sqlite.prepare("SELECT id FROM email_subscriptions WHERE id='previously-unsubscribed'").get());assert.ok(f.sqlite.prepare("SELECT id FROM email_consent_events WHERE id='retained-proof'").get());
 }finally{f.sqlite.close();}
});
