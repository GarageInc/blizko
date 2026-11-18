import {eventDefinitions,outcomes,reasons,operation,failureReason,type AnalyticsConfig,type EventInput,type EventName} from '../analytics/contract.ts';
import {ApiError,database,hash,json,randomToken,readBody} from './core.ts';
import {legalReadiness} from './legal.ts';
import {isAdminSession} from './auth.ts';
import {pagination} from './pagination.ts';
import type {User} from './contracts.ts';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const devices=['desktop','mobile','native_ios','native_android'],languages=['ru','en','de'];
const idle=30*60_000;
export function analyticsConfig(env:Cloudflare.Env,request?:Request,language?:string):AnalyticsConfig{
    const legal=legalReadiness(env),days=Number(env.ANALYTICS_RETENTION_DAYS??14),version=env.ANALYTICS_POLICY_VERSION??'',release=env.ANALYTICS_RELEASE??'';
    const enabled=Boolean(env.DB&&env.ANALYTICS_ENABLED==='true'&&legal.ready&&/^[\w.-]{1,64}$/.test(version)&&/^[\w.-]{1,64}$/.test(release)&&Number.isInteger(days)&&days>=1&&days<=30&&request?.headers.get('DNT')!=='1'&&request?.headers.get('Sec-GPC')!=='1');
    const lang=language||(request?new URL(request.url).searchParams.get('lang'):'ru');
    const texts={
        ru:`Оператор: ${legal.operatorName}. Контакт: ${legal.contactEmail}. Версия: ${version}. Добровольно разрешаю сохранять технические события использования сервиса: этап, результат, время, язык, тип устройства и временный идентификатор пути. Цель — анализ затруднений и улучшение сервиса. Тексты поиска, заданий и переписки, контакты, адреса и координаты не включаются. Участие не требуется для поиска и заказов. Сбор действует только в этой вкладке/запуске приложения, до выхода, смены аккаунта, 30 минут бездействия или двух часов. События хранятся до ${days} дней. Выключение и удаление доступных этой вкладке данных — в настройках аналитики. После закрытия вкладки идентификатор теряется; остальные записи удаляются по сроку хранения. Выгрузки и резервные копии обрабатываются по политике оператора.`,
        en:`Operator: ${legal.operatorName}. Contact: ${legal.contactEmail}. Version: ${version}. I voluntarily allow technical usage events to be stored: step, outcome, time, language, device class and a temporary journey identifier. The purpose is to identify difficulties and improve the service. Search, task and message text, contacts, addresses and coordinates are excluded. Participation is not required for search or orders. Collection lasts only in this tab/app launch, until logout, an account change, 30 minutes of inactivity or two hours. Events are retained for up to ${days} days. Analytics settings let me disable collection and delete data still accessible to this tab. Closing the tab loses the identifier; other records expire under the retention policy. Exports and backups follow the operator's policy.`,
        de:`Betreiber: ${legal.operatorName}. Kontakt: ${legal.contactEmail}. Version: ${version}. Ich erlaube freiwillig die Speicherung technischer Nutzungsereignisse: Schritt, Ergebnis, Zeit, Sprache, Geräteklasse und eine vorübergehende Vorgangskennung. Zweck ist die Erkennung von Schwierigkeiten und die Verbesserung des Dienstes. Such-, Auftrags- und Nachrichtentexte, Kontakte, Adressen und Koordinaten sind ausgeschlossen. Die Teilnahme ist für Suche und Aufträge nicht erforderlich. Die Erfassung gilt nur in diesem Tab/App-Start bis zur Abmeldung, einem Kontowechsel, 30 Minuten Inaktivität oder zwei Stunden. Ereignisse werden bis zu ${days} Tage aufbewahrt. In den Analyseeinstellungen kann ich die Erfassung deaktivieren und die diesem Tab noch zugänglichen Daten löschen. Beim Schließen geht die Kennung verloren; andere Datensätze verfallen nach der Aufbewahrungsfrist. Für Exporte und Sicherungen gilt die Richtlinie des Betreibers.`,
    };
    return {enabled,policy_version:version,retention_days:Number.isInteger(days)&&days>=1&&days<=30?days:14,consent_text:enabled?texts[lang==='en'?'en':lang==='de'?'de':'ru']:null};
}
interface ActiveJourney {id:string;tokenHash:string;policyVersion:string;expiresAt:string}
function capability(request:Request){const id=request.headers.get('X-Blizko-Journey')??'',token=request.headers.get('X-Blizko-Analytics')??'';return uuid.test(id)&&/^[\w-]{43}$/.test(token)?{id,token}:null;}
async function activeJourney(request:Request,env:Cloudflare.Env,completedAt?:string){
    const cap=capability(request);if(!cap||!analyticsConfig(env,request).enabled)return null;
    const cutoff=completedAt??new Date().toISOString();
    return database(env).prepare('SELECT id,token_hash AS tokenHash,policy_version AS policyVersion,expires_at AS expiresAt FROM analytics_journeys WHERE id=? AND token_hash=? AND (closed_at IS NULL OR (?=1 AND closed_at>?)) AND created_at<=? AND expires_at>? AND last_seen_at>? AND policy_version=?').bind(cap.id,await hash(cap.token),completedAt?1:0,cutoff,cutoff,cutoff,new Date(Date.parse(cutoff)-idle).toISOString(),env.ANALYTICS_POLICY_VERSION!).first<ActiveJourney>();
}
function normalize(value:unknown,journey:string):EventInput{
    if(!value||typeof value!=='object'||Array.isArray(value))throw new ApiError('INVALID_ANALYTICS_EVENT');const input=value as Record<string,unknown>;
    if(input.schema_version!==1||typeof input.event_id!=='string'||!uuid.test(input.event_id)||input.journey_id!==journey||!Number.isInteger(input.sequence)||Number(input.sequence)<1||Number(input.sequence)>10000||typeof input.event!=='string'||!Object.hasOwn(eventDefinitions,input.event)||!outcomes.includes(input.outcome as typeof outcomes[number]))throw new ApiError('INVALID_ANALYTICS_EVENT');
    if(typeof input.occurred_at!=='string'||input.occurred_at.length!==24||!Number.isFinite(Date.parse(input.occurred_at))||new Date(input.occurred_at).toISOString()!==input.occurred_at)throw new ApiError('INVALID_ANALYTICS_EVENT');
    const result:EventInput={schema_version:1,event_id:input.event_id,journey_id:journey,sequence:Number(input.sequence),occurred_at:input.occurred_at,event:input.event as EventName,outcome:input.outcome as EventInput['outcome']};
    if(input.reason!==undefined){if(!reasons.includes(input.reason as typeof reasons[number]))throw new ApiError('INVALID_ANALYTICS_EVENT');result.reason=input.reason as EventInput['reason'];}
    if(input.action_id!==undefined){if(typeof input.action_id!=='string'||!uuid.test(input.action_id))throw new ApiError('INVALID_ANALYTICS_EVENT');result.action_id=input.action_id;}
    if(input.duration_ms!==undefined){if(!Number.isInteger(input.duration_ms)||Number(input.duration_ms)<0||Number(input.duration_ms)>idle)throw new ApiError('INVALID_ANALYTICS_EVENT');result.duration_ms=Math.round(Number(input.duration_ms)/100)*100;}
    if(input.category!==undefined){if(typeof input.category!=='string'||!['plumbing','electrical','handyman'].includes(input.category))throw new ApiError('INVALID_ANALYTICS_EVENT');result.category=input.category as EventInput['category'];}
    if(input.result_bucket!==undefined){if(typeof input.result_bucket!=='string'||!['0','1-5','6-20','21+'].includes(input.result_bucket))throw new ApiError('INVALID_ANALYTICS_EVENT');result.result_bucket=input.result_bucket as EventInput['result_bucket'];}
    return result; // Unknown keys, including private content, are never persisted.
}
async function insertEvents(env:Cloudflare.Env,journey:ActiveJourney,events:EventInput[],source:'client'|'server',requestId:string|null=null){
    const db=database(env),now=new Date().toISOString(),minute=new Date(Date.now()-60_000).toISOString(),day=now.slice(0,10);
    const writes=await Promise.all(events.map(async event=>{const cutoff=source==='server'?event.occurred_at:now;return db.prepare(`INSERT INTO analytics_events(event_id,journey_id,sequence,schema_version,event,outcome,reason,duration_ms,action_id,category,result_bucket,source,occurred_at,received_at,payload_hash,request_id)
        SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM analytics_journeys WHERE id=? AND token_hash=? AND (closed_at IS NULL OR (?=1 AND closed_at>?)) AND created_at<=? AND expires_at>? AND last_seen_at>? AND policy_version=?)
        AND (SELECT COUNT(*) FROM analytics_events WHERE journey_id=?)<200 AND (SELECT COUNT(*) FROM analytics_events WHERE journey_id=? AND received_at>=?)<60
        AND (SELECT COUNT(*) FROM analytics_events WHERE received_at>=?)<10000 ON CONFLICT DO NOTHING`).bind(event.event_id,journey.id,event.sequence,1,event.event,event.outcome,event.reason??null,event.duration_ms??null,event.action_id??null,event.category??null,event.result_bucket??null,source,event.occurred_at,now,await hash(JSON.stringify(event)),requestId,journey.id,journey.tokenHash,source==='server'?1:0,cutoff,cutoff,cutoff,new Date(Date.parse(cutoff)-idle).toISOString(),env.ANALYTICS_POLICY_VERSION!,journey.id,journey.id,minute,day);}));
    // Deferred server work touches its completion time, never callback time; keep activity monotonic.
    writes.push(db.prepare("UPDATE analytics_journeys SET last_seen_at=MAX(last_seen_at,(SELECT MAX(CASE WHEN source='server' THEN occurred_at ELSE received_at END) FROM analytics_events WHERE journey_id=? AND received_at=?)) WHERE id=? AND EXISTS(SELECT 1 FROM analytics_events WHERE journey_id=? AND received_at=?)").bind(journey.id,now,journey.id,journey.id,now));
    const result=await db.batch(writes);return result.slice(0,-1).reduce((sum,row)=>sum+Number(row.meta.changes),0);
}
export async function cleanupAnalytics(env:Cloudflare.Env){
    if(!env.DB)return;await env.DB.prepare('DELETE FROM analytics_journeys WHERE delete_after<=?').bind(new Date().toISOString()).run();
}
export async function handleAnalytics(request:Request,env:Cloudflare.Env,user:User|null,path:string):Promise<Response|null>{
    if(!path.startsWith('analytics/'))return null;
    const method=request.method,config=analyticsConfig(env,request);
    if(path==='analytics/config'&&method==='GET')return json(config);
    const db=database(env);
    if(path==='analytics/journeys'&&method==='POST'){
        if(!config.enabled)throw new ApiError('ANALYTICS_UNAVAILABLE',503);
        const body=await readBody(request);if(body.consent!==true||body.policy_version!==config.policy_version||typeof body.language!=='string'||!languages.includes(body.language)||typeof body.device_class!=='string'||!devices.includes(body.device_class))throw new ApiError('CONSENT_REQUIRED');
        const consent=analyticsConfig(env,request,body.language as string);
        const id=crypto.randomUUID(),token=randomToken(),now=new Date().toISOString(),expires=new Date(Date.now()+2*3600_000).toISOString();
        const result=await db.prepare(`INSERT INTO analytics_journeys(id,token_hash,policy_version,consent_text,language,device_class,release,created_at,last_seen_at,expires_at,delete_after) SELECT ?,?,?,?,?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM analytics_journeys WHERE created_at>=?)<2000`).bind(id,await hash(token),config.policy_version,consent.consent_text!,body.language as string,body.device_class as string,env.ANALYTICS_RELEASE!,now,now,expires,new Date(Date.now()+config.retention_days*86400_000).toISOString(),now.slice(0,10)).run();
        if(!result.meta.changes)throw new ApiError('ANALYTICS_LIMIT',429);return json({id,token,expires_at:expires},201);
    }
    if((path==='analytics/journeys'&&method==='DELETE')||(path==='analytics/journeys/end'&&method==='POST')){
        const cap=capability(request);if(cap){const tokenHash=await hash(cap.token);
            if(method==='DELETE')await db.prepare('DELETE FROM analytics_journeys WHERE id=? AND token_hash=?').bind(cap.id,tokenHash).run();
            else await db.prepare('UPDATE analytics_journeys SET closed_at=COALESCE(closed_at,?) WHERE id=? AND token_hash=?').bind(new Date().toISOString(),cap.id,tokenHash).run();
        }return json({ok:true}); // Rights remain available while collection is disabled or expired.
    }
    if(path==='analytics/events'&&method==='POST'){
        if(!config.enabled)throw new ApiError('ANALYTICS_UNAVAILABLE',503);
        const journey=await activeJourney(request,env);if(!journey)throw new ApiError('AUTH_REQUIRED',401);
        const input=await readBody(request);if(!Array.isArray(input.events)||input.events.length<1||input.events.length>20)throw new ApiError('INVALID_ANALYTICS_EVENT');
        const events=input.events.map(event=>normalize(event,journey.id));
        if(events.some(event=>eventDefinitions[event.event].authority==='server'&&event.outcome==='succeeded'))throw new ApiError('INVALID_ANALYTICS_AUTHORITY');
        for(const event of events){const previous=await db.prepare('SELECT journey_id,payload_hash FROM analytics_events WHERE event_id=?').bind(event.event_id).first<{journey_id:string;payload_hash:string}>();if(previous&&(previous.journey_id!==journey.id||previous.payload_hash!==await hash(JSON.stringify(event))))throw new ApiError('ANALYTICS_EVENT_CONFLICT',409);}
        return json({accepted:await insertEvents(env,journey,events,'client')});
    }
    if(path==='analytics/admin/events'&&method==='GET'){
        if(!user)throw new ApiError('AUTH_REQUIRED',401);if(!await isAdminSession(request,env,user))throw new ApiError('FORBIDDEN',403);
        const url=new URL(request.url),to=url.searchParams.get('to')??new Date().toISOString(),from=url.searchParams.get('from')??new Date(Date.now()-86400_000).toISOString();
        if(![from,to].every(value=>value.length===24&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString()===value)||Date.parse(to)<=Date.parse(from)||Date.parse(to)-Date.parse(from)>31*86400_000)throw new ApiError('INVALID_ANALYTICS_RANGE');
        // Fix the defaults in the cursor context; clients must keep this window fixed across pages.
        url.searchParams.set('from',from);url.searchParams.set('to',to);
        const page=await pagination(url,user.id,[{column:'e.received_at',key:'received_at',direction:'ASC',type:'string'},{column:'e.event_id',key:'event_id',direction:'ASC',type:'string'}],500);
        const result=await db.prepare(`SELECT e.schema_version,e.event_id,e.journey_id,e.sequence,e.occurred_at,e.received_at,e.event,e.outcome,e.reason,e.duration_ms,e.action_id,e.category,e.result_bucket,e.source,e.request_id,j.language,j.device_class,j.release FROM analytics_events e JOIN analytics_journeys j ON j.id=e.journey_id WHERE e.received_at>=? AND e.received_at<? AND j.delete_after>? ${page.predicate?'AND '+page.predicate:''} ORDER BY ${page.orderBy} LIMIT ?`).bind(from,to,new Date().toISOString(),...page.bindings,page.limit+1).all<Record<string,unknown>>();
        const {items,...paging}=page.finish(result.results);return json({schema_version:1,retention_days:config.retention_days,from,to,events:items.map(event=>({...event,funnel:eventDefinitions[event.event as EventName].funnel,step:eventDefinitions[event.event as EventName].step})),...paging});
    }
    throw new ApiError('NOT_FOUND',404);
}
export async function recordAnalyticsResponse(request:Request,response:Response,env:Cloudflare.Env,requestId:string){
    const name=operation(new URL(request.url).pathname,request.method);if(!name||!analyticsConfig(env,request).enabled)return;
    const eventId=request.headers.get('X-Blizko-Event')??'',action=request.headers.get('X-Blizko-Action')??'',sequence=Number(request.headers.get('X-Blizko-Sequence'));
    if(!uuid.test(eventId)||!uuid.test(action)||!Number.isInteger(sequence)||sequence<1||sequence>10000)return;
    const marked=response.headers.get('X-Blizko-Response-At'),completedAt=marked&&marked.length===24&&Number.isFinite(Date.parse(marked))?marked:new Date().toISOString();
    const journey=await activeJourney(request,env,completedAt);if(!journey)return;
    let code='';if(!response.ok){const body=await response.clone().json().catch(()=>null) as {error?:{code?:string}}|null;code=typeof body?.error?.code==='string'?body.error.code:'';}
    const event:EventInput={schema_version:1,event_id:eventId,journey_id:journey.id,sequence,occurred_at:completedAt,event:name,outcome:response.ok?'succeeded':'failed',action_id:action,...(!response.ok?{reason:failureReason(code,response.status)}:{})};
    // Request correlation belongs to the inserted result only, never a conflicting event.
    await insertEvents(env,journey,[event],'server',requestId);
}
export function needsAnalyticsRecord(request:Request,env:Cloudflare.Env){return Boolean(operation(new URL(request.url).pathname,request.method)&&capability(request)&&analyticsConfig(env,request).enabled);}
export async function recordAnalyticsSafely(request:Request,response:Response,env:Cloudflare.Env){
    const requestId=response.headers.get('X-Request-Id');if(!requestId||!uuid.test(requestId))return;
    try{await recordAnalyticsResponse(request,response,env,requestId);}catch{console.error(JSON.stringify({operation:'analytics.record',requestId,status:500,code:'ANALYTICS_WRITE_FAILED'}));}
}
