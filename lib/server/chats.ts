import {putAccountObject} from './account-upload.ts';
import { notificationStatement } from './notifications.ts';
import { ApiError, json, readBody, textField, numberField, hash } from './core.ts';
import type { Task, User } from './contracts.ts';

const messageColumns = 'm.id,m.sender_id AS senderId,u.name AS senderName,m.body,m.created_at AS createdAt,m.kind,m.quote_id AS quoteId';
const attachmentColumns = 'id,name,mime,size';
const quoteColumns = 'id,pro_id AS proId,labor,materials,travel,solo_travel_fee AS soloTravelFee,scope,appointment_at AS appointmentAt,created_at AS createdAt';
const threadCondition = 'm.task_id=? AND COALESCE(m.thread_pro_id,t.pro_id)=?';
interface ChatMessage { id:string;senderId:string;senderName:string;body:string;createdAt:string;kind:string;quoteId:string|null;attachments?:unknown[] }
interface FileRow { id:string;name:string;mime:string;size:number;taskId:string;proId:string;uploaderId:string;messageId:string|null;objectKey:string }
async function thread(db:D1Database,taskId:string,proId:string,actor:User) {
    const task = await db.prepare('SELECT id,customer_id AS customerId,pro_id AS proId,invited_pro_id AS invitedProId,visit_id AS visitId,accepted_quote_id AS acceptedQuoteId,reservation_expires_at AS reservationExpiresAt,title,status FROM tasks WHERE id=? AND hidden=0').bind(taskId).first<Task>();
    if (!task || (task.invitedProId && task.invitedProId!==proId) || (actor.id!==task.customerId && actor.id!==proId)) throw new ApiError('NOT_FOUND',404);
    const bid = await db.prepare('SELECT id,withdrawn_at AS withdrawnAt FROM bids WHERE task_id=? AND pro_id=?').bind(taskId,proId).first<{id:string;withdrawnAt:string|null}>();
    if (!bid && task.proId!==proId) throw new ApiError('NOT_FOUND',404);
    const peer = await db.prepare('SELECT id,name,avatar_url AS avatarUrl FROM users WHERE id=?').bind(actor.id===proId?task.customerId:proId).first();
    if(task.status==='open' && task.reservationExpiresAt && task.reservationExpiresAt<=new Date().toISOString())task.status='cancelled';
    const active = !bid?.withdrawnAt && (task.status==='open' || task.proId===proId) && task.status!=='cancelled';
    return {task,peer,canWrite:active,canQuote:active && actor.id===proId && ['open','assigned'].includes(task.status),canAccept:active && actor.id===task.customerId && ['open','assigned'].includes(task.status)};
}
function fileResult(file:{id:string;name:string;mime:string;size:number}) { return {...file,url:`/api/attachments/${file.id}`}; }
async function messages(db:D1Database,taskId:string,proId:string,before?:{createdAt:string;id:string}) {
    const rows = (await db.prepare(`SELECT ${messageColumns} FROM messages m JOIN tasks t ON t.id=m.task_id JOIN users u ON u.id=m.sender_id WHERE ${threadCondition}${before?' AND (m.created_at<? OR (m.created_at=? AND m.id<?))':''} ORDER BY m.created_at DESC,m.id DESC LIMIT 101`).bind(taskId,proId,...(before?[before.createdAt,before.createdAt,before.id]:[])).all<ChatMessage>()).results;
    const hasMore=rows.length>100; const selected=rows.slice(0,100).reverse();
    if(selected.length) {
        const files=(await db.prepare(`SELECT ${attachmentColumns},message_id AS messageId FROM attachments WHERE message_id IN (${selected.map(()=>'?').join(',')})`).bind(...selected.map(m=>m.id)).all<{id:string;name:string;mime:string;size:number;messageId:string}>()).results;
        for(const m of selected) m.attachments=files.filter(f=>f.messageId===m.id).map(f=>fileResult({id:f.id,name:f.name,mime:f.mime,size:f.size}));
    }
    return {messages:selected,hasMore};
}
async function sentMessage(db:D1Database,taskId:string,proId:string,id:string) {
    const row=await db.prepare(`SELECT ${messageColumns} FROM messages m JOIN tasks t ON t.id=m.task_id JOIN users u ON u.id=m.sender_id WHERE ${threadCondition} AND m.id=?`).bind(taskId,proId,id).first<ChatMessage>();
    if(!row)throw new ApiError('NOT_FOUND',404);
    row.attachments=(await db.prepare(`SELECT ${attachmentColumns} FROM attachments WHERE message_id=?`).bind(id).all<{id:string;name:string;mime:string;size:number}>()).results.map(fileResult);return row;
}
function verifyMessageRetry(message:ChatMessage,input:Record<string,unknown>) {
    const ids=input.attachmentIds??[];
    if(message.body!==textField(input.body??'',4000,0)||!Array.isArray(ids)||ids.some(id=>typeof id!=='string')||JSON.stringify((message.attachments as {id:string}[]).map(file=>file.id).sort())!==JSON.stringify([...ids].sort()))throw new ApiError('IDEMPOTENCY_CONFLICT',409);
}
async function boundedFile(request:Request) {
    const limit=8*1024*1024;
    if(Number(request.headers.get('content-length'))>limit) throw new ApiError('FILE_TOO_LARGE',413);
    const reader=request.body?.getReader(); if(!reader) throw new ApiError('INVALID_FILE');
    let size=0;const chunks:Uint8Array[]=[];
    for(;;){const r=await reader.read();if(r.done)break;size+=r.value.length;if(size>limit){await reader.cancel();throw new ApiError('FILE_TOO_LARGE',413);}chunks.push(r.value);}
    const bytes=new Uint8Array(size);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length;}
    const mime=request.headers.get('content-type')?.split(';')[0];const ascii=(start:number,end:number)=>new TextDecoder().decode(bytes.slice(start,end));
    const valid=mime==='image/jpeg'?bytes[0]===255&&bytes[1]===216&&bytes[2]===255:mime==='image/png'?bytes.slice(0,8).join(',')==='137,80,78,71,13,10,26,10':mime==='image/webp'?ascii(0,4)==='RIFF'&&ascii(8,12)==='WEBP':mime==='application/pdf'?ascii(0,5)==='%PDF-':false;
    if(!valid)throw new ApiError('UNSUPPORTED_FILE',415);
    let name:string;try{name=decodeURIComponent(request.headers.get('x-file-name')||'attachment');}catch{throw new ApiError('INVALID_INPUT');}
    name=textField(name,180).replace(/[\x00-\x1f\x7f/\\]/g,'_');
    return {bytes,mime:mime!,size,name};
}
export async function handleChats(request:Request,env:Cloudflare.Env,user:User|null,path:string):Promise<Response|null> {
    if(path!=='chats'&&!path.startsWith('chats/')&&!path.startsWith('attachments/'))return null;
    if(!user)throw new ApiError('AUTH_REQUIRED',401);
    const db=env.DB!;const method=request.method;const url=new URL(request.url);
    const attachmentMatch=path.match(/^attachments\/([^/]+)$/);
    if(attachmentMatch&&method==='GET'){
        const file=await db.prepare('SELECT id,name,mime,size,task_id AS taskId,pro_id AS proId,uploader_id AS uploaderId,message_id AS messageId,object_key AS objectKey FROM attachments WHERE id=?').bind(attachmentMatch[1]).first<FileRow>();
        if(!file)throw new ApiError('NOT_FOUND',404);
        await thread(db,file.taskId,file.proId,user);
        if(!file.messageId && file.uploaderId!==user.id)throw new ApiError('NOT_FOUND',404);
        if(!env.BUCKET)throw new ApiError('STORAGE_UNAVAILABLE',503);
        const object=await env.BUCKET.get(file.objectKey);if(!object)throw new ApiError('NOT_FOUND',404);
        return new Response(object.body,{headers:{'Content-Type':file.mime,'Content-Length':String(file.size),'Content-Disposition':`${file.mime==='application/pdf'?'attachment':'inline'}; filename*=UTF-8''${encodeURIComponent(file.name)}`,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox"}});
    }
    if(path==='chats'&&method==='GET'){
        const rows=(await db.prepare(`WITH threads AS (SELECT task_id,pro_id FROM bids UNION SELECT id,pro_id FROM tasks WHERE pro_id IS NOT NULL)
            SELECT t.id AS taskId,c.pro_id AS proId,t.title,t.status,u.id AS peerId,u.name AS peerName,u.avatar_url AS peerAvatar,
            (SELECT m.body FROM messages m WHERE m.task_id=t.id AND COALESCE(m.thread_pro_id,t.pro_id)=c.pro_id ORDER BY m.created_at DESC,m.id DESC LIMIT 1) AS lastBody,
            (SELECT m.created_at FROM messages m WHERE m.task_id=t.id AND COALESCE(m.thread_pro_id,t.pro_id)=c.pro_id ORDER BY m.created_at DESC,m.id DESC LIMIT 1) AS activity,
            (SELECT m.kind FROM messages m WHERE m.task_id=t.id AND COALESCE(m.thread_pro_id,t.pro_id)=c.pro_id ORDER BY m.created_at DESC,m.id DESC LIMIT 1) AS lastKind,
            (SELECT m.quote_id FROM messages m WHERE m.task_id=t.id AND COALESCE(m.thread_pro_id,t.pro_id)=c.pro_id ORDER BY m.created_at DESC,m.id DESC LIMIT 1) AS lastQuoteId,
            (SELECT m.sender_id FROM messages m WHERE m.task_id=t.id AND COALESCE(m.thread_pro_id,t.pro_id)=c.pro_id ORDER BY m.created_at DESC,m.id DESC LIMIT 1) AS lastSenderId,
            (SELECT COUNT(*) FROM messages m LEFT JOIN chat_reads cr ON cr.task_id=m.task_id AND cr.pro_id=c.pro_id AND cr.user_id=? WHERE m.task_id=t.id AND COALESCE(m.thread_pro_id,t.pro_id)=c.pro_id AND m.sender_id<>? AND (cr.last_read_at IS NULL OR m.created_at>cr.last_read_at OR (m.created_at=cr.last_read_at AND m.id>cr.last_read_id))) AS unread
            FROM threads c JOIN tasks t ON t.id=c.task_id JOIN users u ON u.id=CASE WHEN t.customer_id=? THEN c.pro_id ELSE t.customer_id END
            WHERE t.hidden=0 AND (t.customer_id=? OR c.pro_id=?) AND (t.invited_pro_id IS NULL OR t.invited_pro_id=c.pro_id)
            ORDER BY COALESCE(activity,t.created_at) DESC,t.id DESC,c.pro_id LIMIT 100`).bind(user.id,user.id,user.id,user.id,user.id).all<{taskId:string;proId:string;title:string;status:string;peerId:string;peerName:string;peerAvatar:string|null;activity:string|null;lastBody:string|null;lastSenderId:string|null;lastKind:string;lastQuoteId:string|null;unread:number}>()).results;
        return json({threads:rows.map(r=>({taskId:r.taskId,proId:r.proId,title:r.title,status:r.status,peer:{id:r.peerId,name:r.peerName,avatarUrl:r.peerAvatar},lastMessage:r.activity?{body:r.lastBody,createdAt:r.activity,senderId:r.lastSenderId,kind:r.lastKind,quoteId:r.lastQuoteId}:null,unread:r.unread}))});
    }
    const match=path.match(/^chats\/([^/]+)\/([^/]+)(?:\/(messages|attachments|read|quotes)(?:\/([^/]+)\/accept)?)?$/);
    if(!match)throw new ApiError('NOT_FOUND',404);
    const [,taskId,proId,action,quoteId]=match;
    if(quoteId&&action!=='quotes')throw new ApiError('NOT_FOUND',404);
    const info=await thread(db,taskId,proId,user);const now=new Date().toISOString();
    if(!action&&method==='GET'){
        let before:ChatMessage|undefined;
        if(url.searchParams.has('before')){before=await db.prepare(`SELECT ${messageColumns} FROM messages m JOIN tasks t ON t.id=m.task_id JOIN users u ON u.id=m.sender_id WHERE ${threadCondition} AND m.id=?`).bind(taskId,proId,textField(url.searchParams.get('before'),100)).first<ChatMessage>()||undefined;if(!before)throw new ApiError('INVALID_CURSOR');}
        const quotes=(await db.prepare(`SELECT ${quoteColumns} FROM chat_quotes WHERE task_id=? AND pro_id=? ORDER BY created_at DESC,id DESC LIMIT 50`).bind(taskId,proId).all()).results;
        // Include the agreed quote even after many subsequent proposals.
        if(info.task.acceptedQuoteId&&!quotes.some(q=>q.id===info.task.acceptedQuoteId)){const agreed=await db.prepare(`SELECT ${quoteColumns} FROM chat_quotes WHERE id=? AND task_id=? AND pro_id=?`).bind(info.task.acceptedQuoteId,taskId,proId).first();if(agreed)quotes.push(agreed);}
        const visit=info.task.visitId?await db.prepare('SELECT starts_at AS startsAt,ends_at AS endsAt,individual_price AS individualPrice,shared_price AS sharedPrice FROM neighborhood_visits WHERE id=?').bind(info.task.visitId).first():null;
        return json({...info,visit,...await messages(db,taskId,proId,before),quotes,acceptedQuoteId:info.task.acceptedQuoteId||null});
    }
    if(method!=='POST')throw new ApiError('NOT_FOUND',404);
    if(action==='attachments'){
        if(!info.canWrite)throw new ApiError('INVALID_STATE',409);if(!env.BUCKET)throw new ApiError('STORAGE_UNAVAILABLE',503);
        const file=await boundedFile(request);const clientId=textField(request.headers.get('x-client-id')||crypto.randomUUID(),100,8);
        const bytesHash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',file.bytes))).map(x=>x.toString(16).padStart(2,'0')).join('');
        const requestHash=await hash(JSON.stringify([taskId,proId,file.name,file.mime,bytesHash]));
        let row=await db.prepare('SELECT id,object_key AS objectKey,request_hash AS requestHash FROM attachments WHERE uploader_id=? AND client_id=?').bind(user.id,clientId).first<{id:string;objectKey:string;requestHash:string}>();
        let created=false;
        if(!row){
            const id=crypto.randomUUID(),objectKey=`private/${id}`;
            const inserted=await db.prepare(`INSERT INTO attachments(id,task_id,pro_id,uploader_id,object_key,name,mime,size,created_at,client_id,request_hash)
                SELECT ?,?,?,?,?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM attachments WHERE uploader_id=? AND created_at>?)<40 AND COALESCE((SELECT SUM(size) FROM attachments WHERE uploader_id=? AND created_at>=?),0)+?<=83886080
                ON CONFLICT(uploader_id,client_id) DO NOTHING`).bind(id,taskId,proId,user.id,objectKey,file.name,file.mime,file.size,now,clientId,requestHash,user.id,new Date(Date.now()-3600_000).toISOString(),user.id,`${now.slice(0,10)}T00:00:00.000Z`,file.size).run();
            created=Boolean(inserted.meta.changes);
            row=await db.prepare('SELECT id,object_key AS objectKey,request_hash AS requestHash FROM attachments WHERE uploader_id=? AND client_id=?').bind(user.id,clientId).first<{id:string;objectKey:string;requestHash:string}>();
            if(!row)throw new ApiError('UPLOAD_LIMIT_REACHED',429);
        }
        if(row.requestHash!==requestHash)throw new ApiError('IDEMPOTENCY_CONFLICT',409);
        // Retain the reservation on storage failure: retry repairs this same object, cleanup expires abandoned rows.
        await putAccountObject(env,user.id,row.objectKey,file.bytes,{httpMetadata:{contentType:file.mime}});
        if(!await db.prepare("SELECT id FROM users WHERE id=? AND account_state='active'").bind(user.id).first()){await env.BUCKET.delete(row.objectKey);throw new ApiError('ACCOUNT_NOT_ACTIVE',409);}
        return json({attachment:fileResult({id:row.id,name:file.name,mime:file.mime,size:file.size})},created?201:200);
    }

    const input=await readBody(request);
    if(action==='read'){
        const row=await db.prepare(`SELECT m.id,m.created_at AS createdAt FROM messages m JOIN tasks t ON t.id=m.task_id WHERE ${threadCondition} AND m.id=?`).bind(taskId,proId,textField(input.messageId,100)).first<{id:string;createdAt:string}>();if(!row)throw new ApiError('INVALID_CURSOR');
        await db.batch([
            db.prepare('INSERT INTO chat_reads(id,task_id,pro_id,user_id,last_read_at,last_read_id) VALUES(?,?,?,?,?,?) ON CONFLICT(task_id,pro_id,user_id) DO UPDATE SET last_read_at=excluded.last_read_at,last_read_id=excluded.last_read_id WHERE excluded.last_read_at>chat_reads.last_read_at OR (excluded.last_read_at=chat_reads.last_read_at AND excluded.last_read_id>chat_reads.last_read_id)').bind(crypto.randomUUID(),taskId,proId,user.id,row.createdAt,row.id),
            db.prepare(`UPDATE notification_outbox SET read_at=? WHERE user_id=? AND task_id=? AND read_at IS NULL AND EXISTS(SELECT 1 FROM messages m WHERE m.task_id=? AND m.thread_pro_id=? AND (notification_outbox.id=m.id||':'||? OR notification_outbox.id=m.id||':notification') AND (m.created_at<? OR (m.created_at=? AND m.id<=?)))`).bind(new Date().toISOString(),user.id,taskId,taskId,proId,user.id,row.createdAt,row.createdAt,row.id)
        ]);return json({ok:true});
    }
    if(action==='messages'){
        const clientId=textField(input.clientId,100);if(!/^[\w-]{8,100}$/.test(clientId))throw new ApiError('INVALID_INPUT');
        const existing=await db.prepare('SELECT id,task_id AS taskId,thread_pro_id AS proId FROM messages WHERE sender_id=? AND client_id=?').bind(user.id,clientId).first<{id:string;taskId:string;proId:string}>();
        if(existing){if(existing.taskId!==taskId||existing.proId!==proId)throw new ApiError('INVALID_INPUT');const message=await sentMessage(db,taskId,proId,existing.id);verifyMessageRetry(message,input);return json({message});}
        if(!info.canWrite)throw new ApiError('INVALID_STATE',409);
        const body=textField(input.body??'',4000,0);const ids=input.attachmentIds??[];
        if(!Array.isArray(ids)||ids.length>4||new Set(ids).size!==ids.length||ids.some(id=>typeof id!=='string'||id.length>100)||(!body&&!ids.length))throw new ApiError('INVALID_INPUT');
        const id=crypto.randomUUID();const owned=ids.length?`AND (SELECT COUNT(*) FROM attachments WHERE id IN (${ids.map(()=>'?').join(',')}) AND task_id=? AND pro_id=? AND uploader_id=? AND message_id IS NULL AND created_at>=strftime('%Y-%m-%dT%H:%M:%fZ','now','-1 day'))=?`:'';
        const inserted=db.prepare(`INSERT INTO messages(id,task_id,thread_pro_id,sender_id,body,created_at,client_id) SELECT ?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM messages WHERE sender_id=? AND created_at>?)<60 AND EXISTS(SELECT 1 FROM tasks WHERE id=? AND hidden=0 AND status<>'cancelled' AND (status='open' OR pro_id=?) AND (status<>'open' OR reservation_expires_at IS NULL OR reservation_expires_at>?) AND NOT EXISTS(SELECT 1 FROM bids b WHERE b.task_id=tasks.id AND b.pro_id=? AND b.withdrawn_at IS NOT NULL)) ${owned} ON CONFLICT(sender_id,client_id) DO NOTHING`).bind(id,taskId,proId,user.id,body,now,clientId,user.id,new Date(Date.now()-60_000).toISOString(),taskId,proId,now,proId,...(ids.length?[...ids,taskId,proId,user.id,ids.length]:[]));
        const statements=[inserted];if(ids.length)statements.push(db.prepare(`UPDATE attachments SET message_id=? WHERE id IN (${ids.map(()=>'?').join(',')}) AND uploader_id=? AND message_id IS NULL AND EXISTS(SELECT 1 FROM messages WHERE id=?)`).bind(id,...ids,user.id,id));
        statements.push(notificationStatement(db,user.id===proId?info.task.customerId:proId,taskId,'message',id,{sql:'EXISTS(SELECT 1 FROM messages WHERE id=?)',bindings:[id]}));
        const results=await db.batch(statements);if(!results[0].meta.changes){const retry=await db.prepare('SELECT id FROM messages WHERE sender_id=? AND client_id=? AND task_id=? AND thread_pro_id=?').bind(user.id,clientId,taskId,proId).first<{id:string}>();if(!retry)throw new ApiError('MESSAGE_NOT_SENT',409);const message=await sentMessage(db,taskId,proId,retry.id);verifyMessageRetry(message,input);return json({message});}
        return json({message:await sentMessage(db,taskId,proId,id)},201);
    }
    if(action==='quotes'&&quoteId){
        if(user.id!==info.task.customerId)throw new ApiError('FORBIDDEN',403);
        const clientId=textField(input.clientId,100,8);
        if(input.expectedQuoteId!==null&&typeof input.expectedQuoteId!=='string')throw new ApiError('INVALID_INPUT');
        const expected=input.expectedQuoteId===null?null:textField(input.expectedQuoteId,100);
        const previous=await db.prepare('SELECT task_id AS taskId,quote_id AS quoteId,expected_quote_id AS expectedQuoteId FROM quote_acceptances WHERE customer_id=? AND client_id=?').bind(user.id,clientId).first<{taskId:string;quoteId:string;expectedQuoteId:string|null}>();
        if(previous){if(previous.taskId!==taskId||previous.quoteId!==quoteId||previous.expectedQuoteId!==expected)throw new ApiError('IDEMPOTENCY_CONFLICT',409);return json({ok:true});}
        if(!info.canAccept)throw new ApiError('INVALID_STATE',409);
        const acceptanceId=crypto.randomUUID(),eventId=crypto.randomUUID();
        const writes=[db.prepare(`INSERT INTO quote_acceptances(id,customer_id,client_id,task_id,quote_id,expected_quote_id,created_at)
            SELECT ?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM tasks t JOIN chat_quotes q ON q.task_id=t.id JOIN bids b ON b.task_id=t.id AND b.pro_id=q.pro_id JOIN profiles p ON p.id=q.pro_id
            WHERE t.id=? AND t.customer_id=? AND t.hidden=0 AND t.accepted_quote_id IS ? AND (t.status='open' OR (t.status='assigned' AND t.pro_id=?))
            AND (t.status<>'open' OR t.reservation_expires_at IS NULL OR t.reservation_expires_at>?) AND q.id=? AND q.pro_id=? AND b.withdrawn_at IS NULL AND p.hidden=0 AND q.appointment_at>? AND NOT EXISTS(SELECT 1 FROM task_photos photo WHERE photo.task_id=t.id AND photo.deletion_state='pending'))
            ON CONFLICT(customer_id,client_id) DO NOTHING`).bind(acceptanceId,user.id,clientId,taskId,quoteId,expected,now,taskId,user.id,expected,proId,now,quoteId,proId,now),
            db.prepare("UPDATE tasks SET pro_id=?,status='assigned',accepted_quote_id=? WHERE id=? AND EXISTS(SELECT 1 FROM quote_acceptances WHERE id=?)").bind(proId,quoteId,taskId,acceptanceId),
            db.prepare("INSERT INTO messages(id,task_id,thread_pro_id,sender_id,body,created_at,kind,quote_id) SELECT ?,?,?,?,'quote_accepted',?,'quote_accepted',? WHERE EXISTS(SELECT 1 FROM quote_acceptances WHERE id=?)").bind(eventId,taskId,proId,user.id,now,quoteId,acceptanceId),
            notificationStatement(db,proId,taskId,'quote_accepted',eventId,{sql:'EXISTS(SELECT 1 FROM messages WHERE id=?)',bindings:[eventId]})];
        const [accepted]=await db.batch(writes);
        if(!accepted.meta.changes){
            const retry=await db.prepare('SELECT task_id AS taskId,quote_id AS quoteId,expected_quote_id AS expectedQuoteId FROM quote_acceptances WHERE customer_id=? AND client_id=?').bind(user.id,clientId).first<{taskId:string;quoteId:string;expectedQuoteId:string|null}>();
            if(retry){if(retry.taskId!==taskId||retry.quoteId!==quoteId||retry.expectedQuoteId!==expected)throw new ApiError('IDEMPOTENCY_CONFLICT',409);return json({ok:true});}
            throw new ApiError('QUOTE_CHANGED',409);
        }
        return json({ok:true});
    }
    if(action==='quotes'){
        const clientId=textField(input.clientId,100,8);
        const requestHash=await hash(JSON.stringify([taskId,proId,input.labor,input.materials,input.travel,input.scope,input.appointmentAt]));
        const previous=await db.prepare('SELECT id,request_hash AS requestHash FROM chat_quotes WHERE pro_id=? AND client_id=?').bind(user.id,clientId).first<{id:string;requestHash:string}>();
        if(previous){if(previous.requestHash!==requestHash)throw new ApiError('IDEMPOTENCY_CONFLICT',409);return json({quote:await db.prepare(`SELECT ${quoteColumns} FROM chat_quotes WHERE id=?`).bind(previous.id).first()});}
        if(!info.canQuote)throw new ApiError('FORBIDDEN',403);
        const amounts=['labor','materials','travel'].map(k=>{const n=numberField(input[k],0,10_000_000);if(!Number.isInteger(n))throw new ApiError('INVALID_INPUT');return n;});
        const scope=textField(input.scope,2000,5);const appointmentAt=textField(input.appointmentAt,40);const time=Date.parse(appointmentAt);if(!/T.*(?:Z|[+-]\d{2}:\d{2})$/.test(appointmentAt)||!Number.isFinite(time)||time<=Date.now()||time>Date.now()+90*86400_000)throw new ApiError('INVALID_INPUT');const appointment=new Date(time).toISOString();
        let soloTravelFee:number|null=null;
        if(info.task.visitId){const visit=await db.prepare('SELECT individual_price AS solo,starts_at AS start,ends_at AS end FROM neighborhood_visits WHERE id=? AND pro_id=?').bind(info.task.visitId,proId).first<{solo:number;start:string;end:string}>();if(!visit||appointment<visit.start||appointment>visit.end||amounts[2]>visit.solo)throw new ApiError('INVALID_QUOTE');soloTravelFee=visit.solo;}
        const id=crypto.randomUUID(),eventId=crypto.randomUUID();
        const writes=[db.prepare(`INSERT INTO chat_quotes(id,task_id,pro_id,labor,materials,travel,solo_travel_fee,scope,appointment_at,created_at,client_id,request_hash)
            SELECT ?,?,?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM tasks WHERE id=? AND hidden=0 AND (status='open' OR (status='assigned' AND pro_id=?)) AND (status<>'open' OR reservation_expires_at IS NULL OR reservation_expires_at>?) AND NOT EXISTS(SELECT 1 FROM bids b WHERE b.task_id=tasks.id AND b.pro_id=? AND b.withdrawn_at IS NOT NULL)) AND (SELECT COUNT(*) FROM chat_quotes WHERE task_id=? AND pro_id=?)<100
            ON CONFLICT(pro_id,client_id) DO NOTHING`).bind(id,taskId,proId,...amounts,soloTravelFee,scope,appointment,now,clientId,requestHash,taskId,proId,now,proId,taskId,proId),
            db.prepare("INSERT INTO messages(id,task_id,thread_pro_id,sender_id,body,created_at,kind,quote_id) SELECT ?,?,?,?,'quote',?,'quote',? WHERE EXISTS(SELECT 1 FROM chat_quotes WHERE id=?)").bind(eventId,taskId,proId,user.id,now,id,id),
            notificationStatement(db,info.task.customerId,taskId,'quote',eventId,{sql:'EXISTS(SELECT 1 FROM messages WHERE id=?)',bindings:[eventId]})];
        const [result]=await db.batch(writes);
        if(!result.meta.changes){const retry=await db.prepare('SELECT id,request_hash AS requestHash FROM chat_quotes WHERE pro_id=? AND client_id=?').bind(user.id,clientId).first<{id:string;requestHash:string}>();if(!retry)throw new ApiError('INVALID_STATE',409);if(retry.requestHash!==requestHash)throw new ApiError('IDEMPOTENCY_CONFLICT',409);return json({quote:await db.prepare(`SELECT ${quoteColumns} FROM chat_quotes WHERE id=?`).bind(retry.id).first()});}
        return json({quote:await db.prepare(`SELECT ${quoteColumns} FROM chat_quotes WHERE id=?`).bind(id).first()},201);
    }
    throw new ApiError('NOT_FOUND',404);
}
