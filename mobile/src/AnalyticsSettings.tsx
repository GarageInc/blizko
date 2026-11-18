import React,{useEffect,useState,useSyncExternalStore} from 'react';
import {View,Text,Switch} from 'react-native';
import {Button,s,type Lang} from './ui';
import {analyticsWords} from '../../lib/client/analytics-preferences';
import type {AnalyticsConfig} from '../../lib/analytics/contract';
import {nativeAnalytics,nativePreferences,nativeContext} from './analytics';

export default function AnalyticsSettings({lang}:{lang:Lang}) {
    const [open,setOpen]=useState(false);
    const [config,setConfig]=useState<AnalyticsConfig|null|undefined>(),[checked,setChecked]=useState(false);
    const [busy,setBusy]=useState(false),[failed,setFailed]=useState(false),[attempt,setAttempt]=useState(0);
    const active=useSyncExternalStore(nativeAnalytics.subscribe,nativeAnalytics.isActive);
    const w=analyticsWords[lang],cleanup=nativePreferences.cleanupFailed();
    useEffect(()=>{
        if(!open)return;
        let live=true;
        void nativePreferences.config(lang).then(config=>{if(live)setConfig(config);}).catch(()=>{if(live)setFailed(true);});
        return ()=>{live=false;};
    },[open,lang,attempt]);
    async function apply(){
        setBusy(true);setFailed(false);
        try {
            if(active||cleanup)await nativePreferences.stop();
            else if(checked&&config)await nativeAnalytics.enable(config,nativeContext(lang));
            setChecked(false);
        }catch{setFailed(true);}finally{setBusy(false);}
    }
    return <View style={s.card}><Button title={w.settings} onPress={()=>{setChecked(false);setOpen(!open);}}/>
        {open&&<>{active?<Text>{w.active}</Text>:cleanup?<Text>{w.cleanup}</Text>:config?<><Text>{config.consent_text}</Text><Switch accessibilityLabel={config.consent_text||w.settings} value={checked} onValueChange={setChecked} disabled={busy}/></>:<Text>{config===null?w.unavailable:failed?w.failed:'…'}</Text>}
        {(active||cleanup||config)&&<Button disabled={busy||(!active&&!cleanup&&!checked)} title={active?w.disable:cleanup?w.retry:w.enable} onPress={()=>void apply()}/>}
        {failed&&!cleanup&&(config||active)&&<Text>{w.failed}</Text>}
        {failed&&config===undefined&&!active&&!cleanup&&<Button title={w.retry} onPress={()=>{setFailed(false);setAttempt(i=>i+1);}}/>}</>}
        {open&&!active&&!cleanup&&nativePreferences.hasSession()&&<Button disabled={busy} title={w.disable} onPress={async()=>{setBusy(true);try{await nativePreferences.stop();}catch{setFailed(true);}finally{setBusy(false);}}}/>}
    </View>;
}
