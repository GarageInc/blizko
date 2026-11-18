"use client";
import {useEffect,useState,useSyncExternalStore} from 'react';
import {analyticsWords} from '../lib/client/analytics-preferences';
import {webAnalytics,webContext,webPreferences} from '../lib/client/analytics';
import type {AnalyticsConfig} from '../lib/analytics/contract';
import type {Lang} from '../lib/client/i18n';
import Modal from './Modal';

export default function AnalyticsSettings({lang,close,closeLabel}:{lang:Lang;close:()=>void;closeLabel:string}) {
    const w=analyticsWords[lang];
    const active=useSyncExternalStore(webAnalytics.subscribe,webAnalytics.isActive,()=>false);
    const [config,setConfig]=useState<AnalyticsConfig|null|undefined>();
    const [checked,setChecked]=useState(false),[busy,setBusy]=useState(false),[failed,setFailed]=useState(false);
    const [attempt,setAttempt]=useState(0);
    useEffect(()=>{
        let live=true;
        void webPreferences.config(lang).then(config=>{if(live)setConfig(config);}).catch(()=>{if(live)setFailed(true);});
        return ()=>{live=false;};
    },[lang,attempt]);
    const cleanup=webPreferences.cleanupFailed();
    async function apply() {
        setBusy(true);setFailed(false);
        try {
            if(active||cleanup) await webPreferences.stop();
            else if(checked && config && !webPreferences.blocked()) await webAnalytics.enable(config,webContext(lang));
            setChecked(false);
        } catch { setFailed(true); } finally { setBusy(false); }
    }
    return <Modal title={w.settings} closeLabel={closeLabel} onClose={close}>
        <h2>{w.settings}</h2>
        {active?<p>{w.active}</p>:cleanup?<p role="alert">{w.cleanup}</p>:config?
            <label className="check-label"><input type="checkbox" checked={checked} disabled={busy} onChange={e=>setChecked(e.target.checked)}/>{config.consent_text}</label>
            :<p role="status">{config===null?w.unavailable:failed?w.failed:'…'}</p>}
        {(active||cleanup||config)&&<button className="outline-button" disabled={busy||(!active&&!cleanup&&!checked)} onClick={()=>void apply()}>{active?w.disable:cleanup?w.retry:w.enable}</button>}
        {failed&&!cleanup&&(config||active)&&<p role="alert">{w.failed}</p>}
        {failed&&config===undefined&&!active&&!cleanup&&<button onClick={()=>{setFailed(false);setAttempt(i=>i+1);}}>{w.retry}</button>}
        {!active&&!cleanup&&webPreferences.hasSession()&&<button className="outline-button" disabled={busy} onClick={async()=>{setBusy(true);try{await webPreferences.stop();}catch{setFailed(true);}finally{setBusy(false);}}}>{w.disable}</button>}
    </Modal>;
}
