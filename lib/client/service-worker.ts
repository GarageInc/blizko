let registration:Promise<ServiceWorkerRegistration>|null=null;
export function registerServiceWorker(){
    if(!('serviceWorker'in navigator))return Promise.reject(new Error('SW_UNSUPPORTED'));
    if(!registration)registration=navigator.serviceWorker.register('/sw.js').catch(error=>{registration=null;throw error;});
    return registration;
}
export async function pushRegistration(timeoutMs=8000){
    let timer:ReturnType<typeof setTimeout>|undefined;
    try{return await Promise.race([
        (async()=>{const registered=await registerServiceWorker();if(registered.active)return registered;return navigator.serviceWorker.ready;})(),
        new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(new Error('SW_TIMEOUT')),timeoutMs);})
    ]);}catch(error){registration=null;throw error;}finally{if(timer)clearTimeout(timer);}
}
