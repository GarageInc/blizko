"use client";
import { useEffect, useState } from 'react';
import { api, post } from '../lib/client/api';
import type { User } from '../lib/server/contracts';
import type { Lang } from '../lib/client/i18n';
import './pilot-support.css';
import { pushRegistration } from '../lib/client/service-worker';
const words={ru:{title:'Уведомления о заказах',enable:'Включить уведомления',disable:'Выключить на этом устройстве',hint:'Заявки, сообщения и сметы — даже когда приложение закрыто. Текст переписки не показываем.',unsupported:'Для уведомлений на iPhone установите приложение на экран «Домой». В других браузерах проверьте поддержку уведомлений.',denied:'Уведомления запрещены в настройках браузера. Разрешите их для этого сайта.',error:'Не удалось изменить настройки. Проверьте подключение и повторите.',waiting:'Сохраняем…',unavailable:'Уведомления ещё не настроены на сервере.'},en:{title:'Task notifications',enable:'Enable notifications',disable:'Disable on this device',hint:'Requests, messages and quotes even when the app is closed. Message text stays private.',unsupported:'On iPhone, add the app to your Home Screen. Other browsers must support push notifications.',denied:'Notifications are blocked. Allow them in your browser settings.',error:'Could not update settings. Check your connection and try again.',waiting:'Saving…',unavailable:'Push notifications are not configured yet.'},de:{title:'Auftragsbenachrichtigungen',enable:'Benachrichtigungen aktivieren',disable:'Auf diesem Gerät deaktivieren',hint:'Anfragen, Nachrichten und Angebote auch bei geschlossener App. Nachrichteninhalte bleiben privat.',unsupported:'Auf dem iPhone die App zum Home-Bildschirm hinzufügen. Andere Browser müssen Push unterstützen.',denied:'Benachrichtigungen sind blockiert. Erlauben Sie sie in den Browsereinstellungen.',error:'Einstellungen konnten nicht gespeichert werden. Verbindung prüfen und erneut versuchen.',waiting:'Speichern…',unavailable:'Push-Benachrichtigungen sind noch nicht eingerichtet.'}};
async function localPushSubscription(){
    if(!('serviceWorker'in navigator))return null;
    return (await navigator.serviceWorker.getRegistration())?.pushManager?.getSubscription()||null;
}
export async function unsubscribeNotifications(){
    const subscription=await localPushSubscription();
    if(subscription){await api('/notifications/subscriptions',{method:'DELETE',body:JSON.stringify({endpoint:subscription.endpoint})});await subscription.unsubscribe();}
}
export async function logoutCurrentDevice(){
    // Session and server-side device subscriptions are revoked in one server transaction.
    await post('/auth/logout');
    void localPushSubscription().then(subscription=>subscription?.unsubscribe()).catch(()=>{});
}
export default function NotificationSettings(props:{user:User;lang:Lang}){return <SettingsSession key={`${props.user.id}:${props.lang}`} {...props}/>;}
function SettingsSession({user,lang}:{user:User;lang:Lang}){
    const w=words[lang];const [config,setConfig]=useState<{pushConfigured:boolean;publicKey:string|null;deviceSubscribed?:boolean}|null>(null);const [enabled,setEnabled]=useState(false),[supported,setSupported]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Browser push capability is unavailable during SSR; keyed session starts with deterministic disabled controls.
    useEffect(()=>{let alive=true;const supports='serviceWorker'in navigator&&'PushManager'in window&&'Notification'in window;setSupported(supports);
        void api<{pushConfigured:boolean;publicKey:string|null;deviceSubscribed:boolean}>('/notifications').then(async c=>{if(alive)setConfig(c);if(supports){try{const subscription=await localPushSubscription();if(alive)setEnabled(Boolean(subscription&&c.deviceSubscribed));}catch{if(alive)setEnabled(false);}}}).catch(()=>{if(alive)setError(w.error);});
        return()=>{alive=false;};},[user.id,lang,w.error]);
    async function toggle(){setBusy(true);setError('');try{
        if(enabled){await unsubscribeNotifications();setEnabled(false);return;}
        if(!config?.publicKey)throw new Error();const permission=await Notification.requestPermission();if(permission!=='granted'){setError(w.denied);return;}
        const registration=await pushRegistration();const key=Uint8Array.from(atob(config.publicKey.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));
        const subscription=await registration.pushManager.getSubscription()||await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
        try{await post('/notifications/subscriptions',{...subscription.toJSON(),lang});}catch(e){await subscription.unsubscribe();throw e;}setEnabled(true);
    }catch(error){setError(error instanceof Error&&/SW_/.test(error.message)?(lang==='ru'?'Не удалось подготовить уведомления. Проверьте сеть и повторите.':lang==='de'?'Benachrichtigungen konnten nicht vorbereitet werden. Verbindung prüfen und erneut versuchen.':'Could not prepare notifications. Check your connection and try again.'):w.error);}finally{setBusy(false);}}
    return <section className="pilot-notifications"><div><h3>{w.title}</h3><p>{!supported?w.unsupported:config&&!config.pushConfigured?w.unavailable:w.hint}</p></div><button type="button" className="outline-button" onClick={()=>void toggle()} disabled={busy||!supported||!config?.pushConfigured}>{busy?w.waiting:enabled?w.disable:w.enable}</button>{error&&<p className="pilot-error" role="alert">{error}</p>}</section>;
}

export function NotificationFeed(props:{user:User;lang:Lang;onOpenTask:(id:string)=>void}){return <FeedSession key={props.user.id} {...props}/>;}
function FeedSession({user,lang,onOpenTask}:{user:User;lang:Lang;onOpenTask:(id:string)=>void}){
    const labels={ru:{title:'Обновления',invitation:'Приглашение на задание',bid:'Новый отклик',message:'Новое сообщение',quote:'Новая смета',quote_accepted:'Смета подтверждена',task_assigned:'Мастер выбран',completion_requested:'Подтвердите выполнение',task_completed:'Заказ завершён',task_disputed:'Открыт спор',task_cancelled:'Заказ отменён',task_replaced:'Для заказа ищут другого мастера',other:'Обновление заказа',empty:'Новых обновлений нет.'},en:{title:'Updates',invitation:'Task invitation',bid:'New reply',message:'New message',quote:'New quote',quote_accepted:'Quote accepted',task_assigned:'Professional selected',completion_requested:'Confirm completion',task_completed:'Task completed',task_disputed:'Dispute opened',task_cancelled:'Task cancelled',task_replaced:'A replacement professional is requested',other:'Task update',empty:'No new updates.'},de:{title:'Neuigkeiten',invitation:'Auftragseinladung',bid:'Neue Antwort',message:'Neue Nachricht',quote:'Neues Angebot',quote_accepted:'Angebot angenommen',task_assigned:'Fachkraft ausgewählt',completion_requested:'Ausführung bestätigen',task_completed:'Auftrag abgeschlossen',task_disputed:'Streitfall eröffnet',task_cancelled:'Auftrag storniert',task_replaced:'Eine andere Fachkraft wird gesucht',other:'Auftragsaktualisierung',empty:'Keine neuen Meldungen.'}}[lang];
    const [events,setEvents]=useState<{id:string;taskId:string|null;kind:string;createdAt:string;readAt:string|null}[]>([]);
    useEffect(()=>{let alive=true;let active=false;const load=async()=>{if(active||document.visibilityState!=='visible'||!navigator.onLine)return;active=true;try{const r=await api<{notifications:typeof events}>('/notifications');if(alive)setEvents(r.notifications);}catch{}finally{active=false;}};void load();const timer=setInterval(()=>void load(),30000);document.addEventListener('visibilitychange',load);return()=>{alive=false;clearInterval(timer);document.removeEventListener('visibilitychange',load);};},[user.id]);
    async function open(event:typeof events[number]){try{await post('/notifications/read',{ids:[event.id]});setEvents(e=>e.map(item=>item.id===event.id?{...item,readAt:new Date().toISOString()}:item));window.dispatchEvent(new Event('blizko:notifications-read'));}catch{}if(event.taskId)onOpenTask(event.taskId);}
    const visible=events.filter(e=>!e.readAt).slice(0,15);
    return <section className="notification-feed"><h2>{labels.title}</h2>{!visible.length?<p className="muted">{labels.empty}</p>:<ul>{visible.map(event=><li key={event.id}><button type="button" onClick={()=>void open(event)}><span>{labels[event.kind as keyof typeof labels]||labels.other}</span><time dateTime={event.createdAt}>{new Date(event.createdAt).toLocaleString(lang,{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})}</time></button></li>)}</ul>}</section>;
}
