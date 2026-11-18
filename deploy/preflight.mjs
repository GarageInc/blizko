// Run with node --env-file=deploy/.env deploy/preflight.mjs [--url=https://host].
// Reports names/status only: never emits environment values or response bodies.
import {legalReadiness} from '../lib/server/legal.ts';
const results=[];
const check=(name,ok)=>results.push({check:name,status:ok?'pass':'missing-or-invalid'});
let origin=null;
try{const url=new URL(process.env.APP_ORIGIN);if(url.protocol==='https:'&&!url.username&&!url.password&&url.pathname==='/'&&!url.search&&!url.hash)origin=url.origin;}catch{}
check('APP_ORIGIN',Boolean(origin));
check('APP_DOMAIN',Boolean(origin&&process.env.APP_DOMAIN===new URL(origin).hostname));
check('MAINTENANCE_TOKEN',Boolean(process.env.MAINTENANCE_TOKEN?.length>=32));
check('LEGAL_READY/operator/region/policy',legalReadiness(process.env).ready);
check('Google admin OAuth configuration',Boolean(process.env.GOOGLE_CLIENT_ID&&process.env.GOOGLE_CLIENT_SECRET&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(process.env.ADMIN_GOOGLE_EMAIL||'')));
check('Sites identity disabled on VPS',process.env.SITES_AUTH_ENABLED!=='true');
const target=process.argv.find(arg=>arg.startsWith('--url='))?.slice(6);
if(target){
    const url=new URL(target);
    if(url.origin!==origin||url.href!==`${url.origin}/`)throw new Error('Probe URL must equal APP_ORIGIN');
    for(const path of ['/api/me','/api/legal/config','/sitemap.xml']){
        try{
            const response=await fetch(new URL(path,url),{redirect:'error',signal:AbortSignal.timeout(10000),headers:{'oai-authenticated-user-id':'preflight-forged','oai-authenticated-user-email':'forged@example.invalid'}});
            let valid=response.ok;
            if(path==='/api/me')valid=valid&&(await response.json()).user===null;
            if(path==='/api/legal/config')valid=valid&&(await response.json()).ready===true;
            check(`HTTPS ${path}${path==='/api/me'?' forged identity rejected':''}`,valid);
        }catch{check(`HTTPS ${path}`,false);}
    }
}
for(const result of results)console.log(JSON.stringify(result));
console.log(JSON.stringify({manualChecks:['DNS/TLS and provider callbacks','RU location/contracts and operator approval','physical devices and push delivery','encrypted off-host backup and restore','real professionals and completed orders'],status:'requires-owner-evidence'}));
process.exitCode=results.every(result=>result.status==='pass')?0:1;
