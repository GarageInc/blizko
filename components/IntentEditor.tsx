'use client';
import {useEffect,useState} from 'react';
import {api} from '../lib/client/api';
import type {Task,Bid} from '../lib/server/contracts';
import type {Lang} from '../lib/client/i18n';
export default function IntentEditor({task,bid,lang,onSaved,onDirty}:{task:Task;bid?:Bid;lang:Lang;onSaved:()=>void;onDirty?:(dirty:boolean)=>void}){
 const w={ru:['Изменить','Заголовок','Описание','Стоимость, ₽','Когда удобно','Сохранить','Отмена','Отозвать отклик','Отзыв окончательный, использованный дневной отклик не возвращается. Продолжить?','Изменения не сохранены. Обновите задание: мог появиться отклик или измениться статус.','Отклик отозван'],en:['Edit','Title','Description','Price, RUB','Preferred time','Save','Cancel','Withdraw bid','Withdrawal is final and does not refund your daily allowance. Continue?','Not saved. Refresh: a bid or status may have changed.','Bid withdrawn'],de:['Bearbeiten','Titel','Beschreibung','Preis, RUB','Wunschtermin','Speichern','Abbrechen','Angebot zurückziehen','Endgültig zurückziehen? Das Tageskontingent wird nicht erstattet.','Nicht gespeichert. Bitte aktualisieren: Status oder Angebote könnten sich geändert haben.','Angebot zurückgezogen']}[lang];
 const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [form,setForm]=useState({title:task.title,description:bid?.message??task.description,price:String((bid?bid.price:task.budget)??''),time:task.preferredTime||'',revision:(bid?bid.revision:task.revision)||0});
 useEffect(()=>{onDirty?.(open||busy);return()=>onDirty?.(false);},[open,busy,onDirty]);
 const begin=()=>{setForm({title:task.title,description:bid?.message??task.description,price:String((bid?bid.price:task.budget)??''),time:task.preferredTime||'',revision:(bid?bid.revision:task.revision)||0});setOpen(true);setError('');};
 async function save(withdraw=false){setBusy(true);setError('');try{await api(`/tasks/${task.id}${bid?'/bid':''}`,{method:withdraw?'DELETE':'PATCH',body:JSON.stringify({expectedRevision:form.revision,...(bid?{message:form.description,price:form.price===''?null:Number(form.price)}:{title:form.title,description:form.description,budget:form.price===''?null:Number(form.price),preferredTime:form.time})})});setOpen(false);onSaved();}catch{setError(w[9]);}finally{setBusy(false);}}
 if(bid?.withdrawnAt)return <p role="status">{w[10]}</p>;
 return <div>{!open?<button type="button" className="outline-button" onClick={begin}>{w[0]}</button>:<form className="task-form" onSubmit={e=>{e.preventDefault();void save();}}>
 {!bid&&<label>{w[1]}<input required minLength={5} maxLength={140} value={form.title} onChange={e=>setForm({...form,title:e.target.value})}/></label>}
 <label>{w[2]}<textarea required minLength={bid?5:10} maxLength={bid?2000:4000} value={form.description} onChange={e=>setForm({...form,description:e.target.value})}/></label>
 <label>{w[3]}<input type="number" min={0} max={10000000} value={form.price} onChange={e=>setForm({...form,price:e.target.value})}/></label>
 {!bid&&<label>{w[4]}<input maxLength={120} value={form.time} onChange={e=>setForm({...form,time:e.target.value})}/></label>}
 <button disabled={busy} className="primary-button">{w[5]}</button><button type="button" disabled={busy} onClick={()=>setOpen(false)}>{w[6]}</button></form>}
 {bid&&<button type="button" disabled={busy} className="outline-button" onClick={()=>{if(window.confirm(w[8]))void save(true);}}>{w[7]}</button>}{error&&<p role="alert">{error}</p>}</div>;
}
