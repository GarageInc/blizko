import assert from 'node:assert/strict';
import test from 'node:test';
import {fixture} from './server-fixture.ts';
import {dispatchEmailBatch} from '../deploy/email-dispatch.mjs';
import {randomToken} from '../lib/server/core.ts';
import {handleEmailSubscriptions,decryptEmailBody} from '../lib/server/email-subscriptions.ts';
test('delivery only sends a requested pending confirmation and never leaks recipient data into its result',async()=>{
 const f=fixture();try{Object.assign(f.env,{EMAIL_SUBSCRIPTIONS_ENABLED:'true',EMAIL_OUTBOX_KEY:randomToken(),SMTP_HOST:'smtp.example.test',SMTP_FROM:'mail@example.test'});
 const subscribe=()=>handleEmailSubscriptions(new Request('https://example.test/api/email/subscriptions',{method:'POST',headers:{Origin:'https://example.test','Content-Type':'application/json'},body:JSON.stringify({email:'consented@example.test',processingConsent:true,advertisingConsent:true,processingPolicyVersion:'test-v1',advertisingPolicyVersion:'test-v1'})}),f.env,null,'email/subscriptions');
 await subscribe();let sends=0;const outcome=await dispatchEmailBatch(f.env,{sendMail:async(message:Record<string,string>)=>{sends++;assert.equal(message.to,'consented@example.test');assert.ok(message.text.includes('/subscription/confirm#token='));}});
 assert.equal(sends,1);assert.equal(outcome.sent,1);assert.ok(!JSON.stringify(outcome).includes('consented@example.test'));
 await dispatchEmailBatch(f.env,{sendMail:async()=>{sends++;}});assert.equal(sends,1);
 assert.equal((await dispatchEmailBatch(f.env,{kind:'campaign',campaignId:'not-approved',sendMail:async()=>{sends++;}})).blocked,true);
 }finally{f.sqlite.close();}
});
test('unsubscribe cancels delivery and ambiguous SMTP errors never automatically resend',async()=>{
 const f=fixture();try{Object.assign(f.env,{EMAIL_SUBSCRIPTIONS_ENABLED:'true',EMAIL_OUTBOX_KEY:randomToken(),SMTP_HOST:'smtp.example.test',SMTP_FROM:'mail@example.test'});
 const response=await handleEmailSubscriptions(new Request('https://example.test/api/email/subscriptions',{method:'POST',headers:{Origin:'https://example.test','Content-Type':'application/json'},body:JSON.stringify({email:'requested@example.test',processingConsent:true,advertisingConsent:true,processingPolicyVersion:'test-v1',advertisingPolicyVersion:'test-v1'})}),f.env,null,'email/subscriptions');assert.equal(response!.status,202);
 const first=await dispatchEmailBatch(f.env,{sendMail:async()=>{throw new Error('SMTP outcome unknown');}});assert.equal(first.uncertain,1);
 let sends=0;await dispatchEmailBatch(f.env,{sendMail:async()=>{sends++;}});assert.equal(sends,0);
 const row=f.sqlite.prepare('SELECT unsubscribe_ciphertext FROM email_subscriptions').get()!;const token=await decryptEmailBody(f.env,String(row.unsubscribe_ciphertext));
 await handleEmailSubscriptions(new Request('https://example.test/api/email/unsubscribe',{method:'POST',headers:{Origin:'https://example.test','Content-Type':'application/json'},body:JSON.stringify({token})}),f.env,null,'email/unsubscribe');
 f.sqlite.prepare("UPDATE email_outbox SET status='queued'").run();await dispatchEmailBatch(f.env,{sendMail:async()=>{sends++;}});assert.equal(sends,0);
 }finally{f.sqlite.close();}
});
