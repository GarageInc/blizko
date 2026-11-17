import assert from 'node:assert/strict';
import {cpus,platform,arch} from 'node:os';
import {fixture} from '../tests/server-fixture.ts';

// Disposable, deterministic data only. Exercises the production API/SQL, not a copied query.
const sizes=(process.env.BENCH_SIZES||'1000,10000').split(',').map(Number);
const samples=Number(process.env.BENCH_SAMPLES||30);
if(sizes.some(n=>!Number.isInteger(n)||n<100||n>100000)||!Number.isInteger(samples)||samples<5||samples>200)throw new Error('Invalid benchmark bounds');
console.log(JSON.stringify({runtime:process.version,platform:platform(),arch:arch(),cpu:cpus()[0]?.model,storage:'in-memory SQLite; single process; warm reads; no network',samples}));
for(const size of sizes){
    const f=fixture();
    try{
        const user=f.sqlite.prepare("INSERT INTO users(id,name,role,created_at) VALUES(?,?,'pro',?)");
        const profile=f.sqlite.prepare("INSERT INTO profiles(id,category,bio,price_from,lat,lng,area,available,availability_updated_at) VALUES(?,?,?,?,?,?,?,?,?)");
        const now=new Date().toISOString();
        const task=f.sqlite.prepare("INSERT INTO tasks(id,customer_id,pro_id,title,description,category,lat,lng,area,status,created_at,completed_at) VALUES(?,'bench-customer',?,'Benchmark work','Benchmark work description','plumbing',55.75,37.61,'Benchmark area','completed',?,?)");
        const review=f.sqlite.prepare("INSERT INTO reviews(id,task_id,author_id,pro_id,rating,comment,created_at) VALUES(?,?,'bench-customer',?,?,'Benchmark review',?)");
        f.sqlite.exec('BEGIN');
        user.run('bench-customer','Benchmark customer',now);
        for(let i=0;i<size;i++){
            const id=`bench-${String(i).padStart(8,'0')}`;
            user.run(id,'Benchmark professional',now);
            // Dense city plus distant candidates; no real people or addresses.
            profile.run(id,['plumbing','electrical','handyman'][i%3],'Benchmark profile',500,55.5+(i%100)*.005,37.3+(Math.floor(i/100)%100)*.007,'Benchmark area',1,now);
            for(let j=0;j<i%6;j++){
                const work=`${id}-work-${j}`;
                task.run(work,id,now,now);review.run(work,work,id,3+(i+j)%3,now);
            }
        }
        f.sqlite.exec('COMMIT; ANALYZE');
        for(const [scenario,path] of Object.entries({
            national:'profiles?limit=40',
            viewport:'profiles?limit=40&west=37.4&south=55.6&east=37.8&north=55.9',
            nearby:'profiles?limit=40&category=plumbing&lat=55.75&lng=37.61&radiusKm=10&sort=distance',
        })){
            const first=await f.request(path);assert.equal(first.status,200);
            const page=await first.json() as {profiles:{id:string;name:string}[];nextCursor:string|null};
            assert.ok(page.profiles.length<=40);assert.ok(page.profiles.every(p=>p.name===''));
            const secondPath=page.nextCursor?`${path}&cursor=${encodeURIComponent(page.nextCursor)}`:path;
            for(const [position,query] of [['first',path],['next',secondPath]]){
                const timings:number[]=[];
                for(let i=0;i<samples+5;i++){
                    const start=performance.now(),response=await f.request(query);
                    assert.equal(response.status,200);await response.arrayBuffer();
                    if(i>=5)timings.push(performance.now()-start);
                }
                timings.sort((a,b)=>a-b);
                const percentile=(p:number)=>Number(timings[Math.ceil(timings.length*p)-1].toFixed(2));
                console.log(JSON.stringify({profiles:size,scenario,page:position,p50Ms:percentile(.5),p95Ms:percentile(.95),maxMs:percentile(1)}));
            }
        }
    }finally{f.sqlite.close();}
}
