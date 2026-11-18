import {test} from 'node:test';
import assert from 'node:assert/strict';
import {analyzeFunnel} from '../lib/analytics/analyze.ts';
test('analysis deduplicates exports and authoritative actions without treating sessions as people',()=>{
 const journey=crypto.randomUUID(),action=crypto.randomUUID(),now=new Date().toISOString();
 const row={schema_version:1,event_id:crypto.randomUUID(),journey_id:journey,sequence:2,event:'task_publication',outcome:'succeeded',source:'server',action_id:action,received_at:now,occurred_at:now,language:'en',device_class:'desktop',release:'pilot-v1'};
 const report=analyzeFunnel({truncated:true,events:[row,row,{...row,event_id:crypto.randomUUID(),sequence:3},{...row,event_id:crypto.randomUUID(),sequence:4,source:'client'}]});
 assert.equal(report.coverage.journeys,1);assert.equal(report.coverage.duplicate_events,1);assert.equal(report.coverage.ignored_records,1);assert.equal(report.coverage.truncated,true);assert.deepEqual(report.confirmed_actions,[{event:'task_publication',count:1}]);assert.doesNotMatch(JSON.stringify(report),new RegExp(journey+'|'+action));
});
test('unknown/private input fields never enter the aggregate report; a missing next event is only a candidate',()=>{
 const now=new Date().toISOString(),row={schema_version:1,event_id:crypto.randomUUID(),journey_id:crypto.randomUUID(),sequence:1,event:'profile_viewed',outcome:'succeeded',source:'client',received_at:now,occurred_at:now,language:'ru',device_class:'mobile',release:'pilot-v1',description:'PRIVATE MESSAGE',email:'PRIVATE EMAIL'};
 const result=analyzeFunnel({events:[row,{...row,event_id:crypto.randomUUID(),event:'PRIVATE QUERY'}]});assert.equal(result.coverage.ignored_records,1);assert.doesNotMatch(JSON.stringify(result),/PRIVATE/);assert.equal(result.last_observed_candidates[0].event,'profile_viewed');assert.ok(result.interpretation.some(text=>text.includes('not proven abandonment')));
});
test('pending server results never reorder client navigation or fabricate success-to-back transitions',()=>{
 const journey=crypto.randomUUID(),action=crypto.randomUUID(),base={schema_version:1,journey_id:journey,language:'en',device_class:'desktop',release:'pilot-v1'};
 const row=(sequence:number,event:string,outcome:string,source:string,time:number)=>({...base,sequence,event,outcome,source,event_id:crypto.randomUUID(),action_id:action,received_at:new Date(time).toISOString(),occurred_at:new Date(time).toISOString()});
 // The result reserves slot2 before the user goes back at slot3. It completes last.
 const report=analyzeFunnel({events:[row(1,'task_publication','started','client',1000),row(3,'navigation_back','succeeded','client',1100),row(2,'task_publication','succeeded','server',1300)]});
 assert.equal(report.report_schema,2);
 assert.deepEqual(report.last_observed_candidates,[{event:'task_publication',last_outcome:'explicit_back',journeys:1}]);
 assert.deepEqual(report.last_observed_server_results,[{event:'task_publication',outcome:'succeeded',journeys:1}]);
 assert.deepEqual(report.confirmed_actions,[{event:'task_publication',count:1}]);
 assert.equal(report.observed_transitions.length,1);assert.equal(report.observed_transitions[0].from_outcome,'started');assert.equal(report.observed_transitions[0].to,'navigation_back');assert.equal(report.observed_transitions[0].p50_received_gap_ms,100);
});
test('server-only journeys report latest server completion without inventing a client exit',()=>{
 const journey=crypto.randomUUID(),row={schema_version:1,journey_id:journey,event:'task_publication',source:'server',outcome:'succeeded',language:'en',device_class:'desktop',release:'pilot-v1'};
 const report=analyzeFunnel({events:[{...row,event_id:crypto.randomUUID(),sequence:8,occurred_at:new Date(1000).toISOString(),received_at:new Date(3000).toISOString()},{...row,event:'completion',event_id:crypto.randomUUID(),sequence:2,occurred_at:new Date(2000).toISOString(),received_at:new Date(2000).toISOString()}]});
 assert.deepEqual(report.last_observed_candidates,[]);assert.deepEqual(report.observed_transitions,[]);assert.deepEqual(report.last_observed_server_results,[{event:'completion',outcome:'succeeded',journeys:1}]);
});
