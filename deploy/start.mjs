import { spawnSync } from 'node:child_process';
const origin=new URL(process.env.APP_ORIGIN||'');
if(origin.protocol!=='https:'||origin.username||origin.password||origin.pathname!=='/'||origin.search||origin.hash)throw new Error('Production APP_ORIGIN must be an HTTPS origin');
if(!process.env.MAINTENANCE_TOKEN||process.env.MAINTENANCE_TOKEN.length<32)throw new Error('Configure a random MAINTENANCE_TOKEN of at least 32 characters');
const migrated=spawnSync(process.execPath,['deploy/migrate.mjs'],{stdio:'inherit'});
if(migrated.status!==0)process.exit(migrated.status||1);
await import('../server.js');
