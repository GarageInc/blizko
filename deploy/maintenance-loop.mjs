const origin=process.env.MAINTENANCE_ORIGIN||'http://app:3000';
if(!process.env.MAINTENANCE_TOKEN)throw new Error('MAINTENANCE_TOKEN is required');
for(;;){
 try{const response=await fetch(`${origin}/api/maintenance`,{method:'POST',headers:{Authorization:`Bearer ${process.env.MAINTENANCE_TOKEN}`},signal:AbortSignal.timeout(55000)});console.log(JSON.stringify({operation:'maintenance.schedule',status:response.status}));}
 catch{console.error(JSON.stringify({operation:'maintenance.schedule',code:'REQUEST_FAILED'}));}
 await new Promise(resolve=>setTimeout(resolve,60000));
}
