"use client";
import {useEffect,useRef,useState} from 'react';
import {api,ApiError} from './api';

// Drafts belong to the authenticated browser device. No private browser storage.
export function useServerDraft(context:string,value:Record<string,unknown>|null,restore:(value:Record<string,unknown>)=>void,preferMemory=false){
    const [status,setStatus]=useState<'loading'|'saved'|'saving'|'error'|'conflict'>('loading');
    const [attempt,setAttempt]=useState(0);
    const current=useRef(value);current.current=value;
    const restoreRef=useRef(restore);restoreRef.current=restore;
    const controller=useRef<{flush:()=>void}|null>(null);
    useEffect(()=>{
        let active=true,ready=false,busy=false,blocked=false,revision=0,last='',timer:ReturnType<typeof setTimeout>|undefined;
        const path=`/drafts/${encodeURIComponent(context)}`;
        async function flush(){
            if(!ready||busy||blocked)return;
            const payload=JSON.stringify(current.current);
            if(payload===last)return;
            busy=true;let succeeded=false;if(active)setStatus('saving');
            try{
                const result=await api<{revision:number}>(path,{method:'POST',body:JSON.stringify({draft:JSON.parse(payload),expectedRevision:revision}),keepalive:true});
                revision=result.revision;last=payload;succeeded=true;if(active)setStatus('saved');
            }catch(error){blocked=error instanceof ApiError&&error.code==='DRAFT_CHANGED';if(active)setStatus(blocked?'conflict':'error');}
            finally{busy=false;if(succeeded&&!blocked&&JSON.stringify(current.current)!==last){if(active)timer=setTimeout(()=>void flush(),600);else void flush();}}
        }
        controller.current={flush:()=>{clearTimeout(timer);timer=setTimeout(()=>void flush(),600);}};
        setStatus('loading');
        void api<{draft:Record<string,unknown>|null;revision:number}>(path).then(result=>{
            if(!active)return;revision=result.revision;last=JSON.stringify(result.draft);
            if(result.draft&&!preferMemory&&!(attempt>0&&current.current)){current.current=result.draft;restoreRef.current(result.draft);}
            ready=true;setStatus('saved');controller.current?.flush();
        }).catch(()=>{if(active)setStatus('error');});
        const background=()=>{if(document.visibilityState==='hidden'){clearTimeout(timer);void flush();}};
        document.addEventListener('visibilitychange',background);
        return()=>{active=false;clearTimeout(timer);controller.current=null;document.removeEventListener('visibilitychange',background);void flush();};
    },[context,attempt,preferMemory]);
    const serialized=JSON.stringify(value);
    useEffect(()=>{controller.current?.flush();},[serialized]);
    return {status,retry:()=>setAttempt(n=>n+1)};
}
