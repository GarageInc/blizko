import {cleanupPortfolio} from "./portfolio.ts";
import {cleanupAnalytics} from "./analytics.ts";
import {maintainAccountDeletions} from "./account-deletion.ts";
import { cleanupPendingTaskPhotos } from './task-photos.ts';
import { deliverNotifications } from './notifications.ts';
export async function runMaintenance(env:Cloudflare.Env){
    if(!env.DB)return {removed:0,delivered:0};const db=env.DB;let removed=0;await cleanupPortfolio(env);await cleanupAnalytics(env);
    if(env.BUCKET){
        removed+=await cleanupPendingTaskPhotos(env);
        const pending=(await db.prepare('SELECT id,object_key AS objectKey FROM attachments WHERE message_id IS NULL AND created_at<? LIMIT 100').bind(new Date(Date.now()-86400_000).toISOString()).all<{id:string;objectKey:string}>()).results;
        if(pending.length){
            await env.BUCKET.delete(pending.map(file=>file.objectKey));
            const deleted=await db.prepare(`DELETE FROM attachments WHERE message_id IS NULL AND id IN (${pending.map(()=>'?').join(',')})`).bind(...pending.map(file=>file.id)).run();removed+=deleted.meta.changes;
        }
    }
    await db.prepare("UPDATE tasks SET status='cancelled' WHERE status='open' AND visit_id IS NOT NULL AND reservation_expires_at IS NOT NULL AND reservation_expires_at<=?").bind(new Date().toISOString()).run();
    await db.prepare('DELETE FROM notification_outbox WHERE read_at IS NOT NULL AND created_at<?').bind(new Date(Date.now()-90*86400_000).toISOString()).run();
    await db.prepare("DELETE FROM user_drafts WHERE updated_at<?").bind(new Date(Date.now()-7*86400_000).toISOString()).run();
    const now=new Date().toISOString();
    await db.prepare("DELETE FROM mobile_auth_requests WHERE expires_at<=?").bind(now).run();
    await db.prepare("DELETE FROM mobile_sessions WHERE refresh_expires_at<=?").bind(now).run();
    await db.prepare('DELETE FROM profile_imports WHERE expires_at<=?').bind(now).run();
    await db.prepare("UPDATE public_profiles SET published=0 WHERE publication_consent_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM consent_receipts c WHERE c.id=public_profiles.publication_consent_id AND c.revoked_at IS NULL AND c.expires_at>?)").bind(now).run();
    await db.prepare("UPDATE email_outbox SET status='cancelled',lease_until=NULL WHERE status IN ('queued','sending') AND subscription_id IN (SELECT id FROM email_subscriptions WHERE status='pending' AND confirmation_expires_at<=?)").bind(now).run();
    await db.prepare("UPDATE email_subscriptions SET confirmation_hash=NULL,confirmation_expires_at=NULL WHERE status='pending' AND confirmation_expires_at<=?").bind(now).run();
    await db.prepare("DELETE FROM email_outbox WHERE subscription_id IN (SELECT id FROM email_subscriptions WHERE status='pending' AND requested_at<? AND NOT EXISTS(SELECT 1 FROM email_consent_events e WHERE e.subscription_id=email_subscriptions.id AND e.kind IN ('confirmed','withdrawn')))").bind(new Date(Date.now()-7*86400_000).toISOString()).run();
    await db.prepare("DELETE FROM email_consent_events WHERE subscription_id IN (SELECT id FROM email_subscriptions WHERE status='pending' AND requested_at<? AND NOT EXISTS(SELECT 1 FROM email_consent_events e WHERE e.subscription_id=email_subscriptions.id AND e.kind IN ('confirmed','withdrawn')))").bind(new Date(Date.now()-7*86400_000).toISOString()).run();
    await db.prepare("DELETE FROM email_subscriptions WHERE status='pending' AND requested_at<? AND NOT EXISTS(SELECT 1 FROM email_consent_events e WHERE e.subscription_id=email_subscriptions.id AND e.kind IN ('confirmed','withdrawn'))").bind(new Date(Date.now()-7*86400_000).toISOString()).run();
    await maintainAccountDeletions(env);
    await db.prepare("DELETE FROM account_uploads WHERE status='finished' AND started_at<? AND (EXISTS(SELECT 1 FROM attachments a WHERE a.object_key=account_uploads.object_key) OR EXISTS(SELECT 1 FROM task_photos p WHERE p.object_key=account_uploads.object_key) OR EXISTS(SELECT 1 FROM public_profiles p WHERE p.photo_key=account_uploads.object_key) OR EXISTS(SELECT 1 FROM portfolio_photos p WHERE p.object_key=account_uploads.object_key))").bind(new Date(Date.now()-86400_000).toISOString()).run();
    const delivery=await deliverNotifications(env,2);return {removed,...delivery};
}
