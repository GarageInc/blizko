"use client";
import {useEffect,useState} from 'react';
import {api} from '../lib/client/api';
import type {Lang} from '../lib/client/i18n';
type Config={ready:boolean;policyVersion:string;texts:{processing:string}|null};
type Receipt={purpose:string;version:string;revokedAt:string|null;expiresAt:string};
export default function ProcessingConsent({lang}:{lang:Lang}){
    const [value,setValue]=useState<{config:Config;accepted:boolean}|null>(null);
    const [failed,setFailed]=useState(false);
    useEffect(()=>{
        let active=true;
        void Promise.all([api<Config>('/legal/config'),api<{consents:Receipt[]}>('/legal/consents')]).then(([config,history])=>{
            if(active)setValue({config,accepted:history.consents.some(r=>r.purpose==='processing'&&r.version===config.policyVersion&&!r.revokedAt&&r.expiresAt>new Date().toISOString())});
        }).catch(()=>{if(active)setFailed(true);});
        return()=>{active=false;};
    },[]);
    const words={ru:{loading:'Проверяем настройки данных…',unavailable:'Сохранение станет доступно после настройки обработки данных оператором.',error:'Не удалось загрузить условия. Откройте форму заново.',accept:'Согласен на обработку данных для работы сервиса',details:'Условия обработки данных',accepted:'Согласие на обработку данных сохранено'},en:{loading:'Checking data settings…',unavailable:'Saving will be available once the operator configures data processing.',error:'Could not load the terms. Reopen this form.',accept:'I agree to data processing to provide the service',details:'Data processing terms',accepted:'Data processing consent saved'},de:{loading:'Dateneinstellungen werden geprüft…',unavailable:'Speichern wird verfügbar, sobald der Betreiber die Datenverarbeitung eingerichtet hat.',error:'Bedingungen konnten nicht geladen werden. Formular erneut öffnen.',accept:'Ich stimme der Datenverarbeitung für den Dienst zu',details:'Bedingungen der Datenverarbeitung',accepted:'Einwilligung zur Datenverarbeitung gespeichert'}}[lang];
    const ready=Boolean(value?.config.ready&&value.config.texts);
    return <div className="processing-consent">
        <input type="hidden" name="processingGate" value={ready?'ready':'unavailable'}/>
        {!ready?<p role="status" className="muted">{failed?words.error:value?words.unavailable:words.loading}</p>:<>
            <input type="hidden" name="processingVersion" value={value!.config.policyVersion}/>
            {value!.accepted?<p className="small muted">{words.accepted}</p>:<label className="checkbox"><input type="checkbox" name="processingConsent" value="true" required/>{words.accept}</label>}
            <details><summary>{words.details}</summary><p className="small">{value!.config.texts!.processing}</p></details>
        </>}
    </div>;
}
