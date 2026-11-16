import { deliverNotifications } from './notifications.ts';
export async function runMaintenance(env:Cloudflare.Env){
    if(!env.DB)return {removed:0,delivered:0};const db=env.DB;let removed=0;
    if(env.BUCKET){
        const pending=(await db.prepare('SELECT id,object_key AS objectKey FROM attachments WHERE message_id IS NULL AND created_at<? LIMIT 100').bind(new Date(Date.now()-86400_000).toISOString()).all<{id:string;objectKey:string}>()).results;
        if(pending.length){
            await env.BUCKET.delete(pending.map(file=>file.objectKey));
            const deleted=await db.prepare(`DELETE FROM attachments WHERE message_id IS NULL AND id IN (${pending.map(()=>'?').join(',')})`).bind(...pending.map(file=>file.id)).run();removed=deleted.meta.changes;
        }
    }
    await db.prepare("UPDATE tasks SET status='cancelled' WHERE status='open' AND visit_id IS NOT NULL AND reservation_expires_at IS NOT NULL AND reservation_expires_at<=?").bind(new Date().toISOString()).run();
    await db.prepare('DELETE FROM notification_outbox WHERE read_at IS NOT NULL AND created_at<?').bind(new Date(Date.now()-90*86400_000).toISOString()).run();
    await db.prepare("DELETE FROM user_drafts WHERE updated_at<?").bind(new Date(Date.now()-7*86400_000).toISOString()).run();
    const delivery=await deliverNotifications(env,2);return {removed,...delivery};
}
