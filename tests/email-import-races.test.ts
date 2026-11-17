import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixture } from './server-fixture.ts';
import { dispatchEmailBatch, queueCampaign } from '../deploy/email-dispatch.mjs';
import { handleEmailSubscriptions, decryptEmailBody } from '../lib/server/email-subscriptions.ts';
import { handleProfileImports } from '../lib/server/profile-imports.ts';
import { handleLegalApi } from '../lib/server/legal-api.ts';
import { ApiError, randomToken } from '../lib/server/core.ts';

function request(path:string,body?:unknown,method='POST'){return new Request(`https://example.test/api/${path}`,{method,headers:{Origin:'https://example.test','Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});}
function email(f:ReturnType<typeof fixture>,path:string,body:unknown){return handleEmailSubscriptions(request(path,body),f.env,null,path);}
async function subscriber(f:ReturnType<typeof fixture>){
    Object.assign(f.env,{EMAIL_SUBSCRIPTIONS_ENABLED:'true',EMAIL_OUTBOX_KEY:randomToken(),SMTP_HOST:'smtp.example.test',SMTP_FROM:'mail@example.test'});
    await email(f,'email/subscriptions',{email:'reader@example.test',processingConsent:true,advertisingConsent:true,processingPolicyVersion:'test-v1',advertisingPolicyVersion:'test-v1'});
    const body=await decryptEmailBody(f.env,String(f.sqlite.prepare('SELECT body FROM email_outbox').get()!.body));
    return {confirm:body.match(/confirm#token=([\w-]{43})/)![1],unsubscribe:body.match(/unsubscribe#token=([\w-]{43})/)![1]};
}
function intercept(db:D1Database,match:(sql:string)=>boolean,method:'first'|'run',hook:()=>Promise<void>):D1Database{
    let fired=false;
    function wrap(statement:D1PreparedStatement,sql:string):D1PreparedStatement{return new Proxy(statement,{get(target,key){
        if(key==='bind')return (...values:unknown[])=>wrap(target.bind(...values),sql);
        if(key===method)return async(...args:unknown[])=>{const result=await (target[method] as (...args:unknown[])=>Promise<unknown>).apply(target,args);if(!fired&&match(sql)){fired=true;await hook();}return result;};
        const value=Reflect.get(target,key);return typeof value==='function'?value.bind(target):value;
    }});}
    return new Proxy(db,{get(target,key){if(key==='prepare')return(sql:string)=>wrap(target.prepare(sql),sql);const value=Reflect.get(target,key);return typeof value==='function'?value.bind(target):value;}});
}

test('withdrawal after reading encrypted mail prevents SMTP handoff and does not count a sent message',async()=>{
    const f=fixture();try{const tokens=await subscriber(f);let calls=0;
        f.env.DB=intercept(f.db,sql=>sql.startsWith('SELECT body FROM email_outbox')||sql.startsWith('SELECT o.subject,o.body,s.email'),'first',async()=>{
            await handleEmailSubscriptions(request('email/unsubscribe',{token:tokens.unsubscribe}),{...f.env,DB:f.db},null,'email/unsubscribe');
        });
        const result=await dispatchEmailBatch(f.env,{sendMail:async()=>{calls++;}});
        assert.equal(calls,0);assert.deepEqual(result,{blocked:false,sent:0,cancelled:1,uncertain:0});
        assert.equal(f.sqlite.prepare('SELECT status FROM email_outbox').get()!.status,'cancelled');
        assert.equal(f.sqlite.prepare('SELECT status FROM email_subscriptions').get()!.status,'unsubscribed');
    }finally{f.sqlite.close();}
});

test('dispatcher leaves a campaign being prepared untouched and sends it once after publication',async()=>{
    const f=fixture(),previous=process.env.MARKETING_LEGAL_APPROVED;try{
        process.env.MARKETING_LEGAL_APPROVED='true';const tokens=await subscriber(f);await email(f,'email/confirm',{token:tokens.confirm});
        f.sqlite.prepare("INSERT INTO email_campaigns(id,subject,body,status,created_at) VALUES('race-campaign','Test subject','Example campaign text','draft','2026-01-01')").run();
        let sends=0;
        f.env.DB=intercept(f.db,sql=>sql.startsWith('INSERT INTO email_outbox')&&sql.includes("'campaign'"),'run',async()=>{
            const early=await dispatchEmailBatch({...f.env,DB:f.db},{kind:'campaign',campaignId:'race-campaign',sendMail:async()=>{sends++;}});
            assert.deepEqual(early,{blocked:false,sent:0,cancelled:0,uncertain:0});
            assert.equal(f.sqlite.prepare("SELECT status FROM email_outbox WHERE kind='campaign'").get()!.status,'queued');
        });
        assert.deepEqual(await queueCampaign(f.env,'race-campaign'),{queued:1});
        assert.equal((await dispatchEmailBatch(f.env,{kind:'campaign',campaignId:'race-campaign',sendMail:async()=>{sends++;}})).sent,1);
        await dispatchEmailBatch(f.env,{kind:'campaign',campaignId:'race-campaign',sendMail:async()=>{sends++;}});
        assert.equal(sends,1);assert.equal(f.sqlite.prepare("SELECT status FROM email_outbox WHERE kind='campaign'").get()!.status,'sent');
    }finally{if(previous===undefined)delete process.env.MARKETING_LEGAL_APPROVED;else process.env.MARKETING_LEGAL_APPROVED=previous;f.sqlite.close();}
});

async function draft(f:ReturnType<typeof fixture>){const actor=await f.professional('example-pro');const created=await handleProfileImports(request('profile/imports',{processingConsent:true,processingVersion:'test-v1',importConsent:true,importVersion:'test-v1',rightsConfirmed:true,sourceKind:'own-file',draft:{name:'Example professional',bio:'Example description of professional work',city:'Example City',yearsExperience:2}}),f.env,actor.user,'profile/imports');const {id}=await created!.json() as {id:string};return{actor,id,consent:String(f.sqlite.prepare('SELECT consent_id FROM profile_imports WHERE id=?').get(id)!.consent_id)};}

for(const operation of ['revoke','delete','expire'] as const)test(`import apply cannot restore payload after concurrent ${operation}`,async()=>{
    const f=fixture();try{const {actor,id,consent}=await draft(f);let fired=false;
        // Interleave before the write boundary. The old implementation also had
        // a detached payload read; intercept it to prove this is a regression test.
        const intervene=async()=>{if(fired)return;fired=true;
            if(operation==='revoke')await handleLegalApi(request(`legal/consents/${consent}`,undefined,'DELETE'),{...f.env,DB:f.db},actor.user,`legal/consents/${consent}`);
            else if(operation==='delete')await handleProfileImports(request(`profile/imports/${id}`,undefined,'DELETE'),{...f.env,DB:f.db},actor.user,`profile/imports/${id}`);
            else f.sqlite.prepare("UPDATE consent_receipts SET expires_at='2000-01-01' WHERE id=?").run(consent);
        };
        const readHook=intercept(f.db,sql=>sql.startsWith('SELECT payload FROM profile_imports'),'first',intervene);
        f.env.DB=new Proxy(readHook,{get(target,key){if(key==='batch')return async(statements:D1PreparedStatement[])=>{await intervene();return f.db.batch(statements);};const value=Reflect.get(target,key);return typeof value==='function'?value.bind(target):value;}});
        await assert.rejects(handleProfileImports(request(`profile/imports/${id}/apply`,{reviewed:true}),f.env,actor.user,`profile/imports/${id}/apply`),error=>error instanceof ApiError&&error.status===404);
        assert.equal(fired,true);assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS n FROM public_profiles').get()!.n,0);
        if(operation==='expire')assert.equal(f.sqlite.prepare('SELECT status FROM profile_imports').get()!.status,'draft');
    }finally{f.sqlite.close();}
});

test('failed import overwrite keeps a published profile and its unapplied draft intact',async()=>{
    const f=fixture();try{const {actor,id}=await draft(f);
        f.sqlite.prepare("INSERT INTO public_profiles(pro_id,published,name,bio,city,city_key,updated_at) VALUES(?,1,'Existing public name','Existing public description','Example City','example city','2026-01-01')").run(actor.user.id);
        await assert.rejects(handleProfileImports(request(`profile/imports/${id}/apply`,{reviewed:true}),f.env,actor.user,`profile/imports/${id}/apply`),error=>error instanceof ApiError&&error.code==='WITHDRAW_PUBLICATION_FIRST');
        assert.equal(f.sqlite.prepare('SELECT name FROM public_profiles').get()!.name,'Existing public name');
        const row=f.sqlite.prepare('SELECT status,payload FROM profile_imports WHERE id=?').get(id)!;
        assert.equal(row.status,'draft');assert.equal(JSON.parse(String(row.payload)).name,'Example professional');
    }finally{f.sqlite.close();}
});
