import {eventDefinitions,outcomes,reasons,type EventName,type Outcome,type Reason} from './contract.ts';
interface Row {event_id:string;journey_id:string;sequence:number;event:EventName;outcome:Outcome;source:'client'|'server';action_id?:string;reason?:string;received_at:string;occurred_at:string;language:string;device_class:string;release:string}
const uuid=/^[0-9a-f-]{36}$/i;
export function analyzeFunnel(data:{events:unknown[];truncated?:boolean}){
    if(!Array.isArray(data.events)||data.events.length>100000)throw new Error('INVALID_EXPORT');
    let ignored=0,duplicates=0;const seen=new Set<string>(),rows:Row[]=[];
    for(const value of data.events){
        if(!value||typeof value!=='object'){ignored++;continue;}const r=value as Record<string,unknown>;
        if(r.schema_version!==1||typeof r.event_id!=='string'||!uuid.test(r.event_id)||typeof r.journey_id!=='string'||!uuid.test(r.journey_id)||!Number.isInteger(r.sequence)||Number(r.sequence)<1||typeof r.event!=='string'||!Object.hasOwn(eventDefinitions,r.event)||!outcomes.includes(r.outcome as Outcome)||!['client','server'].includes(String(r.source))||typeof r.received_at!=='string'||!Number.isFinite(Date.parse(r.received_at))||typeof r.occurred_at!=='string'||!Number.isFinite(Date.parse(r.occurred_at))||!['ru','en','de'].includes(String(r.language))||!['desktop','mobile','native_ios','native_android'].includes(String(r.device_class))||typeof r.release!=='string'||!/^[\w.-]{1,64}$/.test(r.release)){ignored++;continue;}
        if(eventDefinitions[r.event as EventName].authority==='server'&&r.outcome==='succeeded'&&r.source!=='server'){ignored++;continue;}
        if(seen.has(r.event_id)){duplicates++;continue;}seen.add(r.event_id);
        rows.push({event_id:r.event_id,journey_id:r.journey_id,sequence:Number(r.sequence),event:r.event as EventName,outcome:r.outcome as Outcome,source:r.source as Row['source'],...(typeof r.action_id==='string'&&uuid.test(r.action_id)?{action_id:r.action_id}:{}),...(typeof r.reason==='string'&&reasons.includes(r.reason as Reason)?{reason:r.reason}:{}),received_at:r.received_at,occurred_at:r.occurred_at,language:r.language as string,device_class:r.device_class as string,release:r.release});
    }
    const journeys=new Map<string,Row[]>(),eventCounts=new Map<string,number>(),confirmations=new Map<string,Set<string>>(),cohorts=new Map<string,Set<string>>(),last=new Map<string,number>(),transitions=new Map<string,Set<string>>(),timings=new Map<string,number[]>(),stepJourneys=new Map<string,Set<string>>();
    for(const row of rows){
        const list=journeys.get(row.journey_id)??[];list.push(row);journeys.set(row.journey_id,list);
        const countKey=JSON.stringify([row.event,row.outcome,row.source,row.reason??null]);eventCounts.set(countKey,(eventCounts.get(countKey)??0)+1);
        const stepKey=JSON.stringify([row.event,row.outcome,row.source]),step=stepJourneys.get(stepKey)??new Set();step.add(row.journey_id);stepJourneys.set(stepKey,step);
        const cohortKey=JSON.stringify([row.release,row.language,row.device_class]);const cohort=cohorts.get(cohortKey)??new Set();cohort.add(row.journey_id);cohorts.set(cohortKey,cohort);
        if(row.source==='server'&&row.outcome==='succeeded'&&eventDefinitions[row.event].authority==='server'){
            const set=confirmations.get(row.event)??new Set();set.add(row.journey_id+':'+(row.action_id??row.event_id));confirmations.set(row.event,set);
        }
    }
    let unreliableIntervals=0;
    const serverLast=new Map<string,number>();
    for(const journey of journeys.values()){
        // Client sequence reserves result slots at request start. It is not a
        // completion clock: keep authoritative results in their own lane.
        const server=journey.filter(row=>row.source==='server').sort((a,b)=>Date.parse(a.occurred_at)-Date.parse(b.occurred_at)||a.event_id.localeCompare(b.event_id));
        const latest=server.at(-1);if(latest){const key=JSON.stringify([latest.event,latest.outcome]);serverLast.set(key,(serverLast.get(key)??0)+1);}
        const list=journey.filter(row=>row.source==='client');if(!list.length)continue;
        list.sort((a,b)=>a.sequence-b.sequence||a.event_id.localeCompare(b.event_id));const final=list.at(-1)!,content=[...list].reverse().find(row=>row.event!=='navigation_back')??final;
        const key=JSON.stringify([content.event,final.event==='navigation_back'?'explicit_back':final.outcome]);last.set(key,(last.get(key)??0)+1);
        for(let i=1;i<list.length;i++){
            const before=list[i-1],after=list[i],key=JSON.stringify([before.event,before.outcome,before.source,after.event,after.outcome,after.source]);
            const sessions=transitions.get(key)??new Set();sessions.add(after.journey_id);transitions.set(key,sessions);
            const gap=Date.parse(after.received_at)-Date.parse(before.received_at);
            if(gap>=0&&gap<=30*60000){const values=timings.get(key)??[];values.push(gap);timings.set(key,values);}else unreliableIntervals++;
        }
    }
    return {report_schema:2,coverage:{accepted_events:rows.length,ignored_records:ignored,duplicate_events:duplicates,journeys:journeys.size,truncated:Boolean(data.truncated),unreliable_received_time_intervals:unreliableIntervals},
        events:[...eventCounts].map(([key,count])=>{const [event,outcome,source,reason]=JSON.parse(key);return {event,outcome,source,reason,count};}),
        confirmed_actions:[...confirmations].map(([event,actions])=>({event,count:actions.size})),
        cohorts:[...cohorts].map(([key,values])=>{const [release,language,device_class]=JSON.parse(key);return {release,language,device_class,journeys:values.size};}),
        last_observed_server_results:[...serverLast].map(([key,journeys])=>{const [event,outcome]=JSON.parse(key);return {event,outcome,journeys};}),
        last_observed_candidates:[...last].map(([key,journeys])=>{const [event,last_outcome]=JSON.parse(key);return {event,last_outcome,journeys};}),
        observed_transitions:[...transitions].map(([key,values])=>{const [from,from_outcome,from_source,to,to_outcome,to_source]=JSON.parse(key),samples=(timings.get(key)??[]).sort((a,b)=>a-b),denominator=stepJourneys.get(JSON.stringify([from,from_outcome,from_source]))!.size;return {from,from_outcome,from_source,to,to_outcome,to_source,journeys:values.size,from_journeys:denominator,observed_transition_rate:Math.round(values.size/denominator*10000)/10000,p50_received_gap_ms:samples.length?samples[Math.floor((samples.length-1)*.5)]:null};}),
        interpretation:[
            'Journeys are temporary opted-in sessions, not unique people. This is a selected sample, not all traffic.',
            'Last observed candidates and observed transitions describe the client lane only; server outcomes are reported separately. Reserved sequence slots do not establish completion order.',
            'Last observed candidates are not proven abandonment or causes. Later/offline/blocked events may be absent.',
            'Observed transition rates use opted-in journeys with the source step as denominator; outgoing rates are non-exclusive, not a causal conversion estimate.',
            'Only server-confirmed successes are business outcomes. A later network failure does not undo a confirmed success.',
            'Actions are deduplicated per journey/action/event, not a count of unique business records across sessions.',
            'Received-time gaps are approximate: batching, clock differences and background recording affect arrival order.',
            'A full web OAuth redirect loses the in-memory journey; its later outcome may be unobserved. Identity changes split journeys.',
            'This report assumes a trusted administrator export; it does not cryptographically verify edited input files.',
        ],
    };
}
