import {pathToFileURL} from 'node:url';
import nodemailer from 'nodemailer';
import {createRuntimeEnv} from '../lib/runtime/node-env.ts';
import {emailReadiness,decryptEmailBody,encryptEmailBody} from '../lib/server/email-subscriptions.ts';
import {requireLegalReady} from '../lib/server/legal.ts';
export async function queueCampaign(env,id){
    if(!emailReadiness(env)||process.env.MARKETING_LEGAL_APPROVED!=='true')throw new Error('EMAIL_CAMPAIGN_NOT_APPROVED');
    const legal=requireLegalReady(env),db=env.DB;
    const campaign=await db.prepare("SELECT subject,body FROM email_campaigns WHERE id=? AND status='draft'").bind(id).first();if(!campaign)throw new Error('CAMPAIGN_NOT_DRAFT');
    const audience=(await db.prepare("SELECT id,unsubscribe_ciphertext AS token FROM email_subscriptions WHERE status='active' AND confirmed_at IS NOT NULL AND advertising_consent=1 AND processing_consent=1 AND policy_version=? LIMIT 1001").bind(legal.policyVersion).all()).results;
    if(audience.length>1000)throw new Error('CAMPAIGN_CAPACITY');
    const createdAt=new Date().toISOString();let queued=0;
    for(const subscriber of audience){
        const token=await decryptEmailBody(env,subscriber.token),unsubscribe=`${legal.origin}/subscription/unsubscribe#token=${token}`;
        const body=await encryptEmailBody(env,`Реклама\n\n${campaign.body}\n\n${legal.operatorName}\n${legal.operatorAddress}\n${legal.contactEmail}\nИНН: ${legal.operatorTaxId||'не указан'}\n\nОтписаться: ${unsubscribe}`);
        const result=await db.prepare(`INSERT INTO email_outbox(id,subscription_id,kind,campaign_id,subject,body,created_at,status) SELECT ?,?,'campaign',?,?,?,?,'queued' WHERE EXISTS(SELECT 1 FROM email_subscriptions WHERE id=? AND status='active' AND confirmed_at IS NOT NULL AND policy_version=? AND advertising_consent=1 AND processing_consent=1) ON CONFLICT(subscription_id,campaign_id) DO NOTHING`).bind(crypto.randomUUID(),subscriber.id,id,campaign.subject,body,createdAt,subscriber.id,legal.policyVersion).run();queued+=result.meta.changes;
    }
    await db.prepare("UPDATE email_campaigns SET status='queued' WHERE id=? AND status='draft'").bind(id).run();return {queued};
}
/** @param {any} env @param {{kind?:string,campaignId?:string|null,sendMail:Function,limit?:number}} options */
export async function dispatchEmailBatch(env,{kind='confirmation',campaignId=null,sendMail,limit=20}){
    if(!emailReadiness(env))return {blocked:true,sent:0,cancelled:0,uncertain:0};
    if(kind==='campaign'&&(!campaignId||process.env.MARKETING_LEGAL_APPROVED!=='true'))return {blocked:true,sent:0,cancelled:0,uncertain:0};
    const legal=requireLegalReady(env),db=env.DB,now=new Date().toISOString();let sent=0,cancelled=0,uncertain=0;
    // A previous process may have delivered before crashing. Never retry ambiguous SMTP outcomes automatically.
    await db.prepare("UPDATE email_outbox SET status='uncertain',lease_until=NULL WHERE status='sending' AND lease_until<?").bind(now).run();
    // Preparation creates recipient rows before making the campaign ready. Do
    // not claim (and cancel) those rows while its audience is still being built.
    const rows=(await db.prepare("SELECT id FROM email_outbox WHERE status='queued' AND kind=? AND (? IS NULL OR campaign_id=?) AND (kind='confirmation' OR EXISTS(SELECT 1 FROM email_campaigns c WHERE c.id=email_outbox.campaign_id AND c.status='queued')) ORDER BY created_at,id LIMIT ?").bind(kind,campaignId,campaignId,Math.min(100,limit)).all()).results;
    for(const candidate of rows){
        const lease=new Date(Date.now()+60000).toISOString();
        const claim=await db.prepare("UPDATE email_outbox SET status='sending',lease_until=?,attempts=attempts+1 WHERE id=? AND status='queued' AND attempts<3").bind(lease,candidate.id).run();if(!claim.meta.changes)continue;
        try{
            const prepared=await db.prepare("SELECT body FROM email_outbox WHERE id=? AND status='sending' AND lease_until=?").bind(candidate.id,lease).first();
            if(!prepared){cancelled++;continue;}
            const text=await decryptEmailBody(env,prepared.body);
            // Decryption can yield. Read consent and cancellation again AFTER
            // it, with no awaited work between this final check and SMTP handoff.
            const row=await db.prepare(`SELECT o.subject,s.email FROM email_outbox o JOIN email_subscriptions s ON s.id=o.subscription_id WHERE o.id=? AND o.status='sending' AND o.lease_until=? AND o.lease_until>? AND s.policy_version=? AND s.advertising_consent=1 AND s.processing_consent=1 AND ((o.kind='confirmation' AND s.status='pending' AND s.confirmation_expires_at>?) OR (o.kind='campaign' AND s.status='active' AND s.confirmed_at IS NOT NULL AND o.campaign_id=? AND EXISTS(SELECT 1 FROM email_campaigns c WHERE c.id=o.campaign_id AND c.status='queued')))` ).bind(candidate.id,lease,new Date().toISOString(),legal.policyVersion,new Date().toISOString(),campaignId).first();
            if(!row){await db.prepare("UPDATE email_outbox SET status='cancelled',lease_until=NULL WHERE id=? AND status='sending' AND lease_until=?").bind(candidate.id,lease).run();cancelled++;continue;}
            await sendMail({from:env.SMTP_FROM,to:row.email,subject:row.subject,text,messageId:`<${candidate.id}@${new URL(legal.origin).hostname}>`,disableFileAccess:true,disableUrlAccess:true});
            await db.prepare("UPDATE email_outbox SET status='sent',sent_at=?,lease_until=NULL WHERE id=? AND status='sending' AND lease_until=?").bind(new Date().toISOString(),candidate.id,lease).run();sent++;
        }catch{await db.prepare("UPDATE email_outbox SET status='uncertain',lease_until=NULL WHERE id=? AND lease_until=?").bind(candidate.id,lease).run();uncertain++;}
    }
    return {blocked:false,sent,cancelled,uncertain};
}
async function main(){
    const args=process.argv.slice(2),env=createRuntimeEnv();
    if(!emailReadiness(env)){process.stdout.write(JSON.stringify({blocked:true,reason:'EMAIL_SETUP_REQUIRED'})+'\n');return;}
    const queue=args.indexOf('--queue-campaign');if(queue>=0){if(!args.includes('--approve')||!args[queue+1])throw new Error('APPROVAL_REQUIRED');process.stdout.write(JSON.stringify(await queueCampaign(env,args[queue+1]))+'\n');return;}
    const campaign=args.indexOf('--campaign'),kind=campaign>=0?'campaign':'confirmation',campaignId=campaign>=0?args[campaign+1]:null;
    const sending=kind==='confirmation'?args.includes('--confirmations'):args.includes('--send')&&args.includes('--approve');
    if(!sending){process.stdout.write(JSON.stringify({dryRun:true,kind})+'\n');return;}
    const port=Number(env.SMTP_PORT||587);if(![465,587].includes(port))throw new Error('SMTP_TLS_PORT_REQUIRED');
    const transport=nodemailer.createTransport({host:env.SMTP_HOST,port,secure:port===465,requireTLS:port!==465,auth:env.SMTP_USER?{user:env.SMTP_USER,pass:env.SMTP_PASSWORD}:undefined,tls:{minVersion:'TLSv1.2',rejectUnauthorized:true},connectionTimeout:10000,greetingTimeout:10000,socketTimeout:20000,logger:false,debug:false,disableFileAccess:true,disableUrlAccess:true,maxRecipients:1});
    do{process.stdout.write(JSON.stringify(await dispatchEmailBatch(env,{kind,campaignId,sendMail:message=>transport.sendMail(message)}))+'\n');if(!args.includes('--loop'))break;await new Promise(resolve=>setTimeout(resolve,30000));}while(true);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(()=>{process.stderr.write(JSON.stringify({operation:'email.dispatch',code:'DISPATCH_FAILED'})+'\n');process.exitCode=1;});
