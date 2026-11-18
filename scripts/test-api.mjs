// Repeat the complete isolated suite and fail if a supported router contract
// never produces a successful response. This is route coverage, not a claim of
// exhaustive inputs/branches or real provider/device certification.
import {spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync,readdirSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {apiContracts} from '../tests/api-route-manifest.ts';
const repetitions=Number(process.argv[2]??3),reportPath=resolve(process.argv[3]??join(tmpdir(),'blizko-api-test-report.json'));
if(!Number.isInteger(repetitions)||repetitions<1||repetitions>3)throw new Error('Usage: node --experimental-strip-types scripts/test-api.mjs [1..3] [report.json]');
const root=resolve(import.meta.dirname,'..'),runs=[];
function run(args,cwd,env){const result=spawnSync(process.execPath,args,{cwd,env,stdio:'inherit'});if(result.status!==0)throw new Error('Test command failed: '+args.join(' '));}
for(let repetition=1;repetition<=repetitions;repetition++){
 const directory=mkdtempSync(join(tmpdir(),'blizko-api-cases-'));
 try{
  const env={...process.env,BLIZKO_API_COVERAGE_DIR:directory};
  const files=readdirSync(join(root,'tests')).filter(file=>file.endsWith('.test.ts')).sort().map(file=>'tests/'+file);
  run(['--experimental-strip-types','--test',...files],root,env);
  run(['--experimental-strip-types','--test','lib/runtime/storage.test.ts'],root,env);
  if(process.env.BLIZKO_API_NATIVE_TESTS==='true'){const native=readdirSync(join(root,'mobile/tests')).filter(file=>file.endsWith('.test.cjs')).sort().map(file=>'tests/'+file);run(['--test',...native],join(root,'mobile'),env);}
  if(process.env.BLIZKO_API_HTTP_SMOKE==='true')run(['--experimental-strip-types','scripts/smoke-analytics.mjs'],root,env);
  const rows=readdirSync(directory).filter(file=>file.endsWith('.jsonl')).flatMap(file=>readFileSync(join(directory,file),'utf8').trim().split('\n').filter(Boolean).map(line=>JSON.parse(line)));
  const routes=apiContracts.map(({method,path})=>{const found=rows.filter(row=>row.method===method&&row.path===path);return {method,path,requests:found.length,statuses:[...new Set(found.map(row=>row.status))].sort((a,b)=>a-b),success:found.some(row=>row.status>=200&&row.status<300)};});
  const missing=routes.filter(route=>!route.success).map(route=>route.method+' '+route.path);
  runs.push({repetition,native_checked:process.env.BLIZKO_API_NATIVE_TESTS==='true',production_http_checked:process.env.BLIZKO_API_HTTP_SMOKE==='true',contracts:routes.length,successful_contracts:routes.length-missing.length,requests:rows.length,routes,missing});
  writeFileSync(reportPath,JSON.stringify({schema_version:1,scope:'handleApi route/method success and observed statuses; negative, ownership, validation and races asserted in named tests; maintenance HTTP and OAuth callbacks are separate integration checks; inputs are not exhaustive',runs},null,2)+'\n',{mode:0o600});
  if(missing.length)throw new Error('Missing successful route cases: '+missing.join(', '));
  console.log(`API repetition ${repetition}/${repetitions}: ${routes.length}/${routes.length} route contracts succeeded; ${rows.length} API requests`);
 }finally{rmSync(directory,{recursive:true,force:true});}
}
console.log('PASS report='+reportPath);
