import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
const root=resolve(process.env.BLIZKO_DATA_DIR||'/var/lib/blizko');
mkdirSync(root,{recursive:true,mode:0o700});
const db=new DatabaseSync(join(root,'app.sqlite'));
try{
 db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS _blizko_migrations(name TEXT PRIMARY KEY,checksum TEXT NOT NULL,applied_at TEXT NOT NULL)');
 const directory=resolve(process.env.BLIZKO_MIGRATIONS_DIR||'drizzle');
 const files=readdirSync(directory).filter(name=>/^\d+_.*\.sql$/.test(name)).sort();
 if(!files.length)throw new Error('No migration files found');
 for(const name of files){
  const sql=readFileSync(join(directory,name),'utf8'),checksum=createHash('sha256').update(sql).digest('hex');
  db.exec('BEGIN IMMEDIATE');
  try{
   const previous=db.prepare('SELECT checksum FROM _blizko_migrations WHERE name=?').get(name);
   if(previous){if(previous.checksum!==checksum)throw new Error(`Applied migration checksum changed: ${name}`);}
   else{db.exec(sql);db.prepare('INSERT INTO _blizko_migrations(name,checksum,applied_at) VALUES(?,?,?)').run(name,checksum,new Date().toISOString());console.log(JSON.stringify({operation:'migration',file:name,status:'applied'}));}
   db.exec('COMMIT');
  }catch(error){db.exec('ROLLBACK');throw error;}
 }
 const integrity=db.prepare('PRAGMA quick_check').get();
 if(integrity.quick_check!=='ok')throw new Error('Database integrity check failed');
}finally{db.close();}
