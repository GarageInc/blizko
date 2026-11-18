// Uses only uniquely named disposable containers/volumes. Never reads deploy/.env.
import { spawnSync } from 'node:child_process';
import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
const image=process.argv[2]||'blizko:qa',id=`blizko-qa-${randomUUID()}`;
const original=`${id}-source`,restored=`${id}-restored`,containers=[];
const directory=mkdtempSync(join(tmpdir(),'blizko-container-')),archive=join(directory,'backup.tar.gz');
const origin='https://blizko-qa.invalid',token=randomBytes(32).toString('hex');
function docker(args,options={}) {
    const result=spawnSync('docker',args,{encoding:'utf8',maxBuffer:16*1024*1024,...options});
    if(result.status!==0)throw new Error(`Docker ${args[0]} failed: ${String(result.stderr).slice(0,1600)}`);
    return result.stdout;
}
async function start(volume,suffix) {
    const name=`${id}-${suffix}`;containers.push(name);
    docker(['run','-d','--name',name,'--read-only','--cap-drop=ALL','--security-opt=no-new-privileges','--tmpfs','/tmp:uid=1000,gid=1000,mode=1770','--tmpfs','/app/.next/cache:uid=1000,gid=1000,mode=0700','-v',`${volume}:/var/lib/blizko`,'-p','127.0.0.1::3000','-e',`APP_ORIGIN=${origin}`,'-e',`MAINTENANCE_TOKEN=${token}`,'-e','SITES_AUTH_ENABLED=true',image]);
    const port=docker(['port',name,'3000/tcp']).trim().split(':').at(-1),base=`http://127.0.0.1:${port}`;
    for(let attempt=0;attempt<80;attempt++){
        try {const r=await fetch(`${base}/api/me`,{signal:AbortSignal.timeout(1500)});if(r.ok)return {name,base};}catch{}
        await new Promise(resolve=>setTimeout(resolve,250));
    }
    throw new Error('Disposable container did not become ready');
}
async function checks(base) {
    const me=await fetch(`${base}/api/me`,{headers:{'oai-authenticated-user-id':'forged-qa','oai-authenticated-user-email':'forged@example.invalid'}});
    assert.equal(me.status,200);assert.equal((await me.json()).user,null);
    const sitemap=await fetch(`${base}/sitemap.xml`);assert.equal(sitemap.status,200);assert.match(await sitemap.text(),/<sitemapindex/);
    const pages=await fetch(`${base}/sitemaps/pages.xml`);assert.equal(pages.status,200);assert.match(await pages.text(),/<urlset/);
    assert.equal((await fetch(`${base}/api/maintenance`,{method:'POST'})).status,404);
    const demo=await fetch(`${base}/api/auth/demo`,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({role:'customer'})});
    assert.ok([404,503].includes(demo.status));if(demo.status===503)assert.equal((await demo.json()).error.code,'LEGAL_SETUP_REQUIRED');
    const blocked=await fetch(`${base}/api/email/subscriptions`,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:'{}'});assert.equal(blocked.status,503);
    const subscription=await fetch(`${base}/api/email/subscriptions/config`);assert.equal(subscription.status,200);assert.equal((await subscription.json()).ready,false);
    console.log('HTTP checks: anonymous forged identity, sitemap, maintenance 404, demo unavailable, collection blocked');
}
try {
    docker(['volume','create',original]);docker(['volume','create',restored]);
    docker(['run','--rm','--entrypoint','node',image,'-e',"const fs=require('node:fs'); for(const p of ['/app/.env','/app/.env.local','/app/deploy/.env','/app/.dev.vars','/app/.git'])if(fs.existsSync(p))throw Error('Unexpected build artifact');console.log('Known local env files and git directory absent from runtime');"]);
    const source=await start(original,'app');await checks(source.base);
    docker(['exec',source.name,'node','-e',"const fs=require('node:fs'),assert=require('node:assert/strict');assert.equal(process.getuid(),1000);assert.throws(()=>fs.writeFileSync('/app/qa-readonly','probe'),e=>['EROFS','EACCES'].includes(e.code));console.log('Runtime UID 1000; application root rejects writes');"]);
    docker(['stop',source.name]);
    docker(['run','--rm','-v',`${original}:/var/lib/blizko`,'--entrypoint','node',image,'-e',"const fs=require('node:fs'),{DatabaseSync}=require('node:sqlite');const d=new DatabaseSync('/var/lib/blizko/app.sqlite');d.exec(\"CREATE TABLE _qa_restore_probe(value TEXT);INSERT INTO _qa_restore_probe VALUES('disposable-backup-check')\");d.close();fs.writeFileSync('/var/lib/blizko/qa-sentinel','disposable-file-check');"]);
    const backup=docker(['run','--rm','--read-only','-v',`${original}:/backup:ro`,'--entrypoint','tar',image,'-C','/backup','-czf','-','.'],{encoding:null});writeFileSync(archive,backup);
    docker(['run','--rm','-i','--user','0:0','-v',`${restored}:/restore`,'--entrypoint','sh',image,'-c','tar -xzf - -C /restore && chown -R 1000:1000 /restore'],{input:readFileSync(archive)});
    docker(['run','--rm','-v',`${restored}:/var/lib/blizko`,'--entrypoint','node',image,'-e',"const assert=require('node:assert/strict'),fs=require('node:fs'),{DatabaseSync}=require('node:sqlite');const d=new DatabaseSync('/var/lib/blizko/app.sqlite');assert.equal(d.prepare('PRAGMA quick_check').get().quick_check,'ok');assert.deepEqual(d.prepare('PRAGMA foreign_key_check').all(),[]);assert.equal(d.prepare('SELECT value FROM _qa_restore_probe').get().value,'disposable-backup-check');assert.ok(d.prepare('SELECT count(*) AS n FROM _blizko_migrations').get().n>0);d.close();assert.equal(fs.readFileSync('/var/lib/blizko/qa-sentinel','utf8'),'disposable-file-check');console.log('Restore checks: SQLite quick_check ok, foreign_key_check empty, row/file/migrations preserved');"]);
    console.log('Restore: quick_check ok; foreign_key_check empty; SQLite row, file and migration history preserved');
    const second=await start(restored,'restore-app');await checks(second.base);
    console.log(`PASS image=${image} backup_sha256=${createHash('sha256').update(backup).digest('hex')}`);
} finally {
    for(const args of [...containers.map(name=>['rm','-f',name]),...[original,restored].map(volume=>['volume','rm',volume])]) {
        const result=spawnSync('docker',args,{stdio:'ignore'});
        if(result.status!==0){console.error(`Cleanup failed for disposable resource ${args.at(-1)}`);process.exitCode=1;}
    }
    rmSync(directory,{recursive:true,force:true});
}
