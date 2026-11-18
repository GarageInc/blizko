import {readFileSync,statSync} from 'node:fs';
import {analyzeFunnel} from '../lib/analytics/analyze.ts';
const files=process.argv.slice(2);
if(!files.length||files.length>20)throw new Error('Usage: node --experimental-strip-types scripts/analyze-funnel.ts export.json [export2.json]');
const combined:unknown[]=[];let truncated=false;
for(const path of files){
    if(statSync(path).size>32*1024*1024)throw new Error('EXPORT_TOO_LARGE');
    const data=JSON.parse(readFileSync(path,'utf8')) as {events?:unknown[];truncated?:boolean};if(!Array.isArray(data.events)||data.events.length+combined.length>100000)throw new Error('INVALID_EXPORT');
    combined.push(...data.events);truncated ||= data.truncated===true;
}
// Local deterministic reduction only. No model calls, uploads or network access.
console.log(JSON.stringify(analyzeFunnel({events:combined,truncated}),null,2));
