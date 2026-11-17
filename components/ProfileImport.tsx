"use client";
import {useEffect,useState} from 'react';
import {api} from '../lib/client/api';
interface Legal {policyVersion:string;texts:{processing:string;import:string}}
interface Fields {name:string;bio:string;city:string;yearsExperience:string}
interface ImportDraft {id:string;payload:{name:string;bio:string;city:string;yearsExperience:number|null}}
const emptyFields:Fields={name:'',bio:'',city:'',yearsExperience:''};
export default function ProfileImport({legal,onApplied,onDirty}:{legal:Legal;onApplied:()=>void;onDirty?:(dirty:boolean)=>void}){
    const [fields,setFields]=useState<Fields>(emptyFields),[source,setSource]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[draft,setDraft]=useState<{id:string;draft:Fields}|null>(null);
    const [imports,setImports]=useState<ImportDraft[]>([]),[loading,setLoading]=useState(true),[loadError,setLoadError]=useState(false),[attempt,setAttempt]=useState(0);
    useEffect(()=>{
        let active=true;
        void api<{imports:ImportDraft[]}>('/profile/imports').then(result=>{if(active){setImports(result.imports);setLoadError(false);}}).catch(()=>{if(active)setLoadError(true);}).finally(()=>{if(active)setLoading(false);});
        return()=>{active=false;};
    },[attempt]);
    function edit(next:Fields){setFields(next);setDraft(null);onDirty?.(true);}
    function resume(item:ImportDraft){
        const value={...item.payload,yearsExperience:item.payload.yearsExperience==null?'':String(item.payload.yearsExperience)};
        setFields(value);setDraft({id:item.id,draft:value});setSource('');setError('');onDirty?.(false);
    }
    async function remove(id:string){
        setBusy(true);setError('');
        try{await api(`/profile/imports/${id}`,{method:'DELETE'});setImports(previous=>previous.filter(item=>item.id!==id));if(draft?.id===id){setDraft(null);onDirty?.(true);}}
        catch{setError('Не удалось удалить черновик. Повторите попытку.');}
        finally{setBusy(false);}
    }
    return <details className="profile-import"><summary>Перенести моё описание</summary><p>Вставьте свой текст или загрузите собственный JSON-файл с полями name, bio, city, yearsExperience. Фотографии, чужие контакты, рейтинги и отзывы не переносятся. Автоматический обход сторонних каталогов не включён.</p>
        {loading&&<p role="status">Загружаем сохранённые черновики…</p>}
        {loadError&&<p role="alert">Не удалось загрузить черновики. <button type="button" disabled={busy} onClick={()=>{setLoading(true);setAttempt(n=>n+1);}}>Повторить</button></p>}
        {imports.length>0&&<section aria-label="Сохранённые черновики импорта"><h4>Сохранённые черновики</h4><ul>{imports.map(item=><li key={item.id}><span>{item.payload.name} · {item.payload.city}</span>{' '}<button type="button" className="text-button" disabled={busy} onClick={()=>resume(item)}>Продолжить</button>{' '}<button type="button" className="text-button" disabled={busy} onClick={()=>void remove(item.id)}>Удалить</button></li>)}</ul></section>}
        <fieldset disabled={busy} className="draft-fields">
        <input type="file" accept="application/json,.json" aria-label="Мой файл анкеты" onChange={async event=>{setError('');const file=event.target.files?.[0];if(!file)return;try{if(file.size>12000)throw new Error();const value=JSON.parse(await file.text());if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!['name','bio','city','yearsExperience'].includes(k)))throw new Error();edit({name:String(value.name||''),bio:String(value.bio||''),city:String(value.city||''),yearsExperience:value.yearsExperience==null?'':String(value.yearsExperience)});}catch{setError('Проверьте формат JSON: только четыре указанных поля, до 12 КБ.');}event.target.value='';}}/>
        <form onChange={()=>onDirty?.(true)} onSubmit={async event=>{
            event.preventDefault();setBusy(true);setError('');const form=new FormData(event.currentTarget);
            try{
                const result=await api<{id:string;draft:ImportDraft['payload']}>('/profile/imports',{method:'POST',body:JSON.stringify({sourceKind:'own-file',sourceUrl:source||undefined,rightsConfirmed:form.get('rights')==='on',processingConsent:form.get('processing')==='on',processingVersion:legal.policyVersion,importConsent:form.get('import')==='on',importVersion:legal.policyVersion,draft:{...fields,yearsExperience:fields.yearsExperience===''?null:Number(fields.yearsExperience)}})});
                const item={id:result.id,payload:result.draft};setImports(previous=>[item,...previous]);resume(item);
            }catch{setError('Черновик не создан. Проверьте поля и подтверждения. При достижении лимита удалите ненужные сохранённые черновики.');}finally{setBusy(false);}
        }}>
            <label>Моё публичное имя<input required minLength={2} maxLength={80} value={fields.name} onChange={event=>edit({...fields,name:event.target.value})}/></label>
            <label>Моё описание<textarea required minLength={10} maxLength={2000} value={fields.bio} onChange={event=>edit({...fields,bio:event.target.value})}/></label>
            <label>Город<input required minLength={2} maxLength={80} value={fields.city} onChange={event=>edit({...fields,city:event.target.value})}/></label>
            <label>Опыт, лет<input type="number" min={0} max={80} step={1} value={fields.yearsExperience} onChange={event=>edit({...fields,yearsExperience:event.target.value})}/></label>
            <label>Ссылка на мою исходную анкету, необязательно<input type="url" value={source} onChange={event=>{setSource(event.target.value);setDraft(null);onDirty?.(true);}} maxLength={500} placeholder="https://…"/></label>
            <label className="check-label"><input type="checkbox" name="rights" required/>Данные относятся ко мне, права на этот текст принадлежат мне.</label>
            <details><summary>Согласие на обработку</summary><p>{legal.texts.processing}</p></details><label className="check-label"><input type="checkbox" name="processing" required/>Отдельно соглашаюсь на обработку для подготовки анкеты.</label>
            <details><summary>Поручение на импорт</summary><p>{legal.texts.import}</p></details><label className="check-label"><input type="checkbox" name="import" required/>Прошу подготовить приватный черновик на этих условиях.</label>
            <button className="outline-button" disabled={busy}>Подготовить черновик</button>
        </form>
        {draft&&<div><h4>Проверьте черновик</h4><p><strong>{draft.draft.name}</strong> · {draft.draft.city}</p><p>{draft.draft.bio}</p><button className="primary-button" type="button" disabled={busy} onClick={async()=>{setBusy(true);setError('');try{await api(`/profile/imports/${draft.id}/apply`,{method:'POST',body:JSON.stringify({reviewed:true})});setDraft(null);onDirty?.(false);onApplied();}catch{setError('Не удалось применить. Если анкета опубликована, сначала снимите её с публикации.');}finally{setBusy(false);}}}>Я проверил — применить без публикации</button><button className="text-button" type="button" disabled={busy} onClick={()=>void remove(draft.id)}>Удалить черновик</button></div>}
        </fieldset>{error&&<p role="alert">{error}</p>}
    </details>;
}
