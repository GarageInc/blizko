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
