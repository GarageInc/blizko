"use client";
import {useEffect,useState} from 'react';
import {api} from '../lib/client/api';
import {dictionaries,type Lang} from '../lib/client/i18n';
import {experienceWords} from '../lib/client/experience-text';
export default function TaskPreparation({lang,draft,onChange,onSignIn,signInAvailable,onCopied}:{lang:Lang;draft:Record<string,string>;onChange:(draft:Record<string,string>)=>void;onSignIn:()=>void;signInAvailable:boolean;onCopied?:()=>void}){
    const t=dictionaries[lang],w=experienceWords[lang];
    const [ready,setReady]=useState<boolean|null>(null),[status,setStatus]=useState('');
    useEffect(()=>{let live=true;void api<{ready:boolean}>('/legal/config').then(config=>{if(live)setReady(config.ready);}).catch(()=>{if(live)setReady(false);});return()=>{live=false;};},[]);
    const text=[draft.title,draft.description,draft.preferredTime?`${w.time}: ${draft.preferredTime}`:''].filter(Boolean).join('\n\n');
    return <div className="task-preparation">
        <h2>{w.prepareTitle}</h2><p className="muted">{w.prepareNote}</p>
        <label>{t.taskTitle}<input name="title" maxLength={160} autoComplete="off" value={draft.title||''} onChange={event=>{setStatus('');onChange({...draft,title:event.target.value});}}/></label>
        <label>{t.taskDescription}<textarea name="description" maxLength={4000} value={draft.description||''} onChange={event=>{setStatus('');onChange({...draft,description:event.target.value});}}/></label>
        <label>{w.time}<input name="preferredTime" maxLength={120} value={draft.preferredTime||''} onChange={event=>{setStatus('');onChange({...draft,preferredTime:event.target.value});}}/></label>
        <label>{w.prepared}<textarea className="prepared-text" readOnly value={text}/></label>
        <button type="button" className="primary-button full" disabled={!text.trim()} onClick={()=>{if(!navigator.clipboard?.writeText){setStatus(w.copyFailed);return;}void navigator.clipboard.writeText(text).then(()=>{setStatus(w.copied);onCopied?.();}).catch(()=>setStatus(w.copyFailed));}}>{w.copy}</button>
        <p role="status" aria-live="polite">{status}</p>
        {ready===null?<p role="status">{t.loading}</p>:ready&&signInAvailable?<><p className="small muted">{w.continueNote}</p><button type="button" className="outline-button full" onClick={onSignIn}>{w.continue}</button></>:<p className="notice">{w.launch}</p>}
    </div>;
}
