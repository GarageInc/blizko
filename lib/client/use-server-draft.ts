"use client";
import {useLayoutEffect,useEffect,useRef,useState} from 'react';
import {api,ApiError} from './api';

// Drafts belong to the authenticated browser device. No private browser storage.
export function useServerDraft(ownerId:string,context:string,value:Record<string,unknown>|null,restore:(value:Record<string,unknown>)=>void,preferMemory=false){
    const [status,setStatus]=useState<'loading'|'saved'|'saving'|'error'|'conflict'>('loading');
    const [attempt,setAttempt]=useState(0);
    const scope=useRef({ownerId,context});
    useLayoutEffect(()=>{scope.current={ownerId,context};},[ownerId,context]);
    const current=useRef(value);
    useLayoutEffect(()=>{current.current=value;},[value]);
    const restoreRef=useRef(restore);
    useLayoutEffect(()=>{restoreRef.current=restore;},[restore]);
    const controller=useRef<{flush:()=>void}|null>(null);
    useEffect(()=>{
        let active=true,ready=false,busy=false,blocked=false,revision=0,last='',timer:ReturnType<typeof setTimeout>|undefined;
        const path=`/drafts/${encodeURIComponent(context)}`;
        async function flush(){
            if(!ready||busy||blocked||scope.current.ownerId!==ownerId||scope.current.context!==context)return;
            const payload=JSON.stringify(current.current);
            if(payload===last)return;
            busy=true;let succeeded=false;if(active)setStatus('saving');
            try{
                const result=await api<{revision:number}>(path,{method:'POST',body:JSON.stringify({draft:JSON.parse(payload),expectedRevision:revision}),keepalive:true,headers:{'X-Draft-Owner':ownerId}});
                revision=result.revision;last=payload;succeeded=true;if(active)setStatus('saved');
            }catch(error){blocked=error instanceof ApiError&&['DRAFT_CHANGED','DRAFT_OWNER_CHANGED','AUTH_REQUIRED'].includes(error.code);if(active)setStatus(blocked?'conflict':'error');}
            finally{busy=false;if(succeeded&&!blocked&&JSON.stringify(current.current)!==last){if(active)timer=setTimeout(()=>void flush(),600);else void flush();}}
        }
        controller.current={flush:()=>{clearTimeout(timer);timer=setTimeout(()=>void flush(),600);}};
        // eslint-disable-next-line react-hooks/set-state-in-effect -- Reset status for the new remote draft owner/context before the asynchronous read; stale responses are ignored.
        setStatus('loading');
        void api<{draft:Record<string,unknown>|null;revision:number}>(path,{headers:{'X-Draft-Owner':ownerId}}).then(result=>{
            if(!active)return;revision=result.revision;last=JSON.stringify(result.draft);
            if(result.draft&&!preferMemory&&!(attempt>0&&current.current)){current.current=result.draft;restoreRef.current(result.draft);}
            ready=true;setStatus('saved');controller.current?.flush();
        }).catch(()=>{if(active)setStatus('error');});
        const background=()=>{if(document.visibilityState==='hidden'){clearTimeout(timer);void flush();}};
        document.addEventListener('visibilitychange',background);
        return()=>{active=false;clearTimeout(timer);controller.current=null;document.removeEventListener('visibilitychange',background);void flush();};
    },[ownerId,context,attempt,preferMemory]);
    const serialized=JSON.stringify(value);
    useEffect(()=>{controller.current?.flush();},[serialized]);
    return {status,retry:()=>setAttempt(n=>n+1)};
}
