import { ApiError, assertSameOrigin, database, hash, json, randomToken, readBody, textField } from './core.ts';
import { isAdminSession } from './auth.ts';
import { legalReadiness, requireLegalReady } from './legal.ts';
import type { User } from './contracts.ts';

type EmailEnv = Cloudflare.Env & { EMAIL_SUBSCRIPTIONS_ENABLED?:string; EMAIL_OUTBOX_KEY?:string; SMTP_HOST?:string; SMTP_FROM?:string; DATA_REGION?:string; LEGAL_POLICY_VERSION?:string };
type Language = 'ru'|'en'|'de';
const language = (value:unknown):Language => value==='en'||value==='de'?value:'ru';
function consentText(operator:string,lang:Language){
    return {
        ru:{processing:`Я согласен на обработку моего email оператором ${operator} для оформления и управления подпиской согласно политике обработки персональных данных.`,advertising:`Я отдельно согласен получать на мой email рекламные письма о сервисе Близко от ${operator}. Согласие можно отозвать по ссылке в письме.`},
        en:{processing:`I consent to ${operator} processing my email to register and manage this subscription under the personal data policy.`,advertising:`I separately consent to receive advertising emails about Blizko from ${operator}. I can withdraw consent using the link in an email.`},
        de:{processing:`Ich stimme der Verarbeitung meiner E-Mail-Adresse durch ${operator} zur Einrichtung und Verwaltung dieses Abonnements gemäß der Datenschutzrichtlinie zu.`,advertising:`Ich stimme gesondert zu, Werbe-E-Mails über Blizko von ${operator} zu erhalten. Ich kann die Einwilligung über den Link in einer E-Mail widerrufen.`},
    }[lang];
}
function base64url(bytes:Uint8Array){return btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');}
function bytes(value:string){return Uint8Array.from(atob(value.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));}
function keyBytes(env:EmailEnv){
    const key=env.EMAIL_OUTBOX_KEY||'';
    if(!/^[A-Za-z0-9_-]{43}$/.test(key))throw new ApiError('EMAIL_SETUP_REQUIRED',503);
    const decoded=bytes(key);if(decoded.length!==32)throw new ApiError('EMAIL_SETUP_REQUIRED',503);return decoded;
}
/** v1.<base64url 12-byte IV>.<base64url AES-256-GCM ciphertext+tag>. Never log the plaintext. */
export async function encryptEmailBody(env:Cloudflare.Env,body:string){
    const key=await crypto.subtle.importKey('raw',keyBytes(env),'AES-GCM',false,['encrypt']);
    const iv=crypto.getRandomValues(new Uint8Array(12));
    const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:new TextEncoder().encode('blizko-email:v1')},key,new TextEncoder().encode(body));
    return `v1.${base64url(iv)}.${base64url(new Uint8Array(encrypted))}`;
}
export async function decryptEmailBody(env:Cloudflare.Env,ciphertext:string){
    try{
        const [version,ivText,data,...extra]=ciphertext.split('.');
        if(version!=='v1'||extra.length||!/^[A-Za-z0-9_-]{16}$/.test(ivText)||!/^[A-Za-z0-9_-]+$/.test(data))throw new Error();
        const key=await crypto.subtle.importKey('raw',keyBytes(env),'AES-GCM',false,['decrypt']);
        const decrypted=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes(ivText),additionalData:new TextEncoder().encode('blizko-email:v1')},key,bytes(data));
        return new TextDecoder().decode(decrypted);
    }catch{throw new ApiError('EMAIL_OUTBOX_UNAVAILABLE',503);}
}
function transportReady(env:EmailEnv){
    try{keyBytes(env);}catch{return false;}
    return env.EMAIL_SUBSCRIPTIONS_ENABLED==='true'&&env.DATA_REGION==='RU'&&Boolean(env.SMTP_HOST?.trim())&&Boolean(env.SMTP_FROM?.trim())&&!/[\r\n]/.test(`${env.SMTP_HOST}${env.SMTP_FROM}`);
}
export function emailReadiness(env:EmailEnv){return legalReadiness(env).ready&&transportReady(env);}
function requireEmailReady(env:EmailEnv){const legal=requireLegalReady(env);if(!transportReady(env))throw new ApiError('EMAIL_SETUP_REQUIRED',503);return legal;}
function emailAddress(value:unknown){const email=textField(value,254,3).toLowerCase();if(!/^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?\.[A-Za-z]{2,63}$/.test(email)||email.includes('..')||email.split('@')[0].length>64)throw new ApiError('INVALID_EMAIL');return email;}
function tokenHash(value:unknown){if(typeof value!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(value))throw new ApiError('INVALID_EMAIL_TOKEN');return hash(value);}
const audienceSQL="status='active' AND confirmed_at IS NOT NULL AND advertising_consent=1 AND processing_consent=1 AND policy_version=?";

export async function handleEmailSubscriptions(request:Request,env:Cloudflare.Env,user:User|null,path:string):Promise<Response|null>{
    if(!path.startsWith('email/'))return null;
    const method=request.method;
    if(method!=='GET')assertSameOrigin(request);
    if(method==='GET'&&path==='email/subscriptions/config'){
        const legal=legalReadiness(env),version=(env as EmailEnv).LEGAL_POLICY_VERSION||'';
        return json({ready:emailReadiness(env),operatorName:legal.operatorName,policyVersion:version,processingPolicyVersion:version,advertisingPolicyVersion:version,consentText:consentText(legal.operatorName,language(new URL(request.url).searchParams.get('lang')))});
    }
    const db=database(env);
    if(method==='POST'&&path==='email/subscriptions'){
        const legal=requireEmailReady(env); // Fail closed before reading or collecting email.
        const input=await readBody(request);
        if(input.processingConsent!==true||input.advertisingConsent!==true)throw new ApiError('EMAIL_CONSENT_REQUIRED');
        if(input.processingPolicyVersion!==legal.policyVersion||input.advertisingPolicyVersion!==legal.policyVersion)throw new ApiError('CONSENT_VERSION_CHANGED',409);
        const email=emailAddress(input.email),lang=language(input.lang),now=new Date().toISOString();
        const confirmation=randomToken(),confirmationHash=await hash(confirmation);
        const previous=await db.prepare('SELECT unsubscribe_hash AS hash,unsubscribe_ciphertext AS ciphertext FROM email_subscriptions WHERE email=?').bind(email).first<{hash:string;ciphertext:string|null}>();
        // Preserve old unsubscribe links across explicit re-opt-in. Only encrypted
        // recovery material is kept for future per-recipient campaign preparation.
        const unsubscribe=previous?.ciphertext?await decryptEmailBody(env,previous.ciphertext):randomToken();
        const unsubscribeHash=previous?.ciphertext?previous.hash:await hash(unsubscribe);
        const unsubscribeCiphertext=previous?.ciphertext||await encryptEmailBody(env,unsubscribe);
        const copy=consentText(legal.operatorName,lang);
        const subject={ru:'Подтвердите подписку на Близко',en:'Confirm your Blizko subscription',de:'Blizko-Abonnement bestätigen'}[lang];
        const instruction={ru:'Вы запросили подписку на письма Близко. Чтобы подтвердить email и согласия, откройте ссылку и нажмите кнопку. Ссылка действует 24 часа. Если вы не отправляли запрос, не подтверждайте его.',en:'You requested Blizko emails. Open the link and press the button to confirm your email and consents. The link expires in 24 hours. If you did not request this, do not confirm it.',de:'Sie haben Blizko-E-Mails angefordert. Öffnen Sie den Link und bestätigen Sie Ihre E-Mail und Einwilligungen per Schaltfläche. Der Link gilt 24 Stunden. Falls Sie dies nicht angefordert haben, bestätigen Sie nicht.'}[lang];
        const origin=legal.origin.replace(/\/$/,'');
        const body=await encryptEmailBody(env,`${instruction}\n\n${origin}/subscription/confirm#token=${confirmation}&lang=${lang}\n\n${copy.processing}\n${copy.advertising}\n\n${legal.operatorName}\n${legal.operatorAddress}\n${legal.contactEmail}\n\n${origin}/subscription/unsubscribe#token=${unsubscribe}&lang=${lang}`);
        await db.batch([
            db.prepare(`INSERT INTO email_subscriptions(id,email,status,confirmation_hash,confirmation_expires_at,unsubscribe_hash,unsubscribe_ciphertext,requested_at,confirmed_at,unsubscribed_at,policy_version,consent_text,advertising_consent,processing_consent) SELECT ?,?,'pending',?,?,?,?,?,NULL,NULL,?,?,1,1 WHERE (SELECT COUNT(*) FROM email_subscriptions WHERE requested_at>=strftime('%Y-%m-%dT%H:%M:%fZ','now','-1 hour'))<50 ON CONFLICT(email) DO UPDATE SET status='pending',confirmation_hash=excluded.confirmation_hash,confirmation_expires_at=excluded.confirmation_expires_at,unsubscribe_hash=excluded.unsubscribe_hash,unsubscribe_ciphertext=excluded.unsubscribe_ciphertext,requested_at=excluded.requested_at,confirmed_at=NULL,policy_version=excluded.policy_version,consent_text=excluded.consent_text,advertising_consent=1,processing_consent=1 WHERE email_subscriptions.requested_at<=? AND (email_subscriptions.status!='active' OR email_subscriptions.policy_version!=?)`).bind(crypto.randomUUID(),email,confirmationHash,new Date(Date.now()+86400_000).toISOString(),unsubscribeHash,unsubscribeCiphertext,now,legal.policyVersion,JSON.stringify({...copy,operator:{name:legal.operatorName,address:legal.operatorAddress,contact:legal.contactEmail,policyVersion:legal.policyVersion}}),new Date(Date.now()-3600_000).toISOString(),legal.policyVersion),
            db.prepare("INSERT INTO email_consent_events(id,subscription_id,kind,policy_version,consent_text,created_at) SELECT ?,id,'requested',policy_version,consent_text,? FROM email_subscriptions WHERE email=? AND confirmation_hash=? AND status='pending'").bind(crypto.randomUUID(),now,email,confirmationHash),
            db.prepare("UPDATE email_outbox SET status='cancelled',lease_until=NULL WHERE status IN ('queued','sending') AND subscription_id IN (SELECT id FROM email_subscriptions WHERE email=? AND confirmation_hash=?)").bind(email,confirmationHash),
            db.prepare("INSERT INTO email_outbox(id,subscription_id,kind,campaign_id,subject,body,created_at,sent_at,status,attempts,lease_until) SELECT ?,id,'confirmation',NULL,?,?,?,NULL,'queued',0,NULL FROM email_subscriptions WHERE email=? AND confirmation_hash=? AND status='pending'").bind(crypto.randomUUID(),subject,body,now,email,confirmationHash),
        ]);
        return json({accepted:true},202); // Same result for existing, suppressed and new addresses.
    }
    if(method==='POST'&&path==='email/confirm'){
        const legal=requireLegalReady(env),input=await readBody(request),digest=await tokenHash(input.token),now=new Date().toISOString();
        const row=await db.prepare('SELECT status,policy_version AS version,confirmation_expires_at AS expires FROM email_subscriptions WHERE confirmation_hash=?').bind(digest).first<{status:string;version:string;expires:string|null}>();
        if(!row||row.status==='unsubscribed')throw new ApiError('EMAIL_CONFIRMATION_EXPIRED',410);
        if(row.version!==legal.policyVersion)throw new ApiError('CONSENT_VERSION_CHANGED',409);
        if(row.status==='pending'&&(!row.expires||row.expires<=now))throw new ApiError('EMAIL_CONFIRMATION_EXPIRED',410);
        await db.batch([
            db.prepare("UPDATE email_subscriptions SET status='active',confirmed_at=?,unsubscribed_at=NULL,confirmation_expires_at=NULL WHERE confirmation_hash=? AND status='pending' AND confirmation_expires_at>? AND policy_version=? AND advertising_consent=1 AND processing_consent=1").bind(now,digest,now,legal.policyVersion),
            db.prepare("INSERT INTO email_consent_events(id,subscription_id,kind,policy_version,consent_text,created_at) SELECT ?,id,'confirmed',policy_version,consent_text,? FROM email_subscriptions WHERE confirmation_hash=? AND status='active' AND changes()>0").bind(crypto.randomUUID(),now,digest),
            db.prepare("UPDATE email_outbox SET status='cancelled',lease_until=NULL WHERE kind='confirmation' AND status IN ('queued','sending') AND subscription_id IN (SELECT id FROM email_subscriptions WHERE confirmation_hash=? AND status='active')").bind(digest),
        ]);
        const confirmed=await db.prepare("SELECT id FROM email_subscriptions WHERE confirmation_hash=? AND status='active' AND policy_version=? AND advertising_consent=1 AND processing_consent=1").bind(digest,legal.policyVersion).first();
        if(!confirmed)throw new ApiError('EMAIL_CONFIRMATION_EXPIRED',410);
        return json({ok:true});
    }
    if(method==='POST'&&path==='email/unsubscribe'){
        const digest=await tokenHash((await readBody(request)).token);
        await db.batch([
            db.prepare("UPDATE email_subscriptions SET status='unsubscribed',unsubscribed_at=?,advertising_consent=0,confirmation_hash=NULL,confirmation_expires_at=NULL WHERE unsubscribe_hash=? AND status!='unsubscribed'").bind(new Date().toISOString(),digest),
            db.prepare("INSERT INTO email_consent_events(id,subscription_id,kind,policy_version,consent_text,created_at) SELECT ?,id,'withdrawn',policy_version,consent_text,unsubscribed_at FROM email_subscriptions WHERE unsubscribe_hash=? AND status='unsubscribed' AND changes()>0").bind(crypto.randomUUID(),digest),
            db.prepare("UPDATE email_outbox SET status='cancelled',lease_until=NULL WHERE status IN ('queued','sending') AND subscription_id IN (SELECT id FROM email_subscriptions WHERE unsubscribe_hash=? AND status='unsubscribed')").bind(digest),
        ]);
        return json({ok:true});
    }
    if(path.startsWith('email/admin/')){
        if(!await isAdminSession(request,env,user))throw new ApiError('FORBIDDEN',403);
        const legal=requireLegalReady(env);
        if(method==='GET'&&path==='email/admin/audience'){
            const audience=await db.prepare(`SELECT COUNT(*) AS count FROM email_subscriptions WHERE ${audienceSQL}`).bind(legal.policyVersion).first<{count:number}>();
            return json({count:audience?.count||0,policyVersion:legal.policyVersion,sendEnabled:false});
        }
        if(method==='POST'&&path==='email/admin/campaigns'){
            const input=await readBody(request),subject=textField(input.subject,160,3),body=textField(input.body,12000,10);
            if(/[\r\n]/.test(subject))throw new ApiError('INVALID_INPUT');
            const id=crypto.randomUUID();await db.prepare("INSERT INTO email_campaigns(id,subject,body,status,created_at) VALUES(?,?,?,'draft',?)").bind(id,subject,body,new Date().toISOString()).run();
            return json({id,status:'draft',sendEnabled:false},201);
        }
        if(method==='GET'&&path==='email/admin/campaigns')return json({campaigns:(await db.prepare('SELECT id,subject,body,status,created_at AS createdAt FROM email_campaigns ORDER BY created_at DESC LIMIT 50').all()).results,sendEnabled:false});
    }
    throw new ApiError('NOT_FOUND',404);
}
