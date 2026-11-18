import {operation,eventDefinitions,failureReason,reasons,type AnalyticsConfig,type EventInput,type EventName,type EventProperties,type Journey,type Outcome} from './contract.ts';
export interface Context {language:'ru'|'en'|'de';device_class:'desktop'|'mobile'|'native_ios'|'native_android'}
export interface Trace {headers:Record<string,string>;action_id:string;event:EventName;generation:number;started:number;key:string}
interface Options {request:(path:string,init:RequestInit)=>Promise<Response>;id?:()=>string;now?:()=>number;monotonic?:()=>number}
const idleLimit=30*60_000;
function detached(timer:ReturnType<typeof setTimeout>){(timer as unknown as {unref?:()=>void}).unref?.();return timer;}
export function createTracker(options:Options){
    const id=options.id??(()=>crypto.randomUUID()),now=options.now??Date.now,monotonic=options.monotonic??(()=>performance.now());
    let generation=0,identity:string|null|undefined,context:Context={language:'ru',device_class:'desktop'};
    let active:(Journey&{sequence:number;lastActivity:number})|null=null,queue:EventInput[]=[],flushing:Promise<void>|null=null;
    let timer:ReturnType<typeof setTimeout>|undefined,idleTimer:ReturnType<typeof setTimeout>|undefined,retries=0;
    const listeners=new Set<()=>void>(),held=new Map<string,Journey>(),starting=new Set<Promise<Journey>>(),actions=new Map<string,string>();
    const notify=()=>listeners.forEach(listener=>listener());
    const auth=(journey:Journey)=>({'X-Blizko-Journey':journey.id,'X-Blizko-Analytics':journey.token});
    async function send(path:string,init:RequestInit){
        const controller=new AbortController(),deadline=detached(setTimeout(()=>controller.abort(),5000));
        try{return await options.request(path,{...init,signal:controller.signal,keepalive:true,headers:{'Content-Type':'application/json',...init.headers}});}finally{clearTimeout(deadline);}
    }
    function clear(){generation++;active=null;queue=[];actions.clear();retries=0;clearTimeout(timer);clearTimeout(idleTimer);timer=undefined;idleTimer=undefined;notify();}
    function end(){const previous=active;clear();if(previous)void send('/analytics/journeys/end',{method:'POST',headers:auth(previous),body:'{}'}).catch(()=>{});}
    function current(){
        if(active&&(now()>=Date.parse(active.expires_at)||monotonic()-active.lastActivity>=idleLimit))end();
        return active;
    }
    function armIdle(){clearTimeout(idleTimer);if(active)idleTimer=detached(setTimeout(()=>{current();if(active)armIdle();},Math.max(1,Math.min(idleLimit-(monotonic()-active.lastActivity),Date.parse(active.expires_at)-now()))));}
    function schedule(){if(timer||!queue.length||!active)return;timer=detached(setTimeout(()=>{timer=undefined;void flush();},retries?Math.min(10000,500*2**retries):150));}
    function emit(event:EventName,outcome:Outcome,properties:EventProperties={}){
        const journey=current();if(!journey)return;
        // Business success is emitted only by the server; do not trust a UI click.
        if(eventDefinitions[event].authority==='server'&&outcome==='succeeded')return;
        journey.lastActivity=monotonic();armIdle();
        const entry:EventInput={schema_version:1,event_id:id(),journey_id:journey.id,sequence:++journey.sequence,occurred_at:new Date(now()).toISOString(),event,outcome};
        // Explicit projection prevents accidental forwarding of a component's props.
        if(properties.reason!==undefined&&reasons.includes(properties.reason))entry.reason=properties.reason;
        if(typeof properties.action_id==='string'&&/^[0-9a-f-]{36}$/i.test(properties.action_id))entry.action_id=properties.action_id;
        if(properties.category!==undefined&&['plumbing','electrical','handyman'].includes(properties.category))entry.category=properties.category;
        if(properties.result_bucket!==undefined&&['0','1-5','6-20','21+'].includes(properties.result_bucket))entry.result_bucket=properties.result_bucket;
        if(properties.duration_ms!==undefined&&Number.isFinite(properties.duration_ms))entry.duration_ms=Math.min(idleLimit,Math.max(0,Math.round(properties.duration_ms/100)*100));
        queue.push(entry);queue=queue.slice(-40);schedule();
    }
    function flush():Promise<void>{
        if(flushing)return flushing;
        const journey=current();if(!journey||!queue.length)return Promise.resolve();
        clearTimeout(timer);timer=undefined;
        const events=queue.splice(0,20),version=generation;
        const work=(async()=>{
            try{
                const response=await send('/analytics/events',{method:'POST',headers:auth(journey),body:JSON.stringify({events})});
                if(version!==generation)return;
                if([401,403,503].includes(response.status)){clear();return;}
                if(!response.ok){if(response.status>=500||response.status===429)throw new Error('RETRY');return;}
                retries=0;
            }catch{
                if(version===generation&&active&&retries++<3)queue=[...events,...queue].slice(-40);
            }
        })();
        flushing=work.finally(()=>{flushing=null;schedule();});return flushing;
    }
    async function enable(config:AnalyticsConfig,next:Context){
        if(!config.enabled||!config.consent_text||!config.policy_version)throw new Error('ANALYTICS_UNAVAILABLE');
        if(current())return;
        context=next;const version=++generation;
        const pending=send('/analytics/journeys',{method:'POST',body:JSON.stringify({consent:true,policy_version:config.policy_version,...context})}).then(async response=>{
            if(!response.ok)throw new Error('ANALYTICS_UNAVAILABLE');
            const value=await response.json() as Journey;
            if(!/^[\w-]{36}$/.test(value.id)||!/^[\w-]{43}$/.test(value.token)||!Number.isFinite(Date.parse(value.expires_at)))throw new Error('INVALID_ANALYTICS_RESPONSE');
            held.set(value.id,value);return value;
        });
        starting.add(pending);
        try{
            const journey=await pending;
            if(version!==generation){const removed=await send('/analytics/journeys',{method:'DELETE',headers:auth(journey)});if(removed.ok)held.delete(journey.id);throw new Error('ANALYTICS_CANCELLED');}
            active={...journey,sequence:0,lastActivity:monotonic()};actions.clear();armIdle();notify();
        }finally{starting.delete(pending);}
    }
    async function optOut(){
        clear();await Promise.allSettled([...starting]);
        const results=await Promise.allSettled([...held.values()].map(async journey=>{const response=await send('/analytics/journeys',{method:'DELETE',headers:auth(journey)});if(!response.ok)throw new Error('DELETE_FAILED');held.delete(journey.id);}));
        if(results.some(result=>result.status==='rejected'))throw new Error('ANALYTICS_DELETE_FAILED');
    }
    function trace(path:string,init:RequestInit={}):Trace|null{
        const journey=current(),event=operation(path,(init.method??'GET').toUpperCase());if(!journey||!event)return null;
        // The private request key never leaves RAM, is bounded and is reset at identity boundaries.
        const key=JSON.stringify([path,init.method,typeof init.body==='string'?init.body:'']);
        let action=actions.get(key);
        if(!action){action=id();if(actions.size>=30)actions.delete(actions.keys().next().value!);actions.set(key,action);if(event!=='sign_in')emit(event,'started',{action_id:action});}
        else emit(event,'started',{action_id:action,reason:'retry'});
        const sequence=++journey.sequence,eventId=id();journey.lastActivity=monotonic();armIdle();
        return {event,action_id:action,generation,started:monotonic(),key,headers:{...auth(journey),'X-Blizko-Event':eventId,'X-Blizko-Action':action,'X-Blizko-Sequence':String(sequence)}};
    }
    function settle(value:Trace|null,status:number){
        if(!value||value.generation!==generation||!current())return;
        if(status===0)emit(value.event,'failed',{reason:failureReason('',0),action_id:value.action_id,duration_ms:monotonic()-value.started});
        if(status>0&&status<500)actions.delete(value.key);
    }
    return {enable,optOut,emit,trace,settle,flush,
        isActive:()=>Boolean(active&&now()<Date.parse(active.expires_at)&&monotonic()-active.lastActivity<idleLimit),
        subscribe:(listener:()=>void)=>{listeners.add(listener);return()=>{listeners.delete(listener);};},
        setIdentity:(key:string|null)=>{if(identity!==undefined&&identity!==key)end();identity=key;},
        setContext:(next:Context)=>{context=next;},
    };
}
export type FunnelTracker=ReturnType<typeof createTracker>;
